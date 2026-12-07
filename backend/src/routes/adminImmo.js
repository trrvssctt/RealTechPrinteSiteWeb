// ─────────────────────────────────────────────────────────────────────────────
// API gestion immobilière (Al Bouraq Construction) : /api/admin/immo
// Réservée aux administrateurs.
// ─────────────────────────────────────────────────────────────────────────────
const express = require('express');
const pool = require('../config/db');
const adminAuth = require('../middleware/adminAuth');
const immo = require('../services/immo/immoService');
const charges = require('../services/immo/chargeService');
const whatsapp = require('../services/whatsappService');
const { logActivity } = require('../services/activityService');

const router = express.Router();
router.use(adminAuth);

// Nom de l'auteur (journal d'activité)
router.use(async (req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT full_name, email FROM app.users WHERE id = $1', [req.user.id]);
    req.user.name = rows[0]?.full_name || rows[0]?.email || 'Administrateur';
    next();
  } catch (e) { next(e); }
});

const pgTypes = require('pg').types;
const immoTypes = { getTypeParser: (oid, f) => (oid === 1082 ? (v) => v : pgTypes.getTypeParser(oid, f)) };
const q = (text, values) => pool.query({ text, values, types: immoTypes });

// Erreurs métier → statut HTTP ; contraintes SQL → message lisible
const wrap = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (e instanceof immo.HttpError) return res.status(e.status).json({ error: e.message });
    if (e.code === '42P01') return res.status(503).json({ error: 'Module immobilier non installé : exécutez backend/sql/20261206_immobilier.sql' });
    if (e.code === '23505') return res.status(409).json({ error: 'Cet élément existe déjà (référence en double)' });
    if (e.code === '22P02') return res.status(400).json({ error: 'Identifiant invalide' });
    next(e);
  }
};

