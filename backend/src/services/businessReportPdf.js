// PDF du « Point du jour » (pdfkit, A4) à partir de getBusinessReportData()
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');

const LOGO = path.join(__dirname, '../../../assets/logo_realtech.png');
const BLUE = '#1E3A5F';
const ACCENT = '#2F6FB2';
const MUTED = '#6B7280';
const LINE = '#E5E7EB';
const PAGE = { w: 595.28, h: 841.89, m: 40 };

// Les espaces insécables d'Intl ne sont pas dans la police standard du PDF
const clean = (s) => String(s ?? '').replace(/[  ]/g, ' ');
const F = (n) => clean(`${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Number(n) || 0)} F`);
const METHODS = { cash: 'Espèces', wave: 'Wave / Orange Money', transfer: 'Virement', card: 'Carte', autre: 'Autre' };
const MOTIFS = {
  commande: 'Commande', vente: 'Vente directe', reaprovisonnement: 'Réapprovisionnement',
  ajustement: 'Ajustement', retour_annulation: "Retour d'annulation",
};

function dateLabel(date) {
  return clean(new Date(`${date}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }));
}

function renderBusinessReportPdf(data) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: PAGE.m, info: { Title: `Point du jour ${data.date}`, Author: 'RealTech Holding' } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const width = PAGE.w - 2 * PAGE.m;
    const ensure = (h) => { if (doc.y + h > PAGE.h - PAGE.m - 20) doc.addPage(); };

    // ── En-tête ──
    if (fs.existsSync(LOGO)) doc.image(LOGO, PAGE.w - PAGE.m - 90, PAGE.m - 5, { width: 90 });
    doc.fillColor(BLUE).font('Helvetica-Bold').fontSize(20).text('Point du jour', PAGE.m, PAGE.m);
    doc.fillColor(MUTED).font('Helvetica').fontSize(11).text(`RealTech Holding · ${dateLabel(data.date)}`);
    doc.moveDown(0.6);
    doc.moveTo(PAGE.m, doc.y).lineTo(PAGE.w - PAGE.m, doc.y).lineWidth(1.5).strokeColor(ACCENT).stroke();
    doc.moveDown(0.8);

    // ── Indicateurs ──
    const tiles = [
      { label: "Chiffre d'affaires du jour", value: F(data.ventes.ca), sub: `Produits ${F(data.ventes.ca_produits)} · Services ${F(data.ventes.ca_services)}` },
      { label: 'Encaissé aujourd’hui', value: F(data.encaissements.total), sub: `dont recouvré sur anciennes ventes : ${F(data.encaissements.recouvre)}` },
      { label: 'Dépenses validées', value: F(data.depenses.total), sub: data.depenses.en_attente.nb ? `${data.depenses.en_attente.nb} en attente (${F(data.depenses.en_attente.montant)})` : 'aucune en attente' },
      { label: 'Solde de caisse du jour', value: F(data.solde_caisse), sub: 'encaissé moins dépenses validées', color: data.solde_caisse < 0 ? '#B91C1C' : '#047857' },
      { label: 'À recouvrer (total)', value: F(data.recouvrement.montant), sub: `${data.recouvrement.nb} commande(s) avec acompte`, color: '#B45309' },
      { label: 'Ventes du jour', value: String(data.ventes.nb), sub: `${data.ventes.en_attente} en attente · ${data.ventes.annulees} annulée(s)` },
    ];
    const cols = 3; const gap = 8; const tw = (width - gap * (cols - 1)) / cols; const th = 62;
    const top = doc.y;
    tiles.forEach((t, i) => {
      const x = PAGE.m + (i % cols) * (tw + gap);
      const y = top + Math.floor(i / cols) * (th + gap);
      doc.roundedRect(x, y, tw, th, 6).fillAndStroke('#F8FAFC', LINE);
      doc.fillColor(MUTED).font('Helvetica').fontSize(8).text(clean(t.label).toUpperCase(), x + 10, y + 9, { width: tw - 20 });
      doc.fillColor(t.color || BLUE).font('Helvetica-Bold').fontSize(15).text(t.value, x + 10, y + 22, { width: tw - 20 });
      doc.fillColor(MUTED).font('Helvetica').fontSize(7.5).text(clean(t.sub), x + 10, y + 43, { width: tw - 20, height: 16, ellipsis: true });
    });
    doc.y = top + 2 * (th + gap) + 6;
    doc.x = PAGE.m;

    // ── Sections ──
    const section = (title) => {
      ensure(60);
      doc.moveDown(0.6);
      doc.rect(PAGE.m, doc.y, width, 20).fill('#ECEEF1');
      doc.fillColor('#374151').font('Helvetica-Bold').fontSize(10).text(clean(title).toUpperCase(), PAGE.m + 8, doc.y + 6);
      doc.moveDown(0.8);
    };
    const empty = (text) => { doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(9).text(clean(text), PAGE.m + 4); };

    // columns: [{ label, w (fraction), align }]
    const table = (columns, rows) => {
      const widths = columns.map((c) => c.w * width);
      const drawRow = (cells, header, shade) => {
        const h = 18;
        ensure(h + 4);
        const y = doc.y;
        if (header) doc.rect(PAGE.m, y, width, h).fill('#4A86C8');
        else if (shade) doc.rect(PAGE.m, y, width, h).fill('#F7F9FB');
        let x = PAGE.m;
        cells.forEach((cell, i) => {
          doc.fillColor(header ? '#FFFFFF' : '#1F2937').font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5)
            .text(clean(cell), x + 5, y + 5, { width: widths[i] - 10, align: columns[i].align || 'left', lineBreak: false, ellipsis: true });
          x += widths[i];
        });
        doc.y = y + h;
      };
      drawRow(columns.map((c) => c.label), true);
      rows.forEach((r, i) => drawRow(r, false, i % 2 === 1));
      doc.x = PAGE.m;
    };

    section('Ventes et encaissements');
    doc.fillColor('#1F2937').font('Helvetica').fontSize(9.5)
      .text(clean(`Encaissé sur les ventes du jour : ${F(data.encaissements.ventes_du_jour)} · recouvré sur d'anciennes ventes : ${F(data.encaissements.recouvre)} (${data.encaissements.nb} versement(s)).`), PAGE.m + 4, doc.y, { width: width - 8 });
    doc.fillColor(MUTED).fontSize(8.5).text(clean(`Marge du jour selon les prix d'achat saisis : ${F(data.ventes.marge)}`), PAGE.m + 4);
    doc.moveDown(0.4);
    if (data.encaissements.par_moyen.length) {
      table([{ label: 'Moyen de paiement', w: 0.6 }, { label: 'Montant', w: 0.4, align: 'right' }],
        data.encaissements.par_moyen.map((m) => [METHODS[m.moyen] || m.moyen, F(m.montant)]));
    } else empty('Aucun encaissement aujourd’hui.');

    section('Recouvrement : commandes avec acompte à solder');
    if (data.recouvrement.top.length) {
      table([{ label: 'Client', w: 0.34 }, { label: 'Commande du', w: 0.18 }, { label: 'Total', w: 0.16, align: 'right' }, { label: 'Payé', w: 0.16, align: 'right' }, { label: 'Reste', w: 0.16, align: 'right' }],
        data.recouvrement.top.map((r) => [r.client, new Date(r.placed_at).toLocaleDateString('fr-FR', { timeZone: 'Africa/Dakar' }), F(r.total), F(r.paye), F(r.reste)]));
      if (data.recouvrement.nb > data.recouvrement.top.length) {
        doc.fillColor(MUTED).font('Helvetica').fontSize(8).text(`… et ${data.recouvrement.nb - data.recouvrement.top.length} autre(s) commande(s).`, PAGE.m + 4, doc.y + 3);
      }
    } else empty('Rien à recouvrer.');

    section('Dépenses validées du jour');
    if (data.depenses.par_categorie.length) {
      table([{ label: 'Catégorie', w: 0.5 }, { label: 'Nombre', w: 0.2, align: 'right' }, { label: 'Montant', w: 0.3, align: 'right' }],
        data.depenses.par_categorie.map((d) => [d.categorie, String(d.nb), F(d.montant)]));
    } else empty('Aucune dépense validée aujourd’hui.');

    section('Travail des employés');
    if (data.employes.length) {
      table([{ label: 'Employé', w: 0.3 }, { label: 'Ventes', w: 0.1, align: 'right' }, { label: 'Montant ventes', w: 0.2, align: 'right' }, { label: 'Encaissé', w: 0.18, align: 'right' }, { label: 'Mvts stock', w: 0.11, align: 'right' }, { label: 'Dépenses', w: 0.11, align: 'right' }],
        data.employes.map((e) => [e.employe, String(e.ventes), F(e.montant_ventes), F(e.encaisse), String(e.mouvements), String(e.depenses)]));
    } else empty('Aucune activité enregistrée aujourd’hui.');

    section('Sorties de stock');
    if (data.stock.sorties.length) {
      table([{ label: 'Produit', w: 0.6 }, { label: 'Motif', w: 0.25 }, { label: 'Qté', w: 0.15, align: 'right' }],
        data.stock.sorties.map((s) => [s.produit, MOTIFS[s.motif] || s.motif || '—', String(s.qte)]));
    } else empty('Aucune sortie de stock.');

    section('Entrées de stock');
    if (data.stock.entrees.length) {
      table([{ label: 'Produit', w: 0.6 }, { label: 'Motif', w: 0.25 }, { label: 'Qté', w: 0.15, align: 'right' }],
        data.stock.entrees.map((s) => [s.produit, MOTIFS[s.motif] || s.motif || '—', String(s.qte)]));
    } else empty('Aucune entrée de stock.');

    // Pied de page
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc.page.margins.bottom = 0; // écrire dans la marge sans créer de page
      doc.fillColor('#9CA3AF').font('Helvetica-Oblique').fontSize(7.5).text(
        clean(`RealTech Holding — Point du jour généré le ${new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Dakar' })} — page ${i + 1}/${range.count}`),
        PAGE.m, PAGE.h - PAGE.m + 8, { width, align: 'center', lineBreak: false }
      );
    }
    doc.end();
  });
}

module.exports = { renderBusinessReportPdf };
