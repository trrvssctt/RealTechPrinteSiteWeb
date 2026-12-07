// ─────────────────────────────────────────────────────────────────────────────
// API de l'application mobile du patron : /api/admin/mobile
//   GET  /overview            chiffres clés du jour (RealTech + Al Bouraq)
//   GET  /feed                fil d'activité (pagination par ?before=id)
//   GET  /feed/unread         nombre d'événements non lus
//   POST /feed/read           marque comme lu jusqu'à last_id (ou tout)
//   POST /devices             enregistre le téléphone pour les notifications push
//   PATCH /devices            préférences de notification de ce téléphone
//   DELETE /devices           retire le téléphone (déconnexion)
//   GET  /push/status         Firebase configuré ? appareils enregistrés ?
//   POST /push/test           notification d'essai
// Réservée aux administrateurs.
// ─────────────────────────────────────────────────────────────────────────────
const express = require('express');
const pool = require('../config/db');
const adminAuth = require('../middleware/adminAuth');
const push = require('../services/pushService');
const { getBusinessReportData, todayDakar } = require('../services/businessReportData');

const router = express.Router();
router.use(adminAuth);

const wrap = (fn) => async (req, res, next) => {
  try {
    await fn(req, res, next);
  } catch (e) {
    if (e.code === '42P01') return res.status(503).json({ error: 'Migration manquante : exécutez backend/sql/20261206_immobilier.sql puis 20261207_activity_push.sql' });
    if (e.status) return res.status(e.status).json({ error: e.message });
    next(e);
  }
};
const num = (v) => Number(v) || 0;
const COMPANIES = ['realtech', 'albouraq'];

// ─── Vue d'ensemble ──────────────────────────────────────────────────────────
router.get('/overview', wrap(async (req, res) => {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : todayDakar();
  const q = (sql, p = [date]) => pool.query(sql, p).then((r) => r.rows);
  const dayOf = (c) => `(${c} AT TIME ZONE 'Africa/Dakar')::date`;

  const [day, series, month, stock, immoRows] = await Promise.all([
    getBusinessReportData(date),
    // CA et encaissements des 7 derniers jours
    q(`SELECT to_char(d, 'YYYY-MM-DD') AS date,
              COALESCE((SELECT sum(o.total_amount) FROM app.orders o
                         WHERE ${dayOf('o.placed_at')} = d AND o.status IN ('completed','in_progress')), 0) AS ca,
              COALESCE((SELECT sum(p.amount) FROM app.payments p JOIN app.orders o ON o.id = p.order_id
                         WHERE p.status = 'paid' AND o.status <> 'cancelled' AND ${dayOf('p.paid_at')} = d), 0) AS encaisse
         FROM generate_series($1::date - 6, $1::date, interval '1 day') d ORDER BY d`),
    // Mois en cours vs même période du mois précédent
    q(`SELECT
         COALESCE(sum(total_amount) FILTER (WHERE ${dayOf('placed_at')} BETWEEN date_trunc('month', $1::date)::date AND $1::date), 0) AS ca_mois,
         COALESCE(sum(total_amount) FILTER (WHERE ${dayOf('placed_at')} BETWEEN (date_trunc('month', $1::date) - interval '1 month')::date
                                              AND ($1::date - interval '1 month')::date), 0) AS ca_mois_prec,
         count(*) FILTER (WHERE ${dayOf('placed_at')} BETWEEN date_trunc('month', $1::date)::date AND $1::date)::int AS nb_mois
       FROM app.orders WHERE status IN ('completed','in_progress')
         AND placed_at >= date_trunc('month', $1::date) - interval '1 month' - interval '1 day'`),
    q(`SELECT p.id, p.name, p.stock, p.threshold FROM app.products p
        WHERE p.is_active = TRUE AND p.stock <= COALESCE(p.threshold, 0)
        ORDER BY p.stock ASC, p.name LIMIT 8`, []),
    // Immobilier : facultatif tant que la migration n'est pas passée
    pool.query(
      `SELECT
         COALESCE((SELECT sum(amount) FROM app.immo_payments WHERE cancelled_at IS NULL
                    AND date_trunc('month', paid_at AT TIME ZONE 'Africa/Dakar') = date_trunc('month', $1::date)), 0) AS collected,
         COALESCE((SELECT sum(amount_due) FROM app.immo_installments WHERE status <> 'ANNULEE'
                    AND date_trunc('month', due_date) = date_trunc('month', $1::date)), 0) AS expected,
         COALESCE((SELECT sum(amount_due - amount_paid) FROM app.immo_installments WHERE status = 'EN_RETARD'), 0) AS arrears,
         (SELECT count(DISTINCT l.tenant_id) FROM app.immo_installments i JOIN app.immo_leases l ON l.id = i.lease_id
           WHERE i.status = 'EN_RETARD')::int AS arrears_tenants,
         (SELECT count(*) FROM app.immo_units WHERE deleted_at IS NULL)::int AS units,
         (SELECT count(*) FROM app.immo_units WHERE deleted_at IS NULL AND status = 'OCCUPE')::int AS occupied`,
      [date]
    ).then((r) => r.rows[0]).catch((e) => (e.code === '42P01' ? null : Promise.reject(e))),
  ]);

  const m = month[0];
  res.json({
    data: {
      date,
      realtech: {
        jour: day,
        semaine: series.map((s) => ({ date: s.date, ca: num(s.ca), encaisse: num(s.encaisse) })),
        mois: { ca: num(m.ca_mois), ca_prec: num(m.ca_mois_prec), nb: m.nb_mois },
        stock_bas: stock.map((s) => ({ ...s, stock: num(s.stock), threshold: num(s.threshold) })),
      },
      albouraq: immoRows && {
        month: { collected: num(immoRows.collected), expected: num(immoRows.expected) },
        arrears: { total: num(immoRows.arrears), tenants: immoRows.arrears_tenants },
        occupancy: { units: immoRows.units, occupied: immoRows.occupied },
      },
    },
  });
}));

