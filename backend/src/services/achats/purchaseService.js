// ─────────────────────────────────────────────────────────────────────────────
// Achats : bons de commande fournisseur, réceptions (lots), paiements.
// ─────────────────────────────────────────────────────────────────────────────
const pool = require('../../config/db');
const lots = require('./lots');
const { logActivity } = require('../activityService');

// Dates SQL renvoyées telles quelles (YYYY-MM-DD), sans décalage de fuseau
const pgTypes = require('pg').types;
const dateTypes = { getTypeParser: (oid, f) => (oid === 1082 ? (v) => v : pgTypes.getTypeParser(oid, f)) };
const typedPool = { query: (text, values) => pool.query({ text, values, types: dateTypes }) };

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Au-dessus de ce montant (F CFA), un bon préparé par un employé attend la validation du patron
const APPROVAL_THRESHOLD = Number(process.env.PURCHASE_APPROVAL_THRESHOLD) || 1_000_000;

const CURRENCIES = ['XOF', 'USD', 'EUR', 'CNY'];
const PAYMENT_METHODS = ['cash', 'wave', 'orange_money', 'transfer', 'cheque'];
const PAYMENT_LABELS = { cash: 'espèces', wave: 'Wave', orange_money: 'Orange Money', transfer: 'virement', cheque: 'chèque' };
const OPEN_STATUSES = ['ENVOYE', 'PARTIEL'];               // en attente de livraison
const RECEIVED_STATUSES = ['PARTIEL', 'RECU', 'SOLDE'];    // dette fournisseur possible
const DEPENSE_CATEGORY = 'Achats de marchandises';

const round2 = lots.round2;
const str = (v, max = 300) => (v == null || v === '' ? null : String(v).trim().slice(0, max));
const money = (n) => `${Math.round(Number(n) || 0).toLocaleString('fr-FR').replace(/[  ]/g, ' ')} F CFA`;
const isAdmin = (user) => Array.isArray(user?.roles) && user.roles.includes('admin');

async function withTx(fn) {
  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    const out = await fn(tx);
    await tx.query('COMMIT');
    return out;
  } catch (e) {
    await tx.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    tx.release();
  }
}

// ── Calculs ─────────────────────────────────────────────────────────────────
// Sous-total en devise, contre-valeur, frais répartis au prorata des montants,
// coût de revient unitaire en F CFA par ligne.
function computeTotals(po, lines) {
  const rate = Number(po.exchange_rate) || 1;
  const fees = ['fees_transport', 'fees_customs', 'fees_forwarder', 'fees_other']
    .reduce((s, k) => s + (Number(po[k]) || 0), 0);
  const subtotal = lines.reduce((s, l) => s + Number(l.quantity) * Number(l.unit_price), 0);
  const subtotalXof = subtotal * rate;
  const qtyTotal = lines.reduce((s, l) => s + Number(l.quantity), 0) || 1;
  const withCost = lines.map((l) => {
    const lineXof = Number(l.quantity) * Number(l.unit_price) * rate;
    // Lignes à 0 : frais répartis à la quantité pour ne pas diviser par zéro
    const share = subtotalXof > 0 ? lineXof / subtotalXof : Number(l.quantity) / qtyTotal;
    return { ...l, landed_unit_cost: round2((lineXof + fees * share) / Number(l.quantity)) };
  });
  return {
    subtotal: round2(subtotal),
    subtotal_xof: round2(subtotalXof),
    fees: round2(fees),
    total_xof: round2(subtotalXof + fees),
    lines: withCost,
  };
}

