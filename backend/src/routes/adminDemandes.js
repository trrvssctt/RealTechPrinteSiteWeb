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
const productModel = require('../models/productModel');
const S = require('../services/achats/stockTraceService');
const cache = require('../lib/cache');

const router = express.Router();
router.use(adminAuth, requireRole('admin'));

const q = (text, values) => pool.query(text, values);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const wrap = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (e.status && e.message) return res.status(e.status).json({ error: e.message });
    if (e.code === '42P01') return res.status(503).json({ error: 'Demandes non installées : exécutez backend/sql/20261211_demandes_employes.sql' });
    next(e);
  }
};
const REASONS = {
  changed_mind: "Le client a changé d'avis", entry_error: 'Erreur de saisie', other: 'Autre raison',
  not_sold: 'Plus vendu', duplicate: 'Doublon', creation_error: 'Erreur de création',
};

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
  // Suppression de produit : photo, stock, ventes des 3 derniers mois
  const prodIds = rows.filter((r) => r.kind === 'product_delete').map((r) => r.entity_id);
  const products = prodIds.length ? Object.fromEntries((await q(
    `SELECT p.id, p.name, p.sku, p.image_url, p.price::float AS price, p.stock::int AS stock, p.deleted_at IS NOT NULL AS deleted,
            COALESCE((SELECT sum(oi.quantity) FROM app.order_items oi JOIN app.orders o ON o.id = oi.order_id
                       WHERE oi.product_id = p.id AND o.status <> 'cancelled' AND o.placed_at > now() - interval '3 months'), 0)::int AS sold_3m
       FROM app.products p WHERE p.id = ANY($1::uuid[])`, [prodIds])).rows.map((p) => [p.id, p])) : {};
  // Correction d'inventaire : lignes en attente (attendu, compté, écart, valeur, motif)
  const invIds = rows.filter((r) => r.kind === 'inventory').map((r) => r.entity_id);
  const lines = invIds.length ? (await q(
    `SELECT l.id, l.inventory_id, l.product_id, p.name, l.expected, l.counted, (l.counted - l.expected) AS diff,
            (abs(l.counted - l.expected) * COALESCE(l.unit_price, p.price))::float AS value, l.reason, l.status
       FROM app.inventory_lines l JOIN app.products p ON p.id = l.product_id
      WHERE l.inventory_id = ANY($1::uuid[]) AND l.counted <> l.expected
        AND (l.status = 'EN_ATTENTE' OR ($2 <> 'EN_ATTENTE' AND l.status IN ('APPLIQUE', 'REFUSE')))
      ORDER BY p.name`, [invIds, status])).rows : [];
  res.json({
    data: rows.map((r) => ({
      ...r,
      reason_label: REASONS[r.reason_code] || null,
      product: r.kind === 'product_delete' ? products[r.entity_id] || null : undefined,
      lines: r.kind === 'inventory' ? lines.filter((l) => l.inventory_id === r.entity_id).map((l) => ({ ...l, reason_label: S.INVENTORY_REASONS[l.reason] || l.reason })) : undefined,
    })),
  });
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
  } else if (r.kind === 'product_delete') {
    // Retiré du catalogue et du site (suppression douce : l'historique reste)
    const p = await productModel.deleteProduct(r.entity_id);
    if (p) cache.clear();
  } else if (r.kind === 'inventory') {
    return res.json({ data: await approveInventory(r, req.user.id, req.body?.line_ids) });
  } else {
    return res.status(400).json({ error: 'Type de demande inconnu' });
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
  if (done.kind === 'inventory') {
    await q(`UPDATE app.inventory_lines SET status = 'REFUSE' WHERE inventory_id = $1 AND status = 'EN_ATTENTE'`, [done.entity_id]);
  }
  res.json({ data: done });
}));

// Inventaire : les lignes choisies (toutes par défaut) sont corrigées, les autres refusées.
// L'écart appliqué est celui constaté au comptage (compté − attendu à ce moment-là).
async function approveInventory(r, userId, lineIds) {
  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    const lock = await tx.query(`SELECT status FROM app.staff_requests WHERE id = $1 FOR UPDATE`, [r.id]);
    if (lock.rows[0]?.status !== 'EN_ATTENTE') {
      const e = new Error('Cette demande a déjà reçu une réponse'); e.status = 409; throw e;
    }
    const { rows: lines } = await tx.query(
      `SELECT l.id, l.product_id, l.expected, l.counted, l.reason, i.started_by FROM app.inventory_lines l
         JOIN app.inventories i ON i.id = l.inventory_id
        WHERE l.inventory_id = $1 AND l.status = 'EN_ATTENTE'`, [r.entity_id]);
    const chosen = Array.isArray(lineIds) ? new Set(lineIds.map(String)) : null;
    let accepted = 0;
    for (const l of lines) {
      if (!chosen || chosen.has(l.id)) {
        const mv = await S.applyCount(tx, {
          productId: l.product_id, delta: l.counted - l.expected, reason: l.reason, userId: l.started_by,
          reference: 'Inventaire validé par le patron', metadata: { inventory_id: r.entity_id, expected: l.expected, counted: l.counted, approved_by: userId },
        });
        await tx.query(`UPDATE app.inventory_lines SET status = 'APPLIQUE', movement_id = $2 WHERE id = $1`, [l.id, mv?.id || null]);
        accepted++;
      } else {
        await tx.query(`UPDATE app.inventory_lines SET status = 'REFUSE' WHERE id = $1`, [l.id]);
      }
    }
    const { rows } = await tx.query(
      `UPDATE app.staff_requests SET status = $2, decided_by = $3, decided_at = now(), decision_note = $4 WHERE id = $1 RETURNING *`,
      [r.id, accepted ? 'VALIDEE' : 'REFUSEE', userId, accepted === lines.length ? null : `${accepted} écart(s) sur ${lines.length} accepté(s)`]);
    await tx.query('COMMIT');
    cache.clear();
    return rows[0];
  } catch (e) {
    await tx.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    tx.release();
  }
}

module.exports = router;
