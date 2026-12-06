// ─────────────────────────────────────────────────────────────────────────────
// Gestion locative Al Bouraq : baux, échéances (factures), encaissements (reçus),
// relances, envoi WhatsApp et automatisation quotidienne.
// ─────────────────────────────────────────────────────────────────────────────
const pool = require('../../config/db');
const whatsapp = require('../whatsappService');
const { logActivity } = require('../activityService');
const S = require('./schedule');
const { renderRentInvoicePdf, renderRentReceiptPdf, METHODS, money, dateFr } = require('./immoPdf');

const COMPANY_KEY = 'immo_company';
const AUTOMATION_KEY = 'immo_automation';
const DEFAULT_COMPANY = {
  name: 'AL BOURAQ CONSTRUCTION',
  slogan: 'Votre projet, notre expertise',
  activities: 'Construction • BTP • Immobilier • Courtage • Gestion immobilière',
  address: 'Bambilor, Comico 5, Loger 297G · Dakar',
  phones: '+221 76 901 96 16 · +221 33 804 83 00',
  email: '', ninea: '', lessor_name: '', lessor_id_number: '', lessor_address: '', signatory: '',
};
const DEFAULT_AUTOMATION = {
  auto_invoice: true,
  invoice_mode: 'month_end',     // 'month_end' (fin du mois précédent) | 'days_before'
  invoice_days_before: 5,
  auto_receipt: true,
  auto_reminders: false,
  reminder_days: [3, 10, 20],
  send_hour: 9,
};
const MAX_SEND_ATTEMPTS = 5;
const OPEN_LEASE = ['BROUILLON', 'ACTIF', 'PREAVIS', 'EN_PAUSE'];

// Colonnes DATE renvoyées telles quelles ('YYYY-MM-DD') : pas de décalage de fuseau
const pgTypes = require('pg').types;
const DATE_OID = 1082;
const immoTypes = { getTypeParser: (oid, format) => (oid === DATE_OID ? (v) => v : pgTypes.getTypeParser(oid, format)) };
const Q = (client, text, values) => client.query({ text, values, types: immoTypes });
const d10 = (v) => String(v ?? '').slice(0, 10);

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const TODAY_SQL = `(now() AT TIME ZONE 'Africa/Dakar')::date`;
// Statut d'une échéance déduit de ses montants et de sa date
const STATUS_SQL = `CASE
  WHEN status = 'ANNULEE' THEN 'ANNULEE'
  WHEN amount_paid >= amount_due THEN 'PAYEE'
  WHEN due_date < ${TODAY_SQL} THEN 'EN_RETARD'
  WHEN amount_paid > 0 THEN 'PARTIELLE'
  WHEN invoice_number IS NOT NULL THEN 'EMISE'
  ELSE 'A_VENIR' END`;

