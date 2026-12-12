// ─────────────────────────────────────────────────────────────────────────────
// RH & paie : accès aux données et règles métier (employés, contrats, pointage,
// demandes, avances, primes, paie). Les calculs purs sont dans hrCalc.js.
// ─────────────────────────────────────────────────────────────────────────────
const bcrypt = require('bcrypt');
const pool = require('../../config/db');
const calc = require('./hrCalc');
const { logActivity } = require('../activityService');
const whatsapp = require('../whatsappService');

const pgTypes = require('pg').types;
const hrTypes = { getTypeParser: (oid, f) => (oid === 1082 ? (v) => v : pgTypes.getTypeParser(oid, f)) };
const Q = (client, text, values) => client.query({ text, values, types: hrTypes });
const q = (text, values) => Q(pool, text, values);

// Page de téléchargement de l'application des employés (routes/appDownload.js)
const appPageUrl = () => `${(process.env.PUBLIC_SITE_URL || (process.env.FRONTEND_ORIGINS || process.env.FRONTEND_ORIGIN || '').split(',')[0] || 'https://realtechprint.com').trim().replace(/\/$/, '')}/application`;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (m) => new HttpError(400, m);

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

const todayDakar = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Dakar' }).format(new Date());
const COMPANY_NAMES = { realtech: 'RealTech Print', albouraq: 'Al Bouraq Construction' };
const fullName = (e) => `${e.first_name} ${e.last_name}`.trim();
const money = (n) => `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Math.round(Number(n) || 0)).replace(/[  ]/g, ' ')} FCFA`;
const dateFr = (d) => new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthFr = (period) => new Date(`${period}-15T12:00:00Z`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });

const LEAVE_LABELS = { ANNUEL: 'Congé annuel', MALADIE: 'Congé maladie', MATERNITE: 'Congé maternité', PERMISSION: 'Permission', SANS_SOLDE: 'Congé sans solde', JUSTIFICATION: "Justification d'absence" };
const OT_LABELS = { JOUR: 'Heures sup.', NUIT: 'Heures sup. de nuit', DIMANCHE_FERIE: 'Heures sup. dimanche / férié' };

// ─── Paramètres ──────────────────────────────────────────────────────────────
const DEFAULT_COMPANIES = {
  realtech: { name: 'RealTech Print', address: 'Dakar, Sénégal', phones: '+221 77 422 03 20', ninea: '', ipres: '', css: '', signatory: '' },
  albouraq: { name: 'Al Bouraq Construction', address: 'Bambilor, Comico 5 · Dakar', phones: '+221 76 901 96 16', ninea: '', ipres: '', css: '', signatory: '' },
};

async function getSettings() {
  const { rows } = await q("SELECT value FROM app.settings WHERE key = 'hr_settings'");
  const saved = rows[0]?.value || {};
  const s = calc.mergeSettings(saved);
  s.companies = {
    realtech: { ...DEFAULT_COMPANIES.realtech, ...(saved.companies?.realtech || {}) },
    albouraq: { ...DEFAULT_COMPANIES.albouraq, ...(saved.companies?.albouraq || {}) },
  };
  return s;
}

