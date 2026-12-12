// ─────────────────────────────────────────────────────────────────────────────
// Portail employé : /api/portail
// Connexion par numéro de téléphone + code personnel (6 chiffres, envoyé sur
// WhatsApp par l'administration). Chaque employé ne voit que ses propres données.
// ─────────────────────────────────────────────────────────────────────────────
const express = require('express');
const bcrypt = require('bcrypt');
const { randomUUID } = require('crypto');
const rateLimit = require('express-rate-limit');
const pool = require('../config/db');
const hr = require('../services/hr/hrService');
const calc = require('../services/hr/hrCalc');
const { renderPayslipPdf, renderContractPdf } = require('../services/hr/hrPdf');
const workRouter = require('./portailWork');
const stockRouter = require('./portailStock');
const depensesRouter = require('./portailDepenses');

const router = express.Router();

const pgTypes = require('pg').types;
const dateTypes = { getTypeParser: (oid, f) => (oid === 1082 ? (v) => v : pgTypes.getTypeParser(oid, f)) };
const q = (text, values) => pool.query({ text, values, types: dateTypes });

const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
const digits = (s) => String(s || '').replace(/\D/g, '');
const ip = (req) => req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.headers['x-real-ip'] || req.socket?.remoteAddress || null;

const wrap = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (e instanceof hr.HttpError) return res.status(e.status).json({ error: e.message });
    if (e.code === '42P01') return res.status(503).json({ error: 'Espace employé pas encore disponible' });
    if (e.code === '22P02' || e.code === '22007' || e.code === '22008') return res.status(400).json({ error: 'Valeur invalide' });
    next(e);
  }
};

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Trop de tentatives. Réessayez dans 15 minutes.' },
  keyGenerator: (req) => `${req.ip}:${digits(req.body?.phone).slice(-9)}`,
});

// ── Connexion ───────────────────────────────────────────────────────────────
router.post('/login', loginLimiter, wrap(async (req, res) => {
  const phone = digits(req.body?.phone);
  const code = String(req.body?.code || '').trim();
  if (phone.length < 9 || !/^\d{4,8}$/.test(code)) return res.status(400).json({ error: 'Numéro et code personnel requis' });

  const { rows } = await q(
    `SELECT e.id AS employee_id, e.status AS emp_status, u.id, u.password_hash, u.is_active, u.failed_login_attempts, u.locked_until
     FROM app.hr_employees e JOIN app.users u ON u.id = e.user_id
     WHERE e.deleted_at IS NULL AND right(regexp_replace(e.phone, '\\D', '', 'g'), 9) = right($1, 9)
     ORDER BY (regexp_replace(e.phone, '\\D', '', 'g') = $1) DESC LIMIT 1`, [phone]);
  const u = rows[0];
  if (!u) {
    await bcrypt.hash('timing', 10);
    return res.status(401).json({ error: 'Numéro ou code incorrect' });
  }
  if (u.emp_status === 'SORTI' || u.is_active === false) return res.status(403).json({ error: "Accès désactivé. Contactez l'administration." });
  if (u.locked_until && new Date(u.locked_until) > new Date()) {
    const m = Math.ceil((new Date(u.locked_until) - new Date()) / 60000);
    return res.status(429).json({ error: `Trop d'essais. Réessayez dans ${m} minute(s).` });
  }
  if (!(await bcrypt.compare(code, u.password_hash || ''))) {
    const attempts = (u.failed_login_attempts || 0) + 1;
    const lock = attempts >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60000) : null;
    await q('UPDATE app.users SET failed_login_attempts = $2, locked_until = $3 WHERE id = $1', [u.id, lock ? 0 : attempts, lock]);
    if (lock) return res.status(429).json({ error: `Trop d'essais. Accès bloqué ${LOCK_MINUTES} minutes.` });
    return res.status(401).json({ error: 'Numéro ou code incorrect' });
  }
  // « Rester connecté » : 30 jours, sinon 12 heures
  const token = randomUUID();
  const expires = new Date(Date.now() + (req.body?.remember ? 30 * 24 : 12) * 3600 * 1000);
  await q('INSERT INTO app.sessions (id, user_id, expires_at, ip_address, user_agent) VALUES ($1, $2, $3, $4, $5)',
    [token, u.id, expires, ip(req), req.headers['user-agent'] || null]);
  await q('UPDATE app.users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = now(), last_login_ip = $2 WHERE id = $1', [u.id, ip(req)]);
  res.json({ token, expires_at: expires });
}));

