// ─────────────────────────────────────────────────────────────────────────────
// Téléchargement de l'application Android des employés (/api/app).
// L'APK n'est pas dans le dépôt : il est déposé sur le serveur, par défaut
// backend/downloads/realtech-equipe.apk (variable EMPLOYEE_APK_FILE sinon).
//   GET  /equipe          → disponible ? taille, date, adresses
//   GET  /equipe.apk      → le fichier
//   GET  /equipe-qr.svg   → QR code de la page de téléchargement
//   POST /equipe/whatsapp → envoie le lien sur le WhatsApp du compte connecté
// ─────────────────────────────────────────────────────────────────────────────
const express = require('express');
const fs = require('fs');
const path = require('path');
const QRCode = require('qrcode');
const db = require('../config/db');
const whatsapp = require('../services/whatsappService');

const router = express.Router();

const apkFile = () => process.env.EMPLOYEE_APK_FILE || path.join(__dirname, '../../downloads/realtech-equipe.apk');
const siteUrl = () => (process.env.PUBLIC_SITE_URL || (process.env.FRONTEND_ORIGINS || process.env.FRONTEND_ORIGIN || '').split(',')[0] || 'https://realtechprint.com').trim().replace(/\/$/, '');
const pageUrl = () => `${siteUrl()}/application`;

function apkInfo() {
  try {
    const st = fs.statSync(apkFile());
    return st.isFile() ? { available: true, size: st.size, updated_at: st.mtime.toISOString() } : { available: false };
  } catch {
    return { available: false };
  }
}

router.get('/equipe', (req, res) => {
  res.json({ ...apkInfo(), apk_url: `${siteUrl()}/api/app/equipe.apk`, page_url: pageUrl(), min_android: 8 });
});

router.get('/equipe.apk', (req, res) => {
  if (!apkInfo().available) return res.status(404).json({ error: "L'application n'est pas encore disponible au téléchargement." });
  res.setHeader('Cache-Control', 'no-cache');
  res.download(apkFile(), 'RealTech.apk', { headers: { 'Content-Type': 'application/vnd.android.package-archive' } });
});

router.get('/equipe-qr.svg', async (req, res, next) => {
  try {
    const svg = await QRCode.toString(pageUrl(), { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0F172A', light: '#FFFFFF' } });
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(svg);
  } catch (e) { next(e); }
});

// Un envoi par minute et par compte suffit
const lastSent = new Map();

router.post('/equipe/whatsapp', async (req, res, next) => {
  try {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    if (!m) return res.status(401).json({ error: 'Connexion requise' });
    const { rows } = await db.query(
      `SELECT u.id, u.full_name, COALESCE(NULLIF(u.phone, ''), e.phone) AS phone
         FROM app.sessions s
         JOIN app.users u ON u.id = s.user_id
         LEFT JOIN LATERAL (SELECT phone FROM app.hr_employees WHERE user_id = u.id ORDER BY deleted_at NULLS FIRST, created_at DESC LIMIT 1) e ON true
        WHERE s.id = $1 AND (s.expires_at IS NULL OR s.expires_at > now())
          AND u.is_active AND COALESCE(u.status, 'actif') <> 'supprimé'`,
      [m[1]]
    ).catch(async (e) => {
      if (e.code !== '42P01') throw e; // sans le module RH : le téléphone du compte seul
      return db.query(
        `SELECT u.id, u.full_name, u.phone FROM app.sessions s JOIN app.users u ON u.id = s.user_id
          WHERE s.id = $1 AND (s.expires_at IS NULL OR s.expires_at > now()) AND u.is_active`, [m[1]]);
    });
    const u = rows[0];
    if (!u) return res.status(401).json({ error: 'Session expirée, reconnectez-vous' });
    if (!u.phone) return res.status(400).json({ error: "Aucun numéro de téléphone sur votre compte : demandez au gestionnaire de l'ajouter." });
    const last = lastSent.get(u.id) || 0;
    if (Date.now() - last < 60_000) return res.status(429).json({ error: 'Lien déjà envoyé, regardez votre WhatsApp.' });
    if (!whatsapp.isConnected()) return res.status(503).json({ error: "L'envoi par WhatsApp est indisponible pour le moment : scannez le QR code de cette page avec votre téléphone." });

    const first = String(u.full_name || '').trim().split(/\s+/)[0] || '';
    await whatsapp.sendText(u.phone, [
      `Bonjour ${first},`.replace(' ,', ','),
      '',
      "Voici l'application RealTech pour votre téléphone Android :",
      pageUrl(),
      '',
      'Ouvrez le lien, touchez « Télécharger », puis installez. Connectez-vous ensuite avec votre numéro et votre code habituel.',
    ].join('\n'));
    lastSent.set(u.id, Date.now());
    const digits = String(u.phone).replace(/\D/g, '');
    res.json({ ok: true, phone_end: digits.slice(-4) });
  } catch (e) {
    if (/WhatsApp|Numéro invalide/.test(e.message || '')) return res.status(502).json({ error: e.message });
    next(e);
  }
});

module.exports = router;
