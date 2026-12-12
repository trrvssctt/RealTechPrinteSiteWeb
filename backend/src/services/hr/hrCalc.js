// ─────────────────────────────────────────────────────────────────────────────
// RH & paie : règles de calcul (fonctions pures, sans base de données).
// Taux et barèmes : valeurs par défaut du droit sénégalais, modifiables dans
// Admin › RH › Paramètres. À faire valider par le comptable avant la 1re paie.
// ─────────────────────────────────────────────────────────────────────────────

const DEFAULT_SETTINGS = {
  work_start: '08:00',
  work_end: '17:00',
  break_minutes: 60,
  workdays: [1, 2, 3, 4, 5],          // 1 = lundi … 7 = dimanche
  late_tolerance: 10,                  // minutes sans conséquence
  rules: {
    late_threshold: 15,                // retard > 15 min →
    late_deduct_hours: 1,              //   retenir 1 h de salaire (sauf justification validée)
    late_warning_count: 3,             // 3 retards dans le mois → avertissement
    absence_deduct_days: 1,            // absence non justifiée → 1 jour retenu
  },
  pay_day: 10,                         // paie du mois M versée le 10 de M+1
  overtime: { first8: 15, beyond8: 40, night: 60, sunday: 60 }, // majorations en %
  advance_max_pct: 30,                 // plafond d'une avance : 30 % du salaire de base
  leave_days_per_month: 2,             // congés acquis par mois travaillé
  fixed_holidays: ['01-01', '04-04', '05-01', '08-15', '11-01', '12-25'],
  holidays: [],                        // fêtes mobiles (Tabaski, Korité, Maouloud…) : 'YYYY-MM-DD'
  social: {
    ipres_rg_emp: 5.6, ipres_rg_er: 8.4, ipres_rg_cap: 432000,     // IPRES régime général
    ipres_rc_emp: 2.4, ipres_rc_er: 3.6, ipres_rc_cap: 1296000,    // IPRES cadres
    css_pf: 7, css_at: 1, css_cap: 63000,                          // CSS : prestations familiales, accidents du travail
    cfce: 3,                                                        // contribution forfaitaire employeur
  },
  tax: {
    mode: 'bareme',                    // 'bareme' | 'aucun'
    abatement_pct: 30, abatement_cap: 900000,
    // Tranches annuelles [plafond, taux %] ; null = au-delà
    brackets: [[630000, 0], [1500000, 20], [4000000, 30], [8000000, 35], [13500000, 37], [null, 40]],
    // Réduction pour charges de famille [parts, taux %, minimum, maximum] (annuel)
    family: [[1, 0, 0, 0], [1.5, 10, 100000, 300000], [2, 15, 200000, 650000], [2.5, 20, 300000, 1100000],
      [3, 25, 400000, 1650000], [3.5, 30, 500000, 2030000], [4, 35, 600000, 2490000], [4.5, 40, 700000, 2755000], [5, 45, 800000, 3180000]],
    // TRIMF annuel selon le salaire brut annuel [plafond, montant]
    trimf: [[600000, 900], [1000000, 3600], [2000000, 4800], [7000000, 12000], [12000000, 18000], [null, 36000]],
  },
  validated_by_accountant: false,
};

// Fusion profonde des paramètres enregistrés sur les valeurs par défaut
function mergeSettings(saved = {}) {
  const out = { ...DEFAULT_SETTINGS, ...saved };
  for (const k of ['rules', 'overtime', 'social', 'tax']) out[k] = { ...DEFAULT_SETTINGS[k], ...(saved[k] || {}) };
  return out;
}