const str = (v, max = 300) => (v == null || v === '' ? null : String(v).trim().slice(0, max));
const num = (v) => (v == null || v === '' ? null : Number(v));
const sendPdf = (res, { buffer, filename }, download) => {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename="${filename}"`);
  res.send(buffer);
};

// ── Tableau de bord ─────────────────────────────────────────────────────────
router.get('/dashboard', wrap(async (req, res) => {
  const T = immo.TODAY_SQL;
  const [month, occ, aging, recent, upcoming, series, sendIssues] = await Promise.all([
    q(`SELECT
         COALESCE(sum(amount_due) FILTER (WHERE status <> 'ANNULEE'), 0) AS expected,
         COALESCE(sum(amount_due - amount_paid) FILTER (WHERE status NOT IN ('ANNULEE','PAYEE')), 0) AS remaining,
         min(due_date) FILTER (WHERE status NOT IN ('ANNULEE','PAYEE') AND due_date >= ${T}) AS next_due
       FROM app.immo_installments
       WHERE date_trunc('month', due_date) = date_trunc('month', ${T})`),
    q(`SELECT count(*) FILTER (WHERE deleted_at IS NULL) AS units,
              count(*) FILTER (WHERE deleted_at IS NULL AND status = 'OCCUPE') AS occupied,
              count(*) FILTER (WHERE deleted_at IS NULL AND status = 'LIBRE') AS free,
              count(*) FILTER (WHERE deleted_at IS NULL AND status = 'TRAVAUX') AS works,
              (SELECT count(*) FROM app.immo_properties WHERE deleted_at IS NULL) AS properties
       FROM app.immo_units`),
    q(`SELECT CASE WHEN ${T} - due_date <= 30 THEN '0-30' WHEN ${T} - due_date <= 60 THEN '31-60'
                   WHEN ${T} - due_date <= 90 THEN '61-90' ELSE '90+' END AS bucket,
              sum(i.amount_due - i.amount_paid) AS amount, count(DISTINCT l.tenant_id) AS tenants
       FROM app.immo_installments i JOIN app.immo_leases l ON l.id = i.lease_id
       WHERE i.status = 'EN_RETARD' GROUP BY 1`),
    q(`SELECT p.id, p.receipt_number, p.amount, p.method, p.paid_at, t.full_name, u.reference AS unit_ref, pr.name AS property_name
       FROM app.immo_payments p JOIN app.immo_leases l ON l.id = p.lease_id
       JOIN app.immo_tenants t ON t.id = l.tenant_id JOIN app.immo_units u ON u.id = l.unit_id
       JOIN app.immo_properties pr ON pr.id = u.property_id
       WHERE p.cancelled_at IS NULL ORDER BY p.paid_at DESC LIMIT 6`),
    q(`SELECT i.id, i.label, i.due_date, i.amount_due, i.amount_paid, i.status, i.invoice_number, i.invoice_sent_at,
              l.id AS lease_id, t.full_name, u.reference AS unit_ref, pr.name AS property_name
       FROM app.immo_installments i JOIN app.immo_leases l ON l.id = i.lease_id
       JOIN app.immo_tenants t ON t.id = l.tenant_id JOIN app.immo_units u ON u.id = l.unit_id
       JOIN app.immo_properties pr ON pr.id = u.property_id
       WHERE i.status NOT IN ('PAYEE','ANNULEE') AND i.due_date <= ${T} + 30 AND l.status IN ('ACTIF','PREAVIS')
       ORDER BY i.due_date LIMIT 12`),
    q(`SELECT to_char(m, 'YYYY-MM') AS month,
              COALESCE((SELECT sum(amount) FROM app.immo_payments p WHERE p.cancelled_at IS NULL
                         AND date_trunc('month', p.paid_at AT TIME ZONE 'Africa/Dakar') = m), 0) AS collected,
              COALESCE((SELECT sum(amount_due) FROM app.immo_installments i WHERE i.status <> 'ANNULEE'
                         AND date_trunc('month', i.due_date) = m), 0) AS expected
       FROM generate_series(date_trunc('month', ${T}) - interval '5 months', date_trunc('month', ${T}), interval '1 month') m
       ORDER BY m`),
    q(`SELECT
         (SELECT count(*) FROM app.immo_installments WHERE invoice_send_error IS NOT NULL AND invoice_sent_at IS NULL AND status NOT IN ('PAYEE','ANNULEE')) AS invoices,
         (SELECT count(*) FROM app.immo_payments WHERE receipt_send_error IS NOT NULL AND receipt_sent_at IS NULL AND cancelled_at IS NULL) AS receipts`),
  ]);
  const collectedMonth = Number(series.rows[series.rows.length - 1]?.collected || 0);
  const collectedPrev = Number(series.rows[series.rows.length - 2]?.collected || 0);
  const buckets = { '0-30': { amount: 0, tenants: 0 }, '31-60': { amount: 0, tenants: 0 }, '61-90': { amount: 0, tenants: 0 }, '90+': { amount: 0, tenants: 0 } };
  for (const r of aging.rows) buckets[r.bucket] = { amount: Number(r.amount), tenants: Number(r.tenants) };
  const o = occ.rows[0];
  res.json({
    data: {
      month: {
        expected: Number(month.rows[0].expected),
        collected: collectedMonth,
        collected_prev: collectedPrev,
        remaining: Number(month.rows[0].remaining),
        next_due: month.rows[0].next_due,
      },
      occupancy: { properties: Number(o.properties), units: Number(o.units), occupied: Number(o.occupied), free: Number(o.free), works: Number(o.works) },
      arrears: { total: Object.values(buckets).reduce((s, b) => s + b.amount, 0), buckets },
      recent_payments: recent.rows,
      upcoming: upcoming.rows,
      series: series.rows.map((r) => ({ month: r.month, collected: Number(r.collected), expected: Number(r.expected) })),
      send_issues: { invoices: Number(sendIssues.rows[0].invoices), receipts: Number(sendIssues.rows[0].receipts) },
      whatsapp: { connected: whatsapp.isConnected(), status: whatsapp.getStatus().status },
    },
  });
}));

// ── Biens ───────────────────────────────────────────────────────────────────
const PROPERTY_TYPES = ['IMMEUBLE', 'CITE', 'VILLA', 'MAGASIN', 'TERRAIN', 'AUTRE'];

router.get('/properties', wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT p.*, count(u.id) AS units, count(u.id) FILTER (WHERE u.status = 'OCCUPE') AS occupied
     FROM app.immo_properties p LEFT JOIN app.immo_units u ON u.property_id = p.id AND u.deleted_at IS NULL
     WHERE p.deleted_at IS NULL GROUP BY p.id ORDER BY p.name`
  );
  res.json({ data: rows });
}));

