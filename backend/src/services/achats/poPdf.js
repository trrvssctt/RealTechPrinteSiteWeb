// ─────────────────────────────────────────────────────────────────────────────
// PDF du bon de commande fournisseur (pdfkit, A4), à l'en-tête de la société
// qui commande : RealTech (charte bleue des factures) ou Al Bouraq (marine/or).
// Un brouillon, un bon à valider ou un bon annulé porte un filigrane : seul un
// bon envoyé au fournisseur porte le cachet.
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');

const ASSETS = path.join(__dirname, '../../../../assets');
const PAGE = { w: 595.28, h: 841.89, m: 40 };
const W = PAGE.w - 2 * PAGE.m;
const INK = '#1F2937';
const MUTED = '#6B7280';
const LINE = '#D7DDE5';

// RealTech : mêmes coordonnées que les factures (src/lib/invoiceTemplate.ts)
const REALTECH = {
  name: 'RealTech Holding',
  lines: ['Ouakam Cité Avion', 'Dakar, Sénégal', 'Tél : +221 77 422 03 20', 'Email : sidydiop.boss@realtechprint.com', 'www.realtechprint.com'],
  logo: path.join(ASSETS, 'logo_realtech.png'), stamp: path.join(ASSETS, 'cachet_realtech.png'),
  main: '#2F6FB2', head: '#4A86C8', soft: '#F1F4F8',
};
const ALBOURAQ_STYLE = { logo: path.join(ASSETS, 'logo_albouraq.png'), stamp: path.join(ASSETS, 'cachet_albouraq.png'), main: '#0F1B3D', head: '#0F1B3D', soft: '#F7F4EC' };

const STATUS = {
  BROUILLON: 'Brouillon', A_VALIDER: 'En attente de validation', ENVOYE: 'Envoyé', PARTIEL: 'Reçu en partie',
  RECU: 'Reçu', SOLDE: 'Reçu et payé', ANNULE: 'Annulé',
};
const WATERMARK = { BROUILLON: 'BROUILLON', A_VALIDER: 'NON VALIDÉ', ANNULE: 'ANNULÉ' };
const TERMS = { COMPTANT: 'Comptant à la livraison', ACOMPTE: 'Acompte', CREDIT: 'Crédit' };
const CUR = { XOF: 'FCFA', USD: 'USD', EUR: 'EUR', CNY: 'CNY' };

// Les espaces insécables d'Intl ne sont pas dans les polices standard du PDF
const clean = (s) => String(s ?? '').replace(/[  ]/g, ' ');
const money = (n, dec = 0) => clean(new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: dec }).format(Number(n) || 0));
const dateLong = (d) => {
  if (!d) return '—';
  const s = d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10);
  return clean(new Date(`${s}T12:00:00Z`).toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' }));
};
const termsText = (po) => po.payment_terms === 'ACOMPTE' ? `Acompte de ${Number(po.deposit_pct) || 0} % à la commande, solde à la livraison`
  : po.payment_terms === 'CREDIT' ? `Crédit à ${po.credit_days || 0} jours après réception` : TERMS[po.payment_terms] || '—';

/**
 * @param {object} po        bon complet (purchaseService.getPo)
 * @param {object} [albouraq] en-tête Al Bouraq (immoService.getCompany)
 * @returns {Promise<{ buffer: Buffer, filename: string }>}
 */
