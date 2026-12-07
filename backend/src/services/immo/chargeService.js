// ─────────────────────────────────────────────────────────────────────────────
// Al Bouraq : factures d'eau et d'électricité réparties par personne.
// Le gérant saisit la facture globale d'un compteur (SDE, Senelec…) pour un bien ;
// elle est divisée par le nombre total de personnes, et chaque logement reçoit
// une facture pour sa part (nombre de personnes × part par personne).
// L'envoi se fait par export du PDF (partage WhatsApp depuis le téléphone).
// ─────────────────────────────────────────────────────────────────────────────
const pool = require('../../config/db');
const { logActivity } = require('../activityService');
const immo = require('./immoService');
const { renderChargeInvoicePdf } = require('./immoPdf');

const { HttpError, TODAY_SQL } = immo;
const pgTypes = require('pg').types;
const types = { getTypeParser: (oid, f) => (oid === 1082 ? (v) => v : pgTypes.getTypeParser(oid, f)) };
const Q = (client, text, values) => client.query({ text, values, types });

const KINDS = { EAU: 'Eau', ELECTRICITE: 'Électricité' };
const PREFIX = { EAU: 'FE', ELECTRICITE: 'FC' };
const SEQ = { EAU: 'app.immo_charge_eau_seq', ELECTRICITE: 'app.immo_charge_elec_seq' };
const METHODS = ['CASH', 'WAVE', 'ORANGE_MONEY', 'FREE_MONEY', 'TRANSFER', 'CHEQUE', 'AUTRE'];
// Baux qui peuvent recevoir une facture de charges
const BILLABLE = ['ACTIF', 'PREAVIS', 'EN_PAUSE'];
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(s));
const int = (v) => (v === '' || v == null ? NaN : Number(v));

function defaultLabel(kind, start, end) {
  const [y, m] = start.split('-').map(Number);
  const same = start.slice(0, 7) === end.slice(0, 7);
  if (same) return `${KINDS[kind]} ${MONTHS[m - 1]} ${y}`;
  const [y2, m2] = end.split('-').map(Number);
  return `${KINDS[kind]} ${MONTHS[m - 1]}${y !== y2 ? ` ${y}` : ''} à ${MONTHS[m2 - 1]} ${y2}`;
}

/** Calcul de la répartition (utilisé à l'enregistrement, et identique à l'aperçu du client). */
function split(total, shares, otherPersons) {
  const personsTotal = shares.reduce((s, x) => s + x.persons, 0) + otherPersons;
  if (personsTotal <= 0) throw new HttpError(400, 'Indiquez au moins une personne');
  const perPerson = Math.round((total / personsTotal) * 100) / 100;
  return { personsTotal, perPerson, amounts: shares.map((x) => Math.round(perPerson * x.persons)) };
}

// ── Préremplissage : logements occupés d'un bien, avec le nombre de personnes connu ──
async function prefill(propertyId) {
  const { rows: prop } = await Q(pool, 'SELECT id, name, address FROM app.immo_properties WHERE id = $1 AND deleted_at IS NULL', [propertyId]);
  if (!prop[0]) throw new HttpError(404, 'Bien introuvable');
  const [leases, last] = await Promise.all([
    Q(pool, `SELECT l.id AS lease_id, l.reference AS lease_reference, l.status,
                    COALESCE(l.occupants, l.max_occupants, 1) AS persons, l.occupants IS NOT NULL AS persons_known,
                    t.full_name AS tenant_name, t.phone AS tenant_phone,
                    u.reference AS unit_ref, u.type AS unit_type, u.floor
               FROM app.immo_leases l
               JOIN app.immo_units u ON u.id = l.unit_id
               JOIN app.immo_tenants t ON t.id = l.tenant_id
              WHERE u.property_id = $1 AND l.status = ANY($2) AND u.deleted_at IS NULL
              ORDER BY u.floor NULLS LAST, u.reference`, [propertyId, BILLABLE]),
    Q(pool, `SELECT DISTINCT ON (kind) kind, other_persons, total_amount, period_end
               FROM app.immo_charge_bills WHERE property_id = $1 AND status = 'EMISE'
              ORDER BY kind, period_start DESC`, [propertyId]),
  ]);
  return { property: prop[0], leases: leases.rows, last: last.rows };
}