async function saveSettings(input) {
  const cur = await getSettings();
  const next = { ...cur, ...input };
  for (const k of ['rules', 'overtime', 'social', 'tax']) next[k] = { ...cur[k], ...(input[k] || {}) };
  next.companies = {
    realtech: { ...cur.companies.realtech, ...(input.companies?.realtech || {}) },
    albouraq: { ...cur.companies.albouraq, ...(input.companies?.albouraq || {}) },
  };
  if (!/^\d{2}:\d{2}$/.test(next.work_start) || !/^\d{2}:\d{2}$/.test(next.work_end) || calc.toMinutes(next.work_end) <= calc.toMinutes(next.work_start)) {
    throw bad('Horaires invalides');
  }
  next.workdays = [...new Set((next.workdays || []).map(Number).filter((d) => d >= 1 && d <= 7))].sort();
  if (!next.workdays.length) throw bad('Choisissez au moins un jour travaillé');
  next.holidays = (next.holidays || []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  next.pay_day = Math.min(28, Math.max(1, Number(next.pay_day) || 10));
  await q(
    `INSERT INTO app.settings (key, value, description, updated_at) VALUES ('hr_settings', $1::jsonb, 'Paramètres RH et paie', now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [JSON.stringify(next)]
  );
  return next;
}

// ─── Employés ────────────────────────────────────────────────────────────────
const EMP_FIELDS = ['company', 'first_name', 'last_name', 'phone', 'email', 'gender', 'birth_date', 'address', 'id_number', 'department_id',
  'position', 'is_cadre', 'family_parts', 'hire_date', 'pay_method', 'pay_account', 'emergency_name', 'emergency_phone', 'photo_url', 'notes', 'leave_opening_balance'];

function cleanEmployee(input, partial) {
  const out = {};
  for (const k of EMP_FIELDS) {
    if (input[k] === undefined) continue;
    let v = input[k];
    if (typeof v === 'string') v = v.trim() || null;
    out[k] = v;
  }
  if (!partial || out.first_name !== undefined) if (!out.first_name) throw bad('Prénom obligatoire');
  if (!partial || out.last_name !== undefined) if (!out.last_name) throw bad('Nom obligatoire');
  if (!partial || out.phone !== undefined) {
    const digits = String(out.phone || '').replace(/\D/g, '');
    if (digits.length < 9) throw bad('Téléphone invalide (9 chiffres au moins)');
    // Format unique +221XXXXXXXXX : « 77 111 22 33 » et « +221 77… » sont le même numéro
    out.phone = digits.length === 9 ? `+221${digits}` : `+${digits.replace(/^00/, '')}`;
  }
  if (out.emergency_phone) {
    const d = String(out.emergency_phone).replace(/\D/g, '');
    if (d.length === 9) out.emergency_phone = `+221${d}`;
  }
  if (out.company && !COMPANY_NAMES[out.company]) throw bad('Société inconnue');
  if (out.family_parts !== undefined) out.family_parts = Math.min(5, Math.max(1, Number(out.family_parts) || 1));
  if (out.is_cadre !== undefined) out.is_cadre = !!out.is_cadre;
  return out;
}

// Statut du jour d'un employé (pointage, congé)
const TODAY_STATUS_SQL = `
  CASE
    WHEN e.status = 'SORTI' THEN 'SORTI'
    WHEN lv.id IS NOT NULL THEN 'CONGE'
    WHEN a.clock_in IS NULL THEN 'NON_POINTE'
    WHEN a.late_minutes > 0 THEN 'RETARD'
    ELSE 'PRESENT' END`;

async function listEmployees({ company, status, q: search } = {}) {
  const today = todayDakar();
  const params = [today];
  const where = ['e.deleted_at IS NULL'];
  if (company) { params.push(company); where.push(`e.company = $${params.length}`); }
  if (status) { params.push(status); where.push(`e.status = $${params.length}`); } else where.push(`e.status <> 'SORTI'`);
  if (search) { params.push(`%${search}%`); where.push(`(e.first_name || ' ' || e.last_name || ' ' || e.phone || ' ' || e.matricule || ' ' || COALESCE(e.position,'')) ILIKE $${params.length}`); }
  const { rows } = await q(
    `SELECT e.*, d.name AS department, c.id AS contract_id, c.contract_type, c.base_salary, c.end_date AS contract_end, c.status AS contract_status,
            a.clock_in, a.clock_out, a.late_minutes, lv.end_date AS leave_until, lv.kind AS leave_kind,
            ${TODAY_STATUS_SQL} AS today_status, (e.user_id IS NOT NULL) AS has_portal
     FROM app.hr_employees e
     LEFT JOIN app.hr_departments d ON d.id = e.department_id
     LEFT JOIN app.hr_contracts c ON c.employee_id = e.id AND c.status IN ('ACTIF','SUSPENDU')
     LEFT JOIN app.hr_attendance a ON a.employee_id = e.id AND a.day = $1::date
     LEFT JOIN LATERAL (SELECT id, end_date, kind FROM app.hr_leaves l WHERE l.employee_id = e.id AND l.status = 'VALIDEE'
                        AND l.kind <> 'JUSTIFICATION' AND $1::date BETWEEN l.start_date AND l.end_date LIMIT 1) lv ON true
     WHERE ${where.join(' AND ')}
     ORDER BY e.last_name, e.first_name`,
    params
  );
  return rows;
}

async function getEmployee(id, client = pool) {
  const { rows } = await Q(client, 'SELECT * FROM app.hr_employees WHERE id = $1 AND deleted_at IS NULL', [id]);
  if (!rows[0]) throw new HttpError(404, 'Employé introuvable');
  return rows[0];
}

async function employeeDetail(id) {
  const e = await getEmployee(id);
  const today = todayDakar();
  const period = today.slice(0, 7);
  const s = await getSettings();
  const [dept, contracts, leaves, overtime, advances, bonuses, payslips, attendance, user] = await Promise.all([
    e.department_id ? q('SELECT name FROM app.hr_departments WHERE id = $1', [e.department_id]).then((r) => r.rows[0]?.name) : null,
    q('SELECT * FROM app.hr_contracts WHERE employee_id = $1 ORDER BY start_date DESC, created_at DESC', [id]).then((r) => r.rows),
    q('SELECT * FROM app.hr_leaves WHERE employee_id = $1 ORDER BY start_date DESC LIMIT 50', [id]).then((r) => r.rows),
    q('SELECT * FROM app.hr_overtime WHERE employee_id = $1 ORDER BY day DESC LIMIT 50', [id]).then((r) => r.rows),
    q('SELECT * FROM app.hr_advances WHERE employee_id = $1 ORDER BY created_at DESC', [id]).then((r) => r.rows),
    q('SELECT * FROM app.hr_bonuses WHERE employee_id = $1 ORDER BY period DESC, created_at DESC LIMIT 50', [id]).then((r) => r.rows),
    q(`SELECT p.id, p.number, p.net, p.gross, p.paid_at, p.sent_at, r.period, r.status AS run_status
       FROM app.hr_payslips p JOIN app.hr_payroll_runs r ON r.id = p.run_id WHERE p.employee_id = $1 ORDER BY r.period DESC`, [id]).then((r) => r.rows),
    q(`SELECT * FROM app.hr_attendance WHERE employee_id = $1 AND day >= $2::date - 45 ORDER BY day DESC`, [id, today]).then((r) => r.rows),
    e.user_id ? q('SELECT email, last_login_at FROM app.users WHERE id = $1', [e.user_id]).then((r) => r.rows[0]) : null,
  ]);
  const contract = contracts.find((c) => ['ACTIF', 'SUSPENDU'].includes(c.status)) || null;
  const month = monthSummary({ e, contract, attendance, leaves, overtime, period, today, s });
  return {
    ...e, department: dept, contract, contracts, leaves, overtime, advances, bonuses, payslips, attendance,
    portal: e.user_id ? { active: true, login: user?.email, last_login_at: user?.last_login_at, code_set_at: e.portal_code_set_at } : { active: false },
    balance: calc.leaveBalance({ employee: e, leaves, year: Number(today.slice(0, 4)), today, settings: s }),
    month,
  };
}

// Bilan du mois en cours (présences, retards, absences, heures sup)
function monthSummary({ e, contract, attendance, leaves, overtime, period, today, s }) {
  const r = calc.computePayslip({
    period, today, employee: e, contract, attendance: attendance.filter((a) => String(a.day).startsWith(period)),
    leaves, overtime: overtime.filter((o) => o.status === 'VALIDEE' && String(o.day).startsWith(period)),
    bonuses: [], advances: [], settings: s,
  });
  const c = r.counters || {};
  return {
    present: c.present || 0, late_days: c.late_days || 0, late_minutes: c.late_minutes || 0,
    absences: c.unjustified || 0, overtime_minutes: c.overtime_minutes || 0,
    balance_minutes: (c.overtime_minutes || 0) - (c.late_minutes || 0) - (c.unjustified || 0) * calc.dailyMinutes(s),
  };
}

async function nextMatricule(client, company) {
  const { rows } = await Q(client, "SELECT nextval('app.hr_employee_seq') AS n");
  return `${company === 'albouraq' ? 'AB' : 'RT'}-EMP-${String(rows[0].n).padStart(3, '0')}`;
}

async function createEmployee(input, user) {
  const data = cleanEmployee(input, false);
  data.company = data.company || 'realtech';
  return tx(async (c) => {
    data.matricule = await nextMatricule(c, data.company);
    const keys = Object.keys(data);
    const { rows } = await Q(c, `INSERT INTO app.hr_employees (${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, keys.map((k) => data[k]));
    const e = rows[0];
    await logActivity({ company: e.company, type: 'hr.employee_created', title: `Nouvel employé : ${fullName(e)}`, body: [e.position, e.matricule].filter(Boolean).join(' · '), entityType: 'hr_employee', entityId: e.id, actor: user?.name }, c);
    return e;
  });
}

async function updateEmployee(id, input, user) {
  const data = cleanEmployee(input, true);
  const keys = Object.keys(data);
  if (!keys.length) return getEmployee(id);
  const { rows } = await q(
    `UPDATE app.hr_employees SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1 AND deleted_at IS NULL RETURNING *`,
    [id, ...keys.map((k) => data[k])]
  );
  if (!rows[0]) throw new HttpError(404, 'Employé introuvable');
  // Le téléphone sert d'identifiant au portail : on le garde à jour sur le compte
  if (data.phone && rows[0].user_id) await q('UPDATE app.users SET phone = $2 WHERE id = $1', [rows[0].user_id, data.phone]);
  return rows[0];
}

// Sortie définitive : le contrat doit être terminé, l'accès au portail est coupé
async function setEmployeeExit(id, { exit_date, reason }, user) {
  return tx(async (c) => {
    const e = await getEmployee(id, c);
    const { rows: active } = await Q(c, "SELECT id FROM app.hr_contracts WHERE employee_id = $1 AND status IN ('ACTIF','SUSPENDU')", [id]);
    if (active.length) throw new HttpError(409, "Résiliez d'abord le contrat en cours");
    await Q(c, "UPDATE app.hr_employees SET status = 'SORTI', exit_date = $2, notes = concat_ws(E'\\n', notes, $3::text), updated_at = now() WHERE id = $1", [id, exit_date || todayDakar(), reason ? `Sortie : ${reason}` : null]);
    if (e.user_id) {
      await Q(c, "UPDATE app.users SET is_active = false WHERE id = $1", [e.user_id]);
      await Q(c, 'DELETE FROM app.sessions WHERE user_id = $1', [e.user_id]);
    }
    await logActivity({ company: e.company, type: 'hr.employee_exit', title: `Sortie de ${fullName(e)}`, body: reason || null, entityType: 'hr_employee', entityId: id, actor: user?.name }, c);
    return { ok: true };
  });
}

// ─── Accès au portail : compte lié + code personnel (6 chiffres) ────────────
async function employeeRoleId(c) {
  const { rows } = await Q(c, "SELECT id FROM app.roles WHERE lower(name) IN ('employe','employé','employee') ORDER BY name LIMIT 1");
  if (rows[0]) return rows[0].id;
  const ins = await Q(c, "INSERT INTO app.roles (name) VALUES ('employe') RETURNING id");
  return ins.rows[0].id;
}

/**
 * Crée (ou renouvelle) le code personnel du portail et l'envoie sur WhatsApp.
 * @returns {{ code: string, sent: boolean, error?: string }}
 */
async function resetPortalCode(id, { send = true } = {}, user) {
  const code = String(Math.floor(100000 + Math.random() * 900000));
  const hash = await bcrypt.hash(code, 10);
  const e = await tx(async (c) => {
    const emp = await getEmployee(id, c);
    if (emp.status === 'SORTI') throw bad("Cet employé a quitté l'entreprise");
    if (emp.user_id) {
      await Q(c, 'UPDATE app.users SET password_hash = $2, is_active = true, failed_login_attempts = 0, locked_until = NULL WHERE id = $1', [emp.user_id, hash]);
      await Q(c, 'DELETE FROM app.sessions WHERE user_id = $1', [emp.user_id]);
    } else {
      const email = `${emp.matricule.toLowerCase()}@portail.realtech`;
      // Compte technique du portail (l'e-mail n'est jamais montré : connexion par téléphone)
      const { rows } = await Q(c,
        `INSERT INTO app.users (email, password_hash, full_name, phone, is_active) VALUES ($1, $2, $3, $4, true)
         ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, is_active = true RETURNING id`,
        [email, hash, fullName(emp), emp.phone]);
      const uid = rows[0].id;
      const roleId = await employeeRoleId(c);
      await Q(c, 'INSERT INTO app.user_roles (user_id, role_id) SELECT $1, $2 WHERE NOT EXISTS (SELECT 1 FROM app.user_roles WHERE user_id = $1 AND role_id = $2)', [uid, roleId]);
      await Q(c, 'UPDATE app.hr_employees SET user_id = $2 WHERE id = $1', [id, uid]);
    }
    await Q(c, 'UPDATE app.hr_employees SET portal_code_set_at = now() WHERE id = $1', [id]);
    return emp;
  });
  let sent = false;
  let error;
  if (send) {
    try {
      await whatsapp.sendText(e.phone, [
        `Bonjour ${e.first_name},`,
        `Votre espace employé ${COMPANY_NAMES[e.company]} est prêt, dans l'application RealTech.`,
        `• Télécharger l'application : ${appPageUrl()}`,
        `• Numéro : ${e.phone}`,
        `• Code personnel : *${code}*`,
        'Gardez ce code pour vous. Vous pourrez le changer dans « Moi › Mon profil ».',
      ].join('\n'));
      sent = true;
    } catch (err) {
      error = err.message;
    }
  }
  await logActivity({ company: e.company, type: 'hr.portal_code', title: `Code du portail ${sent ? 'envoyé' : 'créé'} pour ${fullName(e)}`, entityType: 'hr_employee', entityId: id, actor: user?.name });
  return { code, sent, error };
}

const STAFF_ROLES = ['employe', 'employé', 'employee', 'staff'];

// Comptes employés existants (ex. ceux de l'admin web) pas encore rattachés à une fiche :
// les rattacher garde l'historique (ventes, encaissements) au lieu de créer un nouveau compte.
async function linkableUsers() {
  const { rows } = await q(
    `SELECT u.id, u.full_name, u.email, u.last_login_at,
            (SELECT count(*) FROM app.orders o WHERE o.created_by = u.id)::int AS orders
       FROM app.users u
      WHERE u.is_active AND COALESCE(u.status, 'actif') <> 'supprimé'
        AND u.email NOT LIKE '%@portail.realtech'
        AND EXISTS (SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id
                     WHERE ur.user_id = u.id AND lower(r.name) = ANY($1))
        AND NOT EXISTS (SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id
                         WHERE ur.user_id = u.id AND lower(r.name) = 'admin')
        AND NOT EXISTS (SELECT 1 FROM app.hr_employees e WHERE e.user_id = u.id AND e.deleted_at IS NULL)
      ORDER BY u.full_name NULLS LAST, u.email`,
    [STAFF_ROLES]
  );
  return rows;
}

// Rattache un compte employé existant à la fiche. Ensuite, « Activer son espace »
// envoie un code pour ce compte (il remplace son ancien mot de passe web).
async function linkUser(id, userId, user) {
  if (!userId) throw bad('Choisissez un compte');
  const e = await tx(async (c) => {
    const emp = await getEmployee(id, c);
    if (emp.user_id) throw new HttpError(409, 'Cette fiche a déjà un compte');
    if (emp.status === 'SORTI') throw bad("Cet employé a quitté l'entreprise");
    const { rows } = await Q(c,
      `SELECT u.id, u.full_name, u.phone,
              EXISTS (SELECT 1 FROM app.hr_employees e WHERE e.user_id = u.id AND e.deleted_at IS NULL) AS taken,
              EXISTS (SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND lower(r.name) = 'admin') AS is_admin,
              EXISTS (SELECT 1 FROM app.user_roles ur JOIN app.roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND lower(r.name) = ANY($2)) AS is_staff
         FROM app.users u
        WHERE u.id = $1 AND u.is_active AND COALESCE(u.status, 'actif') <> 'supprimé'
        FOR UPDATE OF u`,
      [userId, STAFF_ROLES]);
    const u = rows[0];
    if (!u) throw new HttpError(404, 'Compte introuvable ou désactivé');
    if (u.taken) throw new HttpError(409, 'Ce compte est déjà rattaché à une autre fiche');
    if (u.is_admin || !u.is_staff) throw bad("Seul un compte employé peut être rattaché");
    await Q(c, 'UPDATE app.hr_employees SET user_id = $2 WHERE id = $1', [id, u.id]);
    // Le numéro de la fiche devient celui du compte (lien de l'application, WhatsApp)
    if (!u.phone && emp.phone) await Q(c, 'UPDATE app.users SET phone = $2 WHERE id = $1', [u.id, emp.phone]);
    return { ...emp, account: u.full_name };
  });
  await logActivity({ company: e.company, type: 'hr.portal_link', title: `Compte « ${e.account || 'employé'} » rattaché à ${fullName(e)}`, entityType: 'hr_employee', entityId: id, actor: user?.name });
  return { ok: true };
}

// ─── Départements ────────────────────────────────────────────────────────────
const listDepartments = (company) => q(
  `SELECT d.*, (SELECT count(*) FROM app.hr_employees e WHERE e.department_id = d.id AND e.deleted_at IS NULL AND e.status <> 'SORTI')::int AS employees
   FROM app.hr_departments d WHERE ($1::text IS NULL OR d.company = $1) ORDER BY d.company, d.name`, [company || null]
).then((r) => r.rows);

async function createDepartment({ company = 'realtech', name }) {
  if (!String(name || '').trim()) throw bad('Nom obligatoire');
  const { rows } = await q('INSERT INTO app.hr_departments (company, name) VALUES ($1, $2) RETURNING *', [company, String(name).trim()]);
  return rows[0];
}
const deleteDepartment = (id) => q('DELETE FROM app.hr_departments WHERE id = $1', [id]).then(() => ({ ok: true }));

// ─── Contrats ────────────────────────────────────────────────────────────────
const CONTRACT_FIELDS = ['contract_type', 'position', 'start_date', 'end_date', 'trial_end', 'weekly_hours', 'base_salary', 'allowances', 'work_location', 'clauses', 'signed_doc_url'];

function validateContract(c) {
  if (!['CDI', 'CDD', 'STAGE', 'PRESTATION'].includes(c.contract_type)) throw bad('Type de contrat invalide');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.start_date || '')) throw bad('Date de début obligatoire');
  if (c.contract_type === 'CDI') c.end_date = null;
  else if (!c.end_date) throw bad('Date de fin obligatoire pour un CDD, un stage ou une prestation');
  if (c.end_date && c.end_date < c.start_date) throw bad('La fin doit suivre le début');
  if (c.contract_type === 'CDD' && c.end_date) {
    const years = (new Date(c.end_date) - new Date(c.start_date)) / (365.25 * 86400000);
    if (years > 2) throw bad("Un CDD ne peut pas dépasser 2 ans (renouvellements compris) : passez en CDI");
  }
  if (!(Number(c.base_salary) >= 0)) throw bad('Salaire invalide');
  c.allowances = (Array.isArray(c.allowances) ? c.allowances : [])
    .filter((a) => a && String(a.label || '').trim() && Number(a.amount) > 0)
    .map((a) => ({ label: String(a.label).trim().slice(0, 80), amount: Math.round(Number(a.amount)), taxable: a.taxable !== false }));
  c.weekly_hours = Math.min(60, Math.max(1, Number(c.weekly_hours) || 40));
  return c;
}

