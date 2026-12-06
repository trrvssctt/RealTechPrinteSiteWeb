// ─────────────────────────────────────────────────────────────────────────────
// WhatsApp « émulé » (Baileys) : le serveur se connecte comme un appareil lié
// (WhatsApp Web) après le scan d'un QR code par un admin. Sert à envoyer le
// rapport de 22 h. Une seule session ; elle survit aux redémarrages (dossier de session).
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('fs');
const path = require('path');
const QRCode = require('qrcode');
const pino = require('pino');

// Hors du dépôt git (voir .gitignore) : les clés de l'appareil lié y sont stockées
const SESSION_DIR = process.env.WA_SESSION_DIR || path.join(__dirname, '../../wa-session');

let baileys = null;
let sock = null;
let reconnectTimer = null;
let attempts = 0;

// 'disconnected' | 'connecting' | 'qr' | 'connected'
const state = { status: 'disconnected', qr: null, me: null, lastError: null, updatedAt: null };
const set = (patch) => Object.assign(state, patch, { updatedAt: new Date().toISOString() });

async function lib() {
  if (!baileys) {
    // Baileys est un module ESM : import dynamique depuis ce backend CommonJS
    const m = await import('@whiskeysockets/baileys');
    baileys = {
      makeWASocket: m.makeWASocket || m.default?.default || m.default,
      useMultiFileAuthState: m.useMultiFileAuthState,
      fetchLatestBaileysVersion: m.fetchLatestBaileysVersion,
      DisconnectReason: m.DisconnectReason,
    };
  }
  return baileys;
}

const hasSession = () => fs.existsSync(path.join(SESSION_DIR, 'creds.json'));
const clearSession = () => fs.rmSync(SESSION_DIR, { recursive: true, force: true });
const numberOf = (jid) => (jid ? String(jid).split(':')[0].split('@')[0] : null);

function getStatus() {
  return { ...state, hasSession: hasSession() };
}

// Démarre (ou reprend) la session. Sans session enregistrée, WhatsApp fournit un QR à scanner.
async function start() {
  if (sock && ['connecting', 'qr', 'connected'].includes(state.status)) return getStatus();
  clearTimeout(reconnectTimer);
  const B = await lib();
  fs.mkdirSync(SESSION_DIR, { recursive: true });
  const { state: auth, saveCreds } = await B.useMultiFileAuthState(SESSION_DIR);
  let version;
  try { ({ version } = await B.fetchLatestBaileysVersion()); } catch { /* version intégrée */ }

  set({ status: 'connecting', qr: null, lastError: null });
  const s = B.makeWASocket({
    auth,
    version,
    printQRInTerminal: false,
    logger: pino({ level: 'silent' }),
    browser: ['RealTech Rapports', 'Chrome', '1.0'],
    markOnlineOnConnect: false,
    syncFullHistory: false,
  });
  sock = s;
  s.ev.on('creds.update', saveCreds);
  s.ev.on('connection.update', async (u) => {
    if (sock !== s) return; // événement d'une ancienne connexion
    if (u.qr) set({ status: 'qr', qr: await QRCode.toDataURL(u.qr, { width: 280, margin: 1 }) });
    if (u.connection === 'open') {
      attempts = 0;
      set({ status: 'connected', qr: null, me: numberOf(s.user?.id), lastError: null });
      console.log(`[WhatsApp] Connecté (${numberOf(s.user?.id)})`);
    }
    if (u.connection === 'close') {
      const code = u.lastDisconnect?.error?.output?.statusCode;
      const message = u.lastDisconnect?.error?.message || null;
      sock = null;
      if (code === B.DisconnectReason.loggedOut) {
        clearSession();
        set({ status: 'disconnected', qr: null, me: null, lastError: 'Appareil délié depuis le téléphone : scannez à nouveau le QR code.' });
        return;
      }
      if (!auth.creds?.me) {
        // QR jamais scanné : on n'insiste pas, l'admin relance la connexion
        set({ status: 'disconnected', qr: null, lastError: state.status === 'qr' ? 'QR code expiré : relancez la connexion.' : message });
        return;
      }
      // Session appairée : reconnexion (immédiate après l'appairage, sinon progressive)
      const delay = code === B.DisconnectReason.restartRequired ? 500 : Math.min(60000, 2000 * 2 ** attempts++);
      set({ status: 'connecting', qr: null, lastError: message });
      reconnectTimer = setTimeout(() => start().catch((e) => set({ status: 'disconnected', lastError: e.message })), delay);
    }
  });
  return getStatus();
}

// Au démarrage du serveur : reprend la session déjà appairée (aucun QR affiché)
function autoStart() {
  if (!hasSession()) return;
  start().catch((e) => {
    set({ status: 'disconnected', lastError: e.message });
    console.warn('[WhatsApp] Reprise de session impossible :', e.message);
  });
}

async function logout() {
  clearTimeout(reconnectTimer);
  const s = sock;
  sock = null;
  if (s) {
    try { await s.logout(); } catch { /* déjà délié */ }
    try { s.end(undefined); } catch { /* fermé */ }
  }
  clearSession();
  set({ status: 'disconnected', qr: null, me: null, lastError: null });
  return getStatus();
}

// Numéro sénégalais saisi librement → identifiant WhatsApp vérifié
async function resolveJid(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 9) digits = `221${digits}`;
  if (digits.length < 10) throw new Error(`Numéro invalide : ${phone}`);
  const [res] = await sock.onWhatsApp(digits);
  if (!res?.exists) throw new Error(`Le numéro ${phone} n'a pas de compte WhatsApp`);
  return res.jid;
}

async function sendDocument(phone, buffer, fileName, caption) {
  if (!sock || state.status !== 'connected') throw new Error('WhatsApp n\'est pas connecté : scannez le QR code dans Admin › WhatsApp');
  const jid = await resolveJid(phone);
  await sock.sendMessage(jid, { document: buffer, mimetype: 'application/pdf', fileName, caption });
  return { jid };
}

async function sendText(phone, text) {
  if (!sock || state.status !== 'connected') throw new Error('WhatsApp n\'est pas connecté : scannez le QR code dans Admin › WhatsApp');
  const jid = await resolveJid(phone);
  await sock.sendMessage(jid, { text });
  return { jid };
}

const isConnected = () => !!sock && state.status === 'connected';

module.exports = { start, autoStart, logout, getStatus, sendDocument, sendText, isConnected, SESSION_DIR };
