// ─────────────────────────────────────────────────────────────────────────────
// API Achats et traçabilité du stock : /api/admin/achats
// Fournisseurs, bons de commande, réceptions (lots), paiements, réapprovisionnement,
// inventaire d'ouverture et corrections de stock.
// Personnel (administrateurs et employés). La validation des gros bons, les
// annulations de paiements et les corrections de stock restent au patron.
// ─────────────────────────────────────────────────────────────────────────────
const express = require('express');
const pool = require('../config/db');
const adminOrEmployeeAuth = require('../middleware/adminOrEmployeeAuth');
const cloudinary = require('../config/cloudinary');
const P = require('../services/achats/purchaseService');
const S = require('../services/achats/stockTraceService');

const router = express.Router();
router.use(adminOrEmployeeAuth);

// Nom de l'auteur (journal d'activité)
router.use(async (req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT full_name, email FROM app.users WHERE id = $1', [req.user.id]);
    req.user.name = rows[0]?.full_name || rows[0]?.email || 'Personnel';
    next();
  } catch (e) { next(e); }
});

// Dates SQL renvoyées telles quelles (YYYY-MM-DD), sans décalage de fuseau
const pgTypes = require('pg').types;
const dateTypes = { getTypeParser: (oid, f) => (oid === 1082 ? (v) => v : pgTypes.getTypeParser(oid, f)) };
const q = (text, values) => pool.query({ text, values, types: dateTypes });

const wrap = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (e instanceof P.HttpError) return res.status(e.status).json({ error: e.message });
    if (e.code === '42P01' || e.code === '42703') {
      return res.status(503).json({ error: 'Module Achats non installé : exécutez backend/sql/20261210_achats_fournisseurs.sql' });
    }
    if (e.code === '23505') return res.status(409).json({ error: 'Cet élément existe déjà' });
    if (e.code === '22P02') return res.status(400).json({ error: 'Identifiant invalide' });
    if (e.code === '23503') return res.status(409).json({ error: 'Élément encore utilisé ailleurs' });
    next(e);
  }
};
const adminOnly = (req, res, next) => (P.isAdmin(req.user) ? next() : res.status(403).json({ error: 'Réservé au patron' }));
const str = P.str;
const num = (v) => (v == null || v === '' ? null : Number(v));

const PO_LIST_SQL = `
  SELECT po.id, po.number, po.company, po.source, po.order_date, po.expected_date, po.currency, po.subtotal, po.total_xof,
         po.status, po.due_date, po.created_at, po.rejected_reason, s.id AS supplier_id, s.name AS supplier_name, s.kind AS supplier_kind,
         ${P.PAID_SQL('po')} AS amount_paid, ${P.RECEIVED_VALUE_SQL('po')} AS received_value,
         (SELECT COALESCE(sum(qty_received), 0) FROM app.purchase_order_lines WHERE purchase_order_id = po.id)::int AS qty_received,
         (SELECT COALESCE(sum(quantity), 0) FROM app.purchase_order_lines WHERE purchase_order_id = po.id)::int AS qty_total,
         (SELECT count(*) FROM app.purchase_order_lines WHERE purchase_order_id = po.id)::int AS line_count,
         (po.status IN ('ENVOYE','PARTIEL') AND po.expected_date < CURRENT_DATE) AS is_late,
         (po.status IN ('PARTIEL','RECU') AND po.due_date < CURRENT_DATE) AS is_payment_late,
         u.full_name AS created_by_name
    FROM app.purchase_orders po
    JOIN app.suppliers s ON s.id = po.supplier_id
    LEFT JOIN app.users u ON u.id = po.created_by`;