router.post('/properties', wrap(async (req, res) => {
  const b = req.body || {};
  if (!str(b.name)) return res.status(400).json({ error: 'Nom du bien obligatoire' });
  const { rows } = await q(
    `INSERT INTO app.immo_properties (name, type, address, city, notes) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [str(b.name, 150), PROPERTY_TYPES.includes(b.type) ? b.type : 'IMMEUBLE', str(b.address), str(b.city, 80) || 'Dakar', str(b.notes, 2000)]
  );
  await logActivity({ company: 'albouraq', type: 'immo.property_created', title: `Nouveau bien : ${rows[0].name}`, entityType: 'immo_property', entityId: rows[0].id, actor: req.user.name });
  res.status(201).json({ data: rows[0] });
}));

router.put('/properties/:id', wrap(async (req, res) => {
  const b = req.body || {};
  if (!str(b.name)) return res.status(400).json({ error: 'Nom du bien obligatoire' });
  const { rows } = await q(
    `UPDATE app.immo_properties SET name=$2, type=$3, address=$4, city=$5, notes=$6, updated_at=now()
     WHERE id=$1 AND deleted_at IS NULL RETURNING *`,
    [req.params.id, str(b.name, 150), PROPERTY_TYPES.includes(b.type) ? b.type : 'IMMEUBLE', str(b.address), str(b.city, 80) || 'Dakar', str(b.notes, 2000)]
  );
  if (!rows[0]) return res.status(404).json({ error: 'Bien introuvable' });
  res.json({ data: rows[0] });
}));

router.delete('/properties/:id', wrap(async (req, res) => {
  const busy = await q(
    `SELECT 1 FROM app.immo_leases l JOIN app.immo_units u ON u.id = l.unit_id
     WHERE u.property_id = $1 AND l.status = ANY($2) LIMIT 1`, [req.params.id, immo.OPEN_LEASE]
  );
  if (busy.rows[0]) return res.status(409).json({ error: 'Ce bien a des baux en cours : résiliez-les avant de le supprimer' });
  await q('UPDATE app.immo_units SET deleted_at = now() WHERE property_id = $1 AND deleted_at IS NULL', [req.params.id]);
  await q('UPDATE app.immo_properties SET deleted_at = now() WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
}));

// ── Lots ────────────────────────────────────────────────────────────────────
const UNIT_TYPES = ['STUDIO', 'APPARTEMENT', 'VILLA', 'MAISON', 'LOCAL', 'BUREAU', 'MAGASIN', 'CHAMBRE', 'AUTRE'];
const UNIT_STATUS = ['LIBRE', 'OCCUPE', 'TRAVAUX', 'RESERVE'];

router.get('/units', wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT u.*, p.name AS property_name,
            l.id AS lease_id, l.reference AS lease_reference, l.status AS lease_status, l.rent_amount AS lease_rent,
            t.id AS tenant_id, t.full_name AS tenant_name, t.phone AS tenant_phone
     FROM app.immo_units u
     JOIN app.immo_properties p ON p.id = u.property_id
     LEFT JOIN app.immo_leases l ON l.unit_id = u.id AND l.status = ANY($2)
     LEFT JOIN app.immo_tenants t ON t.id = l.tenant_id
     WHERE u.deleted_at IS NULL AND ($1::uuid IS NULL OR u.property_id = $1)
     ORDER BY p.name, u.reference`,
    [req.query.property_id || null, immo.OPEN_LEASE]
  );
  res.json({ data: rows });
}));