// Valide et normalise les données d'un bon (en-tête + lignes)
async function normalizePo(q, body) {
  const b = body || {};
  if (!b.supplier_id) throw new HttpError(400, 'Choisissez un fournisseur');
  const sup = await q.query(`SELECT id, status, currency FROM app.suppliers WHERE id = $1`, [b.supplier_id]);
  if (!sup.rows[0]) throw new HttpError(404, 'Fournisseur introuvable');
  if (sup.rows[0].status === 'ARCHIVE') throw new HttpError(400, 'Ce fournisseur est archivé');
  const currency = CURRENCIES.includes(b.currency) ? b.currency : sup.rows[0].currency || 'XOF';
  const rate = currency === 'XOF' ? 1 : Number(b.exchange_rate);
  if (!Number.isFinite(rate) || rate <= 0) throw new HttpError(400, 'Taux de change invalide');
  const fee = (k) => {
    const v = Number(b[k] || 0);
    if (!Number.isFinite(v) || v < 0) throw new HttpError(400, 'Frais invalides');
    return round2(v);
  };
  const rawLines = Array.isArray(b.lines) ? b.lines : [];
  if (!rawLines.length) throw new HttpError(400, 'Ajoutez au moins une ligne');
  const lines = [];
  for (const [i, l] of rawLines.entries()) {
    const quantity = Math.floor(Number(l.quantity));
    const unitPrice = Number(l.unit_price);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new HttpError(400, `Quantité invalide (ligne ${i + 1})`);
    if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new HttpError(400, `Prix invalide (ligne ${i + 1})`);
    let label = str(l.label, 200);
    if (l.product_id) {
      const p = await q.query('SELECT name FROM app.products WHERE id = $1', [l.product_id]);
      if (!p.rows[0]) throw new HttpError(404, `Produit introuvable (ligne ${i + 1})`);
      label = p.rows[0].name;
    }
    if (!label) throw new HttpError(400, `Nom de l'article manquant (ligne ${i + 1})`);
    lines.push({ product_id: l.product_id || null, label, supplier_ref: str(l.supplier_ref, 80), quantity, unit_price: round2(unitPrice), position: i });
  }
  return {
    supplier_id: b.supplier_id,
    company: b.company === 'albouraq' ? 'albouraq' : 'realtech',
    order_date: b.order_date || null,
    expected_date: b.expected_date || null,
    currency,
    exchange_rate: rate,
    fees_transport: fee('fees_transport'),
    fees_customs: fee('fees_customs'),
    fees_forwarder: fee('fees_forwarder'),
    fees_other: fee('fees_other'),
    notes: str(b.notes, 2000),
    lines,
  };
}