const historyEntry = (user, action, reason, changes) => ({ at: new Date().toISOString(), by: user?.name || null, action, reason: reason || null, changes: changes || null });

async function createContract(employeeId, input, user) {
  const data = validateContract(Object.fromEntries(CONTRACT_FIELDS.filter((k) => input[k] !== undefined).map((k) => [k, input[k] === '' ? null : input[k]])));
  return tx(async (c) => {
    const e = await getEmployee(employeeId, c);
    const { rows: active } = await Q(c, "SELECT reference FROM app.hr_contracts WHERE employee_id = $1 AND status IN ('ACTIF','SUSPENDU')", [employeeId]);
    if (active[0]) throw new HttpError(409, `Le contrat ${active[0].reference} est encore en cours : renouvelez-le ou résiliez-le d'abord`);
    data.position = data.position || e.position;
    const keys = Object.keys(data);
    const { rows } = await Q(c,
      `INSERT INTO app.hr_contracts (employee_id, ${keys.join(',')}, history, created_by)
       VALUES ($1, ${keys.map((k, i) => (k === 'allowances' ? `$${i + 2}::jsonb` : `$${i + 2}`)).join(',')}, $${keys.length + 2}::jsonb, $${keys.length + 3}) RETURNING *`,
      [employeeId, ...keys.map((k) => (k === 'allowances' ? JSON.stringify(data[k]) : data[k])), JSON.stringify([historyEntry(user, 'Contrat créé')]), user?.id || null]);
    await logActivity({ company: e.company, type: 'hr.contract_created', title: `Contrat ${rows[0].contract_type} : ${fullName(e)}`, amount: Number(rows[0].base_salary), body: rows[0].reference, entityType: 'hr_contract', entityId: rows[0].id, actor: user?.name }, c);
    return rows[0];
  });
}

const TRACKED = { contract_type: 'Type', position: 'Poste', start_date: 'Début', end_date: 'Fin', trial_end: "Fin d'essai", weekly_hours: 'Heures / semaine', base_salary: 'Salaire de base', work_location: 'Lieu', allowances: 'Indemnités' };

// Avenant : motif obligatoire, chaque changement est tracé
async function updateContract(id, input, user) {
  const reason = String(input.reason || '').trim();
  if (reason.length < 10) throw bad('Motif de la modification obligatoire (10 caractères au moins)');
  return tx(async (c) => {
    const { rows } = await Q(c, 'SELECT * FROM app.hr_contracts WHERE id = $1 FOR UPDATE', [id]);
    const cur = rows[0];
    if (!cur) throw new HttpError(404, 'Contrat introuvable');
    if (!['ACTIF', 'SUSPENDU'].includes(cur.status)) throw bad('Seul un contrat en cours peut être modifié');
    const next = validateContract({ ...cur, ...Object.fromEntries(CONTRACT_FIELDS.filter((k) => input[k] !== undefined).map((k) => [k, input[k] === '' ? null : input[k]])) });
    const changes = [];
    for (const [k, label] of Object.entries(TRACKED)) {
      const a = JSON.stringify(cur[k] ?? null);
      const b = JSON.stringify(next[k] ?? null);
      if (k === 'base_salary' || k === 'weekly_hours' ? Number(cur[k]) !== Number(next[k]) : a !== b) changes.push({ field: label, from: cur[k], to: next[k] });
    }
    if (!changes.length) throw bad('Aucune modification');
    const { rows: up } = await Q(c,
      `UPDATE app.hr_contracts SET contract_type=$2, position=$3, start_date=$4, end_date=$5, trial_end=$6, weekly_hours=$7, base_salary=$8,
         allowances=$9::jsonb, work_location=$10, clauses=$11, signed_doc_url=$12, history = history || $13::jsonb, updated_at = now(), expiry_alerted_at = NULL
       WHERE id = $1 RETURNING *`,
      [id, next.contract_type, next.position, next.start_date, next.end_date, next.trial_end, next.weekly_hours, next.base_salary,
        JSON.stringify(next.allowances), next.work_location, next.clauses, next.signed_doc_url, JSON.stringify([historyEntry(user, 'Avenant', reason, changes)])]);
    return up[0];
  });
}