function unitParams(b) {
  return [
    str(b.reference, 40), UNIT_TYPES.includes(b.type) ? b.type : 'APPARTEMENT', num(b.rooms), num(b.surface), str(b.floor, 40),
    Math.max(0, Math.round(num(b.rent_ref) || 0)), Math.max(0, Math.round(num(b.charges_ref) || 0)),
    UNIT_STATUS.includes(b.status) ? b.status : 'LIBRE', str(b.status_note, 200), str(b.notes, 2000),
  ];
}

router.post('/units', wrap(async (req, res) => {
  const b = req.body || {};
  if (!b.property_id || !str(b.reference)) return res.status(400).json({ error: 'Bien et référence du lot obligatoires' });
  const { rows } = await q(
    `INSERT INTO app.immo_units (property_id, reference, type, rooms, surface, floor, rent_ref, charges_ref, status, status_note, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [b.property_id, ...unitParams(b)]
  );
  res.status(201).json({ data: rows[0] });
}));

router.put('/units/:id', wrap(async (req, res) => {
  const b = req.body || {};
  if (!str(b.reference)) return res.status(400).json({ error: 'Référence du lot obligatoire' });
  const p = unitParams(b);
  // Le statut OCCUPE est piloté par les baux : on ne le force pas à la main
  const lease = await q(`SELECT 1 FROM app.immo_leases WHERE unit_id = $1 AND status = ANY($2)`, [req.params.id, immo.OPEN_LEASE]);
  if (lease.rows[0]) p[7] = 'OCCUPE';
  else if (p[7] === 'OCCUPE') p[7] = 'LIBRE';
  const { rows } = await q(
    `UPDATE app.immo_units SET reference=$2, type=$3, rooms=$4, surface=$5, floor=$6, rent_ref=$7, charges_ref=$8,
       status=$9, status_note=$10, notes=$11, updated_at=now() WHERE id=$1 AND deleted_at IS NULL RETURNING *`,
    [req.params.id, ...p]
  );
  if (!rows[0]) return res.status(404).json({ error: 'Lot introuvable' });
  res.json({ data: rows[0] });
}));

router.delete('/units/:id', wrap(async (req, res) => {
  const busy = await q(`SELECT 1 FROM app.immo_leases WHERE unit_id = $1 AND status = ANY($2)`, [req.params.id, immo.OPEN_LEASE]);
  if (busy.rows[0]) return res.status(409).json({ error: 'Ce lot a un bail en cours' });
  await q('UPDATE app.immo_units SET deleted_at = now() WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
}));

// ── Locataires ──────────────────────────────────────────────────────────────
const TENANT_FIELDS = ['full_name', 'phone', 'phone2', 'email', 'id_type', 'id_number', 'id_doc_url', 'address', 'profession',
  'employer', 'guarantor_name', 'guarantor_phone', 'emergency_contact', 'notes'];

function tenantValues(b) {
  return TENANT_FIELDS.map((k) => (k === 'id_type'
    ? (['CNI', 'PASSEPORT', 'CARTE_CONSULAIRE', 'AUTRE'].includes(b.id_type) ? b.id_type : 'CNI')
    : str(b[k], k === 'notes' ? 2000 : 200)));
}
function validateTenant(b) {
  if (!str(b.full_name)) return 'Nom du locataire obligatoire';
  if (String(b.phone || '').replace(/\D/g, '').length < 9) return 'Numéro WhatsApp du locataire invalide';
  return null;
}

router.get('/tenants', wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT t.*,
            l.id AS lease_id, l.reference AS lease_reference, l.status AS lease_status, l.rent_amount,
            u.reference AS unit_ref, p.name AS property_name,
            COALESCE((SELECT sum(i.amount_due - i.amount_paid) FROM app.immo_installments i JOIN app.immo_leases l2 ON l2.id = i.lease_id
                      WHERE l2.tenant_id = t.id AND i.status = 'EN_RETARD'), 0) AS balance_due,
            (SELECT max(${immo.TODAY_SQL} - i.due_date) FROM app.immo_installments i JOIN app.immo_leases l2 ON l2.id = i.lease_id
              WHERE l2.tenant_id = t.id AND i.status = 'EN_RETARD') AS days_late
     FROM app.immo_tenants t
     LEFT JOIN LATERAL (SELECT * FROM app.immo_leases x WHERE x.tenant_id = t.id ORDER BY (x.status = ANY($1)) DESC, x.start_date DESC LIMIT 1) l ON true
     LEFT JOIN app.immo_units u ON u.id = l.unit_id
     LEFT JOIN app.immo_properties p ON p.id = u.property_id
     WHERE t.deleted_at IS NULL
     ORDER BY t.full_name`,
    [immo.OPEN_LEASE]
  );
  res.json({ data: rows });
}));

