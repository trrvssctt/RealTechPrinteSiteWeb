// ─────────────────────────────────────────────────────────────────────────────
// Application des employés : stock (/api/portail/work, phase 3)
// Monté derrière employeeAuth + accès travail, comme portailWork.
//   • Produits : consulter, créer (jamais modifier), demander la suppression.
//   • Inventaires : compter, puis les petits écarts sont corrigés tout de suite et
//     les écarts importants attendent le patron (app.staff_requests 'inventory').
// Jamais de prix d'achat dans ces réponses.
// ─────────────────────────────────────────────────────────────────────────────
const express = require('express');
const pool = require('../config/db');
const cache = require('../lib/cache');
const n8n = require('../services/n8nWebhookService');
const productModel = require('../models/productModel');
const S = require('../services/achats/stockTraceService');
const { emitActivity } = require('../services/activityService');
const { hasRequests } = require('./portailWork');

const router = express.Router();
const q = (text, values) => pool.query(text, values);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = (res, status, error) => res.status(status).json({ error });
const wrap = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (e.status && e.message) return bad(res, e.status, e.message);
    if (e.code === '42P01') return bad(res, 503, 'Inventaires pas encore disponibles : exécutez backend/sql/20261212_inventaires.sql');
    if (e.code === '23505' && /sku/.test(e.constraint || '')) return bad(res, 409, 'Cette référence (SKU) existe déjà');
    if (e.code === '22P02') return bad(res, 400, 'Valeur invalide');
    next(e);
  }
};
const userName = async (id) => (await q('SELECT full_name FROM app.users WHERE id = $1', [id])).rows[0]?.full_name || null;

// Écart important : plus de 5 unités, ou plus de 100 000 F au prix de vente
const BIG_UNITS = 5;
const BIG_VALUE = 100000;
const isBig = (diff, price) => Math.abs(diff) > BIG_UNITS || Math.abs(diff) * Number(price || 0) > BIG_VALUE;
const COUNT_REASONS = ['casse', 'perte', 'vol', 'erreur_comptage', 'oubli_vente', 'trouve', 'autre'];
const dayFr = (d) => new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', timeZone: 'Africa/Dakar' });

// ── Produits ────────────────────────────────────────────────────────────────
const LOW_SQL = 'p.stock <= COALESCE(p.threshold, 5)';