// ── Session employé ─────────────────────────────────────────────────────────
async function employeeAuth(req, res, next) {
  try {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    if (!m) return res.status(401).json({ error: 'Connexion requise' });
    const { rows } = await q(
      `SELECT s.expires_at, u.id AS user_id, u.is_active, e.id, e.status
       FROM app.sessions s JOIN app.users u ON u.id = s.user_id
       JOIN app.hr_employees e ON e.user_id = u.id AND e.deleted_at IS NULL
       WHERE s.id = $1`, [m[1]]);
    const s = rows[0];
    if (!s) return res.status(401).json({ error: 'Session invalide' });
    if ((s.expires_at && new Date(s.expires_at) < new Date()) || !s.is_active || s.status === 'SORTI') {
      await q('DELETE FROM app.sessions WHERE id = $1', [m[1]]);
      return res.status(401).json({ error: 'Session expirée' });
    }
    req.token = m[1];
    req.employeeId = s.id;
    req.userId = s.user_id;
    next();
  } catch (e) {
    if (e.code === '42P01') return res.status(503).json({ error: 'Espace employé pas encore disponible' });
    next(e);
  }
}
router.use(employeeAuth);
const self = (req) => ({ self: true, id: req.userId });

router.post('/logout', wrap(async (req, res) => {
  await q('DELETE FROM app.sessions WHERE id = $1', [req.token]);
  res.json({ ok: true });
}));

// Accueil : identité, pointage du jour, bilan du mois, solde de congés
router.get('/me', wrap(async (req, res) => {
  const d = await hr.employeeDetail(req.employeeId);
  const s = await hr.getSettings();
  const today = hr.todayDakar();
  const att = d.attendance.find((a) => String(a.day) === today) || null;
  const pending = [...d.leaves, ...d.overtime, ...d.advances].filter((x) => x.status === 'EN_ATTENTE').length;
  const activeAdvance = d.advances.find((a) => a.status === 'EN_COURS' && a.kind !== 'RETENUE') || null;
  const { can_work } = await workAccess(req);
  res.json({
    data: {
      can_work,
      id: d.id, matricule: d.matricule, first_name: d.first_name, last_name: d.last_name, phone: d.phone, email: d.email,
      position: d.position, department: d.department, company: d.company, company_name: s.companies[d.company]?.name,
      hire_date: d.hire_date, address: d.address, emergency_name: d.emergency_name, emergency_phone: d.emergency_phone,
      pay_method: d.pay_method, pay_account: d.pay_account, photo_url: d.photo_url,
      today: {
        day: today, workday: calc.isWorkday(today, s), clock_in: att?.clock_in || null, clock_out: att?.clock_out || null,
        late_minutes: att?.late_minutes || 0, on_leave: d.leaves.find((l) => l.status === 'VALIDEE' && l.kind !== 'JUSTIFICATION' && l.start_date <= today && l.end_date >= today)?.kind || null,
      },
      hours: { start: s.work_start, end: s.work_end, tolerance: s.late_tolerance, break_minutes: s.break_minutes },
      month: d.month, balance: d.balance, pending,
      contract: d.contract ? {
        id: d.contract.id, reference: d.contract.reference, contract_type: d.contract.contract_type, position: d.contract.position,
        start_date: d.contract.start_date, end_date: d.contract.end_date, trial_end: d.contract.trial_end, status: d.contract.status,
        base_salary: d.contract.base_salary, weekly_hours: d.contract.weekly_hours, allowances: d.contract.allowances,
      } : null,
      advance: activeAdvance && { amount: activeAdvance.amount, repaid: activeAdvance.repaid, monthly: activeAdvance.monthly, months: activeAdvance.months, kind: activeAdvance.kind },
      advance_max: d.contract ? Math.floor((Number(d.contract.base_salary) * s.advance_max_pct) / 100) : 0,
      last_payslip: d.payslips.find((p) => p.run_status !== 'BROUILLON') || null,
      pay_day: s.pay_day,
    },
  });
}));