// ── Tableau de bord des achats ──────────────────────────────────────────────
router.get('/summary', wrap(async (req, res) => {
  const [sup, po, due, low] = await Promise.all([
    q(`SELECT count(*) FILTER (WHERE status = 'ACTIF')::int AS active, count(*) FILTER (WHERE status = 'ARCHIVE')::int AS archived,
              count(*) FILTER (WHERE status = 'ACTIF' AND kind = 'LOCAL')::int AS local,
              count(*) FILTER (WHERE status = 'ACTIF' AND kind = 'IMPORTATEUR')::int AS importateur,
              count(*) FILTER (WHERE status = 'ACTIF' AND kind = 'ETRANGER')::int AS etranger,
              count(*) FILTER (WHERE status = 'ACTIF' AND kind = 'CONFRERE')::int AS confrere
         FROM app.suppliers`),
    q(`SELECT count(*) FILTER (WHERE status = 'A_VALIDER')::int AS to_validate,
              count(*) FILTER (WHERE status = 'ENVOYE')::int AS sent,
              count(*) FILTER (WHERE status = 'PARTIEL')::int AS partial,
              count(*) FILTER (WHERE status IN ('ENVOYE','PARTIEL') AND expected_date < CURRENT_DATE)::int AS late,
              count(*) FILTER (WHERE status IN ('ENVOYE','PARTIEL') AND expected_date = CURRENT_DATE)::int AS expected_today
         FROM app.purchase_orders`),
    q(`SELECT COALESCE(sum(GREATEST(0, ${P.RECEIVED_VALUE_SQL('po')} - ${P.PAID_SQL('po')})), 0) AS total,
              count(DISTINCT po.supplier_id) FILTER (WHERE ${P.RECEIVED_VALUE_SQL('po')} - ${P.PAID_SQL('po')} > 0.5)::int AS suppliers
         FROM app.purchase_orders po WHERE po.status IN ('PARTIEL','RECU')`),
    q(`SELECT count(*) FILTER (WHERE stock <= 0)::int AS out_of_stock,
              count(*) FILTER (WHERE stock > 0 AND stock <= COALESCE(threshold, 5))::int AS low
         FROM app.products WHERE deleted_at IS NULL AND is_active`),
  ]);
  const late = await q(
    `SELECT po.id, po.number, s.name AS supplier_name, CURRENT_DATE - po.expected_date AS days
       FROM app.purchase_orders po JOIN app.suppliers s ON s.id = po.supplier_id
      WHERE po.status IN ('ENVOYE','PARTIEL') AND po.expected_date < CURRENT_DATE ORDER BY po.expected_date LIMIT 5`);
  res.json({
    data: {
      suppliers: sup.rows[0], orders: po.rows[0], due: { total: Number(due.rows[0].total), suppliers: due.rows[0].suppliers },
      stock: low.rows[0], late_orders: late.rows, approval_threshold: P.APPROVAL_THRESHOLD,
    },
  });
}));

// ── Fournisseurs ────────────────────────────────────────────────────────────
const SUPPLIER_KINDS = ['LOCAL', 'IMPORTATEUR', 'ETRANGER', 'CONFRERE'];
const TERMS = ['COMPTANT', 'ACOMPTE', 'CREDIT'];

function supplierParams(b) {
  if (!str(b.name)) throw new P.HttpError(400, 'Nom du fournisseur obligatoire');
  const phone = str(b.phone, 40);
  if (!phone || phone.replace(/\D/g, '').length < 8) throw new P.HttpError(400, 'Téléphone (WhatsApp) obligatoire');
  const terms = TERMS.includes(b.payment_terms) ? b.payment_terms : 'COMPTANT';
  const pct = num(b.deposit_pct);
  if (terms === 'ACOMPTE' && (pct == null || pct <= 0 || pct > 100)) throw new P.HttpError(400, "Pourcentage d'acompte invalide");
  const days = num(b.credit_days);
  if (terms === 'CREDIT' && (days == null || days <= 0)) throw new P.HttpError(400, 'Nombre de jours de crédit invalide');
  return [
    str(b.name, 150), SUPPLIER_KINDS.includes(b.kind) ? b.kind : 'LOCAL',
    ['realtech', 'albouraq', 'both'].includes(b.company) ? b.company : 'realtech',
    str(b.contact_name, 120), phone, str(b.phone2, 40), str(b.email, 150), str(b.address, 300), str(b.city, 80),
    str(b.country, 80) || 'Sénégal', P.CURRENCIES.includes(b.currency) ? b.currency : 'XOF', terms,
    terms === 'ACOMPTE' ? pct : null, terms === 'CREDIT' ? Math.round(days) : null,
    num(b.lead_days) != null ? Math.max(0, Math.round(num(b.lead_days))) : null, str(b.notes, 2000),
  ];
}
const SUPPLIER_COLS = 'name, kind, company, contact_name, phone, phone2, email, address, city, country, currency, payment_terms, deposit_pct, credit_days, lead_days, notes';