// ─── Fil d'activité ──────────────────────────────────────────────────────────
router.get('/feed', wrap(async (req, res) => {
  const where = [];
  const params = [];
  if (COMPANIES.includes(req.query.company)) { params.push(req.query.company); where.push(`company = $${params.length}`); }
  if (req.query.type) {
    // ex. type=order. (préfixe) ou type=immo.payment (exact)
    params.push(String(req.query.type).replace(/[%_]/g, '') + (String(req.query.type).endsWith('.') ? '%' : ''));
    where.push(`type LIKE $${params.length}`);
  }
  if (/^\d+$/.test(req.query.before || '')) { params.push(req.query.before); where.push(`id < $${params.length}`); }
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 30, 1), 100);
  params.push(limit + 1);
  const { rows } = await pool.query(
    `SELECT id, company, type, title, body, amount, entity_type, entity_id, actor, metadata, created_at
       FROM app.activity_events ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY id DESC LIMIT $${params.length}`,
    params
  );
  const read = await pool.query('SELECT last_read_id FROM app.activity_reads WHERE user_id = $1', [req.user.id])
    .then((r) => num(r.rows[0]?.last_read_id)).catch(() => 0);
  const items = rows.slice(0, limit).map((r) => ({ ...r, id: Number(r.id), amount: r.amount == null ? null : num(r.amount), unread: Number(r.id) > read }));
  res.json({ data: items, next_before: rows.length > limit ? items[items.length - 1].id : null, last_read_id: read });
}));

router.get('/feed/unread', wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT count(*)::int AS n, max(e.id) AS last_id FROM app.activity_events e
      WHERE e.id > COALESCE((SELECT last_read_id FROM app.activity_reads WHERE user_id = $1), 0)`,
    [req.user.id]
  );
  res.json({ data: { unread: rows[0].n, last_id: rows[0].last_id ? Number(rows[0].last_id) : null } });
}));

router.post('/feed/read', wrap(async (req, res) => {
  const lastId = /^\d+$/.test(String(req.body?.last_id ?? ''))
    ? Number(req.body.last_id)
    : num((await pool.query('SELECT max(id) AS m FROM app.activity_events')).rows[0].m);
  await pool.query(
    `INSERT INTO app.activity_reads (user_id, last_read_id) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET last_read_id = GREATEST(app.activity_reads.last_read_id, EXCLUDED.last_read_id), updated_at = now()`,
    [req.user.id, lastId]
  );
  res.json({ data: { last_read_id: lastId } });
}));

// ─── Téléphones (notifications push) ─────────────────────────────────────────
router.post('/devices', wrap(async (req, res) => {
  try {
    await push.registerDevice(req.user.id, req.body || {});
  } catch (e) {
    if (e.code) throw e;
    return res.status(400).json({ error: e.message });
  }
  res.status(201).json({ data: { ok: true, push_configured: push.isConfigured() } });
}));

router.patch('/devices', wrap(async (req, res) => {
  const { token, types, companies } = req.body || {};
  const prefs = {};
  if (Array.isArray(types)) prefs.types = types.map(String).slice(0, 50);
  if (Array.isArray(companies)) prefs.companies = companies.filter((c) => COMPANIES.includes(c));
  const { rowCount } = await pool.query(
    'UPDATE app.push_devices SET prefs = $3 WHERE token = $1 AND user_id = $2',
    [token, req.user.id, Object.keys(prefs).length ? JSON.stringify(prefs) : null]
  );
  if (!rowCount) return res.status(404).json({ error: 'Appareil inconnu' });
  res.json({ data: { prefs } });
}));

router.delete('/devices', wrap(async (req, res) => {
  await push.unregisterDevice(req.user.id, req.body?.token || req.query.token);
  res.json({ data: { ok: true } });
}));

router.get('/push/status', wrap(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT device_name, platform, prefs, last_seen_at, disabled_at, last_error
       FROM app.push_devices WHERE user_id = $1 ORDER BY last_seen_at DESC`,
    [req.user.id]
  );
  res.json({ data: { configured: push.isConfigured(), default_types: push.DEFAULT_PUSH_TYPES, devices: rows } });
}));

router.post('/push/test', wrap(async (req, res) => {
  if (!push.isConfigured()) return res.status(400).json({ error: 'Firebase non configuré sur le serveur (FCM_SERVICE_ACCOUNT_FILE)' });
  const r = await push.notifyActivity({
    id: 0, company: 'realtech', type: 'test', title: 'Notification d\'essai', body: 'Les notifications fonctionnent.',
  }, { userId: req.user.id, force: true });
  res.json({ data: r });
}));

module.exports = router;