// ── Application des employés : accueil, notifications ─────────────────────
// « Travail » (ventes, stock…) : comptes au rôle employé de RealTech Print.
// Les autres (Al Bouraq, atelier sans compte) n'ont que leur espace personnel.
async function workAccess(req) {
  const { rows } = await q(
    `SELECT e.company, COALESCE(array_agg(lower(r.name)) FILTER (WHERE r.name IS NOT NULL), '{}') AS roles
       FROM app.hr_employees e
       LEFT JOIN app.user_roles ur ON ur.user_id = e.user_id
       LEFT JOIN app.roles r ON r.id = ur.role_id
      WHERE e.id = $1 GROUP BY e.company`, [req.employeeId]);
  const r = rows[0] || { roles: [], company: null };
  const staff = r.roles.some((x) => ['admin', 'employe', 'employé', 'employee', 'staff'].includes(x));
  return { can_work: staff && r.company === 'realtech', roles: r.roles };
}

// Ventes, clients, factures… : réservé aux comptes « travail »
router.use('/work', (req, res, next) => {
  workAccess(req).then(({ can_work }) => (can_work ? next() : res.status(403).json({ error: 'Réservé au personnel de RealTech Print' })), next);
}, workRouter, stockRouter, depensesRouter);

const LEAVE_LABEL = { ANNUEL: 'Congé annuel', MALADIE: 'Congé maladie', MATERNITE: 'Congé maternité', PERMISSION: 'Permission', SANS_SOLDE: 'Congé sans solde', JUSTIFICATION: 'Justification' };
const STAFF_LABEL = { order_cancel: 'Annulation de vente', product_delete: 'Suppression de produit', inventory: "Correction d'inventaire" };
const PAID_SQL = `COALESCE((SELECT sum(p.amount) FROM app.payments p WHERE p.order_id = o.id AND p.status = 'paid'), 0)`;
const UNDELIVERED_SQL = `COALESCE(o.metadata->'delivery'->>'delivery_status', 'none') <> 'full'`;
const DAY_SQL = `(now() AT TIME ZONE 'Africa/Dakar')::date`;
const dayFr = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });

// Ce qui attend une réponse du patron (congés, heures sup, avances, dépenses)
async function myPending(req) {
  const { rows } = await q(
    `SELECT * FROM (
       SELECT 'leave' AS kind, kind AS sub, start_date::text AS day, NULL::numeric AS amount, created_at FROM app.hr_leaves WHERE employee_id = $1 AND status = 'EN_ATTENTE'
       UNION ALL SELECT 'overtime', NULL, day::text, NULL, created_at FROM app.hr_overtime WHERE employee_id = $1 AND status = 'EN_ATTENTE'
       UNION ALL SELECT 'advance', kind, NULL, amount, created_at FROM app.hr_advances WHERE employee_id = $1 AND status = 'EN_ATTENTE'
       UNION ALL SELECT 'depense', categorie, NULL, montant, created_at FROM app.depenses WHERE created_by = $2 AND statut = 'en_attente'
       ${await workRouter.hasRequests() ? `UNION ALL SELECT 'staff', kind, NULL, NULL, created_at FROM app.staff_requests WHERE requested_by = $2 AND status = 'EN_ATTENTE'` : ''}
     ) x ORDER BY created_at`, [req.employeeId, req.userId]);
  const label = (x) => x.kind === 'leave' ? `${LEAVE_LABEL[x.sub] || 'Congé'} du ${dayFr(x.day)}`
    : x.kind === 'overtime' ? `Heures sup du ${dayFr(x.day)}`
      : x.kind === 'advance' ? `${x.sub === 'PRET' ? 'Prêt' : 'Avance'} de ${Number(x.amount).toLocaleString('fr-FR')} F`
        : x.kind === 'staff' ? (STAFF_LABEL[x.sub] || 'Demande')
          : `Dépense de ${Number(x.amount).toLocaleString('fr-FR')} F`;
  return { count: rows.length, first: rows[0] ? label(rows[0]).replace(/[\u202f\u00a0]/g, ' ') : null };
}

