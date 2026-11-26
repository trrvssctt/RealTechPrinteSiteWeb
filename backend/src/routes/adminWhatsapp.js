const express = require('express');
const adminAuth = require('../middleware/adminAuth');
const whatsapp = require('../services/whatsappService');
const report = require('../services/dailyBusinessReport');

// Connexion WhatsApp et rapport « Point du jour » : admins uniquement
const router = express.Router();
router.use(adminAuth);

const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !Number.isNaN(Date.parse(d));

router.get('/status', (req, res) => res.json({ data: whatsapp.getStatus() }));

router.post('/connect', async (req, res, next) => {
  try {
    res.json({ data: await whatsapp.start() });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', async (req, res, next) => {
  try {
    res.json({ data: await whatsapp.logout() });
  } catch (err) {
    next(err);
  }
});

router.get('/report-settings', async (req, res, next) => {
  try {
    res.json({ data: await report.getSettings() });
  } catch (err) {
    next(err);
  }
});

router.put('/report-settings', async (req, res, next) => {
  try {
    const recipient = String(req.body?.recipient || '').trim().slice(0, 30);
    if (recipient.replace(/\D/g, '').length < 9) return res.status(400).json({ error: 'Numéro WhatsApp du destinataire invalide' });
    res.json({ data: await report.saveSettings({ enabled: req.body?.enabled !== false, recipient }) });
  } catch (err) {
    next(err);
  }
});

// Aperçu : GET /api/admin/whatsapp/report.pdf?date=YYYY-MM-DD (aujourd'hui par défaut)
router.get('/report.pdf', async (req, res, next) => {
  try {
    if (req.query.date && !isDate(req.query.date)) return res.status(400).json({ error: 'Date invalide' });
    const { buffer, filename } = await report.buildReport(req.query.date || undefined);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.send(buffer);
  } catch (err) {
    next(err);
  }
});

// Envoi immédiat : POST /api/admin/whatsapp/report/send { date? }
router.post('/report/send', async (req, res, next) => {
  try {
    if (req.body?.date && !isDate(req.body.date)) return res.status(400).json({ error: 'Date invalide' });
    const r = await report.sendDailyBusinessReport({ date: req.body?.date, force: true });
    if (!r.ok) return res.status(409).json({ error: r.error || r.reason, data: r });
    res.json({ data: r });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