router.get('/suppliers', wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT s.*,
            (SELECT count(*) FROM app.supplier_products sp WHERE sp.supplier_id = s.id)::int AS product_count,
            (SELECT count(*) FROM app.purchase_orders po WHERE po.supplier_id = s.id AND po.status IN ('A_VALIDER','ENVOYE','PARTIEL'))::int AS open_orders,
            COALESCE((SELECT sum(GREATEST(0, ${P.RECEIVED_VALUE_SQL('po')} - ${P.PAID_SQL('po')}))
                        FROM app.purchase_orders po WHERE po.supplier_id = s.id AND po.status IN ('PARTIEL','RECU')), 0) AS balance_due,
            (SELECT max(po.order_date) FROM app.purchase_orders po WHERE po.supplier_id = s.id AND po.status <> 'ANNULE') AS last_purchase
       FROM app.suppliers s
      ORDER BY s.status, s.name`);
  res.json({ data: rows });
}));

router.get('/suppliers/:id', wrap(async (req, res) => {
  const { rows } = await q('SELECT * FROM app.suppliers WHERE id = $1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Fournisseur introuvable' });
  const [products, orders, payments, stats] = await Promise.all([
    q(`SELECT sp.*, p.name AS product_name, p.sku, p.stock, p.threshold, p.price AS sale_price
         FROM app.supplier_products sp JOIN app.products p ON p.id = sp.product_id
        WHERE sp.supplier_id = $1 ORDER BY p.name`, [req.params.id]),
    q(`${PO_LIST_SQL} WHERE po.supplier_id = $1 ORDER BY po.order_date DESC, po.created_at DESC`, [req.params.id]),
    q(`SELECT sp.*, po.number AS purchase_order_number, u.full_name AS created_by_name
         FROM app.supplier_payments sp LEFT JOIN app.purchase_orders po ON po.id = sp.purchase_order_id
         LEFT JOIN app.users u ON u.id = sp.created_by
        WHERE sp.supplier_id = $1 ORDER BY sp.paid_on DESC, sp.created_at DESC`, [req.params.id]),
    q(`SELECT COALESCE(sum(total_xof) FILTER (WHERE order_date >= CURRENT_DATE - interval '12 months'), 0) AS bought_12m,
              count(*)::int AS order_count,
              round(avg(received_at::date - order_date) FILTER (WHERE received_at IS NOT NULL))::int AS real_lead_days,
              COALESCE(sum(GREATEST(0, ${P.RECEIVED_VALUE_SQL('po')} - ${P.PAID_SQL('po')})) FILTER (WHERE status IN ('PARTIEL','RECU')), 0) AS balance_due
         FROM app.purchase_orders po WHERE po.supplier_id = $1 AND po.status <> 'ANNULE'`, [req.params.id]),
  ]);
  res.json({ data: { ...rows[0], products: products.rows, orders: orders.rows, payments: payments.rows, stats: stats.rows[0] } });
}));

router.post('/suppliers', wrap(async (req, res) => {
  const p = supplierParams(req.body || {});
  const { rows } = await q(
    `INSERT INTO app.suppliers (${SUPPLIER_COLS}, created_by) VALUES (${p.map((_, i) => `$${i + 1}`).join(', ')}, $${p.length + 1}) RETURNING *`,
    [...p, req.user.id]);
  res.status(201).json({ data: rows[0] });
}));

router.put('/suppliers/:id', wrap(async (req, res) => {
  const p = supplierParams(req.body || {});
  const cols = SUPPLIER_COLS.split(', ');
  const { rows } = await q(
    `UPDATE app.suppliers SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1 RETURNING *`,
    [req.params.id, ...p]);
  if (!rows[0]) return res.status(404).json({ error: 'Fournisseur introuvable' });
  res.json({ data: rows[0] });
}));

router.post('/suppliers/:id/archive', wrap(async (req, res) => {
  const busy = await q(
    `SELECT count(*) FILTER (WHERE status IN ('A_VALIDER','ENVOYE','PARTIEL'))::int AS open,
            COALESCE(sum(GREATEST(0, ${P.RECEIVED_VALUE_SQL('po')} - ${P.PAID_SQL('po')})) FILTER (WHERE status IN ('PARTIEL','RECU')), 0) AS due
       FROM app.purchase_orders po WHERE po.supplier_id = $1`, [req.params.id]);
  if (busy.rows[0].open > 0) return res.status(409).json({ error: 'Ce fournisseur a des bons de commande en cours' });
  if (Number(busy.rows[0].due) > 0.5) return res.status(409).json({ error: 'Ce fournisseur a encore un solde dû' });
  await q(`UPDATE app.suppliers SET status = 'ARCHIVE', updated_at = now() WHERE id = $1`, [req.params.id]);
  res.json({ ok: true });
}));

router.post('/suppliers/:id/unarchive', wrap(async (req, res) => {
  await q(`UPDATE app.suppliers SET status = 'ACTIF', updated_at = now() WHERE id = $1`, [req.params.id]);
  res.json({ ok: true });
}));

// Derniers prix chez un fournisseur (préremplissage d'un bon)
router.get('/suppliers/:id/prices', wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT product_id, supplier_ref, last_price, last_currency, last_cost, last_date FROM app.supplier_products WHERE supplier_id = $1`,
    [req.params.id]);
  res.json({ data: rows });
}));