async function productCards({ where = [], params = [], limit = 60, offset = 0 }) {
  const reqs = await hasRequests();
  params = [...params, limit, offset];
  const { rows } = await q(
    `SELECT p.id, p.name, p.sku, p.price::float AS price, p.stock::int AS stock, COALESCE(p.threshold, 5)::int AS threshold,
            p.image_url, p.is_active, c.name AS category_name,
            ${reqs ? `EXISTS (SELECT 1 FROM app.staff_requests r WHERE r.kind = 'product_delete' AND r.entity_id = p.id AND r.status = 'EN_ATTENTE')` : 'false'} AS delete_requested
       FROM app.products p LEFT JOIN app.categories c ON c.id = p.category_id
      WHERE p.deleted_at IS NULL ${where.length ? `AND ${where.join(' AND ')}` : ''}
      ORDER BY p.name
      LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
  return rows;
}

// GET /work/products?tab=low&q=&category_id=
router.get('/products', wrap(async (req, res) => {
  const params = [];
  const where = [];
  const s = String(req.query.q || '').trim();
  if (s) { params.push(`%${s}%`); where.push(`(p.name ILIKE $${params.length} OR p.sku ILIKE $${params.length})`); }
  if (req.query.tab === 'low') where.push(LOW_SQL);
  if (req.query.category_id) { params.push(parseInt(req.query.category_id, 10) || 0); where.push(`p.category_id = $${params.length}`); }
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 60, 1), 200);
  res.json({ data: await productCards({ where, params, limit, offset: Math.max(parseInt(req.query.offset, 10) || 0, 0) }) });
}));

// GET /work/stock-counts : pastilles « Stock bas · 4 »
router.get('/stock-counts', wrap(async (req, res) => {
  const { rows } = await q(`SELECT count(*) FILTER (WHERE ${LOW_SQL})::int AS low, count(*) FILTER (WHERE p.stock <= 0)::int AS out FROM app.products p WHERE p.deleted_at IS NULL`);
  res.json({ data: rows[0] });
}));

// GET /work/categories
router.get('/categories', wrap(async (req, res) => {
  const { rows } = await q(`SELECT c.id, c.name, count(p.id)::int AS products
                              FROM app.categories c LEFT JOIN app.products p ON p.category_id = c.id AND p.deleted_at IS NULL
                             GROUP BY c.id ORDER BY c.name`);
  res.json({ data: rows });
}));

// GET /work/products/similar?name=&sku= : doublons probables avant création
router.get('/products/similar', wrap(async (req, res) => {
  const name = String(req.query.name || '').trim();
  const sku = String(req.query.sku || '').trim();
  if (name.length < 3 && sku.length < 2) return res.json({ data: [] });
  // Nom : mêmes mots significatifs (au moins 2 si possible), ou référence identique
  const words = name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2).slice(0, 5);
  const params = [];
  const parts = [];
  if (words.length) {
    const need = Math.min(words.length, 3);
    const conds = words.map((w) => { params.push(`%${w}%`); return `(CASE WHEN p.name ILIKE $${params.length} THEN 1 ELSE 0 END)`; });
    parts.push(`(${conds.join(' + ')}) >= ${need}`);
  }
  if (sku) { params.push(sku.toLowerCase()); parts.push(`lower(p.sku) = $${params.length}`); }
  const { rows } = await q(
    `SELECT p.id, p.name, p.sku, p.price::float AS price, p.stock::int AS stock, p.image_url
       FROM app.products p WHERE p.deleted_at IS NULL AND (${parts.join(' OR ')}) ORDER BY p.name LIMIT 3`, params);
  res.json({ data: rows });
}));

// GET /work/products/:id : fiche (lecture seule), mouvements simplifiés, demande de suppression
router.get('/products/:pid', wrap(async (req, res) => {
  const id = req.params.pid;
  if (!UUID_RE.test(id)) return bad(res, 404, 'Produit introuvable');
  const [card] = await productCards({ where: ['p.id = $1'], params: [id], limit: 1 });
  if (!card) return bad(res, 404, 'Produit introuvable');
  const reqs = await hasRequests();
  const [detail, images, moves, request] = await Promise.all([
    q('SELECT short_description, description, tva_rate::float AS tva_rate, featured FROM app.products WHERE id = $1', [id]),
    q('SELECT url FROM app.product_images WHERE product_id = $1 ORDER BY position', [id]),
    q(`SELECT m.id, m.movement_type AS type, m.movement_subtype AS subtype, m.quantity::int AS quantity, m.created_at, m.reason, m.reference,
              m.metadata, u.full_name AS by_name,
              COALESCE(c.full_name, NULLIF(o.metadata->'customer'->>'name', '')) AS client
         FROM app.stock_mouvement m
         LEFT JOIN app.users u ON u.id = m.created_by
         LEFT JOIN app.orders o ON o.id = m.order_id
         LEFT JOIN app.clients c ON c.id = o.client_id
        WHERE m.product_id = $1 AND m.status = 'active'
        ORDER BY m.created_at DESC LIMIT 12`, [id]),
    reqs ? q(`SELECT r.id, r.status, r.reason_code, r.reason, r.decision_note, r.created_at, u.full_name AS by_name
                FROM app.staff_requests r LEFT JOIN app.users u ON u.id = r.requested_by
               WHERE r.kind = 'product_delete' AND r.entity_id = $1 ORDER BY r.created_at DESC LIMIT 1`, [id]) : { rows: [] },
  ]);
  const label = (m) => {
    if (m.subtype === 'vente' || m.subtype === 'commande') return m.client ? `Vendu à ${m.client}` : 'Vendu';
    if (m.subtype === 'retour_annulation') return 'Retour · vente annulée';
    if (m.subtype === 'retour') return 'Retour client';
    if (m.subtype === 'reception_fournisseur') return 'Réception fournisseur';
    if (m.subtype === 'inventaire') return m.reason === 'stock_depart' ? 'Stock de départ' : m.metadata?.opening ? "Inventaire d'ouverture" : `Inventaire du ${dayFr(m.created_at)}`;
    return m.type === 'in' ? 'Entrée' : 'Sortie';
  };
  res.json({
    data: {
      ...card, ...detail.rows[0],
      images: images.rows.map((i) => i.url),
      movements: moves.rows.map((m) => ({
        id: m.id, at: m.created_at, label: label(m), delta: m.type === 'in' ? m.quantity : -m.quantity,
        by: m.by_name, reason: m.subtype === 'inventaire' && m.reason && m.reason !== 'stock_depart' ? S.INVENTORY_REASONS[m.reason] || null : null,
      })),
      delete_request: request.rows[0] || null,
    },
  });
}));

// POST /work/products : création par un employé (mêmes champs que l'admin web, sans prix d'achat)
router.post('/products', wrap(async (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim().slice(0, 200);
  const categoryId = parseInt(b.category_id, 10);
  const price = Math.round(Number(b.price));
  const tva = b.tva_rate === '' || b.tva_rate == null ? 18 : Number(b.tva_rate);
  const threshold = b.threshold === '' || b.threshold == null ? 5 : Math.floor(Number(b.threshold));
  const stock = b.stock === '' || b.stock == null ? 0 : Math.floor(Number(b.stock));
  const images = (Array.isArray(b.images) ? b.images : []).map((u) => String(u || '').trim()).filter((u) => /^https?:\/\/\S+$/i.test(u)).slice(0, 8);
  if (name.length < 2) return bad(res, 400, 'Le nom du produit est obligatoire');
  if (!categoryId) return bad(res, 400, 'Choisissez une catégorie');
  if (!Number.isFinite(price) || price <= 0) return bad(res, 400, 'Indiquez le prix de vente');
  if (![0, 18].includes(tva)) return bad(res, 400, 'TVA : 0 % ou 18 %');
  if (!Number.isFinite(threshold) || threshold < 0) return bad(res, 400, "Seuil d'alerte invalide");
  if (!Number.isFinite(stock) || stock < 0 || stock > 100000) return bad(res, 400, 'Stock compté invalide');
  const cat = await q('SELECT id FROM app.categories WHERE id = $1', [categoryId]);
  if (!cat.rows[0]) return bad(res, 400, 'Catégorie introuvable');

  const baseSlug = name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '-').replace(/[^\w-]/g, '') || 'produit';
  const data = {
    name, category_id: categoryId, sku: String(b.sku || '').trim().slice(0, 60) || null,
    short_description: String(b.short_description || '').trim().slice(0, 300) || null,
    description: String(b.description || '').trim().slice(0, 5000) || null,
    price, tva_rate: tva, price_ht: Math.round(price / (1 + tva / 100)), threshold,
    is_active: b.is_active !== false, featured: b.featured === true, in_stock: true,
    purchase_price: 0, stock: 0,
    images: images.map((url, i) => ({ url, order: i, is_primary: i === 0 })),
  };
  let product;
  for (let attempt = 0; ; attempt++) {
    try {
      product = await productModel.createProduct({ ...data, slug: attempt ? `${baseSlug}-${Math.random().toString(36).slice(2, 6)}` : baseSlug });
      break;
    } catch (e) {
      if (e.code === '23505' && /slug/.test(e.constraint || '') && attempt < 3) continue;
      throw e;
    }
  }
  // Stock compté à la création : mouvement « stock de départ » sans lot ni coût.
  // Le patron peut ensuite faire l'inventaire d'ouverture avec le prix d'achat.
  if (stock > 0) {
    const tx = await pool.connect();
    try {
      await tx.query('BEGIN');
      await tx.query('UPDATE app.products SET stock = $2 WHERE id = $1', [product.id, stock]);
      await S.insertMovement(tx, {
        product_id: product.id, type: 'in', subtype: 'inventaire', quantity: stock, reference: 'Stock de départ',
        reason: 'stock_depart', user_id: req.userId, metadata: { created_with_product: true },
      });
      await tx.query('COMMIT');
      product.stock = stock;
    } catch (e) {
      await tx.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      tx.release();
    }
  }
  cache.clear();
  const who = await userName(req.userId);
  setImmediate(() => n8n.notifyProductCreated(product, who).catch(() => {}));
  emitActivity({
    type: 'product.created', title: `Nouveau produit : ${product.name}`, body: `${price.toLocaleString('fr-FR')} F · stock ${stock}`,
    amount: price, entityType: 'product', entityId: product.id, actor: who, metadata: { user_id: req.userId, photos: images.length },
  });
  res.status(201).json({ data: { id: product.id, name: product.name, sku: product.sku, price, stock, image_url: product.image_url || images[0] || null } });
}));

// POST /work/products/:id/delete-request { reason_code, reason }
const DELETE_REASONS = { not_sold: 'Plus vendu', duplicate: 'Doublon', creation_error: 'Erreur de création', other: 'Autre' };
router.post('/products/:pid/delete-request', wrap(async (req, res) => {
  if (!(await hasRequests())) return bad(res, 503, 'Demandes pas encore disponibles : exécutez backend/sql/20261211_demandes_employes.sql');
  const id = req.params.pid;
  if (!UUID_RE.test(id)) return bad(res, 404, 'Produit introuvable');
  const code = DELETE_REASONS[req.body?.reason_code] ? req.body.reason_code : null;
  const reason = String(req.body?.reason || '').trim().slice(0, 500);
  if (!code) return bad(res, 400, 'Choisissez un motif');
  if (code === 'other' && reason.length < 3) return bad(res, 400, 'Précisez le motif');
  const { rows: p } = await q('SELECT id, name, stock FROM app.products WHERE id = $1 AND deleted_at IS NULL', [id]);
  if (!p[0]) return bad(res, 404, 'Produit introuvable');
  const { rows } = await q(
    `INSERT INTO app.staff_requests (kind, entity_id, reason_code, reason, payload, requested_by)
     VALUES ('product_delete', $1, $2, $3, $4::jsonb, $5)
     ON CONFLICT (kind, entity_id) WHERE status = 'EN_ATTENTE' DO NOTHING RETURNING *`,
    [id, code, reason || null, JSON.stringify({ name: p[0].name, stock: p[0].stock }), req.userId]);
  if (!rows[0]) return bad(res, 409, 'Une demande de suppression est déjà en attente');
  emitActivity({
    type: 'staff.request', title: `Suppression demandée : ${p[0].name}`, body: [DELETE_REASONS[code], reason].filter(Boolean).join(' : '),
    entityType: 'product', entityId: id, actor: await userName(req.userId),
  });
  res.status(201).json({ data: rows[0] });
}));

// ── Inventaires ─────────────────────────────────────────────────────────────
async function inventorySummary(where, params) {
  const { rows } = await q(
    `SELECT i.id, i.label, i.scope, i.status, i.started_at, i.finished_at, u.full_name AS started_by_name, i.started_by,
            count(l.id)::int AS total,
            count(l.counted)::int AS counted,
            count(*) FILTER (WHERE l.counted IS NOT NULL AND l.counted = l.expected)::int AS ok,
            count(*) FILTER (WHERE l.counted IS NOT NULL AND l.counted <> l.expected)::int AS gaps,
            count(*) FILTER (WHERE l.status = 'EN_ATTENTE')::int AS waiting,
            count(*) FILTER (WHERE l.status = 'REFUSE')::int AS refused
       FROM app.inventories i
       LEFT JOIN app.inventory_lines l ON l.inventory_id = i.id
       LEFT JOIN app.users u ON u.id = i.started_by
      WHERE ${where}
      GROUP BY i.id, u.full_name ORDER BY i.started_at DESC LIMIT 30`, params);
  return rows;
}

// GET /work/inventories : mes inventaires en cours + historique
router.get('/inventories', wrap(async (req, res) => {
  const [open, past] = await Promise.all([
    inventorySummary(`i.status = 'EN_COURS' AND i.started_by = $1`, [req.userId]),
    inventorySummary(`i.status = 'TERMINE'`, []),
  ]);
  res.json({ data: { open, past } });
}));

// POST /work/inventories { scope: all|category|products, category_id?, product_ids? }
router.post('/inventories', wrap(async (req, res) => {
  const type = ['all', 'category', 'products'].includes(req.body?.scope) ? req.body.scope : null;
  if (!type) return bad(res, 400, 'Que voulez-vous compter ?');
  let where = 'p.deleted_at IS NULL';
  const params = [];
  let label = 'Tout le stock';
  const scope = { type };
  if (type === 'category') {
    const cid = parseInt(req.body.category_id, 10);
    const c = await q('SELECT id, name FROM app.categories WHERE id = $1', [cid || 0]);
    if (!c.rows[0]) return bad(res, 400, 'Catégorie introuvable');
    params.push(cid); where += ` AND p.category_id = $${params.length}`;
    label = `Catégorie ${c.rows[0].name}`; scope.category_id = cid;
  }
  if (type === 'products') {
    const ids = (Array.isArray(req.body.product_ids) ? req.body.product_ids : []).filter((x) => UUID_RE.test(String(x))).slice(0, 500);
    if (!ids.length) return bad(res, 400, 'Choisissez au moins un produit');
    params.push(ids); where += ` AND p.id = ANY($${params.length}::uuid[])`;
    scope.product_ids = ids;
  }
  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    const { rows: prods } = await tx.query(`SELECT p.id, p.name FROM app.products p WHERE ${where} ORDER BY p.name`, params);
    if (!prods.length) { await tx.query('ROLLBACK'); return bad(res, 400, 'Aucun produit à compter'); }
    if (type === 'products') label = prods.length === 1 ? prods[0].name : `${prods.length} produits choisis`;
    const { rows } = await tx.query(
      `INSERT INTO app.inventories (label, scope, started_by) VALUES ($1, $2::jsonb, $3) RETURNING *`, [label, JSON.stringify(scope), req.userId]);
    await tx.query(
      `INSERT INTO app.inventory_lines (inventory_id, product_id) SELECT $1, unnest($2::uuid[])`, [rows[0].id, prods.map((p) => p.id)]);
    await tx.query('COMMIT');
    res.status(201).json({ data: rows[0] });
  } catch (e) {
    await tx.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    tx.release();
  }
}));

async function loadInventory(id) {
  if (!UUID_RE.test(id)) return null;
  const [inv] = await inventorySummary('i.id = $1', [id]);
  if (!inv) return null;
  const { rows: lines } = await q(
    `SELECT l.id, l.product_id, p.name, p.sku, p.image_url, p.price::float AS price, p.stock::int AS stock,
            l.expected, l.counted, l.counted_at, l.reason, l.status
       FROM app.inventory_lines l JOIN app.products p ON p.id = l.product_id
      WHERE l.inventory_id = $1 ORDER BY p.name`, [id]);
  return { ...inv, lines };
}

// GET /work/inventories/:id
router.get('/inventories/:iid', wrap(async (req, res) => {
  const inv = await loadInventory(req.params.iid);
  if (!inv) return bad(res, 404, 'Inventaire introuvable');
  res.json({ data: { ...inv, mine: inv.started_by === req.userId } });
}));

const mine = (inv, req) => inv.started_by === req.userId;

// PATCH /work/inventories/:id/lines/:productId { counted: number | null }
router.patch('/inventories/:iid/lines/:pid', wrap(async (req, res) => {
  const inv = await loadInventory(req.params.iid);
  if (!inv) return bad(res, 404, 'Inventaire introuvable');
  if (inv.status !== 'EN_COURS') return bad(res, 409, 'Cet inventaire est terminé');
  if (!mine(inv, req)) return bad(res, 403, "Seule la personne qui a démarré l'inventaire peut compter");
  const raw = req.body?.counted;
  const counted = raw === null || raw === '' ? null : Math.floor(Number(raw));
  if (counted !== null && (!Number.isFinite(counted) || counted < 0 || counted > 100000)) return bad(res, 400, 'Quantité invalide');
  // Le stock attendu est relevé au moment du comptage : l'écart reste juste même si des ventes suivent
  const { rows } = await q(
    `UPDATE app.inventory_lines l SET counted = $3, counted_at = CASE WHEN $3::int IS NULL THEN NULL ELSE now() END,
            expected = CASE WHEN $3::int IS NULL THEN NULL ELSE (SELECT stock FROM app.products WHERE id = l.product_id) END,
            unit_price = (SELECT price FROM app.products WHERE id = l.product_id)
      WHERE l.inventory_id = $1 AND l.product_id = $2 RETURNING l.expected, l.counted`, [inv.id, req.params.pid, counted]);
  if (!rows[0]) return bad(res, 404, 'Produit absent de cet inventaire');
  res.json({ data: rows[0] });
}));

// POST /work/inventories/:id/finish { reasons: { [product_id]: reason } }
router.post('/inventories/:iid/finish', wrap(async (req, res) => {
  const inv = await loadInventory(req.params.iid);
  if (!inv) return bad(res, 404, 'Inventaire introuvable');
  if (inv.status !== 'EN_COURS') return bad(res, 409, 'Cet inventaire est déjà terminé');
  if (!mine(inv, req)) return bad(res, 403, "Seule la personne qui a démarré l'inventaire peut le terminer");
  const counted = inv.lines.filter((l) => l.counted !== null);
  if (!counted.length) return bad(res, 400, 'Comptez au moins un produit');
  const reasons = req.body?.reasons || {};
  const gaps = counted.filter((l) => l.counted !== l.expected);
  const missing = gaps.find((l) => !COUNT_REASONS.includes(reasons[l.product_id]));
  if (missing) return bad(res, 400, `Motif obligatoire pour : ${missing.name}`);
  if (gaps.some((l) => isBig(l.counted - l.expected, l.price)) && !(await hasRequests())) {
    return bad(res, 503, 'Demandes pas encore disponibles : exécutez backend/sql/20261211_demandes_employes.sql');
  }

  const tx = await pool.connect();
  let applied = 0;
  let waiting = 0;
  try {
    await tx.query('BEGIN');
    const lock = await tx.query(`SELECT status FROM app.inventories WHERE id = $1 FOR UPDATE`, [inv.id]);
    if (lock.rows[0].status !== 'EN_COURS') { await tx.query('ROLLBACK'); return bad(res, 409, 'Cet inventaire est déjà terminé'); }
    const reference = `Inventaire du ${dayFr(new Date())}`;
    for (const l of counted) {
      const diff = l.counted - l.expected;
      if (diff === 0) {
        await tx.query(`UPDATE app.inventory_lines SET status = 'CONFORME' WHERE id = $1`, [l.id]);
      } else if (isBig(diff, l.price)) {
        await tx.query(`UPDATE app.inventory_lines SET status = 'EN_ATTENTE', reason = $2 WHERE id = $1`, [l.id, reasons[l.product_id]]);
        waiting++;
      } else {
        const mv = await S.applyCount(tx, {
          productId: l.product_id, delta: diff, reason: reasons[l.product_id], userId: req.userId, reference,
          metadata: { inventory_id: inv.id, expected: l.expected, counted: l.counted },
        });
        await tx.query(`UPDATE app.inventory_lines SET status = 'APPLIQUE', reason = $2, movement_id = $3 WHERE id = $1`, [l.id, reasons[l.product_id], mv.id]);
        applied++;
      }
    }
    await tx.query(`UPDATE app.inventories SET status = 'TERMINE', finished_at = now() WHERE id = $1`, [inv.id]);
    if (waiting) {
      await tx.query(
        `INSERT INTO app.staff_requests (kind, entity_id, reason, payload, requested_by) VALUES ('inventory', $1, $2, $3::jsonb, $4)`,
        [inv.id, inv.label, JSON.stringify({ label: inv.label, lines: waiting }), req.userId]);
    }
    await tx.query('COMMIT');
  } catch (e) {
    await tx.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    tx.release();
  }
  cache.clear();
  const who = await userName(req.userId);
  emitActivity({
    type: waiting ? 'staff.request' : 'stock.inventory',
    title: `Inventaire terminé : ${inv.label}`,
    body: `${counted.length} compté(s) · ${gaps.length} écart(s)${waiting ? ` · ${waiting} à valider` : ''}`,
    entityType: 'inventory', entityId: inv.id, actor: who,
  });
  res.json({ data: { counted: counted.length, gaps: gaps.length, applied, waiting } });
}));

// POST /work/inventories/:id/cancel : abandonner un inventaire en cours (rien n'est corrigé)
router.post('/inventories/:iid/cancel', wrap(async (req, res) => {
  const inv = await loadInventory(req.params.iid);
  if (!inv) return bad(res, 404, 'Inventaire introuvable');
  if (!mine(inv, req)) return bad(res, 403, "Seule la personne qui a démarré l'inventaire peut l'abandonner");
  const { rows } = await q(`UPDATE app.inventories SET status = 'ANNULE', finished_at = now() WHERE id = $1 AND status = 'EN_COURS' RETURNING id`, [inv.id]);
  if (!rows[0]) return bad(res, 409, 'Cet inventaire est déjà terminé');
  res.json({ data: { ok: true } });
}));

module.exports = router;
module.exports.isBig = isBig;
