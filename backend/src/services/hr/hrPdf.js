// ─────────────────────────────────────────────────────────────────────────────
// PDF des ressources humaines (pdfkit, A4) :
//  - Bulletin de paie (envoyé sur WhatsApp au paiement, téléchargeable au portail)
//  - Contrat de travail (CDI, CDD, stage, prestation) à imprimer et signer
// Logo selon la société : assets/logo_realtech.png ou assets/logo_albouraq.png.
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');

const ASSETS = path.join(__dirname, '../../../../assets');
const LOGOS = { realtech: path.join(ASSETS, 'logo_realtech.png'), albouraq: path.join(ASSETS, 'logo_albouraq.png') };
const STAMPS = { realtech: path.join(ASSETS, 'cachet_realtech.png'), albouraq: path.join(ASSETS, 'cachet_albouraq.png') };

const NAVY = '#0F1B3D';
const BLUE = '#0B57D0';
const GOLD = '#B8892B';
const INK = '#1F2937';
const MUTED = '#6B7280';
const LINE = '#D1D5DB';
const SOFT = '#F3F6FB';
const PAGE = { w: 595.28, h: 841.89, m: 40 };
const W = PAGE.w - 2 * PAGE.m;

const PAY_METHODS = { WAVE: 'Wave', ORANGE_MONEY: 'Orange Money', VIREMENT: 'Virement bancaire', ESPECES: 'Espèces', CHEQUE: 'Chèque' };
const CONTRACT_TITLES = {
  CDI: 'CONTRAT DE TRAVAIL À DURÉE INDÉTERMINÉE',
  CDD: 'CONTRAT DE TRAVAIL À DURÉE DÉTERMINÉE',
  STAGE: 'CONVENTION DE STAGE',
  PRESTATION: 'CONTRAT DE PRESTATION DE SERVICES',
};