router.get('/tenants/:id', wrap(async (req, res) => {
  const t = await q('SELECT * FROM app.immo_tenants WHERE id = $1 AND deleted_at IS NULL', [req.params.id]);
  if (!t.rows[0]) return res.status(404).json({ error: 'Locataire introuvable' });
  const leases = await q(
    `SELECT l.*, u.reference AS unit_ref, p.name AS property_name FROM app.immo_leases l
     JOIN app.immo_units u ON u.id = l.unit_id JOIN app.immo_properties p ON p.id = u.property_id
     WHERE l.tenant_id = $1 ORDER BY l.start_date DESC`, [req.params.id]
  );
  const payments = await q(
    `SELECT p.* FROM app.immo_payments p JOIN app.immo_leases l ON l.id = p.lease_id
     WHERE l.tenant_id = $1 ORDER BY p.paid_at DESC LIMIT 50`, [req.params.id]
  );
  res.json({ data: { ...t.rows[0], leases: leases.rows, payments: payments.rows } });
}));

router.post('/tenants', wrap(async (req, res) => {
  const b = req.body || {};
  const err = validateTenant(b);
  if (err) return res.status(400).json({ error: err });
  const { rows } = await q(
    `INSERT INTO app.immo_tenants (${TENANT_FIELDS.join(', ')}, whatsapp_opt_in)
     VALUES (${TENANT_FIELDS.map((_, i) => `$${i + 1}`).join(', ')}, $${TENANT_FIELDS.length + 1}) RETURNING *`,
    [...tenantValues(b), b.whatsapp_opt_in !== false]
  );
  res.status(201).json({ data: rows[0] });
}));

router.put('/tenants/:id', wrap(async (req, res) => {
  const b = req.body || {};
  const err = validateTenant(b);
  if (err) return res.status(400).json({ error: err });
  const { rows } = await q(
    `UPDATE app.immo_tenants SET ${TENANT_FIELDS.map((k, i) => `${k} = $${i + 2}`).join(', ')},
       whatsapp_opt_in = $${TENANT_FIELDS.length + 2}, updated_at = now()
     WHERE id = $1 AND deleted_at IS NULL RETURNING *`,
    [req.params.id, ...tenantValues(b), b.whatsapp_opt_in !== false]
  );
  if (!rows[0]) return res.status(404).json({ error: 'Locataire introuvable' });
  res.json({ data: rows[0] });
}));

router.delete('/tenants/:id', wrap(async (req, res) => {
  const busy = await q(`SELECT 1 FROM app.immo_leases WHERE tenant_id = $1 AND status = ANY($2)`, [req.params.id, immo.OPEN_LEASE]);
  if (busy.rows[0]) return res.status(409).json({ error: 'Ce locataire a un bail en cours' });
  await q('UPDATE app.immo_tenants SET deleted_at = now() WHERE id = $1', [req.params.id]);
  res.json({ ok: true });
}));