router.get('/home', wrap(async (req, res) => {
  const access = await workAccess(req);
  const pending = await myPending(req);
  if (!access.can_work) return res.json({ data: { ...access, pending } });
  const [deliver, collect, stock, mine] = await Promise.all([
    q(`SELECT count(*)::int AS n, (array_agg(COALESCE(NULLIF(o.metadata->'customer'->>'name', ''), 'Client de passage') ORDER BY o.placed_at))[1:3] AS names
         FROM app.orders o WHERE o.status IN ('pending','in_progress') AND ${UNDELIVERED_SQL}`),
    q(`SELECT count(*)::int AS n, COALESCE(sum(due), 0) AS due FROM (
         SELECT o.total_amount - ${PAID_SQL} AS due FROM app.orders o WHERE o.status <> 'cancelled') x WHERE due > 0.5`),
    q(`SELECT count(*)::int AS n, count(*) FILTER (WHERE stock <= 0)::int AS out
         FROM app.products WHERE deleted_at IS NULL AND is_active AND stock <= COALESCE(threshold, 5)`),
    q(`SELECT (SELECT count(*) FROM app.orders o WHERE o.created_by = $1 AND o.status <> 'cancelled' AND (o.placed_at AT TIME ZONE 'Africa/Dakar')::date = ${DAY_SQL})::int AS sales,
              (SELECT COALESCE(sum(o.total_amount), 0) FROM app.orders o WHERE o.created_by = $1 AND o.status <> 'cancelled' AND (o.placed_at AT TIME ZONE 'Africa/Dakar')::date = ${DAY_SQL}) AS sold,
              (SELECT COALESCE(sum(p.amount), 0) FROM app.payments p WHERE p.created_by = $1 AND p.status = 'paid' AND (p.created_at AT TIME ZONE 'Africa/Dakar')::date = ${DAY_SQL}) AS collected`, [req.userId]),
  ]);
  res.json({
    data: {
      ...access, pending,
      to_deliver: { count: deliver.rows[0].n, names: deliver.rows[0].names || [] },
      to_collect: { count: collect.rows[0].n, due: Number(collect.rows[0].due) },
      low_stock: { count: stock.rows[0].n, out: stock.rows[0].out },
      today: { sales: mine.rows[0].sales, sold: Number(mine.rows[0].sold), collected: Number(mine.rows[0].collected) },
    },
  });
}));