// Lien produit ↔ fournisseur (référence, prix connu, fournisseur principal)
router.post('/supplier-products', wrap(async (req, res) => {
  const b = req.body || {};
  if (!b.supplier_id || !b.product_id) return res.status(400).json({ error: 'Fournisseur et produit obligatoires' });
  const { rows } = await q(
    `INSERT INTO app.supplier_products (supplier_id, product_id, supplier_ref, last_price, last_currency, is_primary)
     VALUES ($1, $2, $3, $4, $5, NOT EXISTS (SELECT 1 FROM app.supplier_products WHERE product_id = $2 AND is_primary))
     ON CONFLICT (supplier_id, product_id) DO UPDATE SET supplier_ref = COALESCE(EXCLUDED.supplier_ref, app.supplier_products.supplier_ref),
       last_price = COALESCE(EXCLUDED.last_price, app.supplier_products.last_price), updated_at = now()
     RETURNING *`,
    [b.supplier_id, b.product_id, str(b.supplier_ref, 80), num(b.last_price), P.CURRENCIES.includes(b.last_currency) ? b.last_currency : null]);
  res.status(201).json({ data: rows[0] });
}));

router.post('/supplier-products/:id/primary', wrap(async (req, res) => {
  await P.withTx(async (tx) => {
    const { rows } = await tx.query('SELECT product_id FROM app.supplier_products WHERE id = $1', [req.params.id]);
    if (!rows[0]) throw new P.HttpError(404, 'Lien introuvable');
    await tx.query('UPDATE app.supplier_products SET is_primary = false WHERE product_id = $1 AND is_primary', [rows[0].product_id]);
    await tx.query('UPDATE app.supplier_products SET is_primary = true, updated_at = now() WHERE id = $1', [req.params.id]);
  });
  res.json({ ok: true });
}));

