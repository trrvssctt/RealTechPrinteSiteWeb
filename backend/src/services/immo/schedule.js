// ─────────────────────────────────────────────────────────────────────────────
// Échéancier d'un bail : fonctions pures sur des dates 'YYYY-MM-DD' (sans fuseau).
//
// Règles (maquettes Al Bouraq) :
// - La période k commence à date_début + k × pas (1 mois, ou 3 en trimestriel)
//   et finit la veille de la période suivante : 20/11 → 19/12.
// - 1re échéance : à la signature (date de début), avec caution et frais d'agence.
// - Échéances suivantes : le « jour de paiement » qui tombe dans la période
//   (le premier jour J ≥ début de période).
// - Libellé : « Loyer novembre 2026 » d'après le mois de début de période.
// ─────────────────────────────────────────────────────────────────────────────

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

const pad = (n) => String(n).padStart(2, '0');
const parse = (s) => {
  const [y, m, d] = String(s).slice(0, 10).split('-').map(Number);
  return { y, m, d };
};
const fmt = ({ y, m, d }) => `${y}-${pad(m)}-${pad(d)}`;
const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

// Ajoute n mois en gardant le jour d'ancrage (31 → dernier jour du mois si besoin)
function addMonths(date, n, anchorDay) {
  const { y, m, d } = parse(date);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return fmt({ y: ny, m: nm, d: Math.min(anchorDay || d, daysInMonth(ny, nm)) });
}

function addDays(date, n) {
  const { y, m, d } = parse(date);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return fmt({ y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() });
}

function diffDays(a, b) {
  const pa = parse(a); const pb = parse(b);
  return Math.round((Date.UTC(pa.y, pa.m - 1, pa.d) - Date.UTC(pb.y, pb.m - 1, pb.d)) / 86400000);
}

// Aujourd'hui à Dakar (UTC+0 toute l'année)
const todayDakar = () => new Date().toISOString().slice(0, 10);

const stepOf = (frequency) => (frequency === 'TRIMESTRIEL' ? 3 : 1);

// Premier jour « payment_day » ≥ début de période
function dueDateInPeriod(periodStart, paymentDay) {
  const { y, m, d } = parse(periodStart);
  if (d <= paymentDay) return fmt({ y, m, d: Math.min(paymentDay, daysInMonth(y, m)) });
  return addMonths(fmt({ y, m, d: 1 }), 1, paymentDay);
}

function periodLabel(periodStart, step) {
  const { y, m } = parse(periodStart);
  if (step === 1) return `Loyer ${MONTHS[m - 1]} ${y}`;
  const end = parse(addMonths(fmt({ y, m, d: 1 }), step - 1));
  return `Loyer ${MONTHS[m - 1]}${end.y !== y ? ` ${y}` : ''} – ${MONTHS[end.m - 1]} ${end.y}`;
}

const round = (n) => Math.round(Number(n) || 0);

/**
 * Montants d'une échéance pour un bail donné.
 * @param {object} lease  rent_amount, charges_amount, vat_rate, frequency, deposit_amount, agency_fees
 * @param {boolean} first 1re échéance (caution + frais d'agence)
 */
function installmentAmounts(lease, first) {
  const step = stepOf(lease.frequency);
  const rent = round(lease.rent_amount) * step;
  const charges = round(lease.charges_amount) * step;
  const vat = round(((rent + charges) * Number(lease.vat_rate || 0)) / 100);
  const deposit = first ? round(lease.deposit_amount) : 0;
  const agency_fees = first ? round(lease.agency_fees) : 0;
  return { rent, charges, vat, deposit, agency_fees, amount_due: rent + charges + vat + deposit + agency_fees };
}

/**
 * Échéances seq = fromSeq … fromSeq + count − 1 d'un bail.
 * La 1re (seq 1) est due à la signature et porte la caution.
 */
function buildInstallments(lease, fromSeq, count) {
  const step = stepOf(lease.frequency);
  const start = String(lease.start_date).slice(0, 10);
  const anchor = parse(start).d;
  const out = [];
  for (let seq = fromSeq; seq < fromSeq + count; seq++) {
    const k = seq - 1;
    const period_start = addMonths(start, k * step, anchor);
    const period_end = addDays(addMonths(start, (k + 1) * step, anchor), -1);
    const due_date = k === 0 ? start : dueDateInPeriod(period_start, Number(lease.payment_day));
    out.push({
      seq,
      label: periodLabel(period_start, step),
      period_start,
      period_end,
      due_date,
      ...installmentAmounts(lease, k === 0),
    });
  }
  return out;
}

// Nombre d'échéances couvrant n mois de bail
const installmentsForMonths = (months, frequency) => Math.ceil(Number(months) / stepOf(frequency));

// Date d'envoi automatique de la facture d'une échéance
//  - 'month_end'   : dernier jour du mois qui précède le mois de l'échéance (« à la fin du mois »)
//  - 'days_before' : N jours avant l'échéance
function invoiceSendDate(dueDate, settings) {
  if (settings.invoice_mode === 'days_before') return addDays(dueDate, -Number(settings.invoice_days_before || 5));
  const { y, m } = parse(dueDate);
  return addDays(fmt({ y, m, d: 1 }), -1);
}

module.exports = {
  MONTHS, addMonths, addDays, diffDays, todayDakar, stepOf, dueDateInPeriod, periodLabel,
  installmentAmounts, buildInstallments, installmentsForMonths, invoiceSendDate,
};