async function poPdf(po, albouraq = null) {
  const isAB = po.company === 'albouraq';
  const co = isAB ? {
    ...ALBOURAQ_STYLE,
    name: albouraq?.name || 'AL BOURAQ CONSTRUCTION',
    lines: [albouraq?.address, albouraq?.phones && `Tél : ${albouraq.phones}`, albouraq?.email && `Email : ${albouraq.email}`, albouraq?.ninea && `NINEA : ${albouraq.ninea}`].filter(Boolean),
  } : REALTECH;
  const foreign = po.currency !== 'XOF';
  const cur = CUR[po.currency] || po.currency;

  const doc = new PDFDocument({ size: 'A4', margin: PAGE.m, bufferPages: true, info: { Title: `Bon de commande ${po.number}`, Author: co.name } });
  const chunks = [];
  const done = new Promise((resolve, reject) => {
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  // ── En-tête société ──
  const top = PAGE.m;
  doc.fillColor(co.main).font('Helvetica-Bold').fontSize(18).text(clean(co.name), PAGE.m, top, { width: W - 140 });
  doc.fillColor('#374151').font('Helvetica').fontSize(9);
  co.lines.forEach((l) => doc.text(clean(l), PAGE.m, doc.y + 1.5, { width: W - 140 }));
  if (fs.existsSync(co.logo)) doc.image(co.logo, PAGE.m + W - 120, top, { fit: [120, 60], align: 'right' });
  let y = Math.max(doc.y, top + 64) + 8;
  doc.moveTo(PAGE.m, y).lineTo(PAGE.m + W, y).lineWidth(2).strokeColor(co.main).stroke();

  // ── Titre et références ──
  y += 16;
  doc.fillColor('#111827').font('Helvetica-Bold').fontSize(19).text('BON DE COMMANDE', PAGE.m, y, { width: W, align: 'center', characterSpacing: 1 });
  y = doc.y + 10;
  doc.fontSize(10.5).fillColor(INK).font('Helvetica-Bold').text(`N° ${clean(po.number)}`, PAGE.m, y);
  doc.font('Helvetica').text(`Date : ${dateLong(po.order_date)}`, PAGE.m, y, { width: W, align: 'right' });
  y += 16;
  doc.fontSize(9.5).fillColor('#374151').font('Helvetica').text(`Statut : ${STATUS[po.status] || po.status}`, PAGE.m, y);
  if (po.expected_date) doc.text(`Livraison souhaitée : ${dateLong(po.expected_date)}`, PAGE.m, y, { width: W, align: 'right' });
  y += 22;

  // ── Fournisseur / Livraison ──
  const half = (W - 14) / 2;
  const block = (x, title, lines) => {
    doc.rect(x, y, half, 18).fill('#ECEEF1');
    doc.fillColor('#374151').font('Helvetica-Bold').fontSize(9.5).text(title, x + 8, y + 5, { characterSpacing: 0.5 });
    let ly = y + 25;
    lines.filter(Boolean).forEach(([t, bold], i) => {
      doc.fillColor(i === 0 ? '#111827' : '#4B5563').font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 11.5 : 9.5)
        .text(clean(t), x + 8, ly, { width: half - 16 });
      ly = doc.y + 2;
    });
    return ly;
  };
  const supplierLines = [
    [po.supplier_name, true],
    po.supplier_contact && [`À l'attention de ${po.supplier_contact}`],
    po.supplier_phone && [`Tél : ${po.supplier_phone}`],
    po.supplier_email && [`Email : ${po.supplier_email}`],
    (po.supplier_address || po.supplier_city || po.supplier_country) && [[po.supplier_address, po.supplier_city, po.supplier_country].filter(Boolean).join(', ')],
  ];
  const deliveryLines = [
    [co.name, true],
    [co.lines[0] || ''],
    [`Paiement : ${termsText(po)}`],
    foreign && [`Devise : ${cur} · 1 ${cur} = ${money(po.exchange_rate, 4)} FCFA`],
  ];
  const yA = block(PAGE.m, 'FOURNISSEUR', supplierLines);
  const yB = block(PAGE.m + half + 14, 'LIVRER À', deliveryLines);
  y = Math.max(yA, yB) + 12;

  // ── Tableau des articles ──
  const cols = [
    { k: 'n', t: 'N°', w: 26, a: 'center' },
    { k: 'label', t: 'Désignation', w: W - 26 - 78 - 42 - 84 - 92, a: 'left' },
    { k: 'ref', t: 'Réf. fourn.', w: 78, a: 'left' },
    { k: 'qty', t: 'Qté', w: 42, a: 'center' },
    { k: 'pu', t: `P.U. (${cur})`, w: 84, a: 'right' },
    { k: 'tot', t: `Total (${cur})`, w: 92, a: 'right' },
  ];
  const drawHead = () => {
    let x = PAGE.m;
    doc.rect(PAGE.m, y, W, 22).fill(co.head);
    cols.forEach((c) => {
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9).text(c.t, x + 5, y + 7, { width: c.w - 10, align: c.a, lineBreak: false });
      x += c.w;
    });
    y += 22;
  };
  drawHead();
  const dec = foreign ? 2 : 0;
  po.lines.forEach((l, i) => {
    const cells = {
      n: String(i + 1), label: clean(l.label), ref: clean(l.supplier_ref || ''), qty: String(l.quantity),
      pu: money(l.unit_price, dec), tot: money(l.quantity * Number(l.unit_price), dec),
    };
    doc.font('Helvetica').fontSize(9.5);
    const h = Math.max(20, doc.heightOfString(cells.label, { width: cols[1].w - 10 }) + 10, doc.heightOfString(cells.ref, { width: cols[2].w - 10 }) + 10);
    if (y + h > PAGE.h - 150) { doc.addPage(); y = PAGE.m; drawHead(); }
    if (i % 2 === 0) doc.rect(PAGE.m, y, W, h).fill('#F7F9FB');
    let x = PAGE.m;
    cols.forEach((c) => {
      doc.rect(x, y, c.w, h).lineWidth(0.6).strokeColor(LINE).stroke();
      doc.fillColor(c.k === 'ref' ? MUTED : INK).font(c.k === 'tot' ? 'Helvetica-Bold' : 'Helvetica').fontSize(c.k === 'ref' ? 8.5 : 9.5)
        .text(cells[c.k], x + 5, y + 5.5, { width: c.w - 10, align: c.a });
      x += c.w;
    });
    y += h;
  });

  // ── Totaux ──
  const fees = [['Transport', po.fees_transport], ['Douane', po.fees_customs], ['Transitaire', po.fees_forwarder], ['Autres frais', po.fees_other]]
    .filter(([, v]) => Number(v) > 0);
  const sums = [];
  if (foreign || fees.length) sums.push([`Sous-total (${cur})`, money(po.subtotal, dec)]);
  if (foreign) sums.push(['Contre-valeur (FCFA)', money(Number(po.subtotal) * Number(po.exchange_rate))]);
  fees.forEach(([k, v]) => sums.push([`${k} (FCFA)`, money(v)]));
  const labelW = W - cols[5].w;
  const sumRow = (label, value, strong) => {
    const h = strong ? 24 : 20;
    doc.rect(PAGE.m, y, W, h).fill(strong ? '#E6EAF0' : co.soft);
    doc.rect(PAGE.m, y, W, h).lineWidth(0.6).strokeColor(LINE).stroke();
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(strong ? 11 : 9.5)
      .text(label, PAGE.m, y + (strong ? 7 : 5.5), { width: labelW - 8, align: 'right' })
      .text(value, PAGE.m + labelW, y + (strong ? 7 : 5.5), { width: cols[5].w - 5, align: 'right' });
    y += h;
  };
  sums.forEach(([k, v]) => sumRow(k, v, false));
  sumRow(foreign || fees.length ? 'TOTAL (FCFA)' : 'TOTAL', `${money(po.total_xof)} FCFA`, true);
  y += 10;
  doc.fillColor('#4B5563').font('Helvetica-Oblique').fontSize(9)
    .text(`Arrêté le présent bon de commande à la somme de ${money(po.total_xof)} FCFA.`, PAGE.m, y, { width: W });
  y = doc.y + 6;
  if (po.notes) {
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(9.5).text('Observations : ', PAGE.m, y, { continued: true })
      .font('Helvetica').text(clean(po.notes), { width: W });
    y = doc.y + 6;
  }

  // ── Signatures ──
  if (y > PAGE.h - 170) { doc.addPage(); y = PAGE.m; }
  y += 8;
  const sw = (W - 20) / 2;
  const signed = !WATERMARK[po.status];
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(9.5).text(`Pour ${co.name}`, PAGE.m, y, { width: sw });
  doc.text('Signature et cachet du fournisseur', PAGE.m + sw + 20, y, { width: sw });
  doc.font('Helvetica').fontSize(8.5).fillColor(MUTED)
    .text(po.validated_by_name && signed ? `Validé par ${po.validated_by_name}` : po.created_by_name ? `Établi par ${po.created_by_name}` : '', PAGE.m, y + 14, { width: sw });
  doc.roundedRect(PAGE.m, y + 28, sw, 80, 4).lineWidth(0.6).strokeColor(LINE).stroke();
  doc.roundedRect(PAGE.m + sw + 20, y + 28, sw, 80, 4).lineWidth(0.6).strokeColor(LINE).stroke();
  if (signed && fs.existsSync(co.stamp)) doc.image(co.stamp, PAGE.m + sw / 2 - 38, y + 32, { fit: [76, 72] });

  // ── Filigrane et pied de page (toutes les pages) ──
  const stamp = new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Dakar' });
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0; // le pied de page est sous la marge : sans ça pdfkit ouvre une page vide
    if (WATERMARK[po.status]) {
      doc.save().rotate(-30, { origin: [PAGE.w / 2, PAGE.h / 2] }).fillColor(po.status === 'ANNULE' ? '#B42318' : '#9CA3AF').opacity(0.13)
        .font('Helvetica-Bold').fontSize(80).text(WATERMARK[po.status], 0, PAGE.h / 2 - 40, { width: PAGE.w, align: 'center', lineBreak: false })
        .restore();
      doc.opacity(1);
    }
    doc.fillColor('#9CA3AF').font('Helvetica-Oblique').fontSize(8)
      .text(clean(`${co.name} · Bon de commande ${po.number} · généré le ${stamp}${range.count > 1 ? ` · page ${i + 1}/${range.count}` : ''}`),
        PAGE.m, PAGE.h - PAGE.m - 4, { width: W, align: 'center', lineBreak: false });
  }
  doc.end();
  return { buffer: await done, filename: `Bon_Commande_${po.number}.pdf` };
}

module.exports = { poPdf };