router.delete('/supplier-products/:id', wrap(async (req, res) => {
  await q('DELETE FROM app.supplier_products WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
}));

// ── Bons de commande ────────────────────────────────────────────────────────
router.get('/orders', wrap(async (req, res) => {
  const where = [];
  const params = [];
  if (req.query.status) {
    params.push(String(req.query.status).split(','));
    where.push(`po.status = ANY($${params.length})`);
  }
  if (req.query.supplier_id) { params.push(req.query.supplier_id); where.push(`po.supplier_id = $${params.length}`); }
  if (req.query.late === '1') where.push(`po.status IN ('ENVOYE','PARTIEL') AND po.expected_date < CURRENT_DATE`);
  const { rows } = await q(
    `${PO_LIST_SQL} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY po.created_at DESC LIMIT 500`, params);
  res.json({ data: rows });
}));

router.get('/orders/:id', wrap(async (req, res) => {
  res.json({ data: await P.getPo(req.params.id) });
}));

router.post('/orders', wrap(async (req, res) => {
  const id = await P.createPo(req.body, req.user);
  if (req.body?.submit) await P.submitPo(id, req.user);
  res.status(201).json({ data: await P.getPo(id) });
}));

router.put('/orders/:id', wrap(async (req, res) => {
  await P.updatePo(req.params.id, req.body, req.user);
  if (req.body?.submit) await P.submitPo(req.params.id, req.user);
  res.json({ data: await P.getPo(req.params.id) });
}));

router.post('/orders/:id/submit', wrap(async (req, res) => {
  const status = await P.submitPo(req.params.id, req.user);
  res.json({ status, data: await P.getPo(req.params.id) });
}));
router.post('/orders/:id/validate', wrap(async (req, res) => {
  await P.validatePo(req.params.id, req.user);
  res.json({ data: await P.getPo(req.params.id) });
}));
router.post('/orders/:id/reject', wrap(async (req, res) => {
  await P.rejectPo(req.params.id, req.body?.reason, req.user);
  res.json({ data: await P.getPo(req.params.id) });
}));
router.post('/orders/:id/cancel', wrap(async (req, res) => {
  await P.cancelPo(req.params.id, req.body?.reason, req.user);
  res.json({ data: await P.getPo(req.params.id) });
}));

// PDF du bon de commande (à envoyer au fournisseur)
router.get('/orders/:id/pdf', wrap(async (req, res) => {
  const po = await P.getPo(req.params.id);
  const albouraq = po.company === 'albouraq' ? await require('../services/immo/immoService').getCompany().catch(() => null) : null;
  const { buffer, filename } = await require('../services/achats/poPdf').poPdf(po, albouraq);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${filename}"`);
  res.send(buffer);
}));

// Facture du fournisseur et échéance de paiement
router.put('/orders/:id/invoice', wrap(async (req, res) => {
  const b = req.body || {};
  const { rowCount } = await q(
    `UPDATE app.purchase_orders SET supplier_invoice_ref = $2, supplier_invoice_url = $3, due_date = COALESCE($4::date, due_date), updated_at = now()
      WHERE id = $1 AND status <> 'ANNULE'`,
    [req.params.id, str(b.supplier_invoice_ref, 80), str(b.supplier_invoice_url, 500), b.due_date || null]);
  if (!rowCount) return res.status(404).json({ error: 'Bon de commande introuvable' });
  res.json({ data: await P.getPo(req.params.id) });
}));

router.post('/orders/:id/receptions', wrap(async (req, res) => {
  const r = await P.receive(req.params.id, req.body, req.user);
  res.status(201).json({ ...r, data: await P.getPo(req.params.id) });
}));

// Réception sans bon préalable (fournisseur obligatoire) : crée un bon déjà reçu
router.post('/receptions/direct', wrap(async (req, res) => {
  const r = await P.receiveDirect(req.body, req.user);
  res.status(201).json({ ...r, data: await P.getPo(r.purchase_order_id) });
}));

router.post('/orders/:id/payments', wrap(async (req, res) => {
  const pay = await P.addPayment(req.params.id, req.body, req.user);
  res.status(201).json({ payment: pay, data: await P.getPo(req.params.id) });
}));

router.post('/payments/:id/cancel', wrap(async (req, res) => {
  const p = await P.cancelPayment(req.params.id, req.body?.reason, req.user);
  res.json({ payment: p });
}));

// ── Réapprovisionnement : produits sous le seuil, par fournisseur principal ─
router.get('/reorder', wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT p.id AS product_id, p.name, p.sku, p.stock, COALESCE(p.threshold, 5) AS threshold, p.purchase_price,
            sp.supplier_id, s.name AS supplier_name, s.kind AS supplier_kind, s.currency AS supplier_currency,
            sp.last_price, sp.last_currency, sp.last_cost, sp.supplier_ref,
            COALESCE((SELECT sum(l.quantity - l.qty_received) FROM app.purchase_order_lines l
                        JOIN app.purchase_orders po ON po.id = l.purchase_order_id
                       WHERE l.product_id = p.id AND po.status IN ('A_VALIDER','ENVOYE','PARTIEL')), 0)::int AS on_order,
            GREATEST(COALESCE(p.threshold, 5) * 2 - p.stock, 1) AS suggested
       FROM app.products p
       LEFT JOIN app.supplier_products sp ON sp.product_id = p.id AND sp.is_primary
       LEFT JOIN app.suppliers s ON s.id = sp.supplier_id
      WHERE p.deleted_at IS NULL AND p.is_active AND p.stock <= COALESCE(p.threshold, 5)
      ORDER BY s.name NULLS LAST, p.stock, p.name`);
  res.json({ data: rows });
}));

// ── Traçabilité d'un produit ────────────────────────────────────────────────
router.get('/products/:id/trace', wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT p.id, p.name, p.sku, p.price, p.purchase_price, p.stock, p.threshold, c.name AS category_name
       FROM app.products p LEFT JOIN app.categories c ON c.id = p.category_id WHERE p.id = $1`, [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Produit introuvable' });
  const [suppliers, lotRows, history, movements] = await Promise.all([
    q(`SELECT sp.*, s.name AS supplier_name, s.kind, s.payment_terms, s.credit_days, s.deposit_pct, s.lead_days,
              (SELECT round(avg(po.received_at::date - po.order_date))::int FROM app.purchase_orders po
                JOIN app.purchase_order_lines l ON l.purchase_order_id = po.id
               WHERE po.supplier_id = sp.supplier_id AND l.product_id = sp.product_id AND po.received_at IS NOT NULL) AS real_lead_days
         FROM app.supplier_products sp JOIN app.suppliers s ON s.id = sp.supplier_id
        WHERE sp.product_id = $1 ORDER BY sp.is_primary DESC, s.name`, [req.params.id]),
    q(`SELECT l.*, s.name AS supplier_name, po.number AS purchase_order_number
         FROM app.stock_lots l LEFT JOIN app.suppliers s ON s.id = l.supplier_id
         LEFT JOIN app.purchase_orders po ON po.id = l.purchase_order_id
        WHERE l.product_id = $1 AND l.qty_initial > 0 ORDER BY l.received_on DESC, l.created_at DESC`, [req.params.id]),
    q(`SELECT r.received_on, s.name AS supplier_name, po.id AS purchase_order_id, po.number AS purchase_order_number,
              po.currency, pl.unit_price, rl.unit_cost, rl.qty_received
         FROM app.purchase_reception_lines rl
         JOIN app.purchase_receptions r ON r.id = rl.reception_id
         JOIN app.purchase_order_lines pl ON pl.id = rl.po_line_id
         JOIN app.purchase_orders po ON po.id = r.purchase_order_id
         JOIN app.suppliers s ON s.id = po.supplier_id
        WHERE pl.product_id = $1 AND rl.qty_received > 0 ORDER BY r.received_on DESC, r.created_at DESC LIMIT 50`, [req.params.id]),
    q(`SELECT sm.id, sm.created_at, sm.movement_type, sm.movement_subtype, sm.quantity, sm.unit_cost, sm.reference, sm.status, sm.reason,
              sm.order_id, sm.purchase_order_id, s.name AS supplier_name, po.number AS purchase_order_number, u.full_name AS created_by_name,
              (SELECT json_agg(json_build_object('lot_id', m.lot_id, 'quantity', m.quantity)) FROM app.stock_lot_moves m WHERE m.movement_id = sm.id) AS lots
         FROM app.stock_mouvement sm
         LEFT JOIN app.suppliers s ON s.id = sm.supplier_id
         LEFT JOIN app.purchase_orders po ON po.id = sm.purchase_order_id
         LEFT JOIN app.users u ON u.id = sm.created_by
        WHERE sm.product_id = $1 ORDER BY sm.created_at DESC LIMIT 100`, [req.params.id]),
  ]);
  const lotQty = lotRows.rows.reduce((s, l) => s + Number(l.qty_remaining), 0);
  res.json({
    data: {
      ...rows[0], suppliers: suppliers.rows, lots: lotRows.rows, price_history: history.rows, movements: movements.rows,
      lot_qty: lotQty, untracked_qty: Number(rows[0].stock) - lotQty,
    },
  });
}));