// Notifications : réponses du patron (30 derniers jours), commandes à livrer, ruptures
router.get('/notifications', wrap(async (req, res) => {
  const access = await workAccess(req);
  const out = [];
  const { rows: hrRows } = await q(
    `SELECT 'leave' AS kind, id, kind AS sub, start_date::text AS a, end_date::text AS b, NULL::numeric AS amount, status, decision_note, decided_at FROM app.hr_leaves
       WHERE employee_id = $1 AND decided_at > now() - interval '30 days' AND status IN ('VALIDEE','REFUSEE')
     UNION ALL SELECT 'overtime', id, NULL, day::text, NULL, NULL, status, decision_note, decided_at FROM app.hr_overtime
       WHERE employee_id = $1 AND decided_at > now() - interval '30 days' AND status IN ('VALIDEE','REFUSEE')
     UNION ALL SELECT 'advance', id, kind, NULL, NULL, amount, status, decision_note, decided_at FROM app.hr_advances
       WHERE employee_id = $1 AND decided_at > now() - interval '30 days' AND status IN ('EN_COURS','REMBOURSEE','REFUSEE') AND kind <> 'RETENUE'
     UNION ALL SELECT 'depense', id, categorie, description, NULL, montant, statut, commentaire_admin, validated_at FROM app.depenses
       WHERE created_by = $2 AND validated_at > now() - interval '30 days' AND statut IN ('valide','rejete') AND validated_by IS DISTINCT FROM created_by`,
    [req.employeeId, req.userId]);
  for (const r of hrRows) {
    const ok = !['REFUSEE', 'rejete'].includes(r.status);
    const note = r.decision_note ? ` : « ${r.decision_note} »` : '';
    const money = r.amount != null ? `${Number(r.amount).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ')} F` : '';
    const what = r.kind === 'leave' ? `${LEAVE_LABEL[r.sub] || 'Congé'} du ${dayFr(r.a)}${r.b && r.b !== r.a ? ` au ${dayFr(r.b)}` : ''}`
      : r.kind === 'overtime' ? `Heures sup du ${dayFr(r.a)}`
        : r.kind === 'advance' ? `${r.sub === 'PRET' ? 'Prêt' : 'Avance'} de ${money}`
          : `${r.a || r.sub || 'Dépense'} · ${money}`;
    // Libellés accordés : « Congé accepté », « Avance acceptée », « Heures sup acceptées »…
    const head = r.kind === 'leave' ? (r.sub === 'JUSTIFICATION' ? ['Justification acceptée', 'Justification refusée'] : ['Congé accepté', 'Congé refusé'])
      : r.kind === 'overtime' ? ['Heures sup acceptées', 'Heures sup refusées']
        : r.kind === 'advance' ? (r.sub === 'PRET' ? ['Prêt accepté', 'Prêt refusé'] : ['Avance acceptée', 'Avance refusée'])
          : ['Dépense validée', 'Dépense refusée'];
    out.push({
      id: `${r.kind}:${r.id}`, kind: r.kind, tone: ok ? 'green' : 'red', at: r.decided_at,
      title: head[ok ? 0 : 1],
      body: ok ? `${what} : ${head[0].split(' ').pop()} par le patron.` : `${what}${note || ` : ${head[1].split(' ').pop()} par le patron.`}`,
      link: r.kind === 'depense' ? '/equipe/moi/depenses' : '/equipe/moi/demandes',
    });
  }
  // Remises d'espèces confirmées par le patron (phase 4 : app.cash_handovers)
  const { rows: cash } = await q(
    `SELECT id, amount, created_at FROM app.cash_handovers WHERE user_id = $1 AND created_at > now() - interval '30 days'`, [req.userId])
    .catch((e) => (e.code === '42P01' ? { rows: [] } : Promise.reject(e)));
  for (const h of cash) {
    out.push({
      id: `cash:${h.id}`, kind: 'cash', tone: 'green', at: h.created_at, title: 'Remise d\'espèces confirmée',
      body: `Le patron a compté et reçu ${Number(h.amount).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ')} F.`, link: null,
    });
  }
  if (await workRouter.hasRequests()) {
    const { rows: st } = await q(
      `SELECT r.id, r.kind, r.entity_id, r.status, r.decision_note, r.decided_at, r.payload FROM app.staff_requests r
        WHERE r.requested_by = $1 AND r.decided_at > now() - interval '30 days' AND r.status IN ('VALIDEE','REFUSEE')`, [req.userId]);
    for (const r of st) {
      const ok = r.status === 'VALIDEE';
      const head = { order_cancel: ['Annulation acceptée', 'Annulation refusée'], product_delete: ['Suppression acceptée', 'Suppression refusée'], inventory: ['Inventaire validé', 'Inventaire refusé'] }[r.kind] || ['Demande acceptée', 'Demande refusée'];
      const what = r.kind === 'order_cancel' ? `Vente CMD-${r.entity_id.slice(0, 8).toUpperCase()}${r.payload?.client ? ` · ${r.payload.client}` : ''}`
        : r.kind === 'product_delete' ? `Suppression de ${r.payload?.name || 'produit'}`
          : r.kind === 'inventory' ? `Inventaire « ${r.payload?.label || ''} »` : (STAFF_LABEL[r.kind] || 'Demande');
      // Inventaire validé en partie : la note dit combien d'écarts ont été acceptés
      const okText = r.kind === 'inventory' ? (r.decision_note ? `validé en partie (${r.decision_note}).` : 'stock corrigé par le patron.') : 'acceptée par le patron.';
      out.push({
        id: `staff:${r.id}`, kind: 'staff', tone: ok ? 'green' : 'red', at: r.decided_at, title: head[ok ? 0 : 1],
        body: ok ? `${what} : ${okText}` : `${what}${r.decision_note ? ` : « ${r.decision_note} »` : ' : refusée par le patron.'}`,
        link: r.kind === 'order_cancel' ? `/equipe/ventes/commande/${r.entity_id}`
          : r.kind === 'product_delete' && !ok ? `/equipe/stock/produit/${r.entity_id}`
            : r.kind === 'inventory' ? `/equipe/stock/inventaire/${r.entity_id}` : '/equipe/moi/demandes',
      });
    }
  }
  if (access.can_work) {
    const [orders, low] = await Promise.all([
      q(`SELECT o.id, o.placed_at, COALESCE(NULLIF(o.metadata->'customer'->>'name', ''), 'Client de passage') AS client
           FROM app.orders o WHERE o.status IN ('pending','in_progress') AND ${UNDELIVERED_SQL} ORDER BY o.placed_at DESC LIMIT 20`),
      q(`SELECT id, name, stock, updated_at FROM app.products
          WHERE deleted_at IS NULL AND is_active AND stock <= COALESCE(threshold, 5) ORDER BY stock, name LIMIT 20`),
    ]);
    orders.rows.forEach((o) => out.push({
      id: `order:${o.id}`, kind: 'order', tone: 'blue', at: o.placed_at,
      title: 'Commande à livrer', body: `CMD-${o.id.slice(0, 8).toUpperCase()} · ${o.client} attend sa livraison.`, link: `/equipe/ventes/commande/${o.id}`,
    }));
    low.rows.forEach((p) => out.push({
      id: `stock:${p.id}:${p.stock}`, kind: 'stock', tone: 'orange', at: p.updated_at,
      title: p.stock <= 0 ? 'Rupture de stock' : 'Stock bas', body: p.stock <= 0 ? `${p.name} : plus aucune unité.` : `${p.name} : plus que ${p.stock} unité${p.stock > 1 ? 's' : ''}.`, link: `/equipe/stock/produit/${p.id}`,
    }));
  }
  out.sort((a, b) => new Date(b.at) - new Date(a.at));
  res.json({ data: out.slice(0, 60) });
}));