async function writeLines(tx, poId, lines) {
  await tx.query('DELETE FROM app.purchase_order_lines WHERE purchase_order_id = $1', [poId]);
  for (const l of lines) {
    await tx.query(
      `INSERT INTO app.purchase_order_lines (purchase_order_id, position, product_id, label, supplier_ref, quantity, unit_price, landed_unit_cost)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [poId, l.position, l.product_id, l.label, l.supplier_ref, l.quantity, l.unit_price, l.landed_unit_cost]
    );
  }
}

// ── Lecture ─────────────────────────────────────────────────────────────────
// Montant payé et reste dû d'un bon (paiements actifs)
const PAID_SQL = (po) => `COALESCE((SELECT sum(sp.amount) FROM app.supplier_payments sp
                                     WHERE sp.purchase_order_id = ${po}.id AND sp.status = 'ACTIF'), 0)`;
// Valeur déjà reçue (base de la dette fournisseur)
const RECEIVED_VALUE_SQL = (po) => `CASE WHEN ${po}.status IN ('RECU','SOLDE') THEN ${po}.total_xof
  ELSE COALESCE((SELECT sum(l.qty_received * l.landed_unit_cost) FROM app.purchase_order_lines l
                  WHERE l.purchase_order_id = ${po}.id), 0) END`;

async function getPo(id, q = typedPool) {
  const { rows } = await q.query(
    `SELECT po.*, s.name AS supplier_name, s.kind AS supplier_kind, s.phone AS supplier_phone, s.country AS supplier_country,
            s.contact_name AS supplier_contact, s.email AS supplier_email, s.address AS supplier_address, s.city AS supplier_city,
            s.payment_terms, s.deposit_pct, s.credit_days, s.lead_days,
            cu.full_name AS created_by_name, vu.full_name AS validated_by_name,
            ${PAID_SQL('po')} AS amount_paid, ${RECEIVED_VALUE_SQL('po')} AS received_value
       FROM app.purchase_orders po
       JOIN app.suppliers s ON s.id = po.supplier_id
       LEFT JOIN app.users cu ON cu.id = po.created_by
       LEFT JOIN app.users vu ON vu.id = po.validated_by
      WHERE po.id = $1`,
    [id]
  );
  const po = rows[0];
  if (!po) throw new HttpError(404, 'Bon de commande introuvable');
  const [linesQ, recQ, payQ] = await Promise.all([
    q.query(
      `SELECT l.*, p.stock AS product_stock, p.sku AS product_sku
         FROM app.purchase_order_lines l LEFT JOIN app.products p ON p.id = l.product_id
        WHERE l.purchase_order_id = $1 ORDER BY l.position`, [id]),
    q.query(
      `SELECT r.*, u.full_name AS received_by_name,
              COALESCE(json_agg(json_build_object('po_line_id', rl.po_line_id, 'qty_received', rl.qty_received,
                         'qty_refused', rl.qty_refused, 'refuse_reason', rl.refuse_reason, 'unit_cost', rl.unit_cost))
                       FILTER (WHERE rl.id IS NOT NULL), '[]') AS lines
         FROM app.purchase_receptions r
         LEFT JOIN app.purchase_reception_lines rl ON rl.reception_id = r.id
         LEFT JOIN app.users u ON u.id = r.received_by
        WHERE r.purchase_order_id = $1 GROUP BY r.id, u.full_name ORDER BY r.created_at`, [id]),
    q.query(
      `SELECT sp.*, u.full_name AS created_by_name FROM app.supplier_payments sp
         LEFT JOIN app.users u ON u.id = sp.created_by
        WHERE sp.purchase_order_id = $1 ORDER BY sp.paid_on, sp.created_at`, [id]),
  ]);
  const amountPaid = Number(po.amount_paid) || 0;
  return {
    ...po,
    amount_paid: amountPaid,
    remaining: round2(Math.max(0, Number(po.total_xof) - amountPaid)),
    due: RECEIVED_STATUSES.includes(po.status) ? round2(Math.max(0, Number(po.received_value) - amountPaid)) : 0,
    lines: linesQ.rows,
    receptions: recQ.rows,
    payments: payQ.rows,
    approval_threshold: APPROVAL_THRESHOLD,
  };
}

// ── Création et modification ────────────────────────────────────────────────
async function createPo(body, user, { source = 'BON' } = {}) {
  return withTx(async (tx) => {
    const d = await normalizePo(tx, body);
    const t = computeTotals(d, d.lines);
    const { rows } = await tx.query(
      `INSERT INTO app.purchase_orders (company, supplier_id, source, order_date, expected_date, currency, exchange_rate,
         fees_transport, fees_customs, fees_forwarder, fees_other, subtotal, total_xof, notes, created_by)
       VALUES ($1, $2, $3, COALESCE($4::date, CURRENT_DATE), $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id`,
      [d.company, d.supplier_id, source, d.order_date, d.expected_date, d.currency, d.exchange_rate,
        d.fees_transport, d.fees_customs, d.fees_forwarder, d.fees_other, t.subtotal, t.total_xof, d.notes, user.id]
    );
    await writeLines(tx, rows[0].id, t.lines);
    return rows[0].id;
  });
}

async function updatePo(id, body, user) {
  return withTx(async (tx) => {
    const cur = await tx.query('SELECT status, created_by FROM app.purchase_orders WHERE id = $1 FOR UPDATE', [id]);
    if (!cur.rows[0]) throw new HttpError(404, 'Bon de commande introuvable');
    if (cur.rows[0].status !== 'BROUILLON') throw new HttpError(409, 'Seul un brouillon peut être modifié. Annulez le bon et refaites-en un.');
    const d = await normalizePo(tx, body);
    const t = computeTotals(d, d.lines);
    await tx.query(
      `UPDATE app.purchase_orders SET company = $2, supplier_id = $3, order_date = COALESCE($4::date, order_date), expected_date = $5,
         currency = $6, exchange_rate = $7, fees_transport = $8, fees_customs = $9, fees_forwarder = $10, fees_other = $11,
         subtotal = $12, total_xof = $13, notes = $14, updated_at = now()
       WHERE id = $1`,
      [id, d.company, d.supplier_id, d.order_date, d.expected_date, d.currency, d.exchange_rate,
        d.fees_transport, d.fees_customs, d.fees_forwarder, d.fees_other, t.subtotal, t.total_xof, d.notes]
    );
    await writeLines(tx, id, t.lines);
    return id;
  });
}

// ── Cycle de vie ────────────────────────────────────────────────────────────
// Brouillon → envoyé (sous le seuil, ou préparé par un administrateur) ou à valider
async function submitPo(id, user) {
  const out = await withTx(async (tx) => {
    const { rows } = await tx.query(
      `SELECT po.*, s.name AS supplier_name FROM app.purchase_orders po JOIN app.suppliers s ON s.id = po.supplier_id
        WHERE po.id = $1 FOR UPDATE OF po`, [id]);
    const po = rows[0];
    if (!po) throw new HttpError(404, 'Bon de commande introuvable');
    if (po.status !== 'BROUILLON') throw new HttpError(409, 'Ce bon a déjà été envoyé');
    const needsApproval = Number(po.total_xof) >= APPROVAL_THRESHOLD && !isAdmin(user);
    if (needsApproval) {
      await tx.query(`UPDATE app.purchase_orders SET status = 'A_VALIDER', submitted_at = now(), rejected_reason = NULL, updated_at = now() WHERE id = $1`, [id]);
      await logActivity({
        company: po.company, type: 'achats.po_to_validate', title: `Bon à valider : ${po.number} · ${po.supplier_name}`,
        body: `Préparé par ${user.name || 'un employé'}`, amount: Number(po.total_xof),
        entityType: 'purchase_order', entityId: id, actor: user.name,
      }, tx);
    } else {
      await tx.query(
        `UPDATE app.purchase_orders SET status = 'ENVOYE', submitted_at = now(), validated_by = $2, validated_at = now(),
           rejected_reason = NULL, updated_at = now() WHERE id = $1`, [id, user.id]);
    }
    return needsApproval ? 'A_VALIDER' : 'ENVOYE';
  });
  return out;
}

async function validatePo(id, user) {
  if (!isAdmin(user)) throw new HttpError(403, 'Seul le patron valide les bons de commande');
  const { rowCount } = await pool.query(
    `UPDATE app.purchase_orders SET status = 'ENVOYE', validated_by = $2, validated_at = now(), updated_at = now()
      WHERE id = $1 AND status = 'A_VALIDER'`, [id, user.id]);
  if (!rowCount) throw new HttpError(409, "Ce bon n'est pas en attente de validation");
}

async function rejectPo(id, reason, user) {
  if (!isAdmin(user)) throw new HttpError(403, 'Seul le patron refuse les bons de commande');
  const why = str(reason, 500);
  if (!why) throw new HttpError(400, 'Indiquez le motif du refus');
  const { rowCount } = await pool.query(
    `UPDATE app.purchase_orders SET status = 'BROUILLON', rejected_reason = $2, updated_at = now()
      WHERE id = $1 AND status = 'A_VALIDER'`, [id, why]);
  if (!rowCount) throw new HttpError(409, "Ce bon n'est pas en attente de validation");
}

async function cancelPo(id, reason, user) {
  const why = str(reason, 500);
  if (!why) throw new HttpError(400, "Indiquez le motif de l'annulation");
  return withTx(async (tx) => {
    const { rows } = await tx.query('SELECT * FROM app.purchase_orders WHERE id = $1 FOR UPDATE', [id]);
    const po = rows[0];
    if (!po) throw new HttpError(404, 'Bon de commande introuvable');
    if (!['BROUILLON', 'A_VALIDER', 'ENVOYE'].includes(po.status)) {
      throw new HttpError(409, 'Un bon déjà reçu, même en partie, ne peut plus être annulé');
    }
    if (po.status === 'ENVOYE' && !isAdmin(user)) throw new HttpError(403, "Seul le patron annule un bon déjà envoyé");
    const paid = await tx.query(`SELECT 1 FROM app.supplier_payments WHERE purchase_order_id = $1 AND status = 'ACTIF' LIMIT 1`, [id]);
    if (paid.rows[0]) throw new HttpError(409, "Ce bon a des paiements : annulez-les d'abord");
    await tx.query(
      `UPDATE app.purchase_orders SET status = 'ANNULE', cancel_reason = $2, cancelled_at = now(), updated_at = now() WHERE id = $1`,
      [id, why]);
  });
}

// ── Réception ───────────────────────────────────────────────────────────────
// body : { received_on, received_by, delivery_note_ref, photo_url, notes,
//          lines: [{ po_line_id, qty_received, qty_refused, refuse_reason }] }
async function receive(id, body, user, txIn = null) {
  const run = async (tx) => {
    const { rows } = await tx.query(
      `SELECT po.*, s.name AS supplier_name, s.payment_terms, s.credit_days
         FROM app.purchase_orders po JOIN app.suppliers s ON s.id = po.supplier_id
        WHERE po.id = $1 FOR UPDATE OF po`, [id]);
    const po = rows[0];
    if (!po) throw new HttpError(404, 'Bon de commande introuvable');
    if (!OPEN_STATUSES.includes(po.status)) {
      throw new HttpError(409, po.status === 'A_VALIDER' ? 'Ce bon attend la validation du patron'
        : po.status === 'BROUILLON' ? "Ce bon n'a pas encore été envoyé" : 'Ce bon est déjà entièrement reçu');
    }
    const { rows: poLines } = await tx.query(
      'SELECT * FROM app.purchase_order_lines WHERE purchase_order_id = $1 ORDER BY position FOR UPDATE', [id]);
    const byId = new Map(poLines.map((l) => [l.id, l]));
    const input = (Array.isArray(body?.lines) ? body.lines : [])
      .map((l) => ({
        line: byId.get(l.po_line_id),
        received: Math.floor(Number(l.qty_received) || 0),
        refused: Math.floor(Number(l.qty_refused) || 0),
        reason: str(l.refuse_reason, 200),
      }))
      .filter((l) => l.line && (l.received > 0 || l.refused > 0));
    if (!input.length) throw new HttpError(400, 'Indiquez au moins une quantité reçue ou refusée');
    for (const l of input) {
      const left = l.line.quantity - l.line.qty_received;
      if (l.received < 0 || l.refused < 0) throw new HttpError(400, 'Quantités invalides');
      if (l.received > left) throw new HttpError(400, `${l.line.label} : ${l.received} reçus pour ${left} attendus`);
      if (l.refused > 0 && !l.reason) throw new HttpError(400, `${l.line.label} : motif du refus obligatoire`);
    }

    const receivedOn = body?.received_on || null;
    const rec = await tx.query(
      `INSERT INTO app.purchase_receptions (purchase_order_id, received_on, received_by, delivery_note_ref, photo_url, notes, created_by)
       VALUES ($1, COALESCE($2::date, CURRENT_DATE), $3, $4, $5, $6, $7) RETURNING *`,
      [id, receivedOn, body?.received_by || user.id, str(body?.delivery_note_ref, 80), str(body?.photo_url, 500), str(body?.notes, 1000), user.id]
    );
    const reception = rec.rows[0];

    for (const l of input) {
      const cost = Number(l.line.landed_unit_cost) || 0;
      await tx.query(
        `INSERT INTO app.purchase_reception_lines (reception_id, po_line_id, qty_received, qty_refused, refuse_reason, unit_cost)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [reception.id, l.line.id, l.received, l.refused, l.reason, cost]);
      await tx.query(
        `UPDATE app.purchase_order_lines SET qty_received = qty_received + $2, qty_refused = qty_refused + $3 WHERE id = $1`,
        [l.line.id, l.received, l.refused]);
      l.line.qty_received += l.received;

      // Article du catalogue : lot + entrée de stock tracée
      if (l.line.product_id && l.received > 0) {
        const lot = await lots.createLot(tx, {
          productId: l.line.product_id, source: 'RECEPTION', supplierId: po.supplier_id, purchaseOrderId: id,
          receptionId: reception.id, receivedOn: reception.received_on, quantity: l.received, unitCost: cost,
          deliveryNoteRef: reception.delivery_note_ref,
        });
        await tx.query('UPDATE app.products SET stock = stock + $1 WHERE id = $2', [l.received, l.line.product_id]);
        await tx.query(
          `INSERT INTO app.stock_mouvement (product_id, movement_type, movement_subtype, quantity, unit_cost, reference,
             created_by, supplier_id, purchase_order_id, reception_id, lot_id, metadata)
           VALUES ($1, 'in', 'reception_fournisseur', $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [l.line.product_id, l.received, cost, po.number, user.id, po.supplier_id, id, reception.id, lot.id,
            JSON.stringify({ supplier_name: po.supplier_name, delivery_note_ref: reception.delivery_note_ref })]);
        await lots.refreshAverageCost(tx, l.line.product_id);
        // Dernier prix connu chez ce fournisseur (le premier fournisseur d'un produit devient principal)
        await tx.query(
          `INSERT INTO app.supplier_products (supplier_id, product_id, supplier_ref, last_price, last_currency, last_cost, last_date, is_primary)
           VALUES ($1, $2, $3, $4, $5, $6, $7,
                   NOT EXISTS (SELECT 1 FROM app.supplier_products WHERE product_id = $2 AND is_primary))
           ON CONFLICT (supplier_id, product_id) DO UPDATE SET
             supplier_ref = COALESCE(EXCLUDED.supplier_ref, app.supplier_products.supplier_ref),
             last_price = EXCLUDED.last_price, last_currency = EXCLUDED.last_currency,
             last_cost = EXCLUDED.last_cost, last_date = EXCLUDED.last_date, updated_at = now()`,
          [po.supplier_id, l.line.product_id, l.line.supplier_ref, l.line.unit_price, po.currency, cost, reception.received_on]);
      }
    }

    const complete = poLines.every((l) => l.qty_received >= l.quantity);
    const paid = await tx.query(
      `SELECT COALESCE(sum(amount), 0) AS paid FROM app.supplier_payments WHERE purchase_order_id = $1 AND status = 'ACTIF'`, [id]);
    const fullyPaid = Number(paid.rows[0].paid) >= Number(po.total_xof) - 0.5;
    const status = complete ? (fullyPaid ? 'SOLDE' : 'RECU') : 'PARTIEL';
    // Échéance : à réception, ou après le crédit accordé par le fournisseur
    await tx.query(
      `UPDATE app.purchase_orders SET status = $2, received_at = CASE WHEN $3 THEN now() ELSE received_at END,
         due_date = COALESCE(due_date, $4::date + ($5::int * interval '1 day')), updated_at = now()
       WHERE id = $1`,
      [id, status, complete, reception.received_on, po.payment_terms === 'CREDIT' ? Number(po.credit_days) || 0 : 0]);

    await logActivity({
      company: po.company, type: 'achats.reception',
      title: `${complete ? 'Réception complète' : 'Réception partielle'} : ${po.number} · ${po.supplier_name}`,
      body: input.map((l) => `${l.received} × ${l.line.label}${l.refused ? ` (${l.refused} refusé)` : ''}`).join(', ').slice(0, 280),
      entityType: 'purchase_order', entityId: id, actor: user.name,
    }, tx);
    return { reception_id: reception.id, status };
  };
  return txIn ? run(txIn) : withTx(run);
}

// Réception sans bon préalable (remplace l'entrée manuelle « Réapprovisionnement ») :
// crée un bon déjà validé puis le réceptionne en totalité.
async function receiveDirect(body, user) {
  const poId = await createPo(body, user, { source: body?.source === 'CONFRERE' ? 'CONFRERE' : 'RECEPTION_DIRECTE' });
  return withTx(async (tx) => {
    await tx.query(
      `UPDATE app.purchase_orders SET status = 'ENVOYE', submitted_at = now(), validated_by = $2, validated_at = now() WHERE id = $1`,
      [poId, user.id]);
    const { rows } = await tx.query('SELECT id, quantity FROM app.purchase_order_lines WHERE purchase_order_id = $1', [poId]);
    const r = await receive(poId, {
      ...body,
      lines: rows.map((l) => ({ po_line_id: l.id, qty_received: l.quantity })),
    }, user, tx);
    return { purchase_order_id: poId, ...r };
  }).catch(async (e) => {
    // Réception refusée : le bon créé juste avant n'a plus de raison d'être
    await pool.query(`DELETE FROM app.purchase_orders WHERE id = $1 AND status IN ('BROUILLON','ENVOYE')
                        AND NOT EXISTS (SELECT 1 FROM app.purchase_receptions WHERE purchase_order_id = $1)`, [poId]).catch(() => {});
    throw e;
  });
}

// ── Paiements ───────────────────────────────────────────────────────────────
async function addPayment(poId, body, user) {
  const amount = round2(Number(body?.amount));
  if (!Number.isFinite(amount) || amount <= 0) throw new HttpError(400, 'Montant invalide');
  const method = PAYMENT_METHODS.includes(body?.method) ? body.method : null;
  if (!method) throw new HttpError(400, 'Choisissez le moyen de paiement');
  return withTx(async (tx) => {
    const { rows } = await tx.query(
      `SELECT po.*, s.name AS supplier_name FROM app.purchase_orders po JOIN app.suppliers s ON s.id = po.supplier_id
        WHERE po.id = $1 FOR UPDATE OF po`, [poId]);
    const po = rows[0];
    if (!po) throw new HttpError(404, 'Bon de commande introuvable');
    if (!['ENVOYE', 'PARTIEL', 'RECU'].includes(po.status)) {
      throw new HttpError(409, po.status === 'SOLDE' ? 'Ce bon est déjà soldé' : "Ce bon n'est pas encore envoyé au fournisseur");
    }
    const paidQ = await tx.query(
      `SELECT COALESCE(sum(amount), 0) AS paid FROM app.supplier_payments WHERE purchase_order_id = $1 AND status = 'ACTIF'`, [poId]);
    const remaining = round2(Number(po.total_xof) - Number(paidQ.rows[0].paid));
    if (amount > remaining + 0.5) throw new HttpError(400, `Le paiement dépasse le reste à payer (${money(remaining)})`);

    const desc = `Paiement fournisseur ${po.supplier_name} · ${po.number} (${PAYMENT_LABELS[method]})`;
    const dep = await tx.query(
      `INSERT INTO app.depenses (description, montant, categorie, justification, created_by, statut, validated_by, validated_at, created_at)
       VALUES ($1, $2, $3, $4, $5, 'valide', $5, now(), COALESCE($6::date + localtime, now())) RETURNING id`,
      [desc, amount, DEPENSE_CATEGORY, str(body?.reference, 200), user.id, body?.paid_on || null]);
    const pay = await tx.query(
      `INSERT INTO app.supplier_payments (supplier_id, purchase_order_id, amount, method, paid_on, reference, receipt_url, depense_id, created_by)
       VALUES ($1, $2, $3, $4, COALESCE($5::date, CURRENT_DATE), $6, $7, $8, $9) RETURNING *`,
      [po.supplier_id, poId, amount, method, body?.paid_on || null, str(body?.reference, 200), str(body?.receipt_url, 500), dep.rows[0].id, user.id]);
    if (po.status === 'RECU' && amount >= remaining - 0.5) {
      await tx.query(`UPDATE app.purchase_orders SET status = 'SOLDE', updated_at = now() WHERE id = $1`, [poId]);
    }
    await logActivity({
      company: po.company, type: 'achats.payment', title: `Paiement fournisseur : ${po.supplier_name}`,
      body: `${po.number} · ${PAYMENT_LABELS[method]}`, amount, entityType: 'purchase_order', entityId: poId, actor: user.name,
    }, tx);
    return pay.rows[0];
  });
}

async function cancelPayment(paymentId, reason, user) {
  if (!isAdmin(user)) throw new HttpError(403, 'Seul le patron annule un paiement');
  const why = str(reason, 500);
  if (!why) throw new HttpError(400, "Indiquez le motif de l'annulation");
  return withTx(async (tx) => {
    const { rows } = await tx.query(
      `UPDATE app.supplier_payments SET status = 'ANNULE', cancel_reason = $2 WHERE id = $1 AND status = 'ACTIF' RETURNING *`,
      [paymentId, why]);
    const p = rows[0];
    if (!p) throw new HttpError(404, 'Paiement introuvable ou déjà annulé');
    if (p.depense_id) {
      await tx.query(
        `UPDATE app.depenses SET statut = 'annule', commentaire_admin = $2 WHERE id = $1`,
        [p.depense_id, `Paiement fournisseur annulé : ${why}`]);
    }
    if (p.purchase_order_id) {
      await tx.query(`UPDATE app.purchase_orders SET status = 'RECU', updated_at = now() WHERE id = $1 AND status = 'SOLDE'`, [p.purchase_order_id]);
    }
    return p;
  });
}

module.exports = {
  HttpError, APPROVAL_THRESHOLD, CURRENCIES, PAYMENT_METHODS, OPEN_STATUSES, RECEIVED_STATUSES,
  PAID_SQL, RECEIVED_VALUE_SQL, computeTotals, withTx, isAdmin, str,
  getPo, createPo, updatePo, submitPo, validatePo, rejectPo, cancelPo, receive, receiveDirect, addPayment, cancelPayment,
};
