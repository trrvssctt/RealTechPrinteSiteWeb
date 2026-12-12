// ─────────────────────────────────────────────────────────────────────────────
// API ressources humaines (RealTech Print et Al Bouraq) : /api/admin/rh
// Réservée aux administrateurs. Utilisée par l'admin web et l'app du patron.
// ─────────────────────────────────────────────────────────────────────────────
const express = require('express');
const pool = require('../config/db');
const adminAuth = require('../middleware/adminAuth');
const hr = require('../services/hr/hrService');
const { renderPayslipPdf, renderContractPdf } = require('../services/hr/hrPdf');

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

const wrap = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (e instanceof hr.HttpError) return res.status(e.status).json({ error: e.message });
    if (e.code === '42P01') return res.status(503).json({ error: 'Module RH non installé : exécutez backend/sql/20261208_rh.sql' });
    if (e.code === '23505') {
      if (/phone/.test(e.constraint || '')) return res.status(409).json({ error: 'Ce numéro de téléphone est déjà utilisé par un autre employé' });
      if (/contract/.test(e.constraint || '')) return res.status(409).json({ error: 'Cet employé a déjà un contrat en cours' });
      return res.status(409).json({ error: 'Cet élément existe déjà' });
    }
    if (e.code === '23514') return res.status(400).json({ error: 'Valeur non autorisée' });
    if (e.code === '22P02' || e.code === '22007' || e.code === '22008') return res.status(400).json({ error: 'Valeur invalide' });
    next(e);
  }
};