// ── Pointage ────────────────────────────────────────────────────────────────
router.post('/clock-in', wrap(async (req, res) => res.status(201).json({ data: await hr.clockIn(req.employeeId, 'portail') })));
router.post('/clock-out', wrap(async (req, res) => res.json({ data: await hr.clockOut(req.employeeId) })));
router.get('/attendance', wrap(async (req, res) => {
  const period = /^\d{4}-\d{2}$/.test(req.query.period || '') ? req.query.period : hr.todayDakar().slice(0, 7);
  const { start, end } = calc.periodBounds(period);
  const { rows } = await q('SELECT day, clock_in, clock_out, late_minutes, source, note FROM app.hr_attendance WHERE employee_id = $1 AND day BETWEEN $2 AND $3 ORDER BY day DESC',
    [req.employeeId, start, end]);
  res.json({ data: { period, days: rows } });
}));

// Absences et retards sans justificatif (mois en cours et mois précédent)
router.get('/to-justify', wrap(async (req, res) => {
  const s = await hr.getSettings();
  const e = await hr.getEmployee(req.employeeId);
  const today = hr.todayDakar();
  const yesterday = calc.addDays(today, -1);
  const prevStart = calc.periodBounds(hr.todayDakar().slice(0, 7)).start;
  const from0 = calc.addDays(prevStart, -1).slice(0, 7) + '-01';
  const hire = String(e.hire_date).slice(0, 10);
  const from = hire > from0 ? hire : from0;
  if (from > yesterday) return res.json({ data: [] });
  const [{ rows: att }, { rows: leaves }] = await Promise.all([
    q('SELECT day, clock_in, late_minutes FROM app.hr_attendance WHERE employee_id = $1 AND day BETWEEN $2 AND $3', [req.employeeId, from, yesterday]),
    q("SELECT kind, justify_type, start_date, end_date, status FROM app.hr_leaves WHERE employee_id = $1 AND status IN ('EN_ATTENTE','VALIDEE') AND end_date >= $2", [req.employeeId, from]),
  ]);
  const byDay = new Map(att.map((a) => [String(a.day), a]));
  const covers = (day, pred) => leaves.some((l) => pred(l) && l.start_date <= day && day <= l.end_date);
  const out = [];
  for (const day of calc.workdaysBetween(from, yesterday, s)) {
    const a = byDay.get(day);
    if (!a || !a.clock_in) {
      if (!covers(day, (l) => !(l.kind === 'JUSTIFICATION' && l.justify_type === 'RETARD'))) {
        out.push({ day, type: 'ABSENCE', deduction: `${s.rules.absence_deduct_days} jour(s)` });
      }
    } else if (Number(a.late_minutes) > s.rules.late_threshold && !covers(day, (l) => l.kind === 'JUSTIFICATION' && l.justify_type === 'RETARD')) {
      out.push({ day, type: 'RETARD', clock_in: a.clock_in, late_minutes: a.late_minutes, deduction: `${s.rules.late_deduct_hours} h` });
    }
  }
  res.json({ data: out.reverse() });
}));