async function tx(fn) {
  const client = await pool.connect();
  try {
    await Q(client, 'BEGIN');
    const r = await fn(client);
    await Q(client, 'COMMIT');
    return r;
  } catch (e) {
    await Q(client, 'ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

// ── Paramètres ──────────────────────────────────────────────────────────────
async function getSetting(key, defaults) {
  const { rows } = await Q(pool, 'SELECT value FROM app.settings WHERE key = $1', [key]);
  return { ...defaults, ...(rows[0]?.value || {}) };
}
async function putSetting(key, value, description) {
  await Q(pool, 
    `INSERT INTO app.settings (key, value, description, updated_at) VALUES ($1, $2::jsonb, $3, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify(value), description]
  );
  return value;
}
const getCompany = () => getSetting(COMPANY_KEY, DEFAULT_COMPANY);
const getAutomation = () => getSetting(AUTOMATION_KEY, DEFAULT_AUTOMATION);

async function saveSettings({ company, automation }) {
  const out = {};
  if (company) {
    const cur = await getCompany();
    const next = { ...cur };
    for (const k of Object.keys(DEFAULT_COMPANY)) if (company[k] !== undefined) next[k] = String(company[k] ?? '').slice(0, 300);
    out.company = await putSetting(COMPANY_KEY, next, 'Al Bouraq : en-tête des factures et reçus');
  }
  if (automation) {
    const cur = await getAutomation();
    const a = { ...cur, ...automation };
    const days = (Array.isArray(a.reminder_days) ? a.reminder_days : String(a.reminder_days).split(','))
      .map(Number).filter((n) => Number.isInteger(n) && n > 0 && n <= 365);
    out.automation = await putSetting(AUTOMATION_KEY, {
      auto_invoice: !!a.auto_invoice,
      invoice_mode: a.invoice_mode === 'days_before' ? 'days_before' : 'month_end',
      invoice_days_before: Math.min(30, Math.max(0, Number(a.invoice_days_before) || 0)),
      auto_receipt: !!a.auto_receipt,
      auto_reminders: !!a.auto_reminders,
      reminder_days: [...new Set(days)].sort((x, y) => x - y),
      send_hour: Math.min(20, Math.max(7, Number(a.send_hour) || 9)),
    }, 'Al Bouraq : envois automatiques WhatsApp');
  }
  return out;
}

// ── Chargement du contexte d'une échéance / d'un paiement ────────────────────
const LEASE_CTX_SQL = `
  SELECT l.*, row_to_json(u.*) AS unit, row_to_json(p.*) AS property, row_to_json(t.*) AS tenant
  FROM app.immo_leases l
  JOIN app.immo_units u ON u.id = l.unit_id
  JOIN app.immo_properties p ON p.id = u.property_id
  JOIN app.immo_tenants t ON t.id = l.tenant_id`;

async function loadLeaseCtx(leaseId, client = pool) {
  const { rows } = await Q(client, `${LEASE_CTX_SQL} WHERE l.id = $1`, [leaseId]);
  if (!rows[0]) throw new HttpError(404, 'Bail introuvable');
  return rows[0];
}

async function loadInstallmentCtx(id, client = pool) {
  const { rows } = await Q(client, 'SELECT * FROM app.immo_installments WHERE id = $1', [id]);
  if (!rows[0]) throw new HttpError(404, 'Échéance introuvable');
  const lease = await loadLeaseCtx(rows[0].lease_id, client);
  return { installment: rows[0], lease, unit: lease.unit, property: lease.property, tenant: lease.tenant };
}

async function loadPaymentCtx(id, client = pool) {
  const { rows } = await Q(client, 'SELECT * FROM app.immo_payments WHERE id = $1', [id]);
  if (!rows[0]) throw new HttpError(404, 'Paiement introuvable');
  const alloc = await Q(client, 
    // Montant payé sur chaque échéance AU MOMENT de ce paiement (le reçu ne change pas ensuite)
    `SELECT a.amount, row_to_json(i.*) AS installment,
            (SELECT COALESCE(sum(a2.amount), 0)
               FROM app.immo_payment_allocations a2 JOIN app.immo_payments p2 ON p2.id = a2.payment_id
              WHERE a2.installment_id = i.id
                AND (p2.id = $1 OR (p2.cancelled_at IS NULL AND (p2.paid_at, p2.created_at) <= (p.paid_at, p.created_at)))) AS paid_as_of,
            (i.amount_paid - (SELECT COALESCE(sum(a3.amount), 0) FROM app.immo_payment_allocations a3
               JOIN app.immo_payments p3 ON p3.id = a3.payment_id WHERE a3.installment_id = i.id AND p3.cancelled_at IS NULL)) AS settled_before_app
     FROM app.immo_payment_allocations a
     JOIN app.immo_installments i ON i.id = a.installment_id
     JOIN app.immo_payments p ON p.id = a.payment_id
     WHERE a.payment_id = $1 ORDER BY i.seq`,
    [id]
  );
  const lease = await loadLeaseCtx(rows[0].lease_id, client);
  return {
    payment: rows[0],
    allocations: alloc.rows.map((r) => ({
      amount: Number(r.amount),
      installment: { ...r.installment, amount_paid: Math.max(0, Number(r.settled_before_app)) + Number(r.paid_as_of) },
    })),
    lease, unit: lease.unit, property: lease.property, tenant: lease.tenant,
  };
}

async function refreshStatuses(client, where = 'TRUE', params = []) {
  await Q(client, 
    `UPDATE app.immo_installments SET status = ${STATUS_SQL}, updated_at = now()
     WHERE ${where} AND status IS DISTINCT FROM (${STATUS_SQL})`,
    params
  );
}

// ── PDF ─────────────────────────────────────────────────────────────────────
async function invoicePdf(installmentId) {
  const ctx = await loadInstallmentCtx(installmentId);
  const buffer = await renderRentInvoicePdf({ company: await getCompany(), ...ctx });
  return { buffer, filename: `Facture-${ctx.installment.invoice_number || `echeance-${ctx.installment.seq}`}.pdf`, ctx };
}

async function receiptPdf(paymentId) {
  const ctx = await loadPaymentCtx(paymentId);
  const buffer = await renderRentReceiptPdf({ company: await getCompany(), ...ctx });
  return { buffer, filename: `Recu-${ctx.payment.receipt_number}.pdf`, ctx };
}

// ── Baux ────────────────────────────────────────────────────────────────────
function normalizeLeaseInput(b, unit) {
  const start = String(b.start_date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) throw new HttpError(400, 'Date de début invalide');
  const rent = Math.round(Number(b.rent_amount ?? unit?.rent_ref));
  if (!(rent > 0)) throw new HttpError(400, 'Loyer mensuel obligatoire');
  const duration = Math.round(Number(b.duration_months || 6));
  if (!(duration >= 1 && duration <= 120)) throw new HttpError(400, 'Durée entre 1 et 120 mois');
  const depositMonths = Number(b.deposit_months ?? 2);
  const paymentDay = Math.min(28, Math.max(1, Math.round(Number(b.payment_day || Number(start.slice(8, 10)))) || 1));
  return {
    lease_type: ['HABITATION', 'COMMERCIAL', 'MEUBLE'].includes(b.lease_type) ? b.lease_type : 'HABITATION',
    start_date: start,
    duration_months: duration,
    end_date: S.addDays(S.addMonths(start, duration), -1),
    tacit_renewal: b.tacit_renewal !== false,
    frequency: b.frequency === 'TRIMESTRIEL' ? 'TRIMESTRIEL' : 'MENSUEL',
    payment_day: paymentDay,
    rent_amount: rent,
    charges_amount: Math.max(0, Math.round(Number(b.charges_amount ?? unit?.charges_ref ?? 0)) || 0),
    vat_rate: Math.min(100, Math.max(0, Number(b.vat_rate) || 0)),
    deposit_months: depositMonths,
    deposit_amount: b.deposit_amount != null && b.deposit_amount !== '' ? Math.max(0, Math.round(Number(b.deposit_amount))) : Math.round(rent * depositMonths),
    agency_fees: Math.max(0, Math.round(Number(b.agency_fees) || 0)),
    max_occupants: b.max_occupants ? Math.round(Number(b.max_occupants)) : null,
    notice_months: Math.max(0, Math.round(Number(b.notice_months ?? 3))),
    clauses: Array.isArray(b.clauses) ? b.clauses.map((c) => String(c).slice(0, 500)).filter(Boolean) : [],
    notes: b.notes ? String(b.notes).slice(0, 2000) : null,
    signed_doc_url: b.signed_doc_url || null,
  };
}

// Aperçu de l'échéancier sans rien enregistrer
async function previewSchedule(body) {
  let unit = null;
  if (body.unit_id) {
    const r = await Q(pool, 'SELECT * FROM app.immo_units WHERE id = $1', [body.unit_id]);
    unit = r.rows[0] || null;
  }
  const l = normalizeLeaseInput(body, unit);
  return {
    lease: l,
    installments: S.buildInstallments(l, 1, S.installmentsForMonths(l.duration_months, l.frequency)),
  };
}

async function insertInstallments(client, leaseId, list, settledUntil) {
  for (const i of list) {
    const settled = settledUntil && i.due_date < settledUntil;
    await Q(client, 
      `INSERT INTO app.immo_installments
         (lease_id, seq, label, period_start, period_end, due_date, rent, charges, vat, deposit, agency_fees,
          amount_due, amount_paid, status, paid_at, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
       ON CONFLICT (lease_id, seq) DO NOTHING`,
      [
        leaseId, i.seq, i.label, i.period_start, i.period_end, i.due_date, i.rent, i.charges, i.vat, i.deposit, i.agency_fees,
        i.amount_due, settled ? i.amount_due : 0, settled ? 'PAYEE' : 'A_VENIR', settled ? i.due_date : null,
        settled ? "Réglée avant la mise en service de l'application" : null,
      ]
    );
  }
}

/**
 * Crée un bail et son échéancier.
 * body.settled_until (YYYY-MM-DD) : pour un locataire déjà en place, les échéances
 * dues avant cette date sont marquées réglées (aucune facture n'est envoyée pour elles).
 */
async function createLease(body, user) {
  const lease = await tx(async (c) => {
    const u = await Q(c, 
      `SELECT u.*, p.name AS property_name FROM app.immo_units u JOIN app.immo_properties p ON p.id = u.property_id
       WHERE u.id = $1 AND u.deleted_at IS NULL`, [body.unit_id]
    );
    if (!u.rows[0]) throw new HttpError(400, 'Lot introuvable');
    const t = await Q(c, 'SELECT * FROM app.immo_tenants WHERE id = $1 AND deleted_at IS NULL', [body.tenant_id]);
    if (!t.rows[0]) throw new HttpError(400, 'Locataire introuvable');
    const busy = await Q(c, `SELECT reference FROM app.immo_leases WHERE unit_id = $1 AND status = ANY($2)`, [body.unit_id, OPEN_LEASE]);
    if (busy.rows[0]) throw new HttpError(409, `Le lot a déjà un bail en cours (${busy.rows[0].reference}). Résiliez-le d'abord.`);

    const l = normalizeLeaseInput(body, u.rows[0]);
    const status = body.status === 'BROUILLON' ? 'BROUILLON' : 'ACTIF';
    const { rows } = await Q(c, 
      `INSERT INTO app.immo_leases
         (unit_id, tenant_id, lease_type, start_date, duration_months, end_date, tacit_renewal, frequency, payment_day,
          rent_amount, charges_amount, vat_rate, deposit_months, deposit_amount, agency_fees, max_occupants,
          notice_months, clauses, notes, signed_doc_url, status, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19,$20,$21,$22)
       RETURNING *`,
      [
        body.unit_id, body.tenant_id, l.lease_type, l.start_date, l.duration_months, l.end_date, l.tacit_renewal,
        l.frequency, l.payment_day, l.rent_amount, l.charges_amount, l.vat_rate, l.deposit_months, l.deposit_amount,
        l.agency_fees, l.max_occupants, l.notice_months, JSON.stringify(l.clauses), l.notes, l.signed_doc_url, status, user?.id || null,
      ]
    );
    const lease = rows[0];
    const settled = /^\d{4}-\d{2}-\d{2}$/.test(String(body.settled_until || '')) ? body.settled_until : null;
    await insertInstallments(c, lease.id, S.buildInstallments(l, 1, S.installmentsForMonths(l.duration_months, l.frequency)), settled);
    // Bail ancien et tacite : l'échéancier est prolongé jusqu'à aujourd'hui
    if (status === 'ACTIF') {
      await extendLease(c, lease, settled);
      await Q(c, `UPDATE app.immo_units SET status = 'OCCUPE', status_note = NULL, updated_at = now() WHERE id = $1`, [body.unit_id]);
    }
    await refreshStatuses(c, 'lease_id = $1', [lease.id]);
    await logActivity({
      company: 'albouraq', type: 'immo.lease_created',
      title: `Nouveau bail : ${t.rows[0].full_name}`,
      body: `Lot ${u.rows[0].reference} · ${u.rows[0].property_name} · ${money(l.rent_amount)} FCFA / mois`,
      amount: l.rent_amount, entityType: 'immo_lease', entityId: lease.id, actor: user?.name,
    }, c);
    return lease;
  });
  // Facture de la 1re échéance (signature) envoyée tout de suite si l'automatisation est active
  setImmediate(() => sendDueInvoices({ leaseId: lease.id }).catch((e) => console.warn('[Immo] Envoi facture initiale :', e.message)));
  return lease;
}

// Bail tacite : ajoute des périodes tant que la fin est à moins d'un mois
async function extendLease(c, lease, settledUntil = null) {
  if (!lease.tacit_renewal || lease.status !== 'ACTIF') return false;
  let end = d10(lease.end_date);
  const horizon = S.addDays(S.todayDakar(), 31);
  let extended = false;
  let guard = 0;
  while (end <= horizon && guard++ < 50) {
    const { rows } = await Q(c, 'SELECT COALESCE(max(seq), 0) AS n FROM app.immo_installments WHERE lease_id = $1', [lease.id]);
    const startD = d10(lease.start_date);
    const count = S.installmentsForMonths(lease.duration_months, lease.frequency);
    const list = S.buildInstallments({ ...lease, start_date: startD }, Number(rows[0].n) + 1, count);
    await insertInstallments(c, lease.id, list, settledUntil);
    end = list[list.length - 1].period_end;
    extended = true;
  }
  if (extended) await Q(c, 'UPDATE app.immo_leases SET end_date = $2, updated_at = now() WHERE id = $1', [lease.id, end]);
  return extended;
}

// Avenant : modifie les conditions ; les échéances non émises et non payées sont recalculées
async function updateLease(id, body, user) {
  return tx(async (c) => {
    const { rows } = await Q(c, 'SELECT * FROM app.immo_leases WHERE id = $1 FOR UPDATE', [id]);
    const cur = rows[0];
    if (!cur) throw new HttpError(404, 'Bail introuvable');
    const merged = { ...cur, ...body, start_date: d10(cur.start_date) };
    const l = normalizeLeaseInput(merged, null);
    await Q(c, 
      `UPDATE app.immo_leases SET lease_type=$2, tacit_renewal=$3, payment_day=$4, rent_amount=$5, charges_amount=$6,
         vat_rate=$7, max_occupants=$8, notice_months=$9, clauses=$10::jsonb, notes=$11, signed_doc_url=$12,
         deposit_amount=$13, deposit_months=$14, agency_fees=$15, updated_at=now()
       WHERE id = $1`,
      [id, l.lease_type, l.tacit_renewal, l.payment_day, l.rent_amount, l.charges_amount, l.vat_rate, l.max_occupants,
        l.notice_months, JSON.stringify(l.clauses), l.notes, l.signed_doc_url, l.deposit_amount, l.deposit_months, l.agency_fees]
    );
    // Recalcul des échéances futures non émises et non payées
    const fut = await Q(c, 
      `SELECT * FROM app.immo_installments WHERE lease_id = $1 AND invoice_number IS NULL AND amount_paid = 0 AND status <> 'ANNULEE'`, [id]
    );
    const changed = ['rent_amount', 'charges_amount', 'vat_rate', 'payment_day', 'deposit_amount', 'agency_fees']
      .some((k) => body[k] !== undefined && Number(body[k]) !== Number(cur[k]));
    if (changed) {
      for (const i of fut.rows) {
        const [n] = S.buildInstallments({ ...cur, ...l, start_date: merged.start_date }, i.seq, 1);
        await Q(c, 
          `UPDATE app.immo_installments SET due_date=$2, rent=$3, charges=$4, vat=$5, deposit=$6, agency_fees=$7,
             amount_due=$8 + other_fees + penalties, updated_at=now() WHERE id=$1`,
          [i.id, n.due_date, n.rent, n.charges, n.vat, n.deposit, n.agency_fees, n.amount_due]
        );
      }
      await refreshStatuses(c, 'lease_id = $1', [id]);
      await logActivity({
        company: 'albouraq', type: 'immo.lease_updated', title: `Avenant au bail ${cur.reference}`,
        body: `Loyer ${money(l.rent_amount)} FCFA · ${fut.rows.length} échéance(s) recalculée(s)`, entityType: 'immo_lease', entityId: id, actor: user?.name,
      }, c);
    }
    return (await Q(c, 'SELECT * FROM app.immo_leases WHERE id = $1', [id])).rows[0];
  });
}

// Préavis / résiliation : exit_date future → PREAVIS, sinon RESILIE immédiatement
async function terminateLease(id, { exit_date, reason }, user) {
  const exit = String(exit_date || S.todayDakar()).slice(0, 10);
  if (!reason || String(reason).trim().length < 5) throw new HttpError(400, 'Motif de sortie obligatoire');
  return tx(async (c) => {
    const { rows } = await Q(c, `${LEASE_CTX_SQL} WHERE l.id = $1 FOR UPDATE OF l`, [id]);
    const l = rows[0];
    if (!l) throw new HttpError(404, 'Bail introuvable');
    if (!['ACTIF', 'PREAVIS', 'EN_PAUSE', 'BROUILLON'].includes(l.status)) throw new HttpError(409, 'Ce bail est déjà clôturé');
    const final = exit <= S.todayDakar();
    await Q(c, 
      `UPDATE app.immo_leases SET status=$2, notice_date=COALESCE(notice_date, ${TODAY_SQL}), exit_date=$3, exit_reason=$4,
         tacit_renewal = false, updated_at=now() WHERE id=$1`,
      [id, final ? 'RESILIE' : 'PREAVIS', exit, String(reason).slice(0, 1000)]
    );
    // Périodes qui commencent après la sortie : annulées si rien n'a été payé
    await Q(c, 
      `UPDATE app.immo_installments SET status='ANNULEE', updated_at=now()
       WHERE lease_id=$1 AND period_start > $2 AND amount_paid = 0 AND status <> 'ANNULEE'`, [id, exit]
    );
    if (final) await Q(c, `UPDATE app.immo_units SET status='LIBRE', status_note=$2, updated_at=now() WHERE id=$1`, [l.unit_id, `Libre depuis le ${dateFr(exit)}`]);
    await logActivity({
      company: 'albouraq', type: final ? 'immo.lease_terminated' : 'immo.lease_notice',
      title: `${final ? 'Bail résilié' : 'Préavis'} : ${l.tenant.full_name}`,
      body: `Lot ${l.unit.reference} · sortie le ${dateFr(exit)} · ${reason}`, entityType: 'immo_lease', entityId: id, actor: user?.name,
    }, c);
    return { status: final ? 'RESILIE' : 'PREAVIS', exit_date: exit };
  });
}

async function setLeasePaused(id, paused, user) {
  const { rows } = await Q(pool, 
    `UPDATE app.immo_leases SET status = $2, updated_at = now() WHERE id = $1 AND status = $3 RETURNING reference`,
    [id, paused ? 'EN_PAUSE' : 'ACTIF', paused ? 'ACTIF' : 'EN_PAUSE']
  );
  if (!rows[0]) throw new HttpError(409, paused ? 'Seul un bail actif peut être mis en pause' : "Ce bail n'est pas en pause");
  await logActivity({ company: 'albouraq', type: paused ? 'immo.lease_paused' : 'immo.lease_resumed', title: `Bail ${rows[0].reference} ${paused ? 'mis en pause' : 'réactivé'}`, entityType: 'immo_lease', entityId: id, actor: user?.name });
  return { status: paused ? 'EN_PAUSE' : 'ACTIF' };
}

// ── Factures (émission + envoi) ─────────────────────────────────────────────
async function issueInstallment(c, id, actor) {
  const { rows } = await Q(c, 
    `UPDATE app.immo_installments
       SET invoice_number = 'FL-' || to_char(${TODAY_SQL}, 'YYYY') || '-' || lpad(nextval('app.immo_invoice_seq')::text, 4, '0'),
           issued_at = now(), updated_at = now()
     WHERE id = $1 AND invoice_number IS NULL AND status <> 'ANNULEE'
     RETURNING id, invoice_number, label, amount_due, lease_id`,
    [id]
  );
  if (rows[0]) {
    await refreshStatuses(c, 'id = $1', [id]);
    await logActivity({
      company: 'albouraq', type: 'immo.invoice_issued', title: `Facture ${rows[0].invoice_number} générée`,
      body: rows[0].label, amount: rows[0].amount_due, entityType: 'immo_installment', entityId: id, actor,
    }, c);
  }
  return rows[0] || null;
}

function invoiceCaption(ctx, company) {
  const i = ctx.installment;
  const rest = Math.max(0, Number(i.amount_due) - Number(i.amount_paid));
  return [
    `Bonjour ${ctx.tenant.full_name},`,
    `Veuillez trouver ci-joint votre facture de location *${i.invoice_number}* (${i.label}) pour le lot ${ctx.unit.reference} · ${ctx.property.name}.`,
    `Montant à régler : *${money(rest)} FCFA*, au plus tard le ${dateFr(i.due_date)}.`,
    'Paiement par Wave, Orange Money, virement ou espèces. Votre reçu vous sera envoyé ici dès réception.',
    `Merci. ${company.name ? `— ${company.name}` : ''}`,
  ].join('\n');
}

async function sendInvoice(id, { actor } = {}) {
  await tx((c) => issueInstallment(c, id, actor));
  const { buffer, filename, ctx } = await invoicePdf(id);
  const company = await getCompany();
  try {
    if (ctx.installment.status === 'ANNULEE') throw new HttpError(409, 'Échéance annulée');
    await whatsapp.sendDocument(ctx.tenant.phone, buffer, filename, invoiceCaption(ctx, company));
    await Q(pool, 
      `UPDATE app.immo_installments SET invoice_sent_at = now(), invoice_send_error = NULL,
         invoice_send_attempts = invoice_send_attempts + 1 WHERE id = $1`, [id]
    );
    await logActivity({
      company: 'albouraq', type: 'immo.invoice_sent', title: `Facture envoyée à ${ctx.tenant.full_name}`,
      body: `${ctx.installment.invoice_number} · ${ctx.installment.label} · WhatsApp`, amount: ctx.installment.amount_due,
      entityType: 'immo_installment', entityId: id, actor,
    });
    return { ok: true, invoice_number: ctx.installment.invoice_number };
  } catch (e) {
    await Q(pool, 
      `UPDATE app.immo_installments SET invoice_send_error = $2, invoice_send_attempts = invoice_send_attempts + 1 WHERE id = $1`,
      [id, e.message.slice(0, 500)]
    );
    return { ok: false, error: e.message, invoice_number: ctx.installment.invoice_number };
  }
}

/**
 * Émet et envoie les factures dont la date d'envoi est atteinte.
 * Ne concerne que les baux actifs ou en préavis, et pas les vieilles échéances (> 31 j).
 */
async function sendDueInvoices({ leaseId = null } = {}) {
  const auto = await getAutomation();
  if (!auto.auto_invoice) return { sent: 0, failed: 0, skipped: 'désactivé' };
  const today = S.todayDakar();
  const { rows } = await Q(pool, 
    `SELECT i.id, i.due_date::text AS due_date, t.whatsapp_opt_in
     FROM app.immo_installments i
     JOIN app.immo_leases l ON l.id = i.lease_id
     JOIN app.immo_tenants t ON t.id = l.tenant_id
     WHERE l.status IN ('ACTIF','PREAVIS')
       AND i.status IN ('A_VENIR','EMISE','PARTIELLE','EN_RETARD')
       AND i.amount_paid < i.amount_due
       AND i.invoice_sent_at IS NULL
       AND i.invoice_send_attempts < $1
       AND i.due_date >= ${TODAY_SQL} - 31
       AND ($2::uuid IS NULL OR l.id = $2)
     ORDER BY i.due_date`,
    [MAX_SEND_ATTEMPTS, leaseId]
  );
  let sent = 0; let failed = 0;
  for (const r of rows) {
    if (!r.whatsapp_opt_in) continue;
    if (S.invoiceSendDate(r.due_date, auto) > today) continue;
    if (!whatsapp.isConnected()) { failed++; continue; }
    const res = await sendInvoice(r.id, { actor: 'Envoi automatique' });
    if (res.ok) sent++; else failed++;
  }
  return { sent, failed };
}

// ── Encaissements ───────────────────────────────────────────────────────────
/**
 * Encaisse un paiement sur un bail. Le montant est réparti sur les échéances
 * choisies (ou toutes les impayées), de la plus ancienne à la plus récente.
 */
async function recordPayment(body, user) {
  const amount = Math.round(Number(body.amount));
  if (!(amount > 0)) throw new HttpError(400, 'Montant invalide');
  const method = String(body.method || '').toUpperCase();
  if (!METHODS[method]) throw new HttpError(400, 'Mode de paiement invalide');
  const ids = Array.isArray(body.installment_ids) && body.installment_ids.length ? body.installment_ids : null;
  const paidAt = body.paid_at ? new Date(body.paid_at) : new Date();
  if (Number.isNaN(paidAt.getTime()) || paidAt > new Date(Date.now() + 60000)) throw new HttpError(400, 'Date de paiement invalide');

  const payment = await tx(async (c) => {
    const { rows: insts } = await Q(c, 
      `SELECT * FROM app.immo_installments
       WHERE lease_id = $1 AND status <> 'ANNULEE' AND amount_paid < amount_due AND ($2::uuid[] IS NULL OR id = ANY($2))
       ORDER BY due_date, seq FOR UPDATE`,
      [body.lease_id, ids]
    );
    if (!insts.length) throw new HttpError(400, 'Aucune échéance à régler pour ce bail');
    const remaining = insts.reduce((s, i) => s + Number(i.amount_due) - Number(i.amount_paid), 0);
    if (amount > remaining) throw new HttpError(400, `Le montant dépasse le reste dû sur les échéances choisies (${money(remaining)} FCFA)`);

    const { rows } = await Q(c, 
      `INSERT INTO app.immo_payments (lease_id, amount, method, reference, paid_at, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [body.lease_id, amount, method, body.reference ? String(body.reference).slice(0, 120) : null, paidAt,
        body.notes ? String(body.notes).slice(0, 1000) : null, user?.id || null]
    );
    const pay = rows[0];
    let left = amount;
    for (const i of insts) {
      if (left <= 0) break;
      const part = Math.min(left, Number(i.amount_due) - Number(i.amount_paid));
      left -= part;
      await Q(c, 'INSERT INTO app.immo_payment_allocations (payment_id, installment_id, amount) VALUES ($1,$2,$3)', [pay.id, i.id, part]);
      await Q(c, 
        `UPDATE app.immo_installments SET amount_paid = amount_paid + $2,
           paid_at = CASE WHEN amount_paid + $2 >= amount_due THEN $3 ELSE paid_at END, updated_at = now() WHERE id = $1`,
        [i.id, part, paidAt]
      );
      await issueInstallment(c, i.id, user?.name);
    }
    await refreshStatuses(c, 'lease_id = $1', [body.lease_id]);
    const ctx = await loadLeaseCtx(body.lease_id, c);
    await logActivity({
      company: 'albouraq', type: 'immo.payment', title: `Loyer encaissé : ${ctx.tenant.full_name}`,
      body: `Lot ${ctx.unit.reference} · ${ctx.property.name} · ${METHODS[method]}${pay.reference ? ` · réf. ${pay.reference}` : ''}`,
      amount, entityType: 'immo_payment', entityId: pay.id, actor: user?.name,
    }, c);
    return pay;
  });

  // Reçu tamponné envoyé sur WhatsApp (sans faire échouer l'encaissement)
  const auto = await getAutomation();
  let receipt = { ok: false, skipped: true };
  if (auto.auto_receipt && body.send_receipt !== false) receipt = await sendReceipt(payment.id, { actor: user?.name });
  return { payment, receipt };
}

function receiptCaption(ctx, company) {
  const labels = ctx.allocations.map((a) => a.installment.label).join(', ');
  const rest = ctx.allocations.reduce((s, a) => s + Math.max(0, Number(a.installment.amount_due) - Number(a.installment.amount_paid)), 0);
  return [
    `Bonjour ${ctx.tenant.full_name},`,
    `Nous accusons réception de votre paiement de *${money(ctx.payment.amount)} FCFA* (${METHODS[ctx.payment.method]}) pour : ${labels}.`,
    rest > 0 ? `Reste à payer : ${money(rest)} FCFA.` : 'Votre loyer est entièrement réglé.',
    `Votre reçu *${ctx.payment.receipt_number}* est joint à ce message.`,
    `Merci. ${company.name ? `— ${company.name}` : ''}`,
  ].join('\n');
}

async function sendReceipt(paymentId, { actor } = {}) {
  const { buffer, filename, ctx } = await receiptPdf(paymentId);
  if (ctx.payment.cancelled_at) throw new HttpError(409, 'Paiement annulé');
  try {
    if (!ctx.tenant.whatsapp_opt_in) throw new Error('Envoi WhatsApp désactivé pour ce locataire');
    await whatsapp.sendDocument(ctx.tenant.phone, buffer, filename, receiptCaption(ctx, await getCompany()));
    await Q(pool, 
      `UPDATE app.immo_payments SET receipt_sent_at = now(), receipt_send_error = NULL, receipt_send_attempts = receipt_send_attempts + 1 WHERE id = $1`,
      [paymentId]
    );
    await logActivity({
      company: 'albouraq', type: 'immo.receipt_sent', title: `Reçu envoyé à ${ctx.tenant.full_name}`,
      body: `${ctx.payment.receipt_number} · WhatsApp`, amount: ctx.payment.amount, entityType: 'immo_payment', entityId: paymentId, actor,
    });
    return { ok: true };
  } catch (e) {
    await Q(pool, 
      `UPDATE app.immo_payments SET receipt_send_error = $2, receipt_send_attempts = receipt_send_attempts + 1 WHERE id = $1`,
      [paymentId, e.message.slice(0, 500)]
    );
    return { ok: false, error: e.message };
  }
}

async function cancelPayment(id, reason, user) {
  if (!reason || String(reason).trim().length < 5) throw new HttpError(400, "Motif d'annulation obligatoire");
  return tx(async (c) => {
    const { rows } = await Q(c, 'SELECT * FROM app.immo_payments WHERE id = $1 FOR UPDATE', [id]);
    const p = rows[0];
    if (!p) throw new HttpError(404, 'Paiement introuvable');
    if (p.cancelled_at) throw new HttpError(409, 'Paiement déjà annulé');
    await Q(c, 
      `UPDATE app.immo_payments SET cancelled_at = now(), cancel_reason = $2, cancelled_by = $3 WHERE id = $1`,
      [id, String(reason).slice(0, 500), user?.id || null]
    );
    const alloc = await Q(c, 'SELECT * FROM app.immo_payment_allocations WHERE payment_id = $1', [id]);
    for (const a of alloc.rows) {
      await Q(c, 
        `UPDATE app.immo_installments SET amount_paid = GREATEST(0, amount_paid - $2),
           paid_at = CASE WHEN amount_paid - $2 >= amount_due THEN paid_at ELSE NULL END, updated_at = now() WHERE id = $1`,
        [a.installment_id, a.amount]
      );
    }
    await refreshStatuses(c, 'lease_id = $1', [p.lease_id]);
    await logActivity({
      company: 'albouraq', type: 'immo.payment_cancelled', title: `Encaissement annulé : ${p.receipt_number}`,
      body: String(reason), amount: p.amount, entityType: 'immo_payment', entityId: id, actor: user?.name,
    }, c);
    return { ok: true };
  });
}

// ── Relances ────────────────────────────────────────────────────────────────
function defaultReminderMessage(ctx, company) {
  const i = ctx.installment;
  const rest = Math.max(0, Number(i.amount_due) - Number(i.amount_paid));
  const civ = ctx.tenant.full_name;
  return `Bonjour ${civ}, sauf erreur de notre part, le ${i.label.toLowerCase()} du lot ${ctx.unit.reference} (${money(rest)} FCFA) reste impayé depuis le ${dateFr(i.due_date)}. Merci de régulariser par Wave, Orange Money ou en espèces. Cordialement, ${company.name || 'Al Bouraq Construction'}.`;
}

async function reminderPreview(installmentId) {
  const ctx = await loadInstallmentCtx(installmentId);
  return { message: defaultReminderMessage(ctx, await getCompany()), phone: ctx.tenant.phone };
}

async function sendReminder(installmentId, { message, kind = 'MANUELLE', level = null, attachInvoice = false } = {}, user) {
  const ctx = await loadInstallmentCtx(installmentId);
  if (Number(ctx.installment.amount_paid) >= Number(ctx.installment.amount_due)) throw new HttpError(409, 'Cette échéance est déjà réglée');
  const text = String(message || defaultReminderMessage(ctx, await getCompany())).slice(0, 2000);
  let status = 'sent'; let error = null;
  try {
    if (attachInvoice) {
      await tx((c) => issueInstallment(c, installmentId, user?.name));
      const { buffer, filename } = await invoicePdf(installmentId);
      await whatsapp.sendDocument(ctx.tenant.phone, buffer, filename, text);
    } else {
      await whatsapp.sendText(ctx.tenant.phone, text);
    }
  } catch (e) {
    status = 'failed'; error = e.message;
  }
  await Q(pool, 
    `INSERT INTO app.immo_reminders (installment_id, kind, level, message, status, error, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [installmentId, kind, level, text, status, error, user?.id || null]
  );
  if (status === 'sent') {
    await logActivity({
      company: 'albouraq', type: 'immo.reminder', title: `Relance envoyée à ${ctx.tenant.full_name}`,
      body: `${ctx.installment.label} · lot ${ctx.unit.reference}${kind === 'AUTO' ? ' · automatique' : ''}`,
      amount: Number(ctx.installment.amount_due) - Number(ctx.installment.amount_paid), entityType: 'immo_installment', entityId: installmentId, actor: user?.name,
    });
  }
  return { ok: status === 'sent', error };
}

async function sendAutoReminders() {
  const auto = await getAutomation();
  if (!auto.auto_reminders || !auto.reminder_days?.length || !whatsapp.isConnected()) return { sent: 0 };
  const { rows } = await Q(pool, 
    `SELECT i.id, (${TODAY_SQL} - i.due_date) AS late
     FROM app.immo_installments i
     JOIN app.immo_leases l ON l.id = i.lease_id
     JOIN app.immo_tenants t ON t.id = l.tenant_id
     WHERE i.status = 'EN_RETARD' AND l.status IN ('ACTIF','PREAVIS','RESILIE') AND t.whatsapp_opt_in
       AND (${TODAY_SQL} - i.due_date) = ANY($1::int[])
       AND NOT EXISTS (SELECT 1 FROM app.immo_reminders r WHERE r.installment_id = i.id AND r.kind = 'AUTO'
                       AND r.level = (${TODAY_SQL} - i.due_date))`,
    [auto.reminder_days]
  );
  let sent = 0;
  for (const r of rows) {
    const res = await sendReminder(r.id, { kind: 'AUTO', level: Number(r.late) }, { name: 'Relance automatique' });
    if (res.ok) sent++;
  }
  return { sent };
}

// ── Automatisation (cron horaire, idempotente) ───────────────────────────────
let running = false;
async function runAutomation({ force = false } = {}) {
  if (running) return { skipped: 'déjà en cours' };
  running = true;
  const report = {};
  try {
    // 1. Baux tacites prolongés ; préavis arrivés à terme clôturés
    const leases = await Q(pool, `SELECT * FROM app.immo_leases WHERE status = 'ACTIF' AND tacit_renewal AND end_date <= ${TODAY_SQL} + 31`);
    for (const l of leases.rows) await tx((c) => extendLease(c, l));
    const ended = await Q(pool, 
      `UPDATE app.immo_leases SET status = 'RESILIE', updated_at = now()
       WHERE status = 'PREAVIS' AND exit_date <= ${TODAY_SQL} RETURNING unit_id`
    );
    for (const e of ended.rows) await Q(pool, `UPDATE app.immo_units SET status = 'LIBRE', updated_at = now() WHERE id = $1`, [e.unit_id]);
    const finished = await Q(pool, 
      `UPDATE app.immo_leases SET status = 'TERMINE', updated_at = now()
       WHERE status = 'ACTIF' AND NOT tacit_renewal AND end_date < ${TODAY_SQL} RETURNING unit_id`
    );
    for (const e of finished.rows) await Q(pool, `UPDATE app.immo_units SET status = 'LIBRE', updated_at = now() WHERE id = $1`, [e.unit_id]);
    report.extended = leases.rowCount;
    report.closed = ended.rowCount + finished.rowCount;

    // 2. Statuts (retards)
    const c = await pool.connect();
    try { await refreshStatuses(c, `status <> 'PAYEE' AND status <> 'ANNULEE'`); } finally { c.release(); }

    // 3. Envois WhatsApp à partir de l'heure choisie
    const auto = await getAutomation();
    const hour = Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Africa/Dakar' }));
    if (force || hour >= auto.send_hour) {
      report.invoices = await sendDueInvoices();
      report.reminders = await sendAutoReminders();
    }
    // 4. Reçus non partis (WhatsApp déconnecté au moment de l'encaissement)
    if (auto.auto_receipt && whatsapp.isConnected()) {
      const pend = await Q(pool, 
        `SELECT id FROM app.immo_payments WHERE receipt_sent_at IS NULL AND cancelled_at IS NULL
           AND receipt_send_attempts BETWEEN 1 AND $1 AND created_at > now() - interval '7 days'`, [MAX_SEND_ATTEMPTS - 1]
      );
      let ok = 0;
      for (const p of pend.rows) if ((await sendReceipt(p.id, { actor: 'Envoi automatique' })).ok) ok++;
      report.receipts_retried = ok;
    }
    return report;
  } catch (e) {
    if (e.code === '42P01') return { skipped: 'tables absentes (migration 20261206_immobilier.sql non passée)' };
    throw e;
  } finally {
    running = false;
  }
}

module.exports = {
  HttpError, tx, TODAY_SQL, STATUS_SQL, OPEN_LEASE,
  getCompany, getAutomation, saveSettings,
  loadLeaseCtx, loadInstallmentCtx, loadPaymentCtx, refreshStatuses,
  invoicePdf, receiptPdf,
  previewSchedule, createLease, updateLease, terminateLease, setLeasePaused,
  sendInvoice, sendDueInvoices, recordPayment, sendReceipt, cancelPayment,
  reminderPreview, sendReminder, runAutomation,
};
