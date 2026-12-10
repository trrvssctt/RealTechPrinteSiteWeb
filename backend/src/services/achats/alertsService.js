// ─────────────────────────────────────────────────────────────────────────────
// Alertes achats (cron quotidien, idempotent) : livraisons en retard, échéances
// fournisseurs, ruptures de stock. Chaque alerte est un événement du fil
// d'activité, donc une notification sur le téléphone du patron.
// Relancer la tâche le même jour ne crée pas de doublon.
// ─────────────────────────────────────────────────────────────────────────────
const pool = require('../../config/db');
const { logActivity } = require('../activityService');
const { PAID_SQL, RECEIVED_VALUE_SQL } = require('./purchaseService');

const fmt = (n) => `${Math.round(Number(n) || 0).toLocaleString('fr-FR').replace(/ | /g, ' ')} F`;

// Déjà signalé aujourd'hui (heure de Dakar) pour cette entité ?
async function alreadyToday(type, entityId) {
  const { rows } = await pool.query(
    `SELECT 1 FROM app.activity_events
      WHERE type = $1 AND entity_id = $2
        AND (created_at AT TIME ZONE 'Africa/Dakar')::date = (now() AT TIME ZONE 'Africa/Dakar')::date LIMIT 1`,
    [type, String(entityId)]);
  return rows.length > 0;
}

// 1er jour de retard, puis tous les 3 jours tant que rien n'arrive
async function lateDeliveries() {
  const { rows } = await pool.query(
    `SELECT po.id, po.number, po.company, s.name AS supplier_name, s.phone, po.total_xof,
            ((now() AT TIME ZONE 'Africa/Dakar')::date - po.expected_date) AS days
       FROM app.purchase_orders po JOIN app.suppliers s ON s.id = po.supplier_id
      WHERE po.status IN ('ENVOYE','PARTIEL') AND po.expected_date < (now() AT TIME ZONE 'Africa/Dakar')::date`);
  let n = 0;
  for (const po of rows) {
    if ((po.days - 1) % 3 !== 0 || await alreadyToday('achats.delivery_late', po.id)) continue;
    await logActivity({
      company: po.company, type: 'achats.delivery_late',
      title: `Livraison en retard de ${po.days} j : ${po.supplier_name}`,
      body: `${po.number} · ${fmt(po.total_xof)}${po.phone ? ` · relancer au ${po.phone}` : ''}`,
      entityType: 'purchase_order', entityId: po.id, metadata: { days: po.days },
    });
    n += 1;
  }
  return n;
}

// Échéance de paiement : 2 jours avant, le jour même, puis chaque semaine de retard
async function paymentsDue() {
  const { rows } = await pool.query(
    `SELECT * FROM (
       SELECT po.id, po.number, po.company, po.due_date, s.name AS supplier_name,
              ${RECEIVED_VALUE_SQL('po')} - ${PAID_SQL('po')} AS due,
              (po.due_date - (now() AT TIME ZONE 'Africa/Dakar')::date) AS in_days
         FROM app.purchase_orders po JOIN app.suppliers s ON s.id = po.supplier_id
        WHERE po.status IN ('PARTIEL','RECU') AND po.due_date IS NOT NULL) x
      WHERE due > 0.5`);
  let n = 0;
  for (const po of rows) {
    const d = Number(po.in_days);
    if (!(d === 2 || d === 0 || (d < 0 && -d % 7 === 1))) continue;
    if (await alreadyToday('achats.payment_due', po.id)) continue;
    await logActivity({
      company: po.company, type: 'achats.payment_due',
      title: d > 0 ? `À payer dans ${d} jours : ${po.supplier_name}` : d === 0 ? `À payer aujourd'hui : ${po.supplier_name}` : `Paiement en retard de ${-d} j : ${po.supplier_name}`,
      body: `${po.number} · reste ${fmt(po.due)}`, amount: Number(po.due),
      entityType: 'purchase_order', entityId: po.id, metadata: { in_days: d },
    });
    n += 1;
  }
  return n;
}

// Ruptures : une alerte quand de nouveaux produits tombent à zéro depuis la dernière
async function stockOuts() {
  const { rows } = await pool.query(
    `SELECT p.id, p.name FROM app.products p
      WHERE p.deleted_at IS NULL AND p.is_active AND p.stock <= 0 ORDER BY p.name`);
  const last = await pool.query(
    `SELECT metadata FROM app.activity_events WHERE type = 'achats.stock_out' ORDER BY id DESC LIMIT 1`);
  const before = new Set(last.rows[0]?.metadata?.product_ids || []);
  const fresh = rows.filter((p) => !before.has(p.id));
  if (!fresh.length) return 0;
  const names = fresh.slice(0, 4).map((p) => p.name).join(', ');
  await logActivity({
    company: 'realtech', type: 'achats.stock_out',
    title: fresh.length === 1 ? `Rupture de stock : ${fresh[0].name}` : `${fresh.length} produits en rupture de stock`,
    body: `${fresh.length > 1 ? `${names}${fresh.length > 4 ? '…' : ''} · ` : ''}${rows.length} produit(s) à zéro au total`,
    metadata: { product_ids: rows.map((p) => p.id) },
  });
  return 1;
}

async function runAchatsAlerts() {
  const out = {};
  for (const [k, fn] of [['late', lateDeliveries], ['due', paymentsDue], ['stock', stockOuts]]) {
    try { out[k] = await fn(); } catch (err) {
      // Tables absentes tant que la migration n'est pas passée
      if (err.code !== '42P01' && err.code !== '42703') console.error(`[Achats] Alertes ${k} :`, err.message);
      out[k] = 0;
    }
  }
  return out;
}

module.exports = { runAchatsAlerts };
