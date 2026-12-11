// ─────────────────────────────────────────────────────────────────────────────
// Demandes des employés à valider par le patron (/api/admin/demandes)
//   order_cancel : annulation de vente. Accepter = annulation habituelle de
//   l'application (le stock livré revient, les versements passent « remboursés »,
//   la facture est annulée en gardant son numéro).
// ─────────────────────────────────────────────────────────────────────────────
const express = require('express');
const pool = require('../config/db');
const adminAuth = require('../middleware/adminAuth');
const requireRole = require('../middleware/requireRole');
const ordersController = require('../controllers/ordersController');
const { paidSql } = require('../services/orderPayments');

const router = express.Router();
router.use(adminAuth, requireRole('admin'));

const q = (text, values) => pool.query(text, values);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const wrap = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (e.code === '42P01') return res.status(503).json({ error: 'Demandes non installées : exécutez backend/sql/20261211_demandes_employes.sql' });
    next(e);
  }
};
const REASONS = { changed_mind: "Le client a changé d'avis", entry_error: 'Erreur de saisie', other: 'Autre raison' };

// GET /api/admin/demandes?status=EN_ATTENTE : demandes avec le contexte utile à la décision
router.get('/', wrap(async (req, res) => {
  const status = ['EN_ATTENTE', 'VALIDEE', 'REFUSEE'].includes(req.query.status) ? req.query.status : 'EN_ATTENTE';
  const { rows } = await q(
    `SELECT r.id, r.kind, r.entity_id, r.reason_code, r.reason, r.status, r.decision_note, r.created_at, r.decided_at,
            u.full_name AS requested_by_name,
            o.status AS order_status, o.total_amount::float AS total, ${paidSql('o')}::float AS paid,
            COALESCE(o.metadata->'delivery'->>'delivery_status', CASE WHEN o.status = 'completed' THEN 'full' ELSE 'none' END) AS delivery,
            COALESCE(c.full_name, NULLIF(o.metadata->'customer'->>'name', ''), 'Client de passage') AS client_name,
            (SELECT string_agg(DISTINCT p.provider, ', ') FROM app.payments p WHERE p.order_id = o.id AND p.status = 'paid') AS methods
       FROM app.staff_requests r
       LEFT JOIN app.users u ON u.id = r.requested_by
       LEFT JOIN app.orders o ON r.kind = 'order_cancel' AND o.id = r.entity_id
       LEFT JOIN app.clients c ON c.id = o.client_id
      WHERE r.status = $1
      ORDER BY r.created_at ${status === 'EN_ATTENTE' ? 'ASC' : 'DESC'} LIMIT 100`, [status]);
  res.json({ data: rows.map((r) => ({ ...r, reason_label: REASONS[r.reason_code] || null })) });
}));

// Clôture d'une demande (une seule fois)
async function close(id, status, userId, note) {
  const { rows } = await q(
    `UPDATE app.staff_requests SET status = $2, decided_by = $3, decided_at = now(), decision_note = $4
      WHERE id = $1 AND status = 'EN_ATTENTE' RETURNING *`, [id, status, userId, note || null]);
  return rows[0];
}

// Exécute PUT /api/admin/orders/:id sans passer par HTTP (même code, même transaction)
function runUpdateOrder(req, orderId, body) {
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      status(c) { this.statusCode = c; return this; },
      json(b) { resolve({ code: this.statusCode, body: b }); return this; },
    };
    ordersController.updateOrder({ params: { id: orderId }, body, user: req.user, headers: req.headers }, res, reject);
  });
}

// POST /api/admin/demandes/:id/approve
router.post('/:id/approve', wrap(async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Demande introuvable' });
  const { rows } = await q('SELECT * FROM app.staff_requests WHERE id = $1', [req.params.id]);
  const r = rows[0];
  if (!r) return res.status(404).json({ error: 'Demande introuvable' });
  if (r.status !== 'EN_ATTENTE') return res.status(409).json({ error: 'Cette demande a déjà reçu une réponse' });

  if (r.kind === 'order_cancel') {
    const { rows: o } = await q('SELECT status FROM app.orders WHERE id = $1', [r.entity_id]);
    if (!o[0]) return res.status(404).json({ error: 'Vente introuvable' });
    if (o[0].status !== 'cancelled') {
      const reason = [REASONS[r.reason_code], r.reason].filter(Boolean).join(' : ');
      const out = await runUpdateOrder(req, r.entity_id, { status: 'cancelled', cancel_reason: `Demande d'un employé · ${reason}`.slice(0, 500) });
      if (out.code >= 400) return res.status(out.code).json(out.body);
    }
  } else {
    return res.status(400).json({ error: 'Ce type de demande se valide depuis son écran' });
  }
  const done = await close(r.id, 'VALIDEE', req.user.id, null);
  if (!done) return res.status(409).json({ error: 'Cette demande a déjà reçu une réponse' });
  res.json({ data: done });
}));

// POST /api/admin/demandes/:id/reject { note }
router.post('/:id/reject', wrap(async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Demande introuvable' });
  const note = String(req.body?.note || '').trim().slice(0, 500);
  if (note.length < 3) return res.status(400).json({ error: 'Indiquez le motif du refus' });
  const done = await close(req.params.id, 'REFUSEE', req.user.id, note);
  if (!done) return res.status(409).json({ error: 'Cette demande a déjà reçu une réponse' });
  res.json({ data: done });
}));

module.exports = router;
