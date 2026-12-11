// ─────────────────────────────────────────────────────────────────────────────
// Application des employés : lectures « Travail » (/api/portail/work)
// Monté derrière employeeAuth + accès travail (rôle employé de RealTech Print).
// Les écritures (vente, encaissement, livraison, facture, client) passent par les
// routes admin existantes avec le même jeton de session : une seule règle métier.
// Jamais de prix d'achat ni de marge dans ces réponses.
// ─────────────────────────────────────────────────────────────────────────────
const express = require('express');
const pool = require('../config/db');
const { paidSql } = require('../services/orderPayments');
const { queryInvoices } = require('../controllers/invoicesController');
const { emitActivity } = require('../services/activityService');

const router = express.Router();
const q = (text, values) => pool.query(text, values);

// La table des demandes (migration 20261211) peut ne pas encore exister
let requestsReady = false;
async function hasRequests() {
  if (requestsReady) return true;
  const { rows } = await q(`SELECT to_regclass('app.staff_requests') IS NOT NULL AS ok`);
  requestsReady = rows[0].ok;
  return requestsReady;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
router.param('id', (req, res, next, id) => (UUID_RE.test(id) ? next() : res.status(404).json({ error: 'Introuvable' })));

const limitOf = (v, d = 30, max = 100) => Math.min(Math.max(parseInt(v, 10) || d, 1), max);
const offsetOf = (v) => Math.max(parseInt(v, 10) || 0, 0);
// « CMD-1A2B3C4D », « #1a2b » ou un nom : la référence est le début de l'identifiant
const refPrefix = (s) => {
  const m = /^(?:cmd-|vd-|#)?([0-9a-f]{4,8})$/i.exec(String(s).trim());
  return m ? m[1].toLowerCase() : null;
};

const DELIVERY_SQL = `COALESCE(o.metadata->'delivery'->>'delivery_status', CASE WHEN o.status = 'completed' THEN 'full' ELSE 'none' END)`;
const TABS = {
  deliver: `o.status IN ('pending', 'in_progress') AND ${DELIVERY_SQL} <> 'full'`,
  collect: `o.status <> 'cancelled' AND o.total_amount - ${paidSql('o')} > 0.5`,
  delivered: `o.status <> 'cancelled' AND ${DELIVERY_SQL} = 'full'`,
  cancelled: `o.status = 'cancelled'`,
};

// Cartes de commandes (liste, fiche client)
async function orderCards({ where = [], params = [], limit = 30, offset = 0 }) {
  const reqs = await hasRequests();
  params = [...params, limit, offset];
  const { rows } = await q(
    `SELECT o.id, o.status, o.total_amount::float AS total, o.placed_at, o.client_id,
            ${paidSql('o')}::float AS paid, ${DELIVERY_SQL} AS delivery,
            COALESCE(c.full_name, NULLIF(o.metadata->'customer'->>'name', ''), 'Client de passage') AS client_name,
            COALESCE(c.phone, o.metadata->'customer'->>'phone') AS client_phone,
            (SELECT count(*) FROM app.order_items oi WHERE oi.order_id = o.id)::int AS n_items,
            (SELECT p.provider FROM app.payments p WHERE p.order_id = o.id AND p.status = 'paid' ORDER BY p.paid_at DESC LIMIT 1) AS last_method,
            o.metadata->'sale_context'->>'sale_type' AS sale_type,
            ${reqs ? `EXISTS (SELECT 1 FROM app.staff_requests r WHERE r.kind = 'order_cancel' AND r.entity_id = o.id AND r.status = 'EN_ATTENTE')` : 'false'} AS cancel_requested
       FROM app.orders o
       LEFT JOIN app.clients c ON c.id = o.client_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY o.placed_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return rows;
}

// Recherche : nom ou téléphone du client, article, référence de la commande
function orderSearch(text, params) {
  const s = String(text || '').trim();
  if (!s) return null;
  params.push(`%${s}%`);
  const like = `$${params.length}`;
  const parts = [
    `COALESCE(c.full_name, o.metadata->'customer'->>'name', '') ILIKE ${like}`,
    `EXISTS (SELECT 1 FROM app.order_items oi WHERE oi.order_id = o.id AND COALESCE(oi.product_name, oi.service_name, '') ILIKE ${like})`,
  ];
  const digits = s.replace(/\D/g, '');
  if (digits.length >= 4) {
    params.push(`%${digits}%`);
    parts.push(`regexp_replace(COALESCE(c.phone, o.metadata->'customer'->>'phone', ''), '\\D', '', 'g') LIKE $${params.length}`);
  }
  const ref = refPrefix(s);
  if (ref) {
    params.push(`${ref}%`);
    parts.push(`o.id::text LIKE $${params.length}`);
  }
  return `(${parts.join(' OR ')})`;
}

// GET /work/orders?tab=deliver|collect|delivered|cancelled&q=&limit=&offset=
router.get('/orders', async (req, res, next) => {
  try {
    const params = [];
    const where = [];
    const search = orderSearch(req.query.q, params);
    if (search) where.push(search);
    if (TABS[req.query.tab]) where.push(TABS[req.query.tab]);
    res.json({ data: await orderCards({ where, params, limit: limitOf(req.query.limit), offset: offsetOf(req.query.offset) }) });
  } catch (e) { next(e); }
});

// GET /work/counts : pastilles « À livrer 3 », « À encaisser 2 »
router.get('/counts', async (req, res, next) => {
  try {
    const { rows } = await q(
      `SELECT count(*) FILTER (WHERE ${TABS.deliver})::int AS deliver, count(*) FILTER (WHERE ${TABS.collect})::int AS collect FROM app.orders o`
    );
    res.json({ data: rows[0] });
  } catch (e) { next(e); }
});

// GET /work/orders/:id : détail, versements, livraison, facture, demande d'annulation
router.get('/orders/:id', async (req, res, next) => {
  try {
    const id = req.params.id;
    const [card] = await orderCards({ where: ['o.id = $1'], params: [id], limit: 1 });
    if (!card) return res.status(404).json({ error: 'Commande introuvable' });
    const reqs = await hasRequests();
    const [order, items, payments, invoice, request] = await Promise.all([
      q(`SELECT o.metadata, o.completed_at, o.cancelled_at, o.cancel_reason, u.full_name AS created_by_name, c.metadata->>'address' AS client_address
           FROM app.orders o LEFT JOIN app.users u ON u.id = o.created_by LEFT JOIN app.clients c ON c.id = o.client_id WHERE o.id = $1`, [id]),
      q(`SELECT oi.id, oi.product_id, oi.service_id, COALESCE(oi.product_name, oi.service_name, 'Article') AS name,
                oi.unit_price::float AS unit_price, oi.quantity::int AS quantity, oi.total::float AS total, p.image_url
           FROM app.order_items oi LEFT JOIN app.products p ON p.id = oi.product_id
          WHERE oi.order_id = $1 ORDER BY oi.id`, [id]),
      q(`SELECT p.id, p.provider AS method, p.amount::float AS amount, p.paid_at, u.full_name AS by_name
           FROM app.payments p LEFT JOIN app.users u ON u.id = p.created_by
          WHERE p.order_id = $1 AND p.status = 'paid' ORDER BY p.paid_at, p.created_at`, [id]),
      q(`SELECT id, invoice_number FROM app.invoices
          WHERE order_id = $1 AND invoice_type <> 'proforma' AND status <> 'cancelled' ORDER BY invoice_year, invoice_seq LIMIT 1`, [id]),
      reqs ? q(`SELECT r.id, r.status, r.reason_code, r.reason, r.decision_note, r.created_at, r.decided_at, u.full_name AS by_name
                  FROM app.staff_requests r LEFT JOIN app.users u ON u.id = r.requested_by
                 WHERE r.kind = 'order_cancel' AND r.entity_id = $1 ORDER BY r.created_at DESC LIMIT 1`, [id]) : { rows: [] },
    ]);
    const o = order.rows[0];
    const log = Array.isArray(o.metadata?.delivery?.log) ? o.metadata.delivery.log : [];
    const ids = [...new Set(log.map((l) => l.user_id).filter(Boolean))];
    const names = ids.length ? Object.fromEntries((await q('SELECT id, full_name FROM app.users WHERE id = ANY($1::uuid[])', [ids])).rows.map((u) => [u.id, u.full_name])) : {};
    const delivered = Object.fromEntries((o.metadata?.delivery?.delivered_items || []).map((d) => [d.product_id, Number(d.delivered_qty || 0)]));
    res.json({
      data: {
        ...card,
        created_by_name: o.created_by_name,
        client_address: o.client_address || o.metadata?.customer?.address || null,
        discount: Number(o.metadata?.sale_context?.discount || 0),
        notes: o.metadata?.sale_context?.notes || null,
        completed_at: o.completed_at, cancelled_at: o.cancelled_at, cancel_reason: o.cancel_reason,
        items: items.rows.map((it) => ({
          ...it,
          delivered_qty: it.product_id ? Math.min(it.quantity, delivered[it.product_id] ?? (card.delivery === 'full' ? it.quantity : 0)) : null,
        })),
        payments: payments.rows,
        deliveries: log.map((l) => ({ at: l.at, by: names[l.user_id] || l.by || null, handed_to: l.handed_to, proof_url: l.proof_url, items: l.items || [] })),
        invoice: invoice.rows[0] || null,
        cancel_request: request.rows[0] || null,
      },
    });
  } catch (e) { next(e); }
});

// POST /work/orders/:id/cancel-request { reason_code, reason } : le patron décide
const CANCEL_REASONS = { changed_mind: "Le client a changé d'avis", entry_error: 'Erreur de saisie', other: 'Autre raison' };
router.post('/orders/:id/cancel-request', async (req, res, next) => {
  try {
    if (!(await hasRequests())) return res.status(503).json({ error: 'Demandes pas encore disponibles : exécutez backend/sql/20261211_demandes_employes.sql' });
    const code = CANCEL_REASONS[req.body?.reason_code] ? req.body.reason_code : null;
    const reason = String(req.body?.reason || '').trim().slice(0, 500);
    if (!code) return res.status(400).json({ error: 'Choisissez pourquoi annuler' });
    if (reason.length < 3) return res.status(400).json({ error: 'Précisez la raison' });
    const [card] = await orderCards({ where: ['o.id = $1'], params: [req.params.id], limit: 1 });
    if (!card) return res.status(404).json({ error: 'Commande introuvable' });
    if (card.status === 'cancelled') return res.status(409).json({ error: 'Cette vente est déjà annulée' });
    const { rows } = await q(
      `INSERT INTO app.staff_requests (kind, entity_id, reason_code, reason, payload, requested_by)
       VALUES ('order_cancel', $1, $2, $3, $4::jsonb, $5)
       ON CONFLICT (kind, entity_id) WHERE status = 'EN_ATTENTE' DO NOTHING RETURNING *`,
      [card.id, code, reason, JSON.stringify({ total: card.total, paid: card.paid, client: card.client_name }), req.userId]
    );
    if (!rows[0]) return res.status(409).json({ error: "Une demande d'annulation est déjà en attente" });
    const who = await q('SELECT full_name FROM app.users WHERE id = $1', [req.userId]);
    emitActivity({
      type: 'staff.request', title: `Annulation demandée : CMD-${card.id.slice(0, 8).toUpperCase()} · ${card.client_name}`,
      body: `${CANCEL_REASONS[code]} : ${reason}`, amount: card.total, entityType: 'order', entityId: card.id, actor: who.rows[0]?.full_name,
    });
    res.status(201).json({ data: rows[0] });
  } catch (e) { next(e); }
});

// GET /work/clients?q=&limit= : récents d'abord, avec nombre de commandes et reste dû
router.get('/clients', async (req, res, next) => {
  try {
    const params = [];
    const where = ['c.is_active'];
    const s = String(req.query.q || '').trim();
    if (s) {
      params.push(`%${s}%`);
      const parts = [`c.full_name ILIKE $${params.length}`];
      const digits = s.replace(/\D/g, '');
      if (digits.length >= 3) {
        params.push(`%${digits}%`);
        parts.push(`regexp_replace(COALESCE(c.phone, ''), '\\D', '', 'g') LIKE $${params.length}`);
      }
      where.push(`(${parts.join(' OR ')})`);
    }
    params.push(limitOf(req.query.limit), offsetOf(req.query.offset));
    const { rows } = await q(
      `SELECT c.id, c.full_name, c.phone, c.metadata->>'address' AS address,
              count(o.id) FILTER (WHERE o.status <> 'cancelled')::int AS orders,
              COALESCE(sum(GREATEST(o.total_amount - ${paidSql('o')}, 0)) FILTER (WHERE o.status <> 'cancelled'), 0)::float AS due,
              max(o.placed_at) AS last_order_at
         FROM app.clients c LEFT JOIN app.orders o ON o.client_id = c.id
        WHERE ${where.join(' AND ')}
        GROUP BY c.id
        ORDER BY max(o.placed_at) DESC NULLS LAST, c.created_at DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );
    res.json({ data: rows });
  } catch (e) { next(e); }
});