const clean = (s) => String(s ?? '').replace(/[\u00A0\u202F]/g, ' ');
const money = (n) => clean(new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Math.round(Number(n) || 0)));
const dateFr = (d) => {
  if (!d) return '—';
  const s = d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const [y, m, day] = s.split('-');
  return `${day}/${m}/${y}`;
};
const longDate = (d) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '—');
const monthFr = (p) => new Date(`${p}-15T12:00:00Z`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const lastDay = (p) => { const [y, m] = p.split('-').map(Number); return `${p}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };
const hm = (min) => { const m = Math.round(Number(min) || 0); return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };

function newDoc(title, author) {
  const doc = new PDFDocument({ size: 'A4', margin: PAGE.m, bufferPages: true, info: { Title: title, Author: author } });
  const chunks = [];
  const done = new Promise((resolve, reject) => {
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  return { doc, done };
}

function header(doc, company, key) {
  const top = PAGE.m - 4;
  const logo = LOGOS[key];
  if (logo && fs.existsSync(logo)) doc.image(logo, PAGE.m, top, { fit: [110, 54], valign: 'center' });
  const x = PAGE.m + W * 0.45;
  const w = W * 0.55;
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(13).text(clean(company.name), x, top, { width: w, align: 'right' });
  const lines = [company.address, company.phones, company.ninea ? `NINEA : ${company.ninea}` : null,
    [company.ipres ? `IPRES : ${company.ipres}` : null, company.css ? `CSS : ${company.css}` : null].filter(Boolean).join(' · ') || null].filter(Boolean);
  doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text(clean(lines.join('\n')), x, doc.y + 2, { width: w, align: 'right' });
  const y = Math.max(top + 60, doc.y + 6);
  doc.moveTo(PAGE.m, y).lineTo(PAGE.m + W, y).lineWidth(1.5).strokeColor(BLUE).stroke();
  doc.y = y + 12;
}

function box(doc, x, y, w, title, pairs) {
  const h = 22 + pairs.length * 14;
  doc.roundedRect(x, y, w, h, 4).lineWidth(0.7).strokeColor(LINE).stroke();
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7.5).text(clean(title).toUpperCase(), x + 8, y + 7, { width: w - 16 });
  pairs.forEach(([k, v], i) => {
    const ly = y + 21 + i * 14;
    doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text(clean(k), x + 8, ly, { width: 82, lineBreak: false });
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(8.5).text(clean(v || '—'), x + 90, ly, { width: w - 98, lineBreak: false, ellipsis: true });
  });
  return h;
}

function footerAll(doc, text) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0; // sinon pdfkit ajoute une page pour ce texte
    const y = PAGE.h - PAGE.m + 6;
    doc.fillColor(MUTED).font('Helvetica').fontSize(7.5)
      .text(clean(text), PAGE.m, y, { width: W - 60, lineBreak: false })
      .text(`Page ${i - range.start + 1}/${range.count}`, PAGE.m + W - 60, y, { width: 60, align: 'right', lineBreak: false });
  }
}

// ─── Bulletin de paie ────────────────────────────────────────────────────────
/**
 * ctx = payslipCtx(id) : { slip (bulletin + période + employé), company, balance }
 */
async function renderPayslipPdf({ slip, company, balance }) {
  const key = company.key || slip.company;
  const { doc, done } = newDoc(`Bulletin ${slip.number}`, company.name);
  header(doc, company, key);

  // Titre + période
  let y = doc.y;
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(16).text('BULLETIN DE PAIE', PAGE.m, y);
  doc.fillColor(MUTED).font('Helvetica').fontSize(9)
    .text(`N° ${clean(slip.number)}`, PAGE.m, y + 2, { width: W, align: 'right' })
    .text(`Période : ${clean(monthFr(slip.period))} (du ${dateFr(`${slip.period}-01`)} au ${dateFr(lastDay(slip.period))})`, PAGE.m, y + 14, { width: W, align: 'right' });
  y += 34;

  const snap = slip.snapshot || {};
  const emp = snap.employee || {};
  const colW = (W - 10) / 2;
  const h1 = box(doc, PAGE.m, y, colW, 'Employeur', [
    ['Raison sociale', company.name], ['Adresse', company.address], ['NINEA', company.ninea], ['N° IPRES / CSS', [company.ipres, company.css].filter(Boolean).join(' / ')],
  ]);
  const h2 = box(doc, PAGE.m + colW + 10, y, colW, 'Salarié', [
    ['Nom', emp.name || `${slip.first_name} ${slip.last_name}`], ['Matricule', slip.matricule], ['Emploi', emp.position || slip.position],
    ['Contrat', slip.contract_type], ['Entrée le', dateFr(slip.hire_date)], ['Parts fiscales', String(Number(slip.family_parts || 1))],
  ]);
  y += Math.max(h1, h2) + 12;

  // Tableau des rubriques
  const cols = [
    { k: 'label', t: 'Rubrique', w: W * 0.34, a: 'left' },
    { k: 'base', t: 'Base', w: W * 0.13, a: 'right' },
    { k: 'rate', t: 'Taux', w: W * 0.11, a: 'right' },
    { k: 'gain', t: 'Gains', w: W * 0.14, a: 'right' },
    { k: 'retenue', t: 'Retenues', w: W * 0.14, a: 'right' },
    { k: 'employer', t: 'Part patronale', w: W * 0.14, a: 'right' },
  ];
  const drawHead = () => {
    doc.rect(PAGE.m, y, W, 20).fill(NAVY);
    let x = PAGE.m;
    for (const c of cols) {
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8.5).text(c.t, x + 6, y + 6, { width: c.w - 12, align: c.a, lineBreak: false });
      x += c.w;
    }
    y += 20;
  };
  drawHead();
  const fmt = (v, k) => {
    if (v == null || v === '') return '';
    if (k === 'label') return clean(v);
    if (typeof v === 'number') return v === 0 && k !== 'base' ? '' : money(v);
    return clean(v);
  };
  const lines = Array.isArray(slip.lines) ? slip.lines : [];
  let gainT = 0; let retT = 0; let empT = 0;
  lines.forEach((l, i) => {
    if (y > PAGE.h - PAGE.m - 190) { doc.addPage(); y = PAGE.m; drawHead(); }
    if (i % 2) doc.rect(PAGE.m, y, W, 17).fill(SOFT);
    let x = PAGE.m;
    for (const c of cols) {
      const neg = c.k === 'gain' && Number(l.gain) < 0;
      doc.fillColor(neg ? '#B42318' : INK).font(l.code === 'BASE' && c.k === 'label' ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5)
        .text(fmt(l[c.k], c.k), x + 6, y + 5, { width: c.w - 12, align: c.a, lineBreak: false, ellipsis: true });
      x += c.w;
    }
    gainT += Number(l.gain) || 0; retT += Number(l.retenue) || 0; empT += Number(l.employer) || 0;
    y += 17;
  });
  doc.moveTo(PAGE.m, y).lineTo(PAGE.m + W, y).lineWidth(0.6).strokeColor(LINE).stroke();
  // Totaux
  doc.rect(PAGE.m, y, W, 20).fill('#E8EEF9');
  let x = PAGE.m;
  const tot = { label: 'Totaux', gain: gainT, retenue: retT, employer: empT };
  for (const c of cols) {
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(8.5).text(tot[c.k] == null ? '' : (c.k === 'label' ? 'Totaux' : money(tot[c.k])), x + 6, y + 6, { width: c.w - 12, align: c.a, lineBreak: false });
    x += c.w;
  }
  y += 20;
  y += 12;

  // Récapitulatif + net à payer
  const recap = [
    ['Salaire brut', money(slip.gross)],
    ['Total des retenues', money(slip.deductions)],
    ['Coût total employeur', money(slip.employer_cost)],
  ];
  recap.forEach(([k, v], i) => {
    doc.fillColor(MUTED).font('Helvetica').fontSize(9).text(k, PAGE.m, y + i * 15, { width: 150 });
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(9).text(`${v} FCFA`, PAGE.m + 150, y + i * 15, { width: 110, align: 'right' });
  });
  const nx = PAGE.m + W * 0.55;
  const nw = W * 0.45;
  doc.roundedRect(nx, y - 2, nw, 50, 6).fill(BLUE);
  doc.fillColor('#FFFFFF').font('Helvetica').fontSize(9).text('NET À PAYER', nx + 14, y + 6, { width: nw - 28 });
  doc.font('Helvetica-Bold').fontSize(20).text(`${money(slip.net)} FCFA`, nx + 14, y + 19, { width: nw - 28, align: 'right' });
  y += 62;

  // Paiement + compteurs + congés
  const c = snap.counters || {};
  const info = [
    ['Mode de paiement', `${PAY_METHODS[slip.pay_method] || slip.pay_method || '—'}${slip.pay_account ? ` (${slip.pay_account})` : ''}`],
    ['Payé le', slip.paid_at ? dateFr(slip.paid_at) : 'En attente de paiement'],
  ];
  const h3 = box(doc, PAGE.m, y, colW, 'Paiement', info);
  const pres = [
    ['Jours ouvrés', c.workdays != null ? `${c.workdays} j (présent ${c.present ?? '—'} j)` : '—'],
    ['Retards', c.late_days ? `${c.late_days} fois · ${hm(c.late_minutes)}` : 'Aucun'],
    ['Absences', c.unjustified ? `${c.unjustified} non justifiée(s)` : 'Aucune non justifiée'],
    ['Heures sup.', c.overtime_minutes ? hm(c.overtime_minutes) : '—'],
  ];
  const h4 = box(doc, PAGE.m + colW + 10, y, colW, 'Présence du mois', pres);
  y += Math.max(h3, h4) + 8;
  if (balance) {
    const h5 = box(doc, PAGE.m, y, colW, 'Congés payés', [
      ['Acquis', `${balance.acquired} j`], ['Pris', `${balance.taken} j`], ['Solde', `${balance.remaining} j`],
    ]);
    y += h5 + 8;
  }

  doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(7.5)
    .text("Pour vous aider à faire valoir vos droits, conservez ce bulletin de paie sans limitation de durée. Les taux sociaux et fiscaux appliqués sont ceux paramétrés par l'employeur.", PAGE.m, y, { width: W });
  footerAll(doc, `${company.name} · Bulletin ${slip.number} · ${monthFr(slip.period)}`);
  doc.end();
  return done;
}

// ─── Contrat de travail ──────────────────────────────────────────────────────
function article(doc, n, title, body) {
  if (doc.y > PAGE.h - PAGE.m - 90) doc.addPage();
  doc.moveDown(0.5);
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(10).text(`Article ${n} – ${clean(title)}`, PAGE.m, doc.y, { width: W });
  doc.moveDown(0.25);
  doc.fillColor(INK).font('Helvetica').fontSize(9.5).text(clean(body), PAGE.m, doc.y, { width: W, align: 'justify', lineGap: 1.5 });
}

/**
 * ctx = contractCtx(id) : { contract, employee (avec department), company }
 */
async function renderContractPdf({ contract: c, employee: e, company }) {
  const key = e.company;
  const { doc, done } = newDoc(`Contrat ${c.reference}`, company.name);
  header(doc, company, key);

  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(14).text(CONTRACT_TITLES[c.contract_type] || 'CONTRAT', PAGE.m, doc.y + 4, { width: W, align: 'center' });
  doc.fillColor(MUTED).font('Helvetica').fontSize(9).text(`Référence ${clean(c.reference)}`, PAGE.m, doc.y + 2, { width: W, align: 'center' });
  doc.moveDown(1);

  const isWork = c.contract_type === 'CDI' || c.contract_type === 'CDD';
  const fem = e.gender === 'F';
  const party = c.contract_type === 'STAGE' ? (fem ? 'la stagiaire' : 'le stagiaire')
    : c.contract_type === 'PRESTATION' ? (fem ? 'la prestataire' : 'le prestataire') : (fem ? 'la salariée' : 'le salarié');
  const Party = party[0].toUpperCase() + party.slice(1);

  doc.fillColor(INK).font('Helvetica-Bold').fontSize(9.5).text('ENTRE LES SOUSSIGNÉS :', PAGE.m, doc.y);
  doc.moveDown(0.3);
  doc.font('Helvetica').text(clean(`${company.name}${company.ninea ? `, NINEA ${company.ninea}` : ''}, dont le siège est situé ${company.address || '—'}, représentée par ${company.signatory || 'son gérant'}, ci-après dénommée « l'employeur »,`), { width: W, align: 'justify' });
  doc.moveDown(0.4);
  doc.text('ET', { width: W, align: 'center' });
  doc.moveDown(0.4);
  const ident = [
    `${e.gender === 'F' ? 'Madame' : e.gender === 'M' ? 'Monsieur' : 'M./Mme'} ${e.first_name} ${e.last_name}`,
    e.birth_date ? `né${e.gender === 'F' ? 'e' : ''} le ${longDate(e.birth_date)}` : null,
    e.id_number ? `titulaire de la pièce d'identité n° ${e.id_number}` : null,
    e.address ? `demeurant ${e.address}` : null,
    `joignable au ${e.phone}`,
  ].filter(Boolean).join(', ');
  doc.text(clean(`${ident}, ci-après dénommé${e.gender === 'F' ? 'e' : ''} « ${party} »,`), { width: W, align: 'justify' });
  doc.moveDown(0.4);
  doc.text('IL A ÉTÉ CONVENU CE QUI SUIT :', { width: W });

  const allowances = Array.isArray(c.allowances) ? c.allowances : [];
  const pay = `${money(c.base_salary)} FCFA`;
  const allowTxt = allowances.length
    ? ` S'y ajoutent les indemnités suivantes : ${allowances.map((a) => `${a.label} (${money(a.amount)} FCFA${a.taxable === false ? ', non imposable' : ''})`).join(', ')}.`
    : '';
  let n = 1;
  if (isWork) {
    article(doc, n++, 'Engagement', `L'employeur engage ${party} en qualité de ${c.position || e.position || '—'}${e.department ? `, au sein du service ${e.department}` : ''}, à compter du ${longDate(c.start_date)}. Le présent contrat est régi par le Code du travail du Sénégal (loi n° 97-17 du 1er décembre 1997) et la convention collective applicable.`);
    article(doc, n++, 'Durée du contrat', c.contract_type === 'CDI'
      ? 'Le présent contrat est conclu pour une durée indéterminée.'
      : `Le présent contrat est conclu pour une durée déterminée, du ${longDate(c.start_date)} au ${longDate(c.end_date)}. Il prendra fin de plein droit à cette date, sauf renouvellement écrit dans les conditions prévues par la loi.`);
    if (c.trial_end) article(doc, n++, "Période d'essai", `Le contrat ne deviendra définitif qu'à l'issue d'une période d'essai prenant fin le ${longDate(c.trial_end)}. Pendant cette période, chacune des parties peut y mettre fin sans préavis ni indemnité.`);
    article(doc, n++, 'Lieu de travail', `${Party} exercera ses fonctions à ${c.work_location || company.address || 'l\'adresse de l\'entreprise'}. Il pourra être amené à se déplacer pour les besoins du service.`);
    article(doc, n++, 'Durée du travail', `La durée hebdomadaire de travail est fixée à ${Number(c.weekly_hours)} heures. Les heures supplémentaires effectuées à la demande de l'employeur seront rémunérées aux taux majorés prévus par la réglementation. Les arrivées et départs sont enregistrés par pointage.`);
    article(doc, n++, 'Rémunération', `En contrepartie de son travail, ${party} percevra un salaire mensuel brut de base de ${pay}.${allowTxt} Le salaire est payé mensuellement, après retenue des cotisations sociales (IPRES, CSS) et de l'impôt sur le revenu, par ${PAY_METHODS[e.pay_method] || 'virement'}.`);
    article(doc, n++, 'Congés payés', `${Party} bénéficie des congés payés prévus par le Code du travail, soit deux jours ouvrables par mois de service effectif. Les dates de congé sont fixées en accord avec l'employeur, sur demande préalable.`);
    article(doc, n++, 'Obligations', `${Party} s'engage à respecter le règlement intérieur, les horaires et les consignes de l'entreprise, et à observer la plus grande discrétion sur les informations dont il aurait connaissance dans l'exercice de ses fonctions.`);
    article(doc, n++, 'Rupture du contrat', c.contract_type === 'CDI'
      ? "Chacune des parties peut mettre fin au contrat dans les conditions prévues par le Code du travail et la convention collective, sous réserve du respect du préavis, sauf faute lourde."
      : "Le contrat ne peut être rompu avant son terme qu'en cas de faute lourde, d'accord des parties ou de force majeure, conformément à la loi.");
  } else if (c.contract_type === 'STAGE') {
    article(doc, n++, 'Objet', `La présente convention a pour objet l'accueil de ${party} au poste de ${c.position || e.position || '—'}, afin d'acquérir une expérience pratique en entreprise.`);
    article(doc, n++, 'Durée', `Le stage se déroule du ${longDate(c.start_date)} au ${longDate(c.end_date)}, à ${c.work_location || company.address || 'l\'adresse de l\'entreprise'}, à raison de ${Number(c.weekly_hours)} heures par semaine.`);
    article(doc, n++, 'Gratification', `${Party} perçoit une gratification mensuelle de ${pay}.${allowTxt}`);
    article(doc, n++, 'Obligations', `${Party} s'engage à respecter le règlement intérieur, les horaires et la confidentialité des informations de l'entreprise.`);
  } else {
    article(doc, n++, 'Objet', `L'employeur confie à ${party}, qui l'accepte, la mission suivante : ${c.position || e.position || '—'}. ${Party} exerce sa mission en toute indépendance, sans lien de subordination.`);
    article(doc, n++, 'Durée', `La mission débute le ${longDate(c.start_date)} et prend fin le ${longDate(c.end_date)}.`);
    article(doc, n++, 'Rémunération', `En contrepartie, ${party} perçoit des honoraires mensuels de ${pay}.${allowTxt} ${Party} fait son affaire des obligations fiscales et sociales liées à son activité.`);
  }
  if (c.clauses) article(doc, n++, 'Clauses particulières', c.clauses);
  article(doc, n++, 'Litiges', "Tout différend né de l'exécution du présent contrat sera soumis à une tentative de règlement amiable, à défaut à l'Inspection du travail puis à la juridiction compétente de Dakar.");

  // Signatures
  if (doc.y > PAGE.h - PAGE.m - 150) doc.addPage();
  doc.moveDown(1.2);
  doc.fillColor(INK).font('Helvetica').fontSize(9.5).text(`Fait à Dakar, le ${longDate(c.start_date)}, en deux exemplaires originaux.`, PAGE.m, doc.y, { width: W });
  const sy = doc.y + 16;
  const colW = W / 2 - 10;
  doc.font('Helvetica-Bold').fontSize(9.5)
    .text(`${Party}`, PAGE.m, sy, { width: colW, align: 'center' })
    .text("Pour l'employeur", PAGE.m + W / 2 + 10, sy, { width: colW, align: 'center' });
  doc.font('Helvetica-Oblique').fontSize(8).fillColor(MUTED)
    .text('« Lu et approuvé »', PAGE.m, sy + 14, { width: colW, align: 'center' })
    .text(clean(company.signatory || company.name), PAGE.m + W / 2 + 10, sy + 14, { width: colW, align: 'center' });
  const stamp = STAMPS[key];
  if (stamp && fs.existsSync(stamp)) doc.image(stamp, PAGE.m + W * 0.75 - 50, sy + 30, { fit: [100, 90] });
  doc.moveTo(PAGE.m + 30, sy + 110).lineTo(PAGE.m + colW - 30, sy + 110).lineWidth(0.5).strokeColor(LINE).stroke();
  doc.moveTo(PAGE.m + W / 2 + 40, sy + 110).lineTo(PAGE.m + W - 30, sy + 110).lineWidth(0.5).strokeColor(LINE).stroke();

  footerAll(doc, `${company.name} · ${c.reference} · ${e.first_name} ${e.last_name}`);
  doc.end();
  return done;
}

module.exports = { renderPayslipPdf, renderContractPdf, PAY_METHODS, CONTRACT_TITLES };
