// ─────────────────────────────────────────────────────────────────────────────
// Rapport « Point du jour » : PDF envoyé chaque soir à 22 h (Dakar) sur WhatsApp
// au numéro configuré (Admin › WhatsApp), via la session WhatsApp émulée.
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('fs');
const path = require('path');
const pool = require('../config/db');
const { getBusinessReportData, todayDakar } = require('./businessReportData');
const { renderBusinessReportPdf } = require('./businessReportPdf');
const whatsapp = require('./whatsappService');

const SETTINGS_KEY = 'daily_business_report';
const DEFAULT_SETTINGS = { enabled: true, recipient: '+221 77 422 03 20' };
const EXPORTS_DIR = path.join(__dirname, '../../exports');

async function getSettings() {
  const { rows } = await pool.query('SELECT value FROM app.settings WHERE key = $1', [SETTINGS_KEY]);
  return { ...DEFAULT_SETTINGS, ...(rows[0]?.value || {}) };
}

async function saveSettings(value) {
  await pool.query(
    `INSERT INTO app.settings (key, value, description, updated_at)
     VALUES ($1, $2::jsonb, 'Rapport Point du jour (22 h, WhatsApp)', now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [SETTINGS_KEY, JSON.stringify(value)]
  );
  return value;
}

const F = (n) => `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Number(n) || 0)} F`;

function caption(d) {
  const jour = new Date(`${d.date}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  return [
    `📊 *Point du jour* — ${jour}`,
    `💰 CA : ${F(d.ventes.ca)} (produits ${F(d.ventes.ca_produits)} · services ${F(d.ventes.ca_services)})`,
    `💵 Encaissé : ${F(d.encaissements.total)} · recouvré : ${F(d.encaissements.recouvre)}`,
    `🧾 Dépenses : ${F(d.depenses.total)}`,
    `📌 À recouvrer : ${F(d.recouvrement.montant)} (${d.recouvrement.nb} commande${d.recouvrement.nb > 1 ? 's' : ''})`,
  ].join('\n');
}

// PDF du jour (ou d'une date donnée), sans l'envoyer
async function buildReport(date = todayDakar()) {
  const data = await getBusinessReportData(date);
  const buffer = await renderBusinessReportPdf(data);
  return { data, buffer, filename: `Point-du-jour-${date}.pdf` };
}

async function logSend(status, message, error, metadata) {
  try {
    await pool.query(
      `INSERT INTO app.whatsapp_notifications (event_type, message, status, sent_at, error_message, metadata)
       VALUES ('daily_business_report', $1, $2, $3, $4, $5)`,
      [message, status, status === 'sent' ? new Date() : null, error || null, JSON.stringify(metadata || {})]
    );
  } catch (e) {
    console.warn('[PointDuJour] Journalisation impossible :', e.message);
  }
}

// Génère et envoie le PDF. `force` : envoi manuel même si l'envoi automatique est désactivé.
async function sendDailyBusinessReport({ date, recipient, force = false } = {}) {
  const settings = await getSettings();
  if (!settings.enabled && !force) return { ok: false, skipped: true, reason: 'Envoi automatique désactivé' };
  const to = recipient || settings.recipient;
  const { data, buffer, filename } = await buildReport(date || todayDakar());
  const text = caption(data);

  try {
    fs.mkdirSync(EXPORTS_DIR, { recursive: true });
    fs.writeFileSync(path.join(EXPORTS_DIR, filename), buffer);
  } catch (e) {
    console.warn('[PointDuJour] Copie locale impossible :', e.message);
  }

  try {
    await whatsapp.sendDocument(to, buffer, filename, text);
    await logSend('sent', text, null, { date: data.date, recipient: to, filename });
    console.log(`[PointDuJour] ${filename} envoyé à ${to}`);
    return { ok: true, date: data.date, recipient: to, filename };
  } catch (e) {
    await logSend('failed', text, e.message, { date: data.date, recipient: to, filename });
    console.error('[PointDuJour] Envoi WhatsApp impossible :', e.message);
    return { ok: false, date: data.date, recipient: to, filename, error: e.message };
  }
}

module.exports = { buildReport, sendDailyBusinessReport, getSettings, saveSettings, DEFAULT_SETTINGS };
