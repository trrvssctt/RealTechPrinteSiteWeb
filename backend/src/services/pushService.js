// ─────────────────────────────────────────────────────────────────────────────
// Notifications push vers l'application mobile du patron (Firebase Cloud
// Messaging, API HTTP v1). Sans configuration, tout est ignoré sans erreur.
//
// Configuration (une des deux) :
//   FCM_SERVICE_ACCOUNT_FILE=/opt/realtech/firebase-service-account.json
//   FCM_SERVICE_ACCOUNT_JSON='{"type":"service_account",...}'
// Le fichier se télécharge dans la console Firebase › Paramètres du projet ›
// Comptes de service › Générer une nouvelle clé privée. Ne jamais le commiter.
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('fs');
const crypto = require('crypto');
const pool = require('../config/db');

// Événements notifiés par défaut (le fil, lui, reçoit tout)
const DEFAULT_PUSH_TYPES = [
  'order.created', 'order.completed', 'order.cancelled', 'order.payment',
  'invoice.issued', 'invoice.cancelled',
  'product.created', 'product.deleted',
  'depense.created',
  // Application des employés : dépense à vérifier, demandes (annulation, suppression, inventaire)
  'expense.created', 'staff.request',
  // Achats : bon à valider, réception, paiement fournisseur, alertes du matin
  'achats.po_to_validate', 'achats.reception', 'achats.payment',
  'achats.delivery_late', 'achats.payment_due', 'achats.stock_out',
  'immo.payment', 'immo.payment_cancelled', 'immo.lease_created', 'immo.lease_terminated', 'immo.lease_notice',
  // RH : demandes à valider, retards, fins de contrat, paie
  'hr.leave_requested', 'hr.justification_requested', 'hr.overtime_requested', 'hr.advance_requested',
  'hr.late', 'hr.contract_expiring', 'hr.contract_ended', 'hr.payroll_validated', 'hr.payroll_paid',
];

let account;
function getAccount() {
  if (account !== undefined) return account;
  try {
    const raw = process.env.FCM_SERVICE_ACCOUNT_JSON
      || (process.env.FCM_SERVICE_ACCOUNT_FILE && fs.readFileSync(process.env.FCM_SERVICE_ACCOUNT_FILE, 'utf8'));
    account = raw ? JSON.parse(raw) : null;
  } catch (e) {
    console.warn('[Push] Compte de service Firebase illisible :', e.message);
    account = null;
  }
  return account;
}
const isConfigured = () => !!getAccount();

// Jeton OAuth2 (JWT signé avec la clé du compte de service), mis en cache ~55 min
let cachedToken = null;
async function accessToken() {
  if (cachedToken && cachedToken.exp > Date.now() + 60000) return cachedToken.value;
  const sa = getAccount();
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })}`;
  const signature = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`OAuth Firebase : ${j.error_description || j.error || r.status}`);
  cachedToken = { value: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return cachedToken.value;
}

async function sendToToken(token, { title, body, data }) {
  const sa = getAccount();
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        token,
        notification: { title, body },
        data: Object.fromEntries(Object.entries(data || {}).map(([k, v]) => [k, String(v ?? '')])),
        android: { priority: 'high', notification: { channel_id: 'activite', sound: 'default' } },
      },
    }),
  });
  if (r.ok) return { ok: true };
  const j = await r.json().catch(() => ({}));
  const status = j.error?.status || '';
  // Jeton expiré ou application désinstallée : on désactive l'appareil
  const gone = r.status === 404 || status === 'UNREGISTERED' || status === 'INVALID_ARGUMENT';
  return { ok: false, gone, error: j.error?.message || `HTTP ${r.status}` };
}

const money = (n) => `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Math.round(Number(n) || 0)).replace(/[  ]/g, ' ')} FCFA`;

/**
 * Notifie les appareils des administrateurs pour un événement du journal.
 * @param {object} ev ligne de app.activity_events (id, company, type, title, body, amount…)
 */
async function notifyActivity(ev, { userId = null, force = false } = {}) {
  if (!isConfigured()) return { skipped: true };
  const { rows: devices } = await pool.query(
    `SELECT DISTINCT d.token, d.prefs FROM app.push_devices d
     JOIN app.user_roles ur ON ur.user_id = d.user_id JOIN app.roles r ON r.id = ur.role_id
     WHERE d.disabled_at IS NULL AND lower(r.name) = 'admin' AND ($1::uuid IS NULL OR d.user_id = $1)`,
    [userId]
  );
  let sent = 0;
  for (const d of devices) {
    const types = Array.isArray(d.prefs?.types) ? d.prefs.types : DEFAULT_PUSH_TYPES;
    if (!force && !types.includes(ev.type)) continue;
    if (!force && d.prefs?.companies && !d.prefs.companies.includes(ev.company)) continue;
    const withAmount = ev.amount != null && Number(ev.amount) && !String(ev.body || '').includes('FCFA');
    const body = [withAmount ? money(ev.amount) : null, ev.body].filter(Boolean).join(' · ');
    try {
      const r = await sendToToken(d.token, {
        title: ev.title,
        body: body || (ev.company === 'albouraq' ? 'Al Bouraq Construction' : 'RealTech Print'),
        data: { activity_id: ev.id, type: ev.type, company: ev.company, entity_type: ev.entity_type, entity_id: ev.entity_id },
      });
      if (r.ok) {
        sent++;
      } else {
        await pool.query(
          `UPDATE app.push_devices SET last_error = $2, disabled_at = CASE WHEN $3 THEN now() ELSE disabled_at END WHERE token = $1`,
          [d.token, r.error.slice(0, 300), !!r.gone]
        );
      }
    } catch (e) {
      console.warn('[Push] Envoi impossible :', e.message);
    }
  }
  return { sent, devices: devices.length };
}

async function registerDevice(userId, { token, platform, device_name }) {
  if (!token || String(token).length < 20) throw new Error('Jeton de notification invalide');
  await pool.query(
    `INSERT INTO app.push_devices (token, user_id, platform, device_name)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, platform = EXCLUDED.platform,
       device_name = COALESCE(EXCLUDED.device_name, app.push_devices.device_name),
       last_seen_at = now(), disabled_at = NULL, last_error = NULL`,
    [String(token).slice(0, 500), userId, ['android', 'ios', 'web'].includes(platform) ? platform : 'android', device_name ? String(device_name).slice(0, 120) : null]
  );
}

async function unregisterDevice(userId, token) {
  await pool.query('DELETE FROM app.push_devices WHERE token = $1 AND user_id = $2', [token, userId]);
}

module.exports = { DEFAULT_PUSH_TYPES, isConfigured, notifyActivity, registerDevice, unregisterDevice };
