// ─────────────────────────────────────────────────────────────────────────────
// Stock tracé : inventaire d'ouverture, corrections d'inventaire (avec motif),
// retours clients liés à leur commande, annulation d'un mouvement.
// Ces chemins remplacent les entrées et sorties libres de l'ancien écran Stock.
// ─────────────────────────────────────────────────────────────────────────────
const lots = require('./lots');
const { HttpError, withTx, isAdmin, str } = require('./purchaseService');

const INVENTORY_REASONS = {
  casse: 'Casse',
  perte: 'Perte',
  vol: 'Vol',
  erreur_comptage: 'Erreur de comptage',
  echantillon: 'Échantillon offert',
  usage_interne: 'Usage interne',
  trouve: 'Article retrouvé',
  oubli_vente: 'Oubli de vente',
  autre: 'Autre',
  stock_depart: 'Stock de départ',
};

async function insertMovement(tx, m) {
  const { rows } = await tx.query(
    `INSERT INTO app.stock_mouvement (product_id, order_id, movement_type, movement_subtype, quantity, unit_cost, reference,
       related_movement_id, created_by, lot_id, reason, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
    [m.product_id, m.order_id || null, m.type, m.subtype, m.quantity, m.unit_cost ?? null, m.reference || null,
      m.related_movement_id || null, m.user_id || null, m.lot_id || null, m.reason || null, JSON.stringify(m.metadata || {})]
  );
  return rows[0];
}

async function changeStock(tx, productId, delta, label) {
  if (delta >= 0) {
    const r = await tx.query('UPDATE app.products SET stock = stock + $1 WHERE id = $2 RETURNING stock', [delta, productId]);
    if (!r.rows[0]) throw new HttpError(404, 'Produit introuvable');
    return r.rows[0].stock;
  }
  const r = await tx.query('UPDATE app.products SET stock = stock - $1 WHERE id = $2 AND stock >= $1 RETURNING stock', [-delta, productId]);
  if (!r.rows[0]) throw new HttpError(400, `Stock insuffisant pour : ${label || 'ce produit'}`);
  return r.rows[0].stock;
}

// ── Inventaire d'ouverture ──────────────────────────────────────────────────
async function openingList(q) {
  const { rows } = await q.query(
    `SELECT p.id, p.name, p.sku, p.stock, COALESCE(p.purchase_price, 0) AS purchase_price, c.name AS category_name,
            EXISTS (SELECT 1 FROM app.stock_lots l WHERE l.product_id = p.id) AS has_lots
       FROM app.products p LEFT JOIN app.categories c ON c.id = p.category_id
      WHERE p.deleted_at IS NULL
      ORDER BY c.name NULLS LAST, p.name`
  );
  return rows;
}

// items : [{ product_id, counted, unit_cost }] — une seule fois par produit
async function opening(items, user) {
  if (!isAdmin(user)) throw new HttpError(403, "Seul le patron fait l'inventaire d'ouverture");
  const list = (Array.isArray(items) ? items : []).filter((i) => i && i.product_id && i.counted !== '' && i.counted != null);
  if (!list.length) throw new HttpError(400, 'Aucune quantité comptée');
  return withTx(async (tx) => {
    let done = 0;
    for (const i of list) {
      const counted = Math.floor(Number(i.counted));
      const cost = Number(i.unit_cost);
      if (!Number.isFinite(counted) || counted < 0) throw new HttpError(400, 'Quantité comptée invalide');
      if (!Number.isFinite(cost) || cost < 0) throw new HttpError(400, 'Coût unitaire invalide');
      const { rows } = await tx.query('SELECT id, name, stock FROM app.products WHERE id = $1 FOR UPDATE', [i.product_id]);
      const p = rows[0];
      if (!p) throw new HttpError(404, 'Produit introuvable');
      const has = await tx.query('SELECT 1 FROM app.stock_lots WHERE product_id = $1 LIMIT 1', [p.id]);
      if (has.rows[0]) throw new HttpError(409, `${p.name} : l'inventaire d'ouverture est déjà fait`);
      const diff = counted - Number(p.stock);
      if (diff !== 0) {
        await changeStock(tx, p.id, diff, p.name);
        await insertMovement(tx, {
          product_id: p.id, type: diff > 0 ? 'in' : 'out', subtype: 'inventaire', quantity: Math.abs(diff),
          unit_cost: cost, reference: "Inventaire d'ouverture", reason: 'erreur_comptage', user_id: user.id,
          metadata: { opening: true, before: Number(p.stock), counted },
        });
      }
      if (counted > 0) {
        await lots.createLot(tx, { productId: p.id, source: 'OUVERTURE', quantity: counted, unitCost: cost });
      }
      await tx.query('UPDATE app.products SET purchase_price = $2 WHERE id = $1', [p.id, cost]);
      done++;
    }
    return { done };
  });
}

// ── Correction d'inventaire (remplace « Ajustement » et « Autre ») ──────────
async function adjust(body, user) {
  if (!isAdmin(user)) throw new HttpError(403, 'Seul le patron corrige le stock');
  const qty = Math.floor(Number(body?.quantity));
  const dir = body?.direction === 'in' ? 'in' : body?.direction === 'out' ? 'out' : null;
  if (!body?.product_id || !dir) throw new HttpError(400, 'Produit et sens (entrée ou sortie) obligatoires');
  if (!Number.isFinite(qty) || qty <= 0) throw new HttpError(400, 'Quantité invalide');
  if (!INVENTORY_REASONS[body?.reason]) throw new HttpError(400, 'Motif obligatoire');
  return withTx(async (tx) => {
    const { rows } = await tx.query('SELECT id, name, purchase_price FROM app.products WHERE id = $1 FOR UPDATE', [body.product_id]);
    const p = rows[0];
    if (!p) throw new HttpError(404, 'Produit introuvable');
    await changeStock(tx, p.id, dir === 'in' ? qty : -qty, p.name);
    let lot = null;
    if (dir === 'in' && await lots.lotsEnabled(tx)) {
      lot = await lots.createLot(tx, { productId: p.id, source: 'INVENTAIRE', quantity: qty, unitCost: Number(p.purchase_price) || 0 });
    }
    const mv = await insertMovement(tx, {
      product_id: p.id, type: dir, subtype: 'inventaire', quantity: qty, unit_cost: Number(p.purchase_price) || null,
      reference: str(body.reference, 120), reason: body.reason, user_id: user.id, lot_id: lot?.id,
      metadata: { note: str(body.note, 500) },
    });
    if (dir === 'out') await lots.consume(tx, { productId: p.id, qty, movementId: mv.id });
    return mv;
  });
}

// ── Écart d'inventaire compté par un employé (dans la transaction de l'appelant) ──
// delta > 0 : entrée ; delta < 0 : sortie (consomme les lots). Un lot n'est créé
// que si le produit est déjà suivi par lots : sinon l'inventaire d'ouverture du
// patron reste possible (il fixe le coût d'achat).
async function applyCount(tx, { productId, delta, reason, userId, reference, metadata }) {
  const qty = Math.abs(Math.trunc(Number(delta) || 0));
  if (!qty) return null;
  const { rows } = await tx.query('SELECT id, name, purchase_price FROM app.products WHERE id = $1 FOR UPDATE', [productId]);
  const p = rows[0];
  if (!p) throw new HttpError(404, 'Produit introuvable');
  const dir = delta > 0 ? 'in' : 'out';
  await changeStock(tx, p.id, dir === 'in' ? qty : -qty, p.name);
  let lot = null;
  if (dir === 'in' && await lots.lotsEnabled(tx)) {
    const tracked = await tx.query('SELECT 1 FROM app.stock_lots WHERE product_id = $1 LIMIT 1', [p.id]);
    if (tracked.rows[0]) lot = await lots.createLot(tx, { productId: p.id, source: 'INVENTAIRE', quantity: qty, unitCost: Number(p.purchase_price) || 0 });
  }
  const mv = await insertMovement(tx, {
    product_id: p.id, type: dir, subtype: 'inventaire', quantity: qty, unit_cost: Number(p.purchase_price) || null,
    reference: str(reference, 120), reason: INVENTORY_REASONS[reason] ? reason : 'autre', user_id: userId, lot_id: lot?.id, metadata: metadata || {},
  });
  if (dir === 'out') await lots.consume(tx, { productId: p.id, qty, movementId: mv.id });
  return mv;
}

// ── Retour client (lié à la commande d'origine) ─────────────────────────────
async function customerReturn(body, user) {
  const qty = Math.floor(Number(body?.quantity));
  if (!body?.product_id || !body?.order_id) throw new HttpError(400, "Produit et commande d'origine obligatoires");
  if (!Number.isFinite(qty) || qty <= 0) throw new HttpError(400, 'Quantité invalide');
  return withTx(async (tx) => {
    const { rows: outs } = await tx.query(
      `SELECT id, quantity FROM app.stock_mouvement
        WHERE order_id = $1 AND product_id = $2 AND movement_type = 'out' AND status = 'active'`,
      [body.order_id, body.product_id]);
    if (!outs.length) throw new HttpError(400, "Ce produit n'est pas sorti du stock pour cette commande");
    const { rows: back } = await tx.query(
      `SELECT COALESCE(sum(quantity), 0)::int AS q FROM app.stock_mouvement
        WHERE order_id = $1 AND product_id = $2 AND movement_type = 'in' AND status = 'active'
          AND movement_subtype IN ('retour', 'retour_annulation')`,
      [body.order_id, body.product_id]);
    const out = outs.reduce((s, m) => s + Number(m.quantity), 0);
    if (qty > out - back[0].q) throw new HttpError(400, `Retour supérieur à ce qui a été livré (${out - back[0].q} au plus)`);
    const p = await tx.query('SELECT name FROM app.products WHERE id = $1 FOR UPDATE', [body.product_id]);
    await changeStock(tx, body.product_id, qty, p.rows[0]?.name);
    const mv = await insertMovement(tx, {
      product_id: body.product_id, order_id: body.order_id, type: 'in', subtype: 'retour', quantity: qty,
      reference: str(body.reference, 120), related_movement_id: outs[0].id, user_id: user.id,
      metadata: { note: str(body.note, 500) },
    });
    await lots.restore(tx, { fromMovementIds: outs.map((m) => m.id), qty, movementId: mv.id });
    return mv;
  });
}

// ── Annuler un mouvement saisi par erreur ───────────────────────────────────
// Crée le mouvement inverse lié à l'original et barre l'original. Les sorties
// et entrées de commande s'annulent depuis la commande, pas d'ici.
async function cancelMovement(id, reason, user) {
  if (!isAdmin(user)) throw new HttpError(403, 'Seul le patron annule un mouvement de stock');
  const why = str(reason, 500);
  if (!why) throw new HttpError(400, "Indiquez le motif de l'annulation");
  return withTx(async (tx) => {
    const { rows } = await tx.query('SELECT * FROM app.stock_mouvement WHERE id = $1 FOR UPDATE', [id]);
    const m = rows[0];
    if (!m) throw new HttpError(404, 'Mouvement introuvable');
    if (m.status !== 'active') throw new HttpError(409, 'Ce mouvement est déjà annulé');
    if (m.order_id) throw new HttpError(409, 'Ce mouvement vient d\'une commande : annulez ou modifiez la commande');
    if (m.reception_id) {
      // Réception : seulement si le lot n'a pas encore servi
      const lot = await tx.query('SELECT * FROM app.stock_lots WHERE id = $1 FOR UPDATE', [m.lot_id]);
      if (lot.rows[0] && lot.rows[0].qty_remaining < lot.rows[0].qty_initial) {
        throw new HttpError(409, 'Une partie de cette réception est déjà vendue : corrigez par un inventaire');
      }
    }
    const p = await tx.query('SELECT name FROM app.products WHERE id = $1 FOR UPDATE', [m.product_id]);
    const qty = Number(m.quantity);
    const reverseType = m.movement_type === 'in' ? 'out' : 'in';
    await changeStock(tx, m.product_id, reverseType === 'in' ? qty : -qty, p.rows[0]?.name);
    const rev = await insertMovement(tx, {
      product_id: m.product_id, type: reverseType, subtype: 'annulation', quantity: qty, unit_cost: m.unit_cost,
      reference: m.reference, related_movement_id: m.id, reason: 'annulation', user_id: user.id,
      metadata: { cancelled_movement: m.id, note: why },
    });
    await tx.query(`UPDATE app.stock_mouvement SET status = 'voided', cancelled_at = now(), cancel_reason = $2 WHERE id = $1`, [m.id, why]);

    if (m.reception_id && m.lot_id) {
      // Le lot et la ligne du bon reviennent à leur état d'avant la réception
      await tx.query('UPDATE app.stock_lots SET qty_remaining = 0, qty_initial = 0 WHERE id = $1', [m.lot_id]);
      await tx.query(
        `UPDATE app.purchase_order_lines l SET qty_received = GREATEST(0, l.qty_received - $2)
          WHERE l.purchase_order_id = $1 AND l.product_id = $3
            AND l.id = (SELECT rl.po_line_id FROM app.purchase_reception_lines rl
                         JOIN app.purchase_order_lines x ON x.id = rl.po_line_id
                        WHERE rl.reception_id = $4 AND x.product_id = $3 LIMIT 1)`,
        [m.purchase_order_id, qty, m.product_id, m.reception_id]);
      await tx.query(
        `UPDATE app.purchase_orders po SET status = CASE
             WHEN (SELECT sum(qty_received) FROM app.purchase_order_lines WHERE purchase_order_id = po.id) > 0 THEN 'PARTIEL'
             ELSE 'ENVOYE' END, updated_at = now()
          WHERE po.id = $1 AND po.status IN ('PARTIEL', 'RECU', 'SOLDE')`,
        [m.purchase_order_id]);
    } else if (reverseType === 'out') {
      // Entrée annulée : le lot créé par cette entrée disparaît, sinon on prend dans les plus anciens
      if (m.lot_id) {
        const lot = await tx.query('SELECT qty_remaining, qty_initial FROM app.stock_lots WHERE id = $1 FOR UPDATE', [m.lot_id]);
        if (lot.rows[0] && lot.rows[0].qty_remaining < lot.rows[0].qty_initial) {
          throw new HttpError(409, 'Une partie de cette entrée est déjà sortie : corrigez par un inventaire');
        }
        await tx.query('UPDATE app.stock_lots SET qty_remaining = 0, qty_initial = 0 WHERE id = $1', [m.lot_id]);
      } else {
        await lots.consume(tx, { productId: m.product_id, qty, movementId: rev.id });
      }
    } else {
      // Sortie annulée : les unités retournent dans les lots d'où elles venaient
      await lots.restore(tx, { fromMovementIds: [m.id], qty, movementId: rev.id });
    }
    await lots.refreshAverageCost(tx, m.product_id);
    return rev;
  });
}

module.exports = { INVENTORY_REASONS, openingList, opening, adjust, applyCount, insertMovement, customerReturn, cancelMovement };