// Contrôle de cohérence : produits dont les lots ne couvrent pas exactement le stock
router.get('/stock/coherence', wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT p.id, p.name, p.stock, COALESCE(sum(l.qty_remaining), 0)::int AS lot_qty,
            EXISTS (SELECT 1 FROM app.stock_lots x WHERE x.product_id = p.id) AS has_lots
       FROM app.products p LEFT JOIN app.stock_lots l ON l.product_id = p.id
      WHERE p.deleted_at IS NULL GROUP BY p.id
     HAVING p.stock <> COALESCE(sum(l.qty_remaining), 0) ORDER BY p.name`);
  res.json({ data: rows });
}));

// ── Stock tracé ─────────────────────────────────────────────────────────────
router.get('/stock/opening', wrap(async (req, res) => {
  res.json({ data: await S.openingList({ query: (t, v) => q(t, v) }) });
}));
router.post('/stock/opening', adminOnly, wrap(async (req, res) => {
  res.status(201).json(await S.opening(req.body?.items, req.user));
}));
// « Stock de départ » est posé à la création d'un produit, jamais choisi à la main
router.get('/stock/reasons', (req, res) => {
  const { stock_depart: _skip, ...reasons } = S.INVENTORY_REASONS;
  res.json({ data: reasons });
});
router.post('/stock/adjust', adminOnly, wrap(async (req, res) => {
  res.status(201).json({ data: await S.adjust(req.body, req.user) });
}));
router.post('/stock/return', wrap(async (req, res) => {
  res.status(201).json({ data: await S.customerReturn(req.body, req.user) });
}));
router.post('/stock/movements/:id/cancel', adminOnly, wrap(async (req, res) => {
  res.json({ data: await S.cancelMovement(req.params.id, req.body?.reason, req.user) });
}));

// Commandes clients livrées d'un produit (pour lier un retour client)
router.get('/stock/returnable', wrap(async (req, res) => {
  if (!req.query.product_id) return res.status(400).json({ error: 'product_id requis' });
  const { rows } = await q(
    `SELECT o.id AS order_id, o.created_at, COALESCE(cl.full_name, o.metadata->'customer'->>'name') AS customer,
            sum(sm.quantity) FILTER (WHERE sm.movement_type = 'out')::int AS delivered,
            COALESCE(sum(sm.quantity) FILTER (WHERE sm.movement_type = 'in'), 0)::int AS returned
       FROM app.stock_mouvement sm JOIN app.orders o ON o.id = sm.order_id
       LEFT JOIN app.clients cl ON cl.id = o.client_id
      WHERE sm.product_id = $1 AND sm.status = 'active'
      GROUP BY o.id, cl.full_name
     HAVING sum(sm.quantity) FILTER (WHERE sm.movement_type = 'out') > COALESCE(sum(sm.quantity) FILTER (WHERE sm.movement_type = 'in'), 0)
      ORDER BY o.created_at DESC LIMIT 50`, [req.query.product_id]);
  res.json({ data: rows });
}));

// Personnel (champ « Réceptionné par »)
router.get('/staff', wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT DISTINCT u.id, COALESCE(u.full_name, u.email) AS name FROM app.users u
       JOIN app.user_roles ur ON ur.user_id = u.id JOIN app.roles r ON r.id = ur.role_id
      WHERE u.is_active AND lower(r.name) IN ('admin','employe','employé','employee','staff')
      ORDER BY 2`);
  res.json({ data: rows });
}));

// Photo (bon de livraison, reçu, facture fournisseur)
router.post('/upload', wrap(async (req, res) => {
  const image = req.body?.image;
  if (!image || !/^data:image\/(png|jpe?g|webp);base64,/.test(image)) return res.status(400).json({ error: 'Image PNG, JPG ou WebP requise' });
  if (image.length > 7.5 * 1024 * 1024) return res.status(413).json({ error: 'Image trop volumineuse (5 Mo au plus)' });
  if (!process.env.CLOUDINARY_CLOUD_NAME) return res.status(503).json({ error: "Stockage d'images non configuré" });
  const result = await cloudinary.uploader.upload(image, { folder: 'realtech/achats', resource_type: 'image' });
  res.status(201).json({ url: result.secure_url });
}));

module.exports = router;