const company = (v) => (['realtech', 'albouraq'].includes(v) ? v : null);
const period = (v) => (/^\d{4}-\d{2}$/.test(v || '') ? v : hr.todayDakar().slice(0, 7));
const sendPdf = (res, buffer, filename, download) => {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename="${filename.replace(/[^\w.-]+/g, '_')}"`);
  res.send(buffer);
};

// ── Tableau de bord, paramètres ─────────────────────────────────────────────
router.get('/dashboard', wrap(async (req, res) => res.json({ data: await hr.dashboard({ company: company(req.query.company) }) })));
router.get('/settings', wrap(async (req, res) => res.json({ data: await hr.getSettings() })));
router.put('/settings', wrap(async (req, res) => res.json({ data: await hr.saveSettings(req.body || {}, req.user) })));

// ── Départements ────────────────────────────────────────────────────────────
router.get('/departments', wrap(async (req, res) => res.json({ data: await hr.listDepartments(company(req.query.company)) })));
router.post('/departments', wrap(async (req, res) => res.status(201).json({ data: await hr.createDepartment(req.body || {}) })));
router.delete('/departments/:id', wrap(async (req, res) => res.json({ data: await hr.deleteDepartment(req.params.id) })));

// ── Employés ────────────────────────────────────────────────────────────────
router.get('/employees', wrap(async (req, res) => {
  res.json({ data: await hr.listEmployees({ company: company(req.query.company), status: req.query.status || null, q: req.query.q || null }) });
}));
router.post('/employees', wrap(async (req, res) => res.status(201).json({ data: await hr.createEmployee(req.body || {}, req.user) })));
router.get('/employees/:id', wrap(async (req, res) => res.json({ data: await hr.employeeDetail(req.params.id) })));
router.patch('/employees/:id', wrap(async (req, res) => res.json({ data: await hr.updateEmployee(req.params.id, req.body || {}, req.user) })));
router.post('/employees/:id/exit', wrap(async (req, res) => res.json({ data: await hr.setEmployeeExit(req.params.id, req.body || {}, req.user) })));
// Code du portail : renvoyé une seule fois à l'administrateur (et envoyé sur WhatsApp)
router.post('/employees/:id/portal-code', wrap(async (req, res) => {
  res.json({ data: await hr.resetPortalCode(req.params.id, { send: req.body?.send !== false }, req.user) });
}));

// ── Contrats ────────────────────────────────────────────────────────────────
router.get('/linkable-users', wrap(async (req, res) => res.json({ data: await hr.linkableUsers() })));
router.post('/employees/:id/link-user', wrap(async (req, res) => res.json({ data: await hr.linkUser(req.params.id, req.body?.user_id, req.user) })));
router.post('/employees/:id/contracts', wrap(async (req, res) => res.status(201).json({ data: await hr.createContract(req.params.id, req.body || {}, req.user) })));
router.patch('/contracts/:id', wrap(async (req, res) => res.json({ data: await hr.updateContract(req.params.id, req.body || {}, req.user) })));
router.post('/contracts/:id/:action(suspend|reactivate|terminate)', wrap(async (req, res) => {
  res.json({ data: await hr.setContractStatus(req.params.id, req.params.action, req.body || {}, req.user) });
}));
router.post('/contracts/:id/renew', wrap(async (req, res) => res.status(201).json({ data: await hr.renewContract(req.params.id, req.body || {}, req.user) })));
router.get('/contracts/:id/pdf', wrap(async (req, res) => {
  const ctx = await hr.contractCtx(req.params.id);
  sendPdf(res, await renderContractPdf(ctx), `Contrat-${ctx.contract.reference}-${ctx.employee.last_name}.pdf`, req.query.download === '1');
}));

// ── Pointage ────────────────────────────────────────────────────────────────
router.get('/attendance', wrap(async (req, res) => {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(req.query.day || '') ? req.query.day : null;
  res.json({ data: await hr.attendanceBoard({ day, company: company(req.query.company) }) });
}));
router.put('/employees/:id/attendance', wrap(async (req, res) => res.json({ data: await hr.setAttendance(req.params.id, req.body || {}, req.user) })));
router.delete('/employees/:id/attendance/:day', wrap(async (req, res) => res.json({ data: await hr.deleteAttendance(req.params.id, req.params.day) })));

// ── Demandes (saisies par l'admin pour un employé) et validations ──────────
router.post('/employees/:id/leaves', wrap(async (req, res) => {
  res.status(201).json({ data: await hr.createLeave(req.params.id, req.body || {}, { id: req.user.id, name: req.user.name }) });
}));
router.post('/employees/:id/overtime', wrap(async (req, res) => res.status(201).json({ data: await hr.createOvertime(req.params.id, req.body || {}) })));
router.post('/employees/:id/advances', wrap(async (req, res) => {
  res.status(201).json({ data: await hr.createAdvance(req.params.id, req.body || {}, { id: req.user.id, name: req.user.name }) });
}));
router.post('/employees/:id/bonuses', wrap(async (req, res) => res.status(201).json({ data: await hr.createBonus(req.params.id, req.body || {}, req.user) })));
router.delete('/bonuses/:id', wrap(async (req, res) => res.json({ data: await hr.deleteBonus(req.params.id) })));
router.get('/advances-bonuses', wrap(async (req, res) => {
  res.json({ data: await hr.listAdvancesAndBonuses({ company: company(req.query.company), period: period(req.query.period) }) });
}));

router.get('/inbox', wrap(async (req, res) => res.json({ data: await hr.inbox({ company: company(req.query.company) }) })));
router.post('/requests/:kind(leave|overtime|advance)/:id/:decision(approve|reject)', wrap(async (req, res) => {
  const b = req.body || {};
  res.json({
    data: await hr.decideRequest(req.params.kind, req.params.id, {
      approve: req.params.decision === 'approve', note: b.note, approved_minutes: b.approved_minutes, first_period: b.first_period,
    }, req.user),
  });
}));

// ── Paie ────────────────────────────────────────────────────────────────────
const payCompany = (req) => {
  const c = company(req.params.company);
  if (!c) throw new hr.HttpError(400, 'Société inconnue');
  return c;
};
router.get('/payroll/:company/:period', wrap(async (req, res) => res.json({ data: await hr.payrollPreview(payCompany(req), period(req.params.period)) })));
router.post('/payroll/:company/:period/validate', wrap(async (req, res) => res.json({ data: await hr.validatePayroll(payCompany(req), period(req.params.period), req.user) })));
router.post('/payroll/:company/:period/pay', wrap(async (req, res) => res.json({ data: await hr.payPayroll(payCompany(req), period(req.params.period), req.body || {}, req.user) })));
router.post('/payroll/:company/:period/reopen', wrap(async (req, res) => res.json({ data: await hr.reopenPayroll(payCompany(req), period(req.params.period), req.user) })));
router.get('/payslips/:id/pdf', wrap(async (req, res) => {
  const ctx = await hr.payslipCtx(req.params.id);
  sendPdf(res, await renderPayslipPdf(ctx), `Bulletin-${ctx.slip.period}-${ctx.slip.last_name}.pdf`, req.query.download === '1');
}));
router.post('/payslips/:id/send', wrap(async (req, res) => {
  const r = await hr.sendPayslip(req.params.id);
  if (!r.ok) return res.status(502).json({ error: r.error });
  res.json({ data: r });
}));

module.exports = router;
