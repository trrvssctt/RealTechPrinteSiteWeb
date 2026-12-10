// ─────────────────────────────────────────────────────────────────────────────
// Lots de stock : d'où vient chaque unité en stock.
//
// Une réception (ou l'inventaire d'ouverture) crée un lot ; une sortie consomme
// les lots les plus anciens d'abord ; un retour rend les quantités aux lots
// d'où elles étaient sorties. Toutes les fonctions travaillent dans la
// transaction `tx` de l'appelant.
//
// Tant que la migration 20261210_achats_fournisseurs.sql n'est pas passée, les
// tables n'existent pas : les fonctions ne font rien (sans lever d'erreur, ce
// qui annulerait la transaction de la commande en cours).
// ─────────────────────────────────────────────────────────────────────────────
const pool = require('../../config/db');

let enabledUntil = 0;
let enabled = false;

async function lotsEnabled(q = pool) {
  if (enabled) return true;
  if (Date.now() < enabledUntil) return false;
  const { rows } = await q.query(`SELECT to_regclass('app.stock_lot_moves') AS t`);
  enabled = !!rows[0].t;
  if (!enabled) enabledUntil = Date.now() + 60_000;
  return enabled;
}

const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;

// Crée un lot et renvoie sa ligne
async function createLot(tx, {
  productId, source, supplierId = null, purchaseOrderId = null, receptionId = null,
  receivedOn = null, quantity, unitCost = 0, deliveryNoteRef = null,
}) {
  const { rows } = await tx.query(
    `INSERT INTO app.stock_lots (product_id, source, supplier_id, purchase_order_id, reception_id, received_on,
                                 qty_initial, qty_remaining, unit_cost, delivery_note_ref)
     VALUES ($1, $2, $3, $4, $5, COALESCE($6::date, CURRENT_DATE), $7, $7, $8, $9) RETURNING *`,
    [productId, source, supplierId, purchaseOrderId, receptionId, receivedOn, quantity, round2(unitCost), deliveryNoteRef]
  );
  return rows[0];
}

// Sortie : prend `qty` unités dans les lots du produit, les plus anciens d'abord.
// Renvoie { taken, untracked, cost } ; `untracked` = unités sorties sans lot
// (stock antérieur à l'inventaire d'ouverture).
async function consume(tx, { productId, qty, movementId }) {
  const quantity = Math.floor(Number(qty) || 0);
  if (quantity <= 0 || !(await lotsEnabled(tx))) return { taken: [], untracked: quantity, cost: 0 };
  const { rows: lots } = await tx.query(
    `SELECT id, qty_remaining, unit_cost FROM app.stock_lots
      WHERE product_id = $1 AND qty_remaining > 0
      ORDER BY received_on, created_at FOR UPDATE`,
    [productId]
  );
  let left = quantity;
  let cost = 0;
  const taken = [];
  for (const lot of lots) {
    if (left <= 0) break;
    const take = Math.min(left, Number(lot.qty_remaining));
    await tx.query('UPDATE app.stock_lots SET qty_remaining = qty_remaining - $1 WHERE id = $2', [take, lot.id]);
    if (movementId) {
      await tx.query('INSERT INTO app.stock_lot_moves (lot_id, movement_id, quantity) VALUES ($1, $2, $3)', [lot.id, movementId, take]);
    }
    taken.push({ lot_id: lot.id, quantity: take, unit_cost: Number(lot.unit_cost) });
    cost += take * Number(lot.unit_cost);
    left -= take;
  }
  return { taken, untracked: left, cost: round2(cost) };
}

// Retour : rend jusqu'à `qty` unités aux lots d'où les mouvements `fromMovementIds`
// les avaient prises (les derniers pris sont rendus en premier). Ce qui n'avait
// pas de lot reste hors lot.
async function restore(tx, { fromMovementIds, qty, movementId }) {
  const quantity = Math.floor(Number(qty) || 0);
  const ids = (fromMovementIds || []).filter(Boolean);
  if (quantity <= 0 || !ids.length || !(await lotsEnabled(tx))) return { restored: 0 };
  // Net pris par lot (sorties moins ce qui a déjà été rendu pour ces mouvements)
  const { rows } = await tx.query(
    `SELECT m.lot_id, sum(m.quantity)::int AS net, max(m.created_at) AS last_at
       FROM app.stock_lot_moves m
      WHERE m.movement_id = ANY($1::uuid[]) OR m.movement_id IN (
              SELECT id FROM app.stock_mouvement WHERE related_movement_id = ANY($1::uuid[]))
      GROUP BY m.lot_id HAVING sum(m.quantity) > 0
      ORDER BY max(m.created_at) DESC`,
    [ids]
  );
  let left = quantity;
  let restored = 0;
  for (const r of rows) {
    if (left <= 0) break;
    const give = Math.min(left, Number(r.net));
    const upd = await tx.query(
      `UPDATE app.stock_lots SET qty_remaining = LEAST(qty_initial, qty_remaining + $1) WHERE id = $2 RETURNING id`,
      [give, r.lot_id]
    );
    if (!upd.rows[0]) continue;
    if (movementId) {
      await tx.query('INSERT INTO app.stock_lot_moves (lot_id, movement_id, quantity) VALUES ($1, $2, $3)', [r.lot_id, movementId, -give]);
    }
    restored += give;
    left -= give;
  }
  return { restored };
}

// Prix d'achat affiché du produit = coût moyen du stock : lots restants à leur
// coût, unités hors lot au prix d'achat actuel.
async function refreshAverageCost(tx, productId) {
  if (!(await lotsEnabled(tx))) return null;
  const { rows } = await tx.query(
    `SELECT p.stock, p.purchase_price,
            COALESCE(sum(l.qty_remaining), 0)::int AS lot_qty,
            COALESCE(sum(l.qty_remaining * l.unit_cost), 0) AS lot_value
       FROM app.products p LEFT JOIN app.stock_lots l ON l.product_id = p.id AND l.qty_remaining > 0
      WHERE p.id = $1 GROUP BY p.id`,
    [productId]
  );
  const r = rows[0];
  if (!r) return null;
  const stock = Number(r.stock) || 0;
  const lotQty = Number(r.lot_qty) || 0;
  if (stock <= 0 || lotQty <= 0) return Number(r.purchase_price) || 0;
  const untracked = Math.max(0, stock - lotQty);
  const avg = round2((Number(r.lot_value) + untracked * (Number(r.purchase_price) || 0)) / (lotQty + untracked));
  await tx.query('UPDATE app.products SET purchase_price = $2 WHERE id = $1', [productId, avg]);
  return avg;
}

module.exports = { lotsEnabled, createLot, consume, restore, refreshAverageCost, round2 };
