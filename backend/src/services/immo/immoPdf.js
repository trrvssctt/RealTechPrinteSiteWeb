// ─────────────────────────────────────────────────────────────────────────────
// PDF de la gestion locative (pdfkit, A4), mise en page du carnet Al Bouraq :
//  - Facture de location (avis d'échéance envoyé au locataire avant paiement)
//  - Reçu de paiement (envoyé après encaissement, avec cachet « PAYÉ »)
// Le cachet utilise assets/cachet_albouraq.png s'il existe, sinon il est dessiné.
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');

const ASSETS = path.join(__dirname, '../../../../assets');
const LOGO = path.join(ASSETS, 'logo_albouraq.png');
const STAMP = path.join(ASSETS, 'cachet_albouraq.png');

const NAVY = '#0F1B3D';
const GOLD = '#B8892B';
const INK = '#1F2937';
const MUTED = '#6B7280';
const LINE = '#D1D5DB';
const SOFT = '#F7F4EC';
const STAMP_BLUE = '#1E40AF';
const PAGE = { w: 595.28, h: 841.89, m: 42 };

const METHODS = {
  CASH: 'Espèces', WAVE: 'Wave', ORANGE_MONEY: 'Orange Money', FREE_MONEY: 'Free Money',
  TRANSFER: 'Virement', CHEQUE: 'Chèque', AUTRE: 'Autre',
};
const UNIT_TYPES = {
  STUDIO: 'Studio', APPARTEMENT: 'Appartement', VILLA: 'Villa', MAISON: 'Maison', LOCAL: 'Local commercial',
  BUREAU: 'Bureau', MAGASIN: 'Magasin', CHAMBRE: 'Chambre', AUTRE: 'Autre',
};

// Les espaces insécables d'Intl ne sont pas dans les polices standard du PDF
const clean = (s) => String(s ?? '').replace(/[  ]/g, ' ');
const money = (n) => clean(new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Math.round(Number(n) || 0)));
// Date seule ('YYYY-MM-DD') affichée telle quelle ; horodatage affiché à l'heure de Dakar
const dateFr = (d) => {
  if (!d) return '—';
  if (d instanceof Date) return d.toLocaleDateString('fr-FR', { timeZone: 'Africa/Dakar' });
  const s = String(d);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) { const [y, m, day] = s.split('-'); return `${day}/${m}/${y}`; }
  const t = new Date(s);
  return Number.isNaN(t.getTime()) ? s : t.toLocaleDateString('fr-FR', { timeZone: 'Africa/Dakar' });
};