// ── Création : la facture globale et une facture par logement ────────────────
async function createBill(b, user) {
  const kind = KINDS[b.kind] ? b.kind : null;
  if (!kind) throw new HttpError(400, 'Type de facture invalide (eau ou électricité)');
  if (!isDate(b.period_start) || !isDate(b.period_end) || b.period_end < b.period_start) throw new HttpError(400, 'Période invalide');
  if (!isDate(b.due_date)) throw new HttpError(400, 'Date limite de paiement invalide');
  const total = Number(b.total_amount);
  if (!Number.isFinite(total) || total <= 0 || total > 1e9) throw new HttpError(400, 'Montant de la facture invalide');
  const other = int(b.other_persons ?? 0);
  if (!Number.isInteger(other) || other < 0 || other > 500) throw new HttpError(400, 'Nombre de personnes non facturées invalide');

  const raw = Array.isArray(b.shares) ? b.shares : [];
  const shares = raw.map((s) => ({ lease_id: String(s.lease_id || ''), persons: int(s.persons) })).filter((s) => s.persons !== 0);
  if (!shares.length) throw new HttpError(400, 'Choisissez au moins un logement à facturer');
  if (shares.some((s) => !Number.isInteger(s.persons) || s.persons < 0 || s.persons > 100)) throw new HttpError(400, 'Nombre de personnes invalide');
  if (new Set(shares.map((s) => s.lease_id)).size !== shares.length) throw new HttpError(400, 'Un logement figure deux fois');

  const { rows: ok } = await Q(pool,
    `SELECT l.id FROM app.immo_leases l JOIN app.immo_units u ON u.id = l.unit_id
      WHERE l.id = ANY($1::uuid[]) AND u.property_id = $2 AND l.status = ANY($3)`,
    [shares.map((s) => s.lease_id), b.property_id, BILLABLE]);
  if (ok.length !== shares.length) throw new HttpError(400, 'Un des logements ne fait pas partie de ce bien ou n\'a plus de bail en cours');

  const { personsTotal, perPerson, amounts } = split(total, shares, other);
  const label = String(b.label || '').trim().slice(0, 120) || defaultLabel(kind, b.period_start, b.period_end);

  const bill = await immo.tx(async (c) => {
    const { rows } = await Q(c,
      `INSERT INTO app.immo_charge_bills (property_id, kind, label, period_start, period_end, provider_ref, total_amount,
                                          other_persons, persons_total, per_person, due_date, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [b.property_id, kind, label, b.period_start, b.period_end, String(b.provider_ref || '').trim().slice(0, 80) || null, total,
        other, personsTotal, perPerson, b.due_date, String(b.notes || '').trim().slice(0, 1000) || null, user?.id || null]);
    for (let i = 0; i < shares.length; i++) {
      await Q(c,
        `INSERT INTO app.immo_charge_shares (bill_id, lease_id, persons, amount, invoice_number)
         VALUES ($1, $2, $3, $4, '${PREFIX[kind]}-' || to_char(${TODAY_SQL}, 'YYYY') || '-' || lpad(nextval('${SEQ[kind]}')::text, 4, '0'))`,
        [rows[0].id, shares[i].lease_id, shares[i].persons, amounts[i]]);
      // Le nombre de personnes est retenu pour la prochaine facture
      await Q(c, 'UPDATE app.immo_leases SET occupants = $2 WHERE id = $1', [shares[i].lease_id, shares[i].persons]);
    }
    await logActivity({
      company: 'albouraq', type: 'immo.charge_issued', title: `Facture ${KINDS[kind].toLowerCase()} répartie : ${label}`,
      body: `${shares.length} logement(s) · ${personsTotal} personne(s)`, amount: total,
      entityType: 'immo_charge_bill', entityId: rows[0].id, actor: user?.name,
    }, c);
    return rows[0];
  });
  return getBill(bill.id);
}

const SHARE_SQL = `
  SELECT s.*, t.full_name AS tenant_name, t.phone AS tenant_phone, l.reference AS lease_reference,
         u.reference AS unit_ref, u.type AS unit_type, u.floor
    FROM app.immo_charge_shares s
    JOIN app.immo_leases l ON l.id = s.lease_id
    JOIN app.immo_units u ON u.id = l.unit_id
    JOIN app.immo_tenants t ON t.id = l.tenant_id`;

async function listBills({ propertyId = null, kind = null } = {}) {
  const { rows } = await Q(pool,
    `SELECT b.*, p.name AS property_name,
            count(s.id)::int AS shares_count,
            count(s.id) FILTER (WHERE s.status = 'PAYEE')::int AS paid_count,
            COALESCE(sum(s.amount) FILTER (WHERE s.status <> 'ANNULEE'), 0) AS billed,
            COALESCE(sum(s.amount) FILTER (WHERE s.status = 'PAYEE'), 0) AS collected
       FROM app.immo_charge_bills b
       JOIN app.immo_properties p ON p.id = b.property_id
       LEFT JOIN app.immo_charge_shares s ON s.bill_id = b.id
      WHERE ($1::uuid IS NULL OR b.property_id = $1) AND ($2::text IS NULL OR b.kind = $2)
      GROUP BY b.id, p.name
      ORDER BY b.period_start DESC, b.created_at DESC
      LIMIT 200`, [propertyId, KINDS[kind] ? kind : null]);
  return rows;
}

async function getBill(id) {
  const { rows } = await Q(pool,
    `SELECT b.*, p.name AS property_name, p.address AS property_address
       FROM app.immo_charge_bills b JOIN app.immo_properties p ON p.id = b.property_id WHERE b.id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, 'Facture introuvable');
  const shares = await Q(pool, `${SHARE_SQL} WHERE s.bill_id = $1 ORDER BY u.floor NULLS LAST, u.reference`, [id]);
  return { ...rows[0], shares: shares.rows };
}

async function leaseShares(leaseId) {
  const { rows } = await Q(pool,
    `SELECT s.*, b.kind, b.label, b.due_date, b.period_start, b.period_end, b.status AS bill_status
       FROM app.immo_charge_shares s JOIN app.immo_charge_bills b ON b.id = s.bill_id
      WHERE s.lease_id = $1 ORDER BY b.period_start DESC LIMIT 60`, [leaseId]);
  return rows;
}

async function cancelBill(id, reason, user) {
  const why = String(reason || '').trim();
  if (why.length < 5) throw new HttpError(400, "Indiquez le motif de l'annulation");
  return immo.tx(async (c) => {
    const { rows } = await Q(c,
      `UPDATE app.immo_charge_bills SET status = 'ANNULEE', cancel_reason = $2, updated_at = now()
        WHERE id = $1 AND status = 'EMISE' RETURNING id, label, total_amount`, [id, why.slice(0, 300)]);
    if (!rows[0]) throw new HttpError(409, 'Facture déjà annulée ou introuvable');
    await Q(c, `UPDATE app.immo_charge_shares SET status = 'ANNULEE', updated_at = now() WHERE bill_id = $1`, [id]);
    await logActivity({
      company: 'albouraq', type: 'immo.charge_cancelled', title: `Facture annulée : ${rows[0].label}`, body: why,
      amount: rows[0].total_amount, entityType: 'immo_charge_bill', entityId: id, actor: user?.name,
    }, c);
    return rows[0];
  });
}

/** Marque une part payée (ou revient sur ce paiement). */
async function setSharePaid(id, { paid = true, method, paid_at } = {}, user) {
  const { rows: cur } = await Q(pool,
    `SELECT s.*, b.status AS bill_status, b.label, t.full_name AS tenant_name
       FROM app.immo_charge_shares s JOIN app.immo_charge_bills b ON b.id = s.bill_id
       JOIN app.immo_leases l ON l.id = s.lease_id JOIN app.immo_tenants t ON t.id = l.tenant_id
      WHERE s.id = $1`, [id]);
  const s = cur[0];
  if (!s) throw new HttpError(404, 'Facture introuvable');
  if (s.bill_status === 'ANNULEE' || s.status === 'ANNULEE') throw new HttpError(409, 'Cette facture est annulée');
  if (paid) {
    if (!METHODS.includes(method)) throw new HttpError(400, 'Mode de paiement invalide');
    const day = paid_at && isDate(paid_at) ? paid_at : null;
    await Q(pool,
      `UPDATE app.immo_charge_shares SET status = 'PAYEE', paid_method = $2, paid_at = COALESCE($3::date, ${TODAY_SQL}), paid_by = $4, updated_at = now() WHERE id = $1`,
      [id, method, day, user?.id || null]);
    await logActivity({
      company: 'albouraq', type: 'immo.charge_paid', title: `${s.label} payée : ${s.tenant_name}`, body: s.invoice_number,
      amount: s.amount, entityType: 'immo_charge_share', entityId: id, actor: user?.name,
    });
  } else {
    await Q(pool, `UPDATE app.immo_charge_shares SET status = 'EMISE', paid_method = NULL, paid_at = NULL, paid_by = NULL, updated_at = now() WHERE id = $1`, [id]);
  }
  const { rows } = await Q(pool, `${SHARE_SQL} WHERE s.id = $1`, [id]);
  return rows[0];
}

async function sharePdf(id) {
  const { rows } = await Q(pool, 'SELECT * FROM app.immo_charge_shares WHERE id = $1', [id]);
  if (!rows[0]) throw new HttpError(404, 'Facture introuvable');
  const share = rows[0];
  const [{ rows: bills }, lease] = await Promise.all([
    Q(pool, 'SELECT * FROM app.immo_charge_bills WHERE id = $1', [share.bill_id]),
    immo.loadLeaseCtx(share.lease_id),
  ]);
  const buffer = await renderChargeInvoicePdf({
    company: await immo.getCompany(), bill: bills[0], share, tenant: lease.tenant, unit: lease.unit, property: lease.property,
  });
  return { buffer, filename: `Facture-${share.invoice_number}.pdf` };
}

module.exports = { KINDS, split, prefill, createBill, listBills, getBill, leaseShares, cancelBill, setSharePaid, sharePdf };