async function setContractStatus(id, action, { reason, effective_date } = {}, user) {
  const r = String(reason || '').trim();
  return tx(async (c) => {
    const { rows } = await Q(c, 'SELECT * FROM app.hr_contracts WHERE id = $1 FOR UPDATE', [id]);
    const cur = rows[0];
    if (!cur) throw new HttpError(404, 'Contrat introuvable');
    const e = await getEmployee(cur.employee_id, c);
    let sql;
    let params;
    let title;
    if (action === 'suspend') {
      if (cur.status !== 'ACTIF') throw bad('Seul un contrat actif peut être suspendu');
      if (r.length < 10) throw bad('Motif obligatoire (10 caractères au moins)');
      sql = "status = 'SUSPENDU'"; title = `Contrat suspendu : ${fullName(e)}`;
    } else if (action === 'reactivate') {
      if (cur.status !== 'SUSPENDU') throw bad("Ce contrat n'est pas suspendu");
      sql = "status = 'ACTIF'"; title = `Contrat réactivé : ${fullName(e)}`;
    } else if (action === 'terminate') {
      if (!['ACTIF', 'SUSPENDU'].includes(cur.status)) throw bad('Ce contrat est déjà terminé');
      if (r.length < 15) throw bad('Motif de la résiliation obligatoire (15 caractères au moins)');
      const eff = effective_date || todayDakar();
      if (eff < cur.start_date) throw bad("La date d'effet précède le début du contrat");
      sql = "status = 'RESILIE', end_date = $3, end_reason = $2, ended_at = now()"; params = [eff];
      title = `Contrat résilié : ${fullName(e)}`;
    } else throw bad('Action inconnue');
    const label = { suspend: 'Suspension', reactivate: 'Réactivation', terminate: 'Résiliation' }[action];
    const all = [id, r || null, ...(params || [])];
    const histIdx = all.length + 1;
    const { rows: up } = await Q(c, `UPDATE app.hr_contracts SET ${sql}, history = history || $${histIdx}::jsonb, updated_at = now() WHERE id = $1 RETURNING *`,
      [...all, JSON.stringify([historyEntry(user, label, r, params ? [{ field: "Date d'effet", to: params[0] }] : null)])]);
    if (action === 'terminate' && e.user_id) {
      // L'accès au portail reste ouvert jusqu'à la date d'effet (bulletins, documents)
      if (params[0] <= todayDakar()) await Q(c, 'DELETE FROM app.sessions WHERE user_id = $1', [e.user_id]);
    }
    await logActivity({ company: e.company, type: `hr.contract_${action}`, title, body: r || null, entityType: 'hr_contract', entityId: id, actor: user?.name }, c);
    return up[0];
  });
}