// ── Baux ────────────────────────────────────────────────────────────────────
router.get('/leases', wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT l.*, t.full_name AS tenant_name, t.phone AS tenant_phone, u.reference AS unit_ref, u.type AS unit_type,
            p.name AS property_name,
            COALESCE(sum(i.amount_due - i.amount_paid) FILTER (WHERE i.status = 'EN_RETARD'), 0) AS balance_due,
            max(${immo.TODAY_SQL} - i.due_date) FILTER (WHERE i.status = 'EN_RETARD') AS days_late,
            min(i.due_date) FILTER (WHERE i.status NOT IN ('PAYEE','ANNULEE')) AS next_due
     FROM app.immo_leases l
     JOIN app.immo_tenants t ON t.id = l.tenant_id
     JOIN app.immo_units u ON u.id = l.unit_id
     JOIN app.immo_properties p ON p.id = u.property_id
     LEFT JOIN app.immo_installments i ON i.lease_id = l.id
     WHERE ($1::text IS NULL OR l.status = $1)
     GROUP BY l.id, t.id, u.id, p.id
     ORDER BY (l.status = ANY($2)) DESC, p.name, u.reference`,
    [req.query.status || null, immo.OPEN_LEASE]
  );
  res.json({ data: rows });
}));

router.post('/leases/preview', wrap(async (req, res) => {
  res.json({ data: await immo.previewSchedule(req.body || {}) });
}));

router.post('/leases', wrap(async (req, res) => {
  const lease = await immo.createLease(req.body || {}, req.user);
  res.status(201).json({ data: lease });
}));

router.get('/leases/:id', wrap(async (req, res) => {
  const lease = await immo.loadLeaseCtx(req.params.id);
  const [inst, pays, rem] = await Promise.all([
    q(`SELECT * FROM app.immo_installments WHERE lease_id = $1 ORDER BY seq`, [req.params.id]),
    q(`SELECT p.*, u.full_name AS created_by_name,
              (SELECT json_agg(json_build_object('installment_id', a.installment_id, 'amount', a.amount, 'label', i.label))
                 FROM app.immo_payment_allocations a JOIN app.immo_installments i ON i.id = a.installment_id
                WHERE a.payment_id = p.id) AS allocations
       FROM app.immo_payments p LEFT JOIN app.users u ON u.id = p.created_by
       WHERE p.lease_id = $1 ORDER BY p.paid_at DESC`, [req.params.id]),
    q(`SELECT r.*, i.label FROM app.immo_reminders r JOIN app.immo_installments i ON i.id = r.installment_id
       WHERE i.lease_id = $1 ORDER BY r.created_at DESC LIMIT 30`, [req.params.id]),
  ]);
  // Factures d'eau / électricité : absentes tant que la migration 20261209 n'est pas passée
  const chargeShares = await charges.leaseShares(req.params.id).catch((e) => (e.code === '42P01' ? [] : Promise.reject(e)));
  res.json({ data: { ...lease, installments: inst.rows, payments: pays.rows, reminders: rem.rows, charges: chargeShares } });
}));

router.patch('/leases/:id', wrap(async (req, res) => {
  res.json({ data: await immo.updateLease(req.params.id, req.body || {}, req.user) });
}));

router.post('/leases/:id/terminate', wrap(async (req, res) => {
  res.json({ data: await immo.terminateLease(req.params.id, req.body || {}, req.user) });
}));
router.post('/leases/:id/pause', wrap(async (req, res) => res.json({ data: await immo.setLeasePaused(req.params.id, true, req.user) })));
router.post('/leases/:id/resume', wrap(async (req, res) => res.json({ data: await immo.setLeasePaused(req.params.id, false, req.user) })));

// ── Eau et électricité : facture du compteur répartie par personne ──────────
const wrapC = (fn) => wrap(async (req, res) => {
  try { await fn(req, res); } catch (e) {
    if (e.code === '42P01' || e.code === '42703') throw new immo.HttpError(503, 'Factures d\'eau et d\'électricité non installées : exécutez backend/sql/20261209_immo_charges.sql');
    throw e;
  }
});
router.get('/charges', wrapC(async (req, res) => {
  res.json({ data: await charges.listBills({ propertyId: req.query.property_id || null, kind: req.query.kind || null }) });
}));
router.get('/charges/prefill/:propertyId', wrapC(async (req, res) => res.json({ data: await charges.prefill(req.params.propertyId) })));
router.post('/charges', wrapC(async (req, res) => res.status(201).json({ data: await charges.createBill(req.body || {}, req.user) })));
router.get('/charges/:id', wrapC(async (req, res) => res.json({ data: await charges.getBill(req.params.id) })));
router.post('/charges/:id/cancel', wrapC(async (req, res) => res.json({ data: await charges.cancelBill(req.params.id, req.body?.reason, req.user) })));
router.post('/charge-shares/:id/pay', wrapC(async (req, res) => res.json({ data: await charges.setSharePaid(req.params.id, { paid: true, method: req.body?.method, paid_at: req.body?.paid_at }, req.user) })));
router.post('/charge-shares/:id/unpay', wrapC(async (req, res) => res.json({ data: await charges.setSharePaid(req.params.id, { paid: false }, req.user) })));
router.get('/charge-shares/:id/invoice.pdf', wrapC(async (req, res) => sendPdf(res, await charges.sharePdf(req.params.id), req.query.download === '1')));

// ── Échéances / factures de location ────────────────────────────────────────
router.get('/installments', wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT i.*, l.reference AS lease_reference, t.full_name AS tenant_name, t.phone AS tenant_phone,
            u.reference AS unit_ref, p.name AS property_name
     FROM app.immo_installments i
     JOIN app.immo_leases l ON l.id = i.lease_id
     JOIN app.immo_tenants t ON t.id = l.tenant_id
     JOIN app.immo_units u ON u.id = l.unit_id
     JOIN app.immo_properties p ON p.id = u.property_id
     WHERE ($1::text IS NULL OR i.status = $1)
       AND ($2::boolean IS NOT TRUE OR i.invoice_number IS NOT NULL)
       AND ($3::date IS NULL OR i.due_date >= $3) AND ($4::date IS NULL OR i.due_date <= $4)
     ORDER BY i.due_date DESC, t.full_name
     LIMIT 500`,
    [req.query.status || null, req.query.issued === '1', req.query.from || null, req.query.to || null]
  );
  res.json({ data: rows });
}));