// ── Demandes ────────────────────────────────────────────────────────────────
router.get('/requests', wrap(async (req, res) => {
  const id = req.employeeId;
  const [leaves, overtime, advances] = await Promise.all([
    q('SELECT * FROM app.hr_leaves WHERE employee_id = $1 ORDER BY created_at DESC LIMIT 100', [id]).then((r) => r.rows),
    q('SELECT * FROM app.hr_overtime WHERE employee_id = $1 ORDER BY created_at DESC LIMIT 100', [id]).then((r) => r.rows),
    q('SELECT * FROM app.hr_advances WHERE employee_id = $1 ORDER BY created_at DESC LIMIT 50', [id]).then((r) => r.rows),
  ]);
  const staff = (await workRouter.hasRequests())
    ? (await q(`SELECT id, kind, entity_id, reason_code, reason, payload, status, decision_note, created_at, decided_at
                  FROM app.staff_requests WHERE requested_by = $1 ORDER BY created_at DESC LIMIT 50`, [req.userId])).rows
    : [];
  res.json({ data: { leaves, overtime, advances, staff } });
}));
const pick = (b, keys) => Object.fromEntries(keys.filter((k) => b?.[k] !== undefined).map((k) => [k, b[k]]));
router.post('/leaves', wrap(async (req, res) => {
  const input = pick(req.body, ['kind', 'start_date', 'end_date', 'half_day', 'justify_type', 'reason', 'doc_url']);
  res.status(201).json({ data: await hr.createLeave(req.employeeId, input, self(req)) });
}));
router.post('/overtime', wrap(async (req, res) => {
  const input = pick(req.body, ['day', 'start_time', 'end_time', 'kind', 'reason']);
  res.status(201).json({ data: await hr.createOvertime(req.employeeId, input) });
}));
router.post('/advances', wrap(async (req, res) => {
  const input = pick(req.body, ['kind', 'amount', 'months', 'reason']);
  res.status(201).json({ data: await hr.createAdvance(req.employeeId, input, self(req)) });
}));
router.post('/requests/:kind(leave|overtime|advance)/:id/cancel', wrap(async (req, res) => {
  res.json({ data: await hr.cancelRequest(req.params.kind, req.params.id, req.employeeId) });
}));

// Pièce justificative (photo d'un certificat…) → lien enregistré sur la demande
router.post('/upload', wrap(async (req, res) => {
  const image = req.body?.image;
  if (typeof image !== 'string' || !/^data:image\/(png|jpe?g|webp);base64,/.test(image)) return res.status(400).json({ error: 'Photo PNG ou JPG attendue' });
  if (image.length > 7.5 * 1024 * 1024) return res.status(413).json({ error: 'Photo trop lourde (5 Mo au maximum)' });
  // Variables absentes du .env du serveur : message clair au lieu d'une erreur interne
  const missing = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'].filter((k) => !process.env[k]);
  if (missing.length) {
    console.error('[Cloudinary] Configuration manquante :', missing.join(', '));
    return res.status(503).json({ error: "Envoi des photos indisponible : le stockage d'images n'est pas configuré sur le serveur. Prévenez le gestionnaire." });
  }
  const cloudinary = require('../config/cloudinary');
  // Photos de produits (application des employés) rangées à part des pièces RH
  const folder = { produits: 'realtech/produits', recus: 'realtech/recus', livraisons: 'realtech/livraisons' }[req.body?.folder] || 'realtech/rh';
  try {
    const r = await cloudinary.uploader.upload(image, { folder, resource_type: 'image' });
    res.json({ url: r.secure_url });
  } catch (e) {
    const detail = e.message || e.error?.message || 'erreur inconnue';
    console.error('[Cloudinary] Envoi refusé (portail) :', detail);
    res.status(502).json({ error: `La photo n'a pas pu être enregistrée (${detail}). Réessayez.` });
  }
}));