// GET /work/clients/:id : fiche, total acheté, reste dû, dernières commandes
router.get('/clients/:id', async (req, res, next) => {
  try {
    const { rows } = await q(
      `SELECT c.id, c.full_name, c.phone, c.email, c.metadata->>'address' AS address,
              count(o.id) FILTER (WHERE o.status <> 'cancelled')::int AS orders,
              COALESCE(sum(o.total_amount) FILTER (WHERE o.status <> 'cancelled'), 0)::float AS spent,
              COALESCE(sum(GREATEST(o.total_amount - ${paidSql('o')}, 0)) FILTER (WHERE o.status <> 'cancelled'), 0)::float AS due
         FROM app.clients c LEFT JOIN app.orders o ON o.client_id = c.id
        WHERE c.id = $1 GROUP BY c.id`, [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Client introuvable' });
    const orders = await orderCards({ where: ['o.client_id = $1'], params: [req.params.id], limit: 30 });
    res.json({ data: { ...rows[0], recent: orders } });
  } catch (e) { next(e); }
});

// GET /work/catalog?q= : produits (stock restant) et services, prix de vente seulement
router.get('/catalog', async (req, res, next) => {
  try {
    const s = String(req.query.q || '').trim();
    const params = s ? [`%${s}%`] : [];
    const like = s ? 'AND (name ILIKE $1 OR sku ILIKE $1)' : '';
    const [products, services] = await Promise.all([
      q(`SELECT id, name, sku, price::float AS price, stock::int AS stock, image_url
           FROM app.products WHERE deleted_at IS NULL AND is_active ${like}
          ORDER BY (stock > 0) DESC, name LIMIT 40`, params),
      q(`SELECT id, name, price::float AS price FROM app.services
          WHERE is_active ${s ? 'AND name ILIKE $1' : ''} ORDER BY name LIMIT 20`, params),
    ]);
    res.json({ data: { products: products.rows, services: services.rows } });
  } catch (e) { next(e); }
});

// GET /work/invoices?q=&type= : factures et proformas (dernières d'abord)
router.get('/invoices', async (req, res, next) => {
  try {
    const rows = await queryInvoices({ q: String(req.query.q || '').trim() || undefined, type: req.query.type, limit: limitOf(req.query.limit, 40), offset: offsetOf(req.query.offset) });
    res.json({
      data: rows.map((i) => ({
        id: i.id, invoice_number: i.invoice_number, invoice_type: i.invoice_type, status: i.status, order_id: i.order_id,
        converted_order_id: i.converted_order_id, issued_at: i.issued_at, client: i.client,
        total_amount: Number(i.total_amount), paid: Number(i.acompte_amount || 0),
      })),
    });
  } catch (e) { next(e); }
});

module.exports = router;
module.exports.hasRequests = hasRequests;