router.get('/installments/:id/invoice.pdf', wrap(async (req, res) => {
  sendPdf(res, await immo.invoicePdf(req.params.id), req.query.download === '1');
}));

router.post('/installments/:id/send', wrap(async (req, res) => {
  const r = await immo.sendInvoice(req.params.id, { actor: req.user.name });
  if (!r.ok) return res.status(502).json({ error: r.error, data: r });
  res.json({ data: r });
}));

// ── Impayés et relances ─────────────────────────────────────────────────────
router.get('/arrears', wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT i.id, i.label, i.due_date, i.amount_due, i.amount_paid, i.invoice_number,
            (i.amount_due - i.amount_paid) AS remaining, (${immo.TODAY_SQL} - i.due_date) AS days_late,
            l.id AS lease_id, l.status AS lease_status, t.id AS tenant_id, t.full_name AS tenant_name, t.phone AS tenant_phone,
            u.reference AS unit_ref, p.name AS property_name,
            (SELECT count(*) FROM app.immo_reminders r WHERE r.installment_id = i.id AND r.status = 'sent') AS reminders_count,
            (SELECT max(created_at) FROM app.immo_reminders r WHERE r.installment_id = i.id AND r.status = 'sent') AS last_reminder_at
     FROM app.immo_installments i
     JOIN app.immo_leases l ON l.id = i.lease_id
     JOIN app.immo_tenants t ON t.id = l.tenant_id
     JOIN app.immo_units u ON u.id = l.unit_id
     JOIN app.immo_properties p ON p.id = u.property_id
     WHERE i.status = 'EN_RETARD'
     ORDER BY i.due_date`
  );
  res.json({ data: rows });
}));

router.get('/installments/:id/reminder-preview', wrap(async (req, res) => {
  res.json({ data: await immo.reminderPreview(req.params.id) });
}));

router.post('/installments/:id/remind', wrap(async (req, res) => {
  const r = await immo.sendReminder(req.params.id, { message: req.body?.message, attachInvoice: !!req.body?.attach_invoice }, req.user);
  if (!r.ok) return res.status(502).json({ error: r.error });
  res.json({ data: r });
}));

// Relance groupée : message par défaut personnalisé pour chaque locataire
router.post('/reminders/bulk', wrap(async (req, res) => {
  const ids = Array.isArray(req.body?.installment_ids) ? req.body.installment_ids.slice(0, 100) : [];
  if (!ids.length) return res.status(400).json({ error: 'Aucune échéance sélectionnée' });
  if (!whatsapp.isConnected()) return res.status(409).json({ error: "WhatsApp n'est pas connecté : scannez le QR code dans Admin › WhatsApp" });
  const results = [];
  for (const id of ids) {
    try {
      results.push({ id, ...(await immo.sendReminder(id, { attachInvoice: !!req.body?.attach_invoice }, req.user)) });
    } catch (e) {
      results.push({ id, ok: false, error: e.message });
    }
  }
  res.json({ data: { sent: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results } });
}));

// ── Encaissements / reçus ───────────────────────────────────────────────────
router.post('/payments', wrap(async (req, res) => {
  res.status(201).json({ data: await immo.recordPayment(req.body || {}, req.user) });
}));

router.get('/payments', wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT p.*, t.full_name AS tenant_name, u.reference AS unit_ref, pr.name AS property_name, l.reference AS lease_reference
     FROM app.immo_payments p
     JOIN app.immo_leases l ON l.id = p.lease_id
     JOIN app.immo_tenants t ON t.id = l.tenant_id
     JOIN app.immo_units u ON u.id = l.unit_id
     JOIN app.immo_properties pr ON pr.id = u.property_id
     WHERE ($1::date IS NULL OR p.paid_at >= $1) AND ($2::date IS NULL OR p.paid_at < $2::date + 1)
     ORDER BY p.paid_at DESC LIMIT 500`,
    [req.query.from || null, req.query.to || null]
  );
  res.json({ data: rows });
}));

router.get('/payments/:id/receipt.pdf', wrap(async (req, res) => {
  sendPdf(res, await immo.receiptPdf(req.params.id), req.query.download === '1');
}));

router.post('/payments/:id/send', wrap(async (req, res) => {
  const r = await immo.sendReceipt(req.params.id, { actor: req.user.name });
  if (!r.ok) return res.status(502).json({ error: r.error });
  res.json({ data: r });
}));

router.post('/payments/:id/cancel', wrap(async (req, res) => {
  res.json({ data: await immo.cancelPayment(req.params.id, req.body?.reason, req.user) });
}));

// ── Paramètres et automatisation ────────────────────────────────────────────
router.get('/settings', wrap(async (req, res) => {
  const [company, automation] = await Promise.all([immo.getCompany(), immo.getAutomation()]);
  res.json({ data: { company, automation, whatsapp: whatsapp.getStatus().status } });
}));

router.put('/settings', wrap(async (req, res) => {
  res.json({ data: await immo.saveSettings(req.body || {}) });
}));

router.post('/automation/run', wrap(async (req, res) => {
  res.json({ data: await immo.runAutomation({ force: true }) });
}));

module.exports = router;