// ── Bulletins et contrat ────────────────────────────────────────────────────
router.get('/payslips', wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT p.id, p.number, p.gross, p.deductions, p.net, p.paid_at, p.sent_at, r.period, r.status AS run_status
     FROM app.hr_payslips p JOIN app.hr_payroll_runs r ON r.id = p.run_id
     WHERE p.employee_id = $1 AND r.status <> 'BROUILLON' ORDER BY r.period DESC`, [req.employeeId]);
  res.json({ data: rows });
}));
const pdf = (res, buffer, name) => {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${name.replace(/[^\w.-]+/g, '_')}"`);
  res.send(buffer);
};
router.get('/payslips/:id/pdf', wrap(async (req, res) => {
  const ctx = await hr.payslipCtx(req.params.id);
  if (ctx.slip.employee_id !== req.employeeId || ctx.slip.run_status === 'BROUILLON') return res.status(404).json({ error: 'Bulletin introuvable' });
  pdf(res, await renderPayslipPdf(ctx), `Bulletin-${ctx.slip.period}.pdf`);
}));
router.get('/contracts', wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT id, reference, contract_type, position, start_date, end_date, trial_end, status, base_salary, weekly_hours, allowances, renewal_count
     FROM app.hr_contracts WHERE employee_id = $1 ORDER BY start_date DESC`, [req.employeeId]);
  res.json({ data: rows });
}));
router.get('/contracts/:id/pdf', wrap(async (req, res) => {
  const ctx = await hr.contractCtx(req.params.id);
  if (ctx.contract.employee_id !== req.employeeId) return res.status(404).json({ error: 'Contrat introuvable' });
  pdf(res, await renderContractPdf(ctx), `Contrat-${ctx.contract.reference}.pdf`);
}));

// ── Profil ──────────────────────────────────────────────────────────────────
// L'employé ne modifie que ses coordonnées ; le reste passe par l'administration
router.patch('/profile', wrap(async (req, res) => {
  const input = pick(req.body, ['email', 'address', 'emergency_name', 'emergency_phone']);
  await hr.updateEmployee(req.employeeId, input, null);
  res.json({ ok: true });
}));
router.post('/code', wrap(async (req, res) => {
  const current = String(req.body?.current || '');
  const next = String(req.body?.next || '');
  if (!/^\d{6}$/.test(next)) return res.status(400).json({ error: 'Le nouveau code doit comporter 6 chiffres' });
  if (/^(\d)\1{5}$/.test(next) || ['123456', '654321', '012345'].includes(next)) return res.status(400).json({ error: 'Code trop simple : choisissez-en un autre' });
  const { rows } = await q('SELECT password_hash FROM app.users WHERE id = $1', [req.userId]);
  if (!(await bcrypt.compare(current, rows[0]?.password_hash || ''))) return res.status(400).json({ error: 'Code actuel incorrect' });
  await q('UPDATE app.users SET password_hash = $2 WHERE id = $1', [req.userId, await bcrypt.hash(next, 10)]);
  // Les autres appareils sont déconnectés
  await q('DELETE FROM app.sessions WHERE user_id = $1 AND id <> $2', [req.userId, req.token]);
  await q('UPDATE app.hr_employees SET portal_code_set_at = now() WHERE id = $1', [req.employeeId]);
  res.json({ ok: true });
}));

module.exports = router;