function newDoc(title) {
  const doc = new PDFDocument({ size: 'A4', margin: PAGE.m, info: { Title: title, Author: 'Al Bouraq Construction' } });
  const chunks = [];
  const done = new Promise((resolve, reject) => {
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  return { doc, done };
}

const W = PAGE.w - 2 * PAGE.m;

function header(doc, company) {
  const top = PAGE.m - 6;
  if (fs.existsSync(LOGO)) doc.image(LOGO, PAGE.m, top, { height: 70 });
  const x = PAGE.m + 112;
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(20).text(clean(company.name || 'AL BOURAQ CONSTRUCTION'), x, top + 6, { width: W - 112 });
  if (company.slogan) doc.fillColor(GOLD).font('Helvetica-Oblique').fontSize(10.5).text(clean(company.slogan), x, doc.y + 1, { width: W - 112 });
  if (company.activities) doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text(clean(company.activities), x, doc.y + 3, { width: W - 112 });
  const y = top + 80;
  doc.moveTo(PAGE.m, y).lineTo(PAGE.m + W, y).lineWidth(2).strokeColor(GOLD).stroke();
  doc.moveTo(PAGE.m, y + 3).lineTo(PAGE.m + W, y + 3).lineWidth(0.6).strokeColor(NAVY).stroke();
  doc.y = y + 14;
}

function titleBand(doc, title, rightLines) {
  const y = doc.y;
  doc.rect(PAGE.m, y, W * 0.55, 30).fill(NAVY);
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(15).text(clean(title), PAGE.m + 12, y + 9, { width: W * 0.55 - 24 });
  // Bloc N° / Date / Période à droite
  const bx = PAGE.m + W * 0.58;
  const bw = W * 0.42;
  doc.roundedRect(bx, y - 4, bw, 16 * rightLines.length + 10, 4).lineWidth(0.8).strokeColor(LINE).stroke();
  rightLines.forEach(([k, v], i) => {
    const ly = y + 2 + i * 16;
    doc.fillColor(MUTED).font('Helvetica').fontSize(9).text(clean(k), bx + 8, ly, { width: 70 });
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(9.5).text(clean(v), bx + 78, ly, { width: bw - 86 });
  });
  doc.y = Math.max(y + 40, y - 4 + 16 * rightLines.length + 18);
}

function section(doc, title) {
  const y = doc.y + 4;
  doc.rect(PAGE.m, y, W, 18).fill(SOFT);
  doc.rect(PAGE.m, y, 3, 18).fill(GOLD);
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(9.5).text(clean(title).toUpperCase(), PAGE.m + 10, y + 5);
  doc.y = y + 24;
}

// Paires libellé : valeur sur deux colonnes
function fields(doc, pairs) {
  const colW = W / 2;
  const rows = Math.ceil(pairs.length / 2);
  const top = doc.y;
  pairs.forEach(([k, v], i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = PAGE.m + col * colW + 4;
    const y = top + row * 17;
    doc.fillColor(MUTED).font('Helvetica').fontSize(9).text(`${clean(k)} :`, x, y, { width: 98 });
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(9.5).text(clean(v || '—'), x + 98, y, { width: colW - 108, lineBreak: false, ellipsis: true });
  });
  doc.y = top + rows * 17 + 4;
}

// Tableau Désignation | Montant
function amountTable(doc, lines, totalLabel, total) {
  const c1 = W * 0.7;
  const head = doc.y;
  doc.rect(PAGE.m, head, W, 20).fill(NAVY);
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9.5)
    .text('Désignation', PAGE.m + 8, head + 6, { width: c1 - 16 })
    .text('Montant (FCFA)', PAGE.m + c1, head + 6, { width: W - c1 - 8, align: 'right' });
  let y = head + 20;
  lines.forEach(([label, amount, sub], i) => {
    const h = sub ? 30 : 20;
    if (i % 2) doc.rect(PAGE.m, y, W, h).fill('#FAFAF7');
    doc.fillColor(INK).font('Helvetica').fontSize(9.5).text(clean(label), PAGE.m + 8, y + 6, { width: c1 - 16 });
    if (sub) doc.fillColor(MUTED).fontSize(8).text(clean(sub), PAGE.m + 8, y + 18, { width: c1 - 16 });
    doc.fillColor(INK).font('Helvetica').fontSize(9.5)
      .text(amount == null || Number(amount) === 0 ? '—' : money(amount), PAGE.m + c1, y + 6, { width: W - c1 - 8, align: 'right' });
    doc.moveTo(PAGE.m, y + h).lineTo(PAGE.m + W, y + h).lineWidth(0.4).strokeColor(LINE).stroke();
    y += h;
  });
  doc.rect(PAGE.m, y, W, 24).fill(SOFT);
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(11)
    .text(clean(totalLabel), PAGE.m + 8, y + 7, { width: c1 - 16 })
    .text(money(total), PAGE.m + c1, y + 7, { width: W - c1 - 8, align: 'right' });
  doc.rect(PAGE.m, head, W, y + 24 - head).lineWidth(0.8).strokeColor(LINE).stroke();
  doc.y = y + 32;
}

function paymentModes(doc, selected) {
  const y = doc.y;
  doc.fillColor(MUTED).font('Helvetica').fontSize(9).text('Mode de paiement :', PAGE.m + 4, y + 1);
  let x = PAGE.m + 98;
  ['CASH', 'TRANSFER', 'WAVE', 'ORANGE_MONEY', 'AUTRE'].forEach((k) => {
    const on = selected === k || (k === 'AUTRE' && selected && !['CASH', 'TRANSFER', 'WAVE', 'ORANGE_MONEY'].includes(selected));
    doc.rect(x, y, 9, 9).lineWidth(0.8).strokeColor(INK).stroke();
    if (on) {
      doc.moveTo(x + 1.5, y + 4.5).lineTo(x + 3.8, y + 7.2).lineTo(x + 7.8, y + 1.5).lineWidth(1.4).strokeColor(NAVY).stroke();
    }
    const label = k === 'AUTRE' && on && selected !== 'AUTRE' ? METHODS[selected] : METHODS[k];
    doc.fillColor(INK).font(on ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).text(clean(label), x + 13, y + 1);
    x += 13 + doc.widthOfString(clean(label)) + 16;
  });
  doc.y = y + 20;
}

function observations(doc, text) {
  section(doc, 'Observations');
  doc.fillColor(INK).font('Helvetica').fontSize(9.5).text(clean(text || '—'), PAGE.m + 6, doc.y, { width: W - 12 });
  doc.moveDown(0.8);
}

// Cachet dessiné (si aucune image de cachet n'est fournie)
function drawStamp(doc, cx, cy, company, centerLines) {
  doc.save();
  doc.opacity(0.85);
  doc.rotate(-12, { origin: [cx, cy] });
  const r = 52;
  doc.circle(cx, cy, r).lineWidth(2.2).strokeColor(STAMP_BLUE).stroke();
  doc.circle(cx, cy, r - 5).lineWidth(0.8).strokeColor(STAMP_BLUE).stroke();
  doc.circle(cx, cy, r - 19).lineWidth(0.8).strokeColor(STAMP_BLUE).stroke();
  // Nom de la société en arc sur le haut du cachet
  const text = clean(company.name || 'AL BOURAQ CONSTRUCTION').toUpperCase();
  doc.font('Helvetica-Bold').fontSize(7.2).fillColor(STAMP_BLUE);
  const arcR = r - 12.5;
  const span = Math.min(230, text.length * 10.5);
  const startAngle = -90 - span / 2;
  [...text].forEach((ch, i) => {
    const a = startAngle + (span * (i + 0.5)) / text.length;
    const rad = (a * Math.PI) / 180;
    const x = cx + arcR * Math.cos(rad);
    const y = cy + arcR * Math.sin(rad);
    doc.save();
    doc.rotate(a + 90, { origin: [x, y] });
    doc.text(ch, x - doc.widthOfString(ch) / 2, y - 3.5, { lineBreak: false });
    doc.restore();
  });
  // Centre : PAYÉ + date
  const size = centerLines[0].length > 5 ? 11 : 15;
  doc.font('Helvetica-Bold').fontSize(size).fillColor(STAMP_BLUE)
    .text(centerLines[0], cx - 40, cy - (size > 11 ? 12 : 9), { width: 80, align: 'center', lineBreak: false });
  if (centerLines[1]) {
    doc.font('Helvetica-Bold').fontSize(7.5).text(centerLines[1], cx - 40, cy + 5, { width: 80, align: 'center', lineBreak: false });
  }
  doc.restore();
}

function signatures(doc, company, { stamp, stampLines }) {
  const y = Math.max(doc.y + 6, PAGE.h - PAGE.m - 170);
  const colW = W / 2 - 10;
  doc.fillColor(MUTED).font('Helvetica').fontSize(9)
    .text('Signature du locataire', PAGE.m, y, { width: colW, align: 'center' })
    .text(clean(company.name || 'AL BOURAQ CONSTRUCTION'), PAGE.m + W / 2 + 10, y, { width: colW, align: 'center' });
  doc.moveTo(PAGE.m + 30, y + 92).lineTo(PAGE.m + colW - 30, y + 92).lineWidth(0.5).strokeColor(LINE).stroke();
  if (stamp) {
    const cx = PAGE.m + W * 0.75;
    const cy = y + 62;
    if (fs.existsSync(STAMP)) {
      doc.image(STAMP, cx - 60, cy - 55, { fit: [120, 110], align: 'center', valign: 'center' });
      doc.save().opacity(0.9).rotate(-12, { origin: [cx, cy + 30] })
        .font('Helvetica-Bold').fontSize(13).fillColor('#B91C1C')
        .text(stampLines[0], cx - 50, cy + 22, { width: 100, align: 'center' }).restore();
    } else {
      drawStamp(doc, cx, cy, company, stampLines);
    }
  }
}

function footer(doc, company) {
  const y = PAGE.h - PAGE.m - 22;
  doc.moveTo(PAGE.m, y - 6).lineTo(PAGE.m + W, y - 6).lineWidth(1).strokeColor(GOLD).stroke();
  const parts = [company.address, company.phones, company.email, company.ninea ? `NINEA : ${company.ninea}` : null].filter(Boolean);
  doc.fillColor(MUTED).font('Helvetica').fontSize(8)
    .text(clean(`${(company.name || 'AL BOURAQ CONSTRUCTION')} · ${parts.join(' · ')}`), PAGE.m, y, { width: W, align: 'center' });
}

function tenantAndProperty(doc, { tenant, unit, property }) {
  section(doc, 'Informations du locataire');
  fields(doc, [
    ['Nom et prénom', tenant.full_name],
    ['Téléphone', tenant.phone],
    ['E-mail', tenant.email || '—'],
    ['Adresse', tenant.address || [property.address, property.city].filter(Boolean).join(', ')],
  ]);
  section(doc, 'Bien loué');
  fields(doc, [
    ['Type de bien', UNIT_TYPES[unit.type] || unit.type],
    ['Adresse du bien', [property.name, property.address].filter(Boolean).join(', ')],
    ['Référence / Lot', unit.reference],
    ['Nombre de pièces', unit.rooms != null ? String(unit.rooms) : '—'],
  ]);
}

function installmentLines(inst) {
  const lines = [
    ['Loyer', inst.rent, inst.label],
    ['Charges / services', inst.charges],
  ];
  if (Number(inst.vat)) lines.push(['TVA', inst.vat]);
  lines.push(['Dépôt de garantie (caution)', inst.deposit]);
  lines.push(['Avance / autres frais', Number(inst.other_fees) + Number(inst.penalties || 0)]);
  lines.push(["Frais d'agence", inst.agency_fees]);
  return lines;
}

/**
 * Facture de location (avant paiement, ou état d'une échéance).
 */
async function renderRentInvoicePdf({ company, tenant, unit, property, installment: inst }) {
  const { doc, done } = newDoc(`Facture de location ${inst.invoice_number || ''}`);
  header(doc, company);
  titleBand(doc, 'FACTURE DE LOCATION', [
    ['N° Facture', inst.invoice_number || '—'],
    ['Date', dateFr(inst.issued_at || new Date())],
    ['Période', `${dateFr(inst.period_start)} au ${dateFr(inst.period_end)}`],
    ['À payer avant', dateFr(inst.due_date)],
  ]);
  tenantAndProperty(doc, { tenant, unit, property });
  section(doc, 'Détail du règlement');
  amountTable(doc, installmentLines(inst), 'TOTAL À PAYER', inst.amount_due);
  paymentModes(doc, null);
  const paid = Number(inst.amount_paid) || 0;
  const rest = Math.max(0, Number(inst.amount_due) - paid);
  fields(doc, [['Montant reçu', `${money(paid)} FCFA`], ['Reste à payer', `${money(rest)} FCFA`]]);
  observations(doc, inst.notes || `${inst.label} : merci de régler au plus tard le ${dateFr(inst.due_date)} (Wave, Orange Money, virement ou espèces). Un reçu vous sera envoyé sur WhatsApp dès réception du paiement.`);
  signatures(doc, company, { stamp: false });
  footer(doc, company);
  doc.end();
  return done;
}

/**
 * Reçu de paiement : un encaissement, qui peut solder une ou plusieurs échéances.
 * @param {object} p.payment      receipt_number, amount, method, reference, paid_at, notes
 * @param {Array}  p.allocations  [{ installment, amount }]
 */
async function renderRentReceiptPdf({ company, tenant, unit, property, payment, allocations }) {
  const { doc, done } = newDoc(`Reçu ${payment.receipt_number}`);
  const insts = allocations.map((a) => a.installment);
  const first = insts.reduce((a, b) => (a.period_start < b.period_start ? a : b));
  const last = insts.reduce((a, b) => (a.period_end > b.period_end ? a : b));
  const fullyPaid = insts.every((i) => Number(i.amount_paid) >= Number(i.amount_due));
  const rest = insts.reduce((s, i) => s + Math.max(0, Number(i.amount_due) - Number(i.amount_paid)), 0);

  header(doc, company);
  titleBand(doc, fullyPaid ? 'REÇU DE PAIEMENT' : 'REÇU DE PAIEMENT PARTIEL', [
    ['N° Reçu', payment.receipt_number],
    ['Facture(s)', insts.map((i) => i.invoice_number).filter(Boolean).join(', ') || '—'],
    ['Date', dateFr(payment.paid_at)],
    ['Période', `${dateFr(first.period_start)} au ${dateFr(last.period_end)}`],
  ]);
  tenantAndProperty(doc, { tenant, unit, property });
  section(doc, 'Détail du règlement');
  const lines = allocations.length === 1
    ? installmentLines(insts[0])
    : allocations.map((a) => [a.installment.label, a.installment.amount_due, `Facture ${a.installment.invoice_number || ''} · réglé ${money(a.amount)} FCFA`]);
  const totalDue = insts.reduce((s, i) => s + Number(i.amount_due), 0);
  amountTable(doc, lines, 'TOTAL À PAYER', totalDue);
  paymentModes(doc, payment.method);
  fields(doc, [
    ['Montant reçu', `${money(payment.amount)} FCFA`],
    ['Reste à payer', `${money(rest)} FCFA`],
    ['Référence', payment.reference || '—'],
    ['Reçu le', dateFr(payment.paid_at)],
  ]);
  const autoObs = [
    `${insts.map((i) => i.label).join(', ')} : ${fullyPaid ? 'réglé intégralement' : `paiement partiel, reste ${money(rest)} FCFA`}.`,
    payment.reference ? `Référence ${METHODS[payment.method] || ''} : ${payment.reference}.` : null,
  ].filter(Boolean).join(' ');
  observations(doc, payment.notes ? `${payment.notes}` : autoObs);
  signatures(doc, company, { stamp: !payment.cancelled_at, stampLines: [fullyPaid ? 'PAYÉ' : 'ACOMPTE', dateFr(payment.paid_at)] });
  if (payment.cancelled_at) {
    doc.save().opacity(0.18).rotate(-30, { origin: [PAGE.w / 2, PAGE.h / 2] })
      .font('Helvetica-Bold').fontSize(90).fillColor('#B91C1C')
      .text('ANNULÉ', 0, PAGE.h / 2 - 45, { width: PAGE.w, align: 'center' }).restore();
    doc.fillColor('#B91C1C').font('Helvetica-Bold').fontSize(9)
      .text(clean(`Paiement annulé le ${dateFr(payment.cancelled_at)}${payment.cancel_reason ? ` : ${payment.cancel_reason}` : ''}`), PAGE.m, PAGE.h - PAGE.m - 40, { width: W, align: 'center' });
  }
  footer(doc, company);
  doc.end();
  return done;
}

// Étage saisi librement : « 2 » → « 2e étage », « 0 » → « Rez-de-chaussée »
function floorLabel(f) {
  const v = String(f ?? '').trim();
  if (!v) return '—';
  if (/^\d+$/.test(v)) { const n = Number(v); return n === 0 ? 'Rez-de-chaussée' : n === 1 ? '1er étage' : `${n}e étage`; }
  return v;
}

/**
 * Facture d'eau ou d'électricité : part d'un logement dans la facture globale
 * du compteur, répartie par personne.
 */
async function renderChargeInvoicePdf({ company, bill, share, tenant, unit, property }) {
  const water = bill.kind === 'EAU';
  const title = water ? "FACTURE D'EAU" : "FACTURE D'ÉLECTRICITÉ";
  const { doc, done } = newDoc(`${title} ${share.invoice_number}`);
  header(doc, company);
  titleBand(doc, title, [
    ['N° Facture', share.invoice_number],
    ['Date', dateFr(share.created_at)],
    ['Période', `${dateFr(bill.period_start)} au ${dateFr(bill.period_end)}`],
    ['À payer avant', dateFr(bill.due_date)],
  ]);
  section(doc, 'Informations du locataire');
  fields(doc, [
    ['Nom et prénom', tenant.full_name],
    ['Téléphone', tenant.phone],
  ]);
  section(doc, 'Logement');
  fields(doc, [
    ['Type de bien', UNIT_TYPES[unit.type] || unit.type],
    ['Étage', floorLabel(unit.floor)],
    ['Référence / Lot', unit.reference],
    ['Immeuble', [property.name, property.address].filter(Boolean).join(', ')],
  ]);
  section(doc, 'Calcul de la répartition');
  fields(doc, [
    [water ? 'Facture SDE' : 'Facture Senelec', bill.provider_ref ? `N° ${bill.provider_ref}` : '—'],
    ['Montant total', `${money(bill.total_amount)} FCFA`],
    ['Personnes (total)', String(bill.persons_total)],
    ['Part par personne', `${money(bill.per_person)} FCFA`],
  ]);
  amountTable(doc, [
    [bill.label, share.amount, `${share.persons} personne${share.persons > 1 ? 's' : ''} × ${money(bill.per_person)} FCFA`],
  ], 'TOTAL À PAYER', share.amount);
  const paid = share.status === 'PAYEE';
  paymentModes(doc, paid ? share.paid_method : null);
  if (paid) fields(doc, [['Montant reçu', `${money(share.amount)} FCFA`], ['Payé le', dateFr(share.paid_at)]]);
  observations(doc, bill.notes || `La facture ${water ? "d'eau" : "d'électricité"} du compteur (${money(bill.total_amount)} FCFA) est partagée entre ${bill.persons_total} personnes, soit ${money(bill.per_person)} FCFA par personne. ${paid ? `Votre part a été réglée le ${dateFr(share.paid_at)}. Merci.` : `Merci de régler votre part au plus tard le ${dateFr(bill.due_date)}.`}`);
  signatures(doc, company, { stamp: paid, stampLines: ['PAYÉ', dateFr(share.paid_at)] });
  const cancelled = share.status === 'ANNULEE' || bill.status === 'ANNULEE';
  if (cancelled) {
    doc.save().opacity(0.18).rotate(-30, { origin: [PAGE.w / 2, PAGE.h / 2] })
      .font('Helvetica-Bold').fontSize(90).fillColor('#B91C1C')
      .text('ANNULÉE', 0, PAGE.h / 2 - 45, { width: PAGE.w, align: 'center' }).restore();
  }
  footer(doc, company);
  doc.end();
  return done;
}

module.exports = { renderRentInvoicePdf, renderRentReceiptPdf, renderChargeInvoicePdf, floorLabel, METHODS, UNIT_TYPES, money, dateFr };