// Renouvellement : l'ancien passe en RENOUVELE, un nouveau contrat prend la suite
async function renewContract(id, input, user) {
  const reason = String(input.reason || '').trim();
  if (reason.length < 10) throw bad('Motif du renouvellement obligatoire (10 caractères au moins)');
  return tx(async (c) => {
    const { rows } = await Q(c, 'SELECT * FROM app.hr_contracts WHERE id = $1 FOR UPDATE', [id]);
    const cur = rows[0];
    if (!cur) throw new HttpError(404, 'Contrat introuvable');
    if (cur.status !== 'ACTIF') throw bad('Seul un contrat actif peut être renouvelé');
    const start = input.start_date || (cur.end_date ? calc.addDays(cur.end_date, 1) : todayDakar());
    const next = validateContract({
      contract_type: input.contract_type || cur.contract_type, position: input.position ?? cur.position, start_date: start,
      end_date: input.end_date ?? null, trial_end: null, weekly_hours: input.weekly_hours ?? cur.weekly_hours,
      base_salary: input.base_salary ?? cur.base_salary, allowances: input.allowances ?? cur.allowances,
      work_location: cur.work_location, clauses: cur.clauses,
    });
    if (next.contract_type === 'CDD' && cur.contract_type === 'CDD') {
      const first = await Q(c, `WITH RECURSIVE chain AS (SELECT id, previous_id, start_date FROM app.hr_contracts WHERE id = $1
        UNION ALL SELECT p.id, p.previous_id, p.start_date FROM app.hr_contracts p JOIN chain ON chain.previous_id = p.id) SELECT min(start_date) AS s FROM chain`, [id]);
      const years = (new Date(next.end_date) - new Date(first.rows[0].s)) / (365.25 * 86400000);
      if (years > 2) throw bad('Les CDD successifs dépasseraient 2 ans : le renouvellement doit être un CDI');
    }
    await Q(c, `UPDATE app.hr_contracts SET status = 'RENOUVELE', end_date = LEAST(COALESCE(end_date, $2::date - 1), $2::date - 1), ended_at = now(),
                history = history || $3::jsonb, updated_at = now() WHERE id = $1`,
    [id, next.start_date, JSON.stringify([historyEntry(user, 'Renouvelé', reason)])]);
    const { rows: ins } = await Q(c,
      `INSERT INTO app.hr_contracts (employee_id, contract_type, position, start_date, end_date, weekly_hours, base_salary, allowances, work_location, clauses,
         previous_id, renewal_count, history, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13::jsonb,$14) RETURNING *`,
      [cur.employee_id, next.contract_type, next.position, next.start_date, next.end_date, next.weekly_hours, next.base_salary, JSON.stringify(next.allowances),
        next.work_location, next.clauses, id, cur.renewal_count + 1, JSON.stringify([historyEntry(user, `Renouvellement de ${cur.reference}`, reason)]), user?.id || null]);
    const e = await getEmployee(cur.employee_id, c);
    await logActivity({ company: e.company, type: 'hr.contract_renewed', title: `Contrat renouvelé : ${fullName(e)}`, body: `${ins[0].contract_type}${ins[0].end_date ? ` jusqu'au ${dateFr(ins[0].end_date)}` : ''}`, entityType: 'hr_contract', entityId: ins[0].id, actor: user?.name }, c);
    return ins[0];
  });
}

async function contractCtx(id) {
  const { rows } = await q('SELECT * FROM app.hr_contracts WHERE id = $1', [id]);
  if (!rows[0]) throw new HttpError(404, 'Contrat introuvable');
  const e = await getEmployee(rows[0].employee_id);
  const dept = e.department_id ? (await q('SELECT name FROM app.hr_departments WHERE id = $1', [e.department_id])).rows[0]?.name : null;
  const s = await getSettings();
  return { contract: rows[0], employee: { ...e, department: dept }, company: s.companies[e.company] };
}

// ─── Pointage ────────────────────────────────────────────────────────────────
async function clockIn(employeeId, source = 'portail', at = new Date()) {
  const s = await getSettings();
  const e = await getEmployee(employeeId);
  if (e.status !== 'ACTIF') throw bad("Votre fiche n'est pas active");
  const day = todayDakar();
  if (!calc.isWorkday(day, s) && source === 'portail') {
    // Jour non travaillé : on accepte (heures sup possibles) sans retard
  }
  const late = calc.isWorkday(day, s) ? calc.lateMinutes(at, s) : 0;
  const { rows } = await q(
    `INSERT INTO app.hr_attendance (employee_id, day, clock_in, late_minutes, source) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (employee_id, day) DO NOTHING RETURNING *`,
    [employeeId, day, at, late, source]);
  if (!rows[0]) throw new HttpError(409, 'Arrivée déjà pointée aujourd\'hui');
  if (late > 0) {
    await logActivity({ company: e.company, type: 'hr.late', title: `Retard : ${fullName(e)}`, body: `Arrivée à ${new Date(at).toISOString().slice(11, 16)} (+${late} min)`, entityType: 'hr_employee', entityId: e.id });
  }
  return rows[0];
}

async function clockOut(employeeId, at = new Date()) {
  const { rows } = await q(
    `UPDATE app.hr_attendance SET clock_out = $3 WHERE employee_id = $1 AND day = $2 AND clock_out IS NULL AND clock_in IS NOT NULL RETURNING *`,
    [employeeId, todayDakar(), at]);
  if (!rows[0]) throw new HttpError(409, "Pointez d'abord votre arrivée (ou départ déjà pointé)");
  return rows[0];
}

// Saisie ou correction par l'administration (heure 'HH:MM' du jour indiqué)
async function setAttendance(employeeId, { day, clock_in, clock_out, note }, user) {
  const s = await getSettings();
  const d = day || todayDakar();
  const ts = (hhmm) => (hhmm ? new Date(`${d}T${hhmm}:00Z`) : null);
  const inTs = ts(clock_in);
  const outTs = ts(clock_out);
  if (inTs && outTs && outTs <= inTs) throw bad("Le départ doit suivre l'arrivée");
  const late = inTs && calc.isWorkday(d, s) ? calc.lateMinutes(inTs, s) : 0;
  const { rows } = await q(
    `INSERT INTO app.hr_attendance (employee_id, day, clock_in, clock_out, late_minutes, source, note, edited_by)
     VALUES ($1, $2, $3, $4, $5, 'admin', $6, $7)
     ON CONFLICT (employee_id, day) DO UPDATE SET clock_in = COALESCE(EXCLUDED.clock_in, app.hr_attendance.clock_in),
       clock_out = COALESCE(EXCLUDED.clock_out, app.hr_attendance.clock_out),
       late_minutes = CASE WHEN EXCLUDED.clock_in IS NOT NULL THEN EXCLUDED.late_minutes ELSE app.hr_attendance.late_minutes END,
       note = COALESCE(EXCLUDED.note, app.hr_attendance.note), edited_by = EXCLUDED.edited_by, source = 'admin'
     RETURNING *`,
    [employeeId, d, inTs, outTs, late, note || null, user?.id || null]);
  return rows[0];
}

async function deleteAttendance(employeeId, day) {
  await q('DELETE FROM app.hr_attendance WHERE employee_id = $1 AND day = $2', [employeeId, day]);
  return { ok: true };
}

// Tableau du jour (ou d'une date)
async function attendanceBoard({ day, company } = {}) {
  const d = day || todayDakar();
  const s = await getSettings();
  const { rows } = await q(
    `SELECT e.id, e.first_name, e.last_name, e.position, e.company, e.phone, dp.name AS department,
            a.clock_in, a.clock_out, a.late_minutes, a.source, a.note, lv.kind AS leave_kind, lv.end_date AS leave_until
     FROM app.hr_employees e
     LEFT JOIN app.hr_departments dp ON dp.id = e.department_id
     LEFT JOIN app.hr_attendance a ON a.employee_id = e.id AND a.day = $1::date
     LEFT JOIN LATERAL (SELECT kind, end_date FROM app.hr_leaves l WHERE l.employee_id = e.id AND l.status = 'VALIDEE' AND l.kind <> 'JUSTIFICATION'
                        AND $1::date BETWEEN l.start_date AND l.end_date LIMIT 1) lv ON true
     WHERE e.deleted_at IS NULL AND e.status = 'ACTIF' AND e.hire_date <= $1::date AND ($2::text IS NULL OR e.company = $2)
     ORDER BY a.clock_in NULLS LAST, e.last_name`,
    [d, company || null]);
  const past = d < todayDakar() || calc.minutesOfDay(new Date()) > calc.toMinutes(s.work_end);
  const list = rows.map((r) => ({
    ...r,
    status: r.leave_kind ? 'CONGE' : r.clock_in ? (r.late_minutes > 0 ? 'RETARD' : 'PRESENT') : (past ? 'ABSENT' : 'NON_POINTE'),
  }));
  const count = (st) => list.filter((x) => x.status === st).length;
  return {
    day: d, workday: calc.isWorkday(d, s), hours: `${s.work_start} → ${s.work_end}`, tolerance: s.late_tolerance,
    counts: { total: list.length, present: count('PRESENT') + count('RETARD'), late: count('RETARD'), absent: count('ABSENT'), not_clocked: count('NON_POINTE'), leave: count('CONGE') },
    employees: list,
  };
}

// ─── Demandes : congés, justifications, heures sup, avances ─────────────────
async function notifyEmployee(e, text) {
  try {
    await whatsapp.sendText(e.phone, text);
    return true;
  } catch {
    return false;
  }
}

async function createLeave(employeeId, input, actor) {
  const s = await getSettings();
  const e = await getEmployee(employeeId);
  const kind = input.kind;
  if (!LEAVE_LABELS[kind]) throw bad('Type de demande invalide');
  const start = String(input.start_date || '').slice(0, 10);
  const end = String(input.end_date || input.start_date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || end < start) throw bad('Dates invalides');
  const today = todayDakar();
  if (kind === 'JUSTIFICATION') {
    if (start > today) throw bad('On ne justifie qu\'une absence ou un retard passé');
    if (!['ABSENCE', 'RETARD'].includes(input.justify_type)) throw bad('Précisez : absence ou retard');
  } else if (actor?.self && start < today && kind !== 'MALADIE') {
    throw bad('La date de début est passée : utilisez « Justifier une absence »');
  }
  if (!String(input.reason || '').trim() && kind !== 'ANNUEL') throw bad('Motif obligatoire');
  const days = kind === 'JUSTIFICATION' && input.justify_type === 'RETARD' ? 0 : calc.leaveDays(start, end, !!input.half_day, s);
  if (kind !== 'JUSTIFICATION' && days <= 0) throw bad('Aucun jour ouvré dans cette période');
  if (kind === 'JUSTIFICATION' && input.justify_type === 'ABSENCE' && days <= 0) throw bad("Ce jour n'était pas travaillé : rien à justifier");
  if (kind === 'ANNUEL') {
    const { rows: ls } = await q('SELECT * FROM app.hr_leaves WHERE employee_id = $1', [employeeId]);
    const bal = calc.leaveBalance({ employee: e, leaves: ls, year: Number(start.slice(0, 4)), today, settings: s });
    if (days > bal.remaining - bal.pending) throw bad(`Solde insuffisant : ${bal.remaining - bal.pending} jour(s) disponible(s)`);
  }
  const { rows: overlap } = await q(
    `SELECT 1 FROM app.hr_leaves WHERE employee_id = $1 AND status IN ('EN_ATTENTE','VALIDEE') AND kind <> 'JUSTIFICATION'
       AND $4 <> 'JUSTIFICATION' AND start_date <= $3 AND end_date >= $2 LIMIT 1`,
    [employeeId, start, end, kind]);
  if (overlap[0]) throw new HttpError(409, 'Une demande couvre déjà une partie de ces dates');
  const autoApprove = !actor?.self && input.approve === true;
  const { rows } = await q(
    `INSERT INTO app.hr_leaves (employee_id, kind, start_date, end_date, half_day, days, justify_type, reason, doc_url, status, decided_by, decided_at, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
    [employeeId, kind, start, end, !!input.half_day, days, kind === 'JUSTIFICATION' ? input.justify_type : null, input.reason || null, input.doc_url || null,
      autoApprove ? 'VALIDEE' : 'EN_ATTENTE', autoApprove ? actor.id : null, autoApprove ? new Date() : null, actor?.id || null]);
  if (!autoApprove) {
    await logActivity({
      company: e.company, type: kind === 'JUSTIFICATION' ? 'hr.justification_requested' : 'hr.leave_requested',
      title: `${kind === 'JUSTIFICATION' ? `Justification d'${input.justify_type === 'RETARD' ? 'un retard' : 'une absence'}` : LEAVE_LABELS[kind]} : ${fullName(e)}`,
      body: `${start === end ? dateFr(start) : `${dateFr(start)} → ${dateFr(end)}`}${days ? ` · ${days} j` : ''}${input.reason ? ` · ${input.reason}` : ''}`,
      entityType: 'hr_leave', entityId: rows[0].id, actor: fullName(e),
    });
  }
  return rows[0];
}

async function createOvertime(employeeId, input) {
  const e = await getEmployee(employeeId);
  const day = String(input.day || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw bad('Date invalide');
  if (day > calc.addDays(todayDakar(), 31)) throw bad('Date trop lointaine');
  if (!/^\d{2}:\d{2}$/.test(input.start_time || '') || !/^\d{2}:\d{2}$/.test(input.end_time || '')) throw bad('Heures invalides');
  let minutes = calc.toMinutes(input.end_time) - calc.toMinutes(input.start_time);
  if (minutes <= 0) minutes += 1440; // passe minuit
  if (minutes > 12 * 60) throw bad('12 heures au maximum');
  if (!String(input.reason || '').trim()) throw bad('Raison obligatoire');
  const s = await getSettings();
  const kind = ['NUIT', 'DIMANCHE_FERIE'].includes(input.kind) ? input.kind
    : (calc.isoWeekday(day) === 7 || calc.isHoliday(day, s) ? 'DIMANCHE_FERIE' : 'JOUR');
  const { rows: dup } = await q("SELECT 1 FROM app.hr_overtime WHERE employee_id = $1 AND day = $2 AND status IN ('EN_ATTENTE','VALIDEE')", [employeeId, day]);
  if (dup[0]) throw new HttpError(409, 'Une demande existe déjà pour ce jour');
  const { rows } = await q(
    'INSERT INTO app.hr_overtime (employee_id, day, start_time, end_time, minutes, kind, reason) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
    [employeeId, day, input.start_time, input.end_time, minutes, kind, String(input.reason).trim()]);
  await logActivity({ company: e.company, type: 'hr.overtime_requested', title: `Heures sup : ${fullName(e)}`, body: `${dateFr(day)} · ${input.start_time} → ${input.end_time} (${Math.round(minutes / 6) / 10} h) · ${input.reason}`, entityType: 'hr_overtime', entityId: rows[0].id, actor: fullName(e) });
  return rows[0];
}

async function activeContract(employeeId, client = pool) {
  const { rows } = await Q(client, "SELECT * FROM app.hr_contracts WHERE employee_id = $1 AND status = 'ACTIF' ORDER BY start_date DESC LIMIT 1", [employeeId]);
  return rows[0] || null;
}

const nextPeriod = (p) => { const [y, m] = p.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; };

async function createAdvance(employeeId, input, actor) {
  const s = await getSettings();
  const e = await getEmployee(employeeId);
  const amount = Math.round(Number(input.amount) || 0);
  const months = Math.round(Number(input.months) || 1);
  if (!(amount > 0)) throw bad('Montant invalide');
  if (months < 1 || months > (input.kind === 'PRET' ? 24 : 12)) throw bad('Durée de remboursement invalide');
  if (!String(input.reason || '').trim()) throw bad('Motif obligatoire');
  const contract = await activeContract(employeeId);
  if (!contract) throw bad('Pas de contrat actif');
  const monthly = Math.ceil(amount / months);
  if (actor?.self) {
    const max = Math.floor((Number(contract.base_salary) * s.advance_max_pct) / 100);
    if (monthly > max) throw bad(`La retenue mensuelle dépasse le plafond de ${money(max)} (${s.advance_max_pct} % du salaire)`);
    const { rows: open } = await q("SELECT 1 FROM app.hr_advances WHERE employee_id = $1 AND status IN ('EN_ATTENTE','EN_COURS') AND kind <> 'RETENUE'", [employeeId]);
    if (open[0]) throw new HttpError(409, 'Une avance est déjà en cours de remboursement ou en attente');
  }
  const direct = !actor?.self && input.approve !== false;
  const first = input.first_period && /^\d{4}-\d{2}$/.test(input.first_period) ? input.first_period : nextPeriod(todayDakar().slice(0, 7));
  const { rows } = await q(
    `INSERT INTO app.hr_advances (employee_id, kind, amount, months, monthly, first_period, reason, status, decided_by, decided_at, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [employeeId, input.kind === 'PRET' ? 'PRET' : 'AVANCE', amount, months, monthly, first, String(input.reason).trim(),
      direct ? 'EN_COURS' : 'EN_ATTENTE', direct ? actor?.id : null, direct ? new Date() : null, actor?.id || null]);
  await logActivity({
    company: e.company, type: direct ? 'hr.advance_created' : 'hr.advance_requested',
    title: `${direct ? (input.kind === 'PRET' ? 'Prêt accordé' : 'Avance accordée') : 'Demande d\'avance'} : ${fullName(e)}`,
    body: `${months} mois · ${money(monthly)} / mois · ${input.reason}`, amount, entityType: 'hr_advance', entityId: rows[0].id, actor: direct ? actor?.name : fullName(e),
  });
  return rows[0];
}

const REQUEST_TABLES = { leave: 'hr_leaves', overtime: 'hr_overtime', advance: 'hr_advances' };

/**
 * Valider ou refuser une demande (congé, justification, heures sup, avance).
 * Le refus exige un motif ; l'employé est prévenu sur WhatsApp.
 */
async function decideRequest(kind, id, { approve, note, approved_minutes, first_period }, user) {
  const table = REQUEST_TABLES[kind];
  if (!table) throw bad('Type de demande inconnu');
  if (!approve && !String(note || '').trim()) throw bad('Motif du refus obligatoire');
  const row = await tx(async (c) => {
    const { rows } = await Q(c, `SELECT * FROM app.${table} WHERE id = $1 FOR UPDATE`, [id]);
    const r = rows[0];
    if (!r) throw new HttpError(404, 'Demande introuvable');
    if (r.status !== 'EN_ATTENTE') throw new HttpError(409, 'Cette demande a déjà été traitée');
    let status = approve ? 'VALIDEE' : 'REFUSEE';
    const extra = [];
    const params = [id, user?.id || null, note || null];
    if (kind === 'advance' && approve) {
      status = 'EN_COURS';
      if (first_period && /^\d{4}-\d{2}$/.test(first_period)) { params.push(first_period); extra.push(`first_period = $${params.length}`); }
    }
    if (kind === 'overtime' && approve) {
      const m = Math.round(Number(approved_minutes ?? r.minutes));
      if (!(m > 0)) throw bad('Durée validée invalide');
      params.push(m); extra.push(`approved_minutes = $${params.length}`);
    }
    params.push(status);
    const { rows: up } = await Q(c,
      `UPDATE app.${table} SET status = $${params.length}, decided_by = $2, decided_at = now(), decision_note = $3${extra.length ? `, ${extra.join(', ')}` : ''}
       WHERE id = $1 RETURNING *`, params);
    return up[0];
  });
  const e = await getEmployee(row.employee_id);
  // Message à l'employé
  const ok = approve ? 'validée ✅' : 'refusée ❌';
  let what;
  if (kind === 'leave') {
    what = row.kind === 'JUSTIFICATION'
      ? `Votre justification ${row.justify_type === 'RETARD' ? 'de retard' : "d'absence"} du ${dateFr(row.start_date)}`
      : `Votre demande de ${LEAVE_LABELS[row.kind].toLowerCase()} du ${dateFr(row.start_date)} au ${dateFr(row.end_date)} (${Number(row.days)} j)`;
  } else if (kind === 'overtime') {
    what = `Votre demande d'heures supplémentaires du ${dateFr(row.day)} (${Math.round((row.approved_minutes ?? row.minutes) / 6) / 10} h)`;
  } else {
    what = `Votre demande d'avance de ${money(row.amount)} (${row.months} mois, ${money(row.monthly)} retenus par mois à partir de ${monthFr(row.first_period)})`;
  }
  const notified = await notifyEmployee(e, `Bonjour ${e.first_name},\n${what} a été ${ok}.${!approve ? `\nMotif : ${note}` : ''}\n— ${COMPANY_NAMES[e.company]}`);
  await logActivity({
    company: e.company, type: `hr.${kind}_${approve ? 'approved' : 'rejected'}`,
    title: `${approve ? 'Validé' : 'Refusé'} : ${what.replace(/^Votre /, '').replace(/^demande d[e'] ?/, '')} — ${fullName(e)}`.slice(0, 280),
    body: note || null, entityType: `hr_${kind}`, entityId: id, actor: user?.name,
  });
  return { ...row, notified };
}

async function cancelRequest(kind, id, employeeId) {
  const table = REQUEST_TABLES[kind];
  const { rows } = await q(`UPDATE app.${table} SET status = 'ANNULEE' WHERE id = $1 AND employee_id = $2 AND status = 'EN_ATTENTE' RETURNING *`, [id, employeeId]);
  if (!rows[0]) throw new HttpError(409, 'Cette demande ne peut plus être annulée');
  return rows[0];
}

// Boîte de validation : toutes les demandes en attente (+ dépenses)
async function inbox({ company } = {}) {
  const s = await getSettings();
  const today = todayDakar();
  const c = company || null;
  const [leaves, overtime, advances, depenses] = await Promise.all([
    q(`SELECT l.*, e.first_name, e.last_name, e.position, e.company, e.phone, e.hire_date, e.leave_opening_balance, dp.name AS department
       FROM app.hr_leaves l JOIN app.hr_employees e ON e.id = l.employee_id LEFT JOIN app.hr_departments dp ON dp.id = e.department_id
       WHERE l.status = 'EN_ATTENTE' AND ($1::text IS NULL OR e.company = $1) ORDER BY l.created_at`, [c]).then((r) => r.rows),
    q(`SELECT o.*, e.first_name, e.last_name, e.position, e.company, e.phone FROM app.hr_overtime o JOIN app.hr_employees e ON e.id = o.employee_id
       WHERE o.status = 'EN_ATTENTE' AND ($1::text IS NULL OR e.company = $1) ORDER BY o.created_at`, [c]).then((r) => r.rows),
    q(`SELECT a.*, e.first_name, e.last_name, e.position, e.company, e.phone, ct.base_salary FROM app.hr_advances a JOIN app.hr_employees e ON e.id = a.employee_id
       LEFT JOIN app.hr_contracts ct ON ct.employee_id = e.id AND ct.status = 'ACTIF'
       WHERE a.status = 'EN_ATTENTE' AND ($1::text IS NULL OR e.company = $1) ORDER BY a.created_at`, [c]).then((r) => r.rows),
    (company && company !== 'realtech') ? [] : q(`SELECT d.id, d.description, d.categorie, d.montant, d.created_at,
         COALESCE(u.full_name, u.email) AS employe
       FROM app.depenses d LEFT JOIN app.users u ON u.id = d.created_by WHERE d.statut = 'en_attente' ORDER BY d.created_at`).then((r) => r.rows).catch(() => []),
  ]);
  // Pour un congé : solde restant et collègues absents en même temps
  const items = [];
  for (const l of leaves) {
    const { rows: ls } = await q('SELECT * FROM app.hr_leaves WHERE employee_id = $1', [l.employee_id]);
    const bal = calc.leaveBalance({ employee: { hire_date: l.hire_date, leave_opening_balance: l.leave_opening_balance }, leaves: ls, year: Number(String(l.start_date).slice(0, 4)), today, settings: s });
    const { rows: overlap } = await q(
      `SELECT e.first_name || ' ' || e.last_name AS name FROM app.hr_leaves x JOIN app.hr_employees e ON e.id = x.employee_id
       WHERE x.id <> $1 AND x.status = 'VALIDEE' AND x.kind <> 'JUSTIFICATION' AND x.start_date <= $3 AND x.end_date >= $2`,
      [l.id, l.start_date, l.end_date]);
    items.push({ ...l, type: l.kind === 'JUSTIFICATION' ? 'justification' : 'leave', kind: 'leave', leave_kind: l.kind, balance: bal, overlaps: overlap.map((o) => o.name) });
  }
  for (const o of overtime) items.push({ ...o, type: 'overtime', kind: 'overtime', ot_kind: o.kind });
  for (const a of advances) items.push({ ...a, type: 'advance', kind: 'advance', advance_kind: a.kind });
  for (const d of depenses) items.push({ ...d, type: 'depense', kind: 'depense', company: 'realtech' });
  items.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  return items;
}

// ─── Primes ──────────────────────────────────────────────────────────────────
async function createBonus(employeeId, input, user) {
  const e = await getEmployee(employeeId);
  const amount = Math.round(Number(input.amount) || 0);
  if (!(amount > 0)) throw bad('Montant invalide');
  if (!String(input.label || '').trim()) throw bad('Libellé obligatoire');
  const period = /^\d{4}-\d{2}$/.test(input.period || '') ? input.period : todayDakar().slice(0, 7);
  const { rows: run } = await q("SELECT status FROM app.hr_payroll_runs WHERE company = $1 AND period = $2", [e.company, period]);
  if (run[0] && run[0].status !== 'BROUILLON') throw bad(`La paie de ${monthFr(period)} est déjà validée : choisissez le mois suivant`);
  const { rows } = await q('INSERT INTO app.hr_bonuses (employee_id, period, label, amount, taxable, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
    [employeeId, period, String(input.label).trim(), amount, input.taxable !== false, user?.id || null]);
  await logActivity({ company: e.company, type: 'hr.bonus_created', title: `Prime : ${fullName(e)}`, body: `${input.label} · paie de ${monthFr(period)}`, amount, entityType: 'hr_bonus', entityId: rows[0].id, actor: user?.name });
  return rows[0];
}

async function deleteBonus(id) {
  const { rows } = await q('DELETE FROM app.hr_bonuses WHERE id = $1 AND payslip_id IS NULL RETURNING id', [id]);
  if (!rows[0]) throw new HttpError(409, 'Prime déjà payée : suppression impossible');
  return { ok: true };
}

async function listAdvancesAndBonuses({ company, period } = {}) {
  const p = period || todayDakar().slice(0, 7);
  const [advances, bonuses] = await Promise.all([
    q(`SELECT a.*, e.first_name, e.last_name, e.position, e.company FROM app.hr_advances a JOIN app.hr_employees e ON e.id = a.employee_id
       WHERE ($1::text IS NULL OR e.company = $1) ORDER BY (a.status IN ('EN_ATTENTE','EN_COURS')) DESC, a.created_at DESC LIMIT 200`, [company || null]).then((r) => r.rows),
    q(`SELECT b.*, e.first_name, e.last_name, e.position, e.company FROM app.hr_bonuses b JOIN app.hr_employees e ON e.id = b.employee_id
       WHERE ($1::text IS NULL OR e.company = $1) AND b.period >= to_char(($2 || '-01')::date - interval '5 months', 'YYYY-MM')
       ORDER BY b.period DESC, b.created_at DESC`, [company || null, p]).then((r) => r.rows),
  ]);
  return { period: p, advances, bonuses };
}

// ─── Paie ────────────────────────────────────────────────────────────────────
async function loadPayrollInputs(company, period, client = pool) {
  const { start, end } = calc.periodBounds(period);
  const [emps, contracts, att, leaves, ot, bonuses, advances] = await Promise.all([
    Q(client, `SELECT e.*, d.name AS department FROM app.hr_employees e LEFT JOIN app.hr_departments d ON d.id = e.department_id
               WHERE e.company = $1 AND e.deleted_at IS NULL AND e.hire_date <= $3 AND (e.status <> 'SORTI' OR e.exit_date >= $2)
               ORDER BY e.last_name, e.first_name`, [company, start, end]),
    // Contrat en vigueur sur le mois (le plus récent qui chevauche)
    Q(client, `SELECT DISTINCT ON (employee_id) * FROM app.hr_contracts
               WHERE start_date <= $2 AND (end_date IS NULL OR end_date >= $1) AND status IN ('ACTIF','SUSPENDU','TERMINE','RESILIE','RENOUVELE')
               ORDER BY employee_id, (status IN ('ACTIF','SUSPENDU')) DESC, start_date DESC`, [start, end]),
    Q(client, 'SELECT * FROM app.hr_attendance WHERE day BETWEEN $1 AND $2', [start, end]),
    Q(client, "SELECT * FROM app.hr_leaves WHERE status IN ('VALIDEE','EN_ATTENTE') AND start_date <= $2 AND end_date >= $1", [start, end]),
    Q(client, "SELECT * FROM app.hr_overtime WHERE day BETWEEN $1 AND $2", [start, end]),
    Q(client, 'SELECT * FROM app.hr_bonuses WHERE period = $1', [period]),
    Q(client, "SELECT * FROM app.hr_advances WHERE status = 'EN_COURS'", []),
  ]);
  const by = (rows, key = 'employee_id') => rows.reduce((m, r) => m.set(r[key], [...(m.get(r[key]) || []), r]), new Map());
  return {
    employees: emps.rows, contracts: new Map(contracts.rows.map((c) => [c.employee_id, c])),
    att: by(att.rows), leaves: by(leaves.rows), ot: by(ot.rows), bonuses: by(bonuses.rows), advances: by(advances.rows),
  };
}

/** Contrôle et calcul de la paie d'un mois, sans rien enregistrer (étapes 1 et 2). */
async function payrollPreview(company, period) {
  if (!COMPANY_NAMES[company]) throw bad('Société inconnue');
  if (!/^\d{4}-\d{2}$/.test(period)) throw bad('Mois invalide');
  const s = await getSettings();
  const today = todayDakar();
  const { rows: runRows } = await q('SELECT * FROM app.hr_payroll_runs WHERE company = $1 AND period = $2', [company, period]);
  const run = runRows[0] || null;
  if (run && run.status !== 'BROUILLON') {
    const { rows } = await q(
      `SELECT p.*, e.first_name, e.last_name, e.position, e.matricule, e.pay_method AS emp_pay_method, e.phone
       FROM app.hr_payslips p JOIN app.hr_employees e ON e.id = p.employee_id WHERE p.run_id = $1 ORDER BY e.last_name`, [run.id]);
    return { company, period, run, settings_validated: s.validated_by_accountant, employees: rows.map((r) => ({ ...r, ready: true, blockers: [], warnings: r.warnings })), totals: run.totals };
  }
  const inp = await loadPayrollInputs(company, period);
  const list = inp.employees.map((e) => {
    const contract = inp.contracts.get(e.id) || null;
    const ot = (inp.ot.get(e.id) || []);
    const pendingOt = ot.filter((o) => o.status === 'EN_ATTENTE');
    const r = calc.computePayslip({
      period, today, employee: e, contract, attendance: inp.att.get(e.id) || [], leaves: inp.leaves.get(e.id) || [],
      overtime: ot.filter((o) => o.status === 'VALIDEE'), bonuses: (inp.bonuses.get(e.id) || []).filter((b) => !b.payslip_id),
      advances: inp.advances.get(e.id) || [], settings: s,
    });
    if (pendingOt.length) r.warnings.push(`${pendingOt.length} demande(s) d'heures sup en attente de validation`);
    return {
      employee_id: e.id, first_name: e.first_name, last_name: e.last_name, position: e.position, matricule: e.matricule, department: e.department,
      pay_method: e.pay_method, phone: e.phone, contract_id: contract?.id || null, base_salary: contract ? Number(contract.base_salary) : 0,
      ready: r.blockers.length === 0, ...r,
    };
  });
  const ok = list.filter((x) => x.ready);
  const totals = {
    employees: ok.length, excluded: list.length - ok.length,
    gross: ok.reduce((t, x) => t + x.gross, 0), net: ok.reduce((t, x) => t + x.net, 0),
    employer_cost: ok.reduce((t, x) => t + x.employer_cost, 0),
    employer_charges: ok.reduce((t, x) => t + x.lines.reduce((u, l) => u + l.employer, 0), 0),
    advances: ok.reduce((t, x) => t + x.lines.filter((l) => l.code === 'AVANCE').reduce((u, l) => u + l.retenue, 0), 0),
    by_method: ok.reduce((m, x) => ({ ...m, [x.pay_method]: (m[x.pay_method] || 0) + 1 }), {}),
  };
  return { company, period, run, settings_validated: s.validated_by_accountant, employees: list, totals, pay_day: `${nextPeriod(period)}-${String(s.pay_day).padStart(2, '0')}` };
}

/** Étape 3 : figer les bulletins (paie validée, plus modifiable). */
async function validatePayroll(company, period, user) {
  const pv = await payrollPreview(company, period);
  if (pv.run && pv.run.status !== 'BROUILLON') throw new HttpError(409, 'Cette paie est déjà validée');
  const ok = pv.employees.filter((x) => x.ready);
  if (!ok.length) throw bad('Aucun employé prêt pour cette paie');
  const s = await getSettings();
  return tx(async (c) => {
    const { rows } = await Q(c,
      `INSERT INTO app.hr_payroll_runs (company, period, status, totals, validated_by, validated_at) VALUES ($1,$2,'VALIDEE',$3::jsonb,$4,now())
       ON CONFLICT (company, period) DO UPDATE SET status = 'VALIDEE', totals = EXCLUDED.totals, validated_by = EXCLUDED.validated_by, validated_at = now()
       WHERE app.hr_payroll_runs.status = 'BROUILLON' RETURNING *`,
      [company, period, JSON.stringify(pv.totals), user?.id || null]);
    if (!rows[0]) throw new HttpError(409, 'Cette paie est déjà validée');
    const run = rows[0];
    let n = 0;
    for (const x of ok) {
      n++;
      const number = `BP-${period}-${company === 'albouraq' ? 'AB' : 'RT'}${String(n).padStart(3, '0')}`;
      const snapshot = {
        employee: { name: `${x.first_name} ${x.last_name}`, matricule: x.matricule, position: x.position, department: x.department },
        contract_id: x.contract_id, counters: x.counters, company: s.companies[company],
      };
      const { rows: ps } = await Q(c,
        `INSERT INTO app.hr_payslips (run_id, employee_id, number, lines, snapshot, gross, deductions, net, employer_cost, warnings, pay_method)
         VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7,$8,$9,$10::jsonb,$11) RETURNING id`,
        [run.id, x.employee_id, number, JSON.stringify(x.lines), JSON.stringify(snapshot), x.gross, x.deductions, x.net, x.employer_cost, JSON.stringify(x.warnings), x.pay_method]);
      const bonusIds = x.lines.filter((l) => l.code.startsWith('PRIME') && l.ref).map((l) => l.ref);
      if (bonusIds.length) await Q(c, 'UPDATE app.hr_bonuses SET payslip_id = $1 WHERE id = ANY($2::uuid[])', [ps[0].id, bonusIds]);
    }
    await logActivity({ company, type: 'hr.payroll_validated', title: `Paie de ${monthFr(period)} validée`, body: `${ok.length} bulletin(s) · net total ${money(pv.totals.net)}`, amount: pv.totals.net, entityType: 'hr_payroll_run', entityId: run.id, actor: user?.name }, c);
    return run;
  });
}

/** Étape 4 : marquer payé (remboursement des avances) et envoyer les bulletins. */
async function payPayroll(company, period, { method, paid_at, send = true } = {}, user) {
  const run = await tx(async (c) => {
    const { rows } = await Q(c, 'SELECT * FROM app.hr_payroll_runs WHERE company = $1 AND period = $2 FOR UPDATE', [company, period]);
    const r = rows[0];
    if (!r || r.status === 'BROUILLON') throw bad("Validez d'abord la paie");
    if (r.status === 'PAYEE') throw new HttpError(409, 'Paie déjà marquée payée');
    const at = paid_at ? new Date(`${String(paid_at).slice(0, 10)}T12:00:00Z`) : new Date();
    await Q(c, `UPDATE app.hr_payslips SET paid_at = $2, pay_method = COALESCE($3, pay_method) WHERE run_id = $1`, [r.id, at, method || null]);
    // Remboursement des avances retenues sur ces bulletins
    const { rows: slips } = await Q(c, 'SELECT lines FROM app.hr_payslips WHERE run_id = $1', [r.id]);
    for (const s of slips) {
      for (const l of s.lines.filter((x) => x.code === 'AVANCE' && x.ref)) {
        await Q(c, `UPDATE app.hr_advances SET repaid = repaid + $2, status = CASE WHEN repaid + $2 >= amount THEN 'REMBOURSEE' ELSE status END WHERE id = $1`, [l.ref, l.retenue]);
      }
    }
    const { rows: up } = await Q(c, "UPDATE app.hr_payroll_runs SET status = 'PAYEE', paid_at = $2, paid_by = $3 WHERE id = $1 RETURNING *", [r.id, at, user?.id || null]);
    await logActivity({ company, type: 'hr.payroll_paid', title: `Salaires de ${monthFr(period)} payés`, body: `${r.totals?.employees || ''} employé(s)`, amount: r.totals?.net, entityType: 'hr_payroll_run', entityId: r.id, actor: user?.name }, c);
    return up[0];
  });
  const result = { run, sent: 0, failed: [] };
  if (send) {
    const { rows } = await q('SELECT id FROM app.hr_payslips WHERE run_id = $1', [run.id]);
    for (const p of rows) {
      const r = await sendPayslip(p.id).catch((e) => ({ ok: false, error: e.message }));
      if (r.ok) result.sent++; else result.failed.push(r.error);
    }
  }
  return result;
}

async function payslipCtx(id) {
  const { rows } = await q(
    `SELECT p.*, r.period, r.company, r.status AS run_status, e.first_name, e.last_name, e.phone, e.matricule, e.hire_date, e.pay_account,
            e.position, e.family_parts, c.contract_type
     FROM app.hr_payslips p JOIN app.hr_payroll_runs r ON r.id = p.run_id JOIN app.hr_employees e ON e.id = p.employee_id
     LEFT JOIN app.hr_contracts c ON c.id = (p.snapshot->>'contract_id')::uuid WHERE p.id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, 'Bulletin introuvable');
  const s = await getSettings();
  const { rows: ls } = await q('SELECT * FROM app.hr_leaves WHERE employee_id = $1', [rows[0].employee_id]);
  const balance = calc.leaveBalance({ employee: { hire_date: rows[0].hire_date, leave_opening_balance: 0 }, leaves: ls, year: Number(rows[0].period.slice(0, 4)), today: todayDakar(), settings: s });
  return { slip: rows[0], company: { ...s.companies[rows[0].company], key: rows[0].company }, balance };
}

async function sendPayslip(id) {
  const { renderPayslipPdf } = require('./hrPdf');
  const ctx = await payslipCtx(id);
  const buffer = await renderPayslipPdf(ctx);
  const p = ctx.slip;
  try {
    await whatsapp.sendDocument(p.phone, buffer, `Bulletin-${p.period}-${p.last_name}.pdf`,
      `Bonjour ${p.first_name}, voici votre bulletin de paie de ${monthFr(p.period)}.\nNet à payer : ${money(p.net)}.\n— ${ctx.company.name}`);
    await q('UPDATE app.hr_payslips SET sent_at = now(), send_error = NULL WHERE id = $1', [id]);
    return { ok: true };
  } catch (e) {
    await q('UPDATE app.hr_payslips SET send_error = $2 WHERE id = $1', [id, e.message.slice(0, 300)]);
    return { ok: false, error: `${p.first_name} ${p.last_name} : ${e.message}` };
  }
}

// Revenir en brouillon (erreur repérée avant paiement) : bulletins supprimés, primes libérées
async function reopenPayroll(company, period, user) {
  return tx(async (c) => {
    const { rows } = await Q(c, 'SELECT * FROM app.hr_payroll_runs WHERE company = $1 AND period = $2 FOR UPDATE', [company, period]);
    const r = rows[0];
    if (!r || r.status !== 'VALIDEE') throw bad('Seule une paie validée et non payée peut être rouverte');
    await Q(c, 'UPDATE app.hr_bonuses SET payslip_id = NULL WHERE payslip_id IN (SELECT id FROM app.hr_payslips WHERE run_id = $1)', [r.id]);
    await Q(c, 'DELETE FROM app.hr_payslips WHERE run_id = $1', [r.id]);
    await Q(c, "UPDATE app.hr_payroll_runs SET status = 'BROUILLON', validated_at = NULL, validated_by = NULL WHERE id = $1", [r.id]);
    await logActivity({ company, type: 'hr.payroll_reopened', title: `Paie de ${monthFr(period)} rouverte`, entityType: 'hr_payroll_run', entityId: r.id, actor: user?.name }, c);
    return { ok: true };
  });
}

// ─── Tableau de bord ─────────────────────────────────────────────────────────
async function dashboard({ company } = {}) {
  const board = await attendanceBoard({ company });
  const c = company || null;
  const [pending, expiring, payroll, headcount] = await Promise.all([
    inbox({ company }).then((items) => ({
      total: items.length,
      leave: items.filter((i) => i.type === 'leave').length, justification: items.filter((i) => i.type === 'justification').length,
      overtime: items.filter((i) => i.type === 'overtime').length, advance: items.filter((i) => i.type === 'advance').length,
      depense: items.filter((i) => i.type === 'depense').length,
    })),
    q(`SELECT c.id, c.reference, c.contract_type, c.end_date, e.id AS employee_id, e.first_name, e.last_name, (c.end_date - (now() AT TIME ZONE 'Africa/Dakar')::date) AS days_left
       FROM app.hr_contracts c JOIN app.hr_employees e ON e.id = c.employee_id
       WHERE c.status = 'ACTIF' AND c.end_date IS NOT NULL AND c.end_date <= (now() AT TIME ZONE 'Africa/Dakar')::date + 45 AND ($1::text IS NULL OR e.company = $1)
       ORDER BY c.end_date`, [c]).then((r) => r.rows),
    q(`SELECT company, period, status, totals FROM app.hr_payroll_runs WHERE ($1::text IS NULL OR company = $1) ORDER BY period DESC LIMIT 4`, [c]).then((r) => r.rows),
    q(`SELECT count(*)::int AS employees, COALESCE(sum(ct.base_salary), 0) AS base_total
       FROM app.hr_employees e LEFT JOIN app.hr_contracts ct ON ct.employee_id = e.id AND ct.status = 'ACTIF'
       WHERE e.deleted_at IS NULL AND e.status = 'ACTIF' AND ($1::text IS NULL OR e.company = $1)`, [c]).then((r) => r.rows[0]),
  ]);
  const s = await getSettings();
  const today = todayDakar();
  const lastMonth = (() => { const [y, m] = today.slice(0, 7).split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; })();
  return {
    today: board.counts, hours: board.hours, pending, expiring, payroll,
    headcount: { employees: headcount.employees, base_total: Number(headcount.base_total) },
    next_payroll: { period: lastMonth, pay_day: `${today.slice(0, 7)}-${String(s.pay_day).padStart(2, '0')}`, done: payroll.some((p) => p.period === lastMonth && p.status === 'PAYEE') },
    settings_validated: s.validated_by_accountant,
  };
}

// ─── Tâche quotidienne : contrats qui expirent ───────────────────────────────
async function runDailyHr() {
  try {
    // Contrats arrivés à échéance → terminés
    const { rows: ended } = await q(
      `UPDATE app.hr_contracts SET status = 'TERMINE', ended_at = now(), history = history || '[{"action":"Fin du contrat (échéance)"}]'::jsonb
       WHERE status = 'ACTIF' AND end_date < (now() AT TIME ZONE 'Africa/Dakar')::date RETURNING id, employee_id, reference`);
    for (const c of ended) {
      const e = await getEmployee(c.employee_id).catch(() => null);
      if (e) await logActivity({ company: e.company, type: 'hr.contract_ended', title: `Fin de contrat : ${fullName(e)}`, body: c.reference, entityType: 'hr_contract', entityId: c.id });
    }
    // Alerte 30 jours avant la fin (une seule fois)
    const { rows: soon } = await q(
      `UPDATE app.hr_contracts c SET expiry_alerted_at = now() FROM app.hr_employees e
       WHERE e.id = c.employee_id AND c.status = 'ACTIF' AND c.end_date IS NOT NULL AND c.expiry_alerted_at IS NULL
         AND c.end_date <= (now() AT TIME ZONE 'Africa/Dakar')::date + 30
       RETURNING c.id, c.reference, c.contract_type, c.end_date, e.first_name, e.last_name, e.company`);
    for (const c of soon) {
      await logActivity({ company: c.company, type: 'hr.contract_expiring', title: `Contrat ${c.contract_type} qui expire : ${c.first_name} ${c.last_name}`, body: `Fin le ${dateFr(c.end_date)} · renouveler ou laisser expirer`, entityType: 'hr_contract', entityId: c.id });
    }
    return { ended: ended.length, alerted: soon.length };
  } catch (e) {
    if (e.code !== '42P01') console.warn('[RH] Tâche quotidienne :', e.message);
    return { error: e.message };
  }
}

module.exports = {
  HttpError, todayDakar, COMPANY_NAMES, LEAVE_LABELS, OT_LABELS, fullName, monthFr,
  getSettings, saveSettings,
  listEmployees, getEmployee, employeeDetail, createEmployee, updateEmployee, setEmployeeExit, resetPortalCode, linkUser, linkableUsers,
  listDepartments, createDepartment, deleteDepartment,
  createContract, updateContract, setContractStatus, renewContract, contractCtx, activeContract,
  clockIn, clockOut, setAttendance, deleteAttendance, attendanceBoard,
  createLeave, createOvertime, createAdvance, decideRequest, cancelRequest, inbox,
  createBonus, deleteBonus, listAdvancesAndBonuses,
  payrollPreview, validatePayroll, payPayroll, reopenPayroll, payslipCtx, sendPayslip,
  dashboard, runDailyHr, monthSummary,
};