// ─── Dates (chaînes 'YYYY-MM-DD', sans fuseau) ──────────────────────────────
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const parse = (s) => new Date(`${String(s).slice(0, 10)}T00:00:00Z`);
const addDays = (s, n) => { const d = parse(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const isoWeekday = (s) => ((parse(s).getUTCDay() + 6) % 7) + 1; // 1 = lundi
const minDate = (a, b) => (a < b ? a : b);
const maxDate = (a, b) => (a > b ? a : b);

function periodBounds(period) {
  const [y, m] = period.split('-').map(Number);
  const start = `${y}-${pad(m)}-01`;
  const end = iso(new Date(Date.UTC(y, m, 0)));
  return { start, end };
}

function isHoliday(day, s) {
  return s.holidays.includes(day) || s.fixed_holidays.includes(day.slice(5));
}
const isWorkday = (day, s) => s.workdays.includes(isoWeekday(day)) && !isHoliday(day, s);

// Jours ouvrés entre deux dates incluses
function workdaysBetween(from, to, s) {
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (isWorkday(d, s)) days.push(d);
  return days;
}

// Durée d'une demande de congé en jours ouvrés (½ journée possible)
function leaveDays(from, to, halfDay, s) {
  const n = workdaysBetween(from, to, s).length;
  return halfDay && n === 1 ? 0.5 : n;
}

const toMinutes = (hhmm) => { const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + (m || 0); };
const dailyMinutes = (s) => Math.max(60, toMinutes(s.work_end) - toMinutes(s.work_start) - (s.break_minutes || 0));

// Heure locale Dakar (UTC+0, sans heure d'été) d'un horodatage, en minutes
const minutesOfDay = (ts) => { const d = new Date(ts); return d.getUTCHours() * 60 + d.getUTCMinutes(); };

// Retard (minutes) d'une arrivée, au-delà de la tolérance
function lateMinutes(clockIn, s) {
  const late = minutesOfDay(clockIn) - toMinutes(s.work_start);
  return late > (s.late_tolerance || 0) ? late : 0;
}

// ─── Barèmes ────────────────────────────────────────────────────────────────
const round = (n) => Math.round(Number(n) || 0);

function progressiveTax(amount, brackets) {
  let tax = 0;
  let prev = 0;
  for (const [cap, rate] of brackets) {
    const top = cap == null ? Infinity : cap;
    if (amount > prev) tax += (Math.min(amount, top) - prev) * (rate / 100);
    prev = top;
    if (amount <= top) break;
  }
  return tax;
}

function bracketValue(amount, table) {
  for (const [cap, value] of table) if (cap == null || amount < cap) return value;
  return 0;
}

/**
 * Impôt sur le revenu mensuel (barème annuel, abattement, réduction familiale).
 * @param {number} taxableMonthly brut imposable − cotisations salariales de retraite
 */
function incomeTax(taxableMonthly, parts, s) {
  const t = s.tax;
  if (t.mode !== 'bareme' || taxableMonthly <= 0) return 0;
  const annual = taxableMonthly * 12;
  const net = Math.floor((annual - Math.min(annual * (t.abatement_pct / 100), t.abatement_cap)) / 1000) * 1000;
  const gross = progressiveTax(net, t.brackets);
  const row = [...t.family].reverse().find(([p]) => Number(parts || 1) >= p) || t.family[0];
  const [, rate, min, max] = row;
  const reduction = rate ? Math.min(Math.max(gross * (rate / 100), min), max) : 0;
  return round(Math.max(0, gross - reduction) / 12);
}

const trimf = (grossMonthly, s) => (s.tax.mode === 'bareme' ? round(bracketValue(grossMonthly * 12, s.tax.trimf) / 12) : 0);

// ─── Bulletin d'un employé pour un mois ─────────────────────────────────────
/**
 * @param {object} p
 * @param {string} p.period 'YYYY-MM'
 * @param {string} p.today  'YYYY-MM-DD' (les jours futurs ne comptent pas comme absences)
 * @param {object} p.employee  hr_employees
 * @param {object|null} p.contract contrat actif pendant le mois
 * @param {object[]} p.attendance hr_attendance du mois
 * @param {object[]} p.leaves hr_leaves (toutes, on filtre)
 * @param {object[]} p.overtime hr_overtime validées du mois
 * @param {object[]} p.bonuses hr_bonuses du mois non payées
 * @param {object[]} p.advances hr_advances EN_COURS
 * @param {object} p.settings paramètres fusionnés
 */
function computePayslip(p) {
  const s = p.settings;
  const { start: pStart, end: pEnd } = periodBounds(p.period);
  const warnings = [];
  const blockers = [];
  const c = p.contract;
  const e = p.employee;

  if (!c) blockers.push('Aucun contrat actif sur le mois');
  else if (c.status === 'SUSPENDU') blockers.push('Contrat suspendu');
  if (c && !(Number(c.base_salary) > 0)) blockers.push('Salaire de base à 0');
  if (['WAVE', 'ORANGE_MONEY'].includes(e.pay_method) && !e.pay_account) {
    blockers.push(`Numéro ${e.pay_method === 'WAVE' ? 'Wave' : 'Orange Money'} manquant`);
  }
  if (!c) return { blockers, warnings, lines: [], gross: 0, deductions: 0, net: 0, employer_cost: 0, counters: {} };

  const base = Number(c.base_salary);
  const weeklyHours = Number(c.weekly_hours) || 40;
  const monthlyHours = Math.round(((weeklyHours * 52) / 12) * 100) / 100; // 173,33 h pour 40 h
  const hourly = base / monthlyHours;
  const daily = (hourly * weeklyHours) / Math.max(1, s.workdays.length);

  // Présence du salarié sur le mois (embauche, fin de contrat, sortie)
  const from = maxDate(pStart, maxDate(String(c.start_date).slice(0, 10), String(e.hire_date).slice(0, 10)));
  const contractEnd = c.end_date ? String(c.end_date).slice(0, 10) : pEnd;
  const to = minDate(pEnd, minDate(contractEnd, e.exit_date ? String(e.exit_date).slice(0, 10) : pEnd));
  const monthWorkdays = workdaysBetween(pStart, pEnd, s);
  const presentWorkdays = from <= to ? workdaysBetween(from, to, s) : [];
  const prorata = monthWorkdays.length ? presentWorkdays.length / monthWorkdays.length : 0;
  const baseDue = round(base * prorata);

  // Compteurs : présences, retards, absences
  const byDay = new Map(p.attendance.map((a) => [String(a.day).slice(0, 10), a]));
  const approved = p.leaves.filter((l) => l.status === 'VALIDEE');
  const pending = p.leaves.filter((l) => l.status === 'EN_ATTENTE');
  const covered = (day, list, pred = () => true) => list.find((l) => pred(l) && String(l.start_date).slice(0, 10) <= day && day <= String(l.end_date).slice(0, 10));

  // Aujourd'hui compte s'il est pointé, mais n'est jamais encore une absence
  const lastCounted = minDate(to, p.today < pEnd ? p.today : pEnd);
  let present = 0;
  let lateDays = 0;
  let lateMinutesTotal = 0;
  let lateDeducted = 0;
  const unjustified = [];
  const unpaidLeave = [];
  for (const day of presentWorkdays) {
    if (day > lastCounted) break;
    const a = byDay.get(day);
    if (day === p.today && !(a && a.clock_in)) continue;
    const leave = covered(day, approved, (l) => l.kind !== 'JUSTIFICATION' || l.justify_type === 'ABSENCE');
    if (a && a.clock_in) {
      present++;
      const late = Number(a.late_minutes) || 0;
      if (late > 0) {
        lateDays++;
        lateMinutesTotal += late;
        const justified = covered(day, approved, (l) => l.kind === 'JUSTIFICATION' && l.justify_type === 'RETARD');
        if (late > s.rules.late_threshold && !justified) lateDeducted++;
      }
    } else if (leave) {
      if (leave.kind === 'SANS_SOLDE') unpaidLeave.push(day);
    } else {
      unjustified.push(day);
    }
  }
  const pendingJustif = unjustified.filter((d) => covered(d, pending)).length;
  if (unjustified.length) {
    warnings.push(`${unjustified.length} absence${unjustified.length > 1 ? 's' : ''} non justifiée${unjustified.length > 1 ? 's' : ''} → ${unjustified.length * s.rules.absence_deduct_days} jour(s) retenu(s)${pendingJustif ? ` (dont ${pendingJustif} justification(s) en attente)` : ''}`);
  }
  if (lateDeducted) warnings.push(`${lateDeducted} retard${lateDeducted > 1 ? 's' : ''} de plus de ${s.rules.late_threshold} min → ${lateDeducted * s.rules.late_deduct_hours} h retenue(s)`);
  if (lateDays >= s.rules.late_warning_count) warnings.push(`${lateDays} retards dans le mois : avertissement prévu par le règlement`);

  // Heures supplémentaires validées : 8 premières heures de la semaine à +15 %, au-delà +40 %
  const weekKey = (day) => { const d = parse(day); d.setUTCDate(d.getUTCDate() - (isoWeekday(day) - 1)); return iso(d); };
  const weekUsed = new Map();
  const ot = { first8: 0, beyond8: 0, night: 0, sunday: 0 };
  for (const o of [...p.overtime].sort((a, b) => String(a.day).localeCompare(String(b.day)))) {
    const min = Number(o.approved_minutes ?? o.minutes) || 0;
    if (o.kind === 'NUIT') ot.night += min;
    else if (o.kind === 'DIMANCHE_FERIE') ot.sunday += min;
    else {
      const k = weekKey(String(o.day).slice(0, 10));
      const used = weekUsed.get(k) || 0;
      const inFirst = Math.max(0, Math.min(min, 480 - used));
      ot.first8 += inFirst;
      ot.beyond8 += min - inFirst;
      weekUsed.set(k, used + min);
    }
  }

  // ── Lignes du bulletin ──
  const lines = [];
  const add = (l) => lines.push({ base: null, rate: null, gain: 0, retenue: 0, employer: 0, ...l });
  add({ code: 'BASE', label: 'Salaire de base', base: `${Math.round(monthlyHours * prorata * 100) / 100} h`, gain: baseDue });
  if (prorata < 1) warnings.push(`Mois incomplet : ${presentWorkdays.length} jours ouvrés sur ${monthWorkdays.length} (embauche ou fin de contrat)`);

  const otLine = (code, label, minutes, pct) => {
    if (!minutes) return;
    const rate = hourly * (1 + pct / 100);
    add({ code, label: `${label} (+${pct} %)`, base: `${Math.round((minutes / 60) * 100) / 100} h`, rate: round(rate), gain: round(rate * (minutes / 60)) });
  };
  otLine('HS15', 'Heures sup.', ot.first8, s.overtime.first8);
  otLine('HS40', 'Heures sup.', ot.beyond8, s.overtime.beyond8);
  otLine('HSN', 'Heures sup. de nuit', ot.night, s.overtime.night);
  otLine('HSD', 'Heures sup. dimanche / férié', ot.sunday, s.overtime.sunday);

  const allowances = (Array.isArray(c.allowances) ? c.allowances : []).filter((a) => Number(a.amount) > 0);
  for (const a of allowances.filter((x) => x.taxable !== false)) add({ code: 'IND', label: a.label, gain: round(Number(a.amount) * prorata) });
  for (const b of p.bonuses.filter((x) => x.taxable !== false)) add({ code: 'PRIME', label: b.label, gain: round(b.amount), ref: b.id });

  const absDays = unjustified.length * s.rules.absence_deduct_days + unpaidLeave.length;
  if (unjustified.length) add({ code: 'ABS', label: 'Absences non justifiées', base: `${unjustified.length * s.rules.absence_deduct_days} j`, rate: round(daily), gain: -round(daily * unjustified.length * s.rules.absence_deduct_days) });
  if (unpaidLeave.length) add({ code: 'SANSSOLDE', label: 'Congé sans solde', base: `${unpaidLeave.length} j`, rate: round(daily), gain: -round(daily * unpaidLeave.length) });
  if (lateDeducted) add({ code: 'RET', label: 'Retards', base: `${lateDeducted * s.rules.late_deduct_hours} h`, rate: round(hourly), gain: -round(hourly * lateDeducted * s.rules.late_deduct_hours) });

  const gross = Math.max(0, lines.reduce((t, l) => t + l.gain, 0));

  // Éléments non soumis (indemnités et primes non imposables)
  const nonTaxable = [];
  for (const a of allowances.filter((x) => x.taxable === false)) nonTaxable.push({ code: 'INDNI', label: a.label, gain: round(Number(a.amount) * prorata) });
  for (const b of p.bonuses.filter((x) => x.taxable === false)) nonTaxable.push({ code: 'PRIMENI', label: b.label, gain: round(b.amount), ref: b.id });

  // Cotisations
  const so = s.social;
  const rgBase = Math.min(gross, so.ipres_rg_cap);
  const ipresEmp = round(rgBase * so.ipres_rg_emp / 100);
  add({ code: 'IPRES', label: 'IPRES régime général', base: rgBase, rate: `${so.ipres_rg_emp} %`, retenue: ipresEmp, employer: round(rgBase * so.ipres_rg_er / 100) });
  let rcEmp = 0;
  if (e.is_cadre) {
    const rcBase = Math.min(gross, so.ipres_rc_cap);
    rcEmp = round(rcBase * so.ipres_rc_emp / 100);
    add({ code: 'IPRESC', label: 'IPRES régime cadre', base: rcBase, rate: `${so.ipres_rc_emp} %`, retenue: rcEmp, employer: round(rcBase * so.ipres_rc_er / 100) });
  }
  const cssBase = Math.min(gross, so.css_cap);
  add({ code: 'CSSPF', label: 'CSS prestations familiales', base: cssBase, rate: `${so.css_pf} %`, employer: round(cssBase * so.css_pf / 100) });
  add({ code: 'CSSAT', label: 'CSS accidents du travail', base: cssBase, rate: `${so.css_at} %`, employer: round(cssBase * so.css_at / 100) });
  add({ code: 'CFCE', label: 'CFCE (contribution employeur)', base: gross, rate: `${so.cfce} %`, employer: round(gross * so.cfce / 100) });

  const ir = incomeTax(gross - ipresEmp - rcEmp, e.family_parts, s);
  if (s.tax.mode === 'bareme') {
    add({ code: 'IR', label: 'Impôt sur le revenu', rate: `${Number(e.family_parts || 1)} part(s)`, retenue: ir });
    add({ code: 'TRIMF', label: 'TRIMF', retenue: trimf(gross, s) });
  }

  for (const n of nonTaxable) add(n);

  // Avances et prêts : retenue mensuelle tant qu'il reste à rembourser
  for (const a of p.advances) {
    if (a.first_period && a.first_period > p.period) continue;
    const left = Number(a.amount) - Number(a.repaid);
    if (left <= 0) continue;
    const r = Math.min(left, Number(a.monthly));
    const nth = Math.round(Number(a.repaid) / Number(a.monthly)) + 1;
    add({ code: 'AVANCE', label: a.kind === 'RETENUE' ? `Retenue : ${a.reason}`.slice(0, 80) : `${a.kind === 'PRET' ? 'Prêt' : 'Avance'} (${nth}/${a.months})`, retenue: r, ref: a.id });
  }

  const gains = lines.reduce((t, l) => t + Math.max(0, l.gain), 0) - lines.reduce((t, l) => t + Math.max(0, -l.gain), 0);
  const deductions = lines.reduce((t, l) => t + l.retenue, 0);
  const employerCharges = lines.reduce((t, l) => t + l.employer, 0);
  const net = Math.max(0, gains - deductions);
  if (gains - deductions < 0) warnings.push('Retenues supérieures aux gains : net ramené à 0');

  return {
    blockers,
    warnings,
    lines,
    gross,
    deductions,
    net,
    employer_cost: gains + employerCharges,
    counters: {
      workdays: monthWorkdays.length, present, late_days: lateDays, late_minutes: lateMinutesTotal,
      unjustified: unjustified.length, unpaid_leave: unpaidLeave.length, absence_days_deducted: absDays,
      overtime_minutes: ot.first8 + ot.beyond8 + ot.night + ot.sunday, hourly: round(hourly), daily: round(daily),
    },
  };
}

// Solde de congés : acquis (par mois travaillé depuis l'embauche, sur l'année) − pris
function leaveBalance({ employee, leaves, year, today, settings }) {
  const hire = String(employee.hire_date).slice(0, 10);
  const yStart = `${year}-01-01`;
  const from = hire > yStart ? hire : yStart;
  const until = today.slice(0, 4) === String(year) ? today : `${year}-12-31`;
  let months = 0;
  if (from <= until) {
    const [fy, fm, fd] = from.split('-').map(Number);
    const [ty, tm, td] = until.split('-').map(Number);
    // Mois entiers écoulés (un mois commencé le 1er compte dès sa fin)
    months = Math.max(0, (ty - fy) * 12 + (tm - fm) + (td >= fd ? 0 : -1));
  }
  const acquired = months * settings.leave_days_per_month + Number(employee.leave_opening_balance || 0);
  const taken = leaves
    .filter((l) => l.status === 'VALIDEE' && l.kind === 'ANNUEL' && String(l.start_date).slice(0, 4) === String(year))
    .reduce((t, l) => t + Number(l.days), 0);
  const pending = leaves
    .filter((l) => l.status === 'EN_ATTENTE' && l.kind === 'ANNUEL')
    .reduce((t, l) => t + Number(l.days), 0);
  return { acquired, taken, pending, remaining: Math.max(0, acquired - taken) };
}

module.exports = {
  DEFAULT_SETTINGS, mergeSettings, periodBounds, workdaysBetween, leaveDays, isWorkday, isHoliday,
  lateMinutes, dailyMinutes, toMinutes, minutesOfDay, incomeTax, trimf, computePayslip, leaveBalance, addDays, isoWeekday,
};
