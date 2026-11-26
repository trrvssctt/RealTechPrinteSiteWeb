// ─────────────────────────────────────────────────────────────────────────────
// Point du jour (rapport business de 22 h) : données d'une journée, heure de Dakar.
// Lecture seule. Règles alignées sur les rapports : le CA compte les ventes
// terminées ou en cours ; les ventes annulées ne sont jamais comptées.
// ─────────────────────────────────────────────────────────────────────────────
const pool = require('../config/db');
const { paidSql } = require('./orderPayments');

const TZ = 'Africa/Dakar';
const dayOf = (col) => `(${col} AT TIME ZONE '${TZ}')::date`;
const num = (v) => Number(v) || 0;

// Date du jour à Dakar (YYYY-MM-DD)
function todayDakar() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
}

async function getBusinessReportData(date = todayDakar()) {
  const q = (sql, params = [date]) => pool.query(sql, params).then((r) => r.rows);

  const [
    ventes, ventesParStatut, encaissements, encaissementsParMoyen, aRecouvrer, topRecouvrer,
    depenses, depensesEnAttente, sorties, entrees, employes,
  ] = await Promise.all([
    // Ventes du jour comptées (CA produits / services, remise répartie au prorata), marge
    q(`SELECT
         COUNT(*)::int AS nb,
         COALESCE(SUM(o.total_amount), 0) AS ca,
         COALESCE(SUM(o.total_amount * CASE WHEN l.lignes_total > 0 THEN l.lignes_services / l.lignes_total ELSE 0 END), 0) AS ca_services,
         COALESCE(SUM(o.total_amount - COALESCE(o.cost_amount, 0)), 0) AS marge
       FROM app.orders o
       LEFT JOIN LATERAL (
         SELECT COALESCE(SUM(oi.total), 0) AS lignes_total,
                COALESCE(SUM(oi.total) FILTER (WHERE oi.service_id IS NOT NULL), 0) AS lignes_services
           FROM app.order_items oi WHERE oi.order_id = o.id
       ) l ON true
       WHERE ${dayOf('o.placed_at')} = $1 AND o.status IN ('completed', 'in_progress')`),
    q(`SELECT o.status, COUNT(*)::int AS nb, COALESCE(SUM(o.total_amount), 0) AS montant
         FROM app.orders o WHERE ${dayOf('o.placed_at')} = $1 GROUP BY o.status`),
    // Encaissements du jour : sur les ventes du jour, et recouvrés sur des ventes plus anciennes
    q(`SELECT
         COALESCE(SUM(p.amount), 0) AS total,
         COALESCE(SUM(p.amount) FILTER (WHERE ${dayOf('o.placed_at')} = $1), 0) AS ventes_du_jour,
         COALESCE(SUM(p.amount) FILTER (WHERE ${dayOf('o.placed_at')} < $1), 0) AS recouvre,
         COUNT(*)::int AS nb
       FROM app.payments p JOIN app.orders o ON o.id = p.order_id
       WHERE p.status = 'paid' AND ${dayOf('p.paid_at')} = $1 AND o.status <> 'cancelled'`),
    q(`SELECT COALESCE(p.provider, 'autre') AS moyen, COALESCE(SUM(p.amount), 0) AS montant
         FROM app.payments p JOIN app.orders o ON o.id = p.order_id
        WHERE p.status = 'paid' AND ${dayOf('p.paid_at')} = $1 AND o.status <> 'cancelled'
        GROUP BY 1 ORDER BY 2 DESC`),
    // À recouvrer : commandes non annulées avec au moins un versement, pas encore soldées
    q(`SELECT COUNT(*)::int AS nb, COALESCE(SUM(total_amount - paid), 0) AS montant
         FROM (SELECT o.total_amount, ${paidSql('o')} AS paid FROM app.orders o WHERE o.status <> 'cancelled') x
        WHERE paid > 0 AND paid < total_amount`, []),
    q(`SELECT client, total_amount, paid, total_amount - paid AS reste, placed_at
         FROM (SELECT o.total_amount, o.placed_at, ${paidSql('o')} AS paid,
                      COALESCE(c.full_name, o.metadata->'customer'->>'name', 'Client') AS client
                 FROM app.orders o LEFT JOIN app.clients c ON c.id = o.client_id
                WHERE o.status <> 'cancelled') x
        WHERE paid > 0 AND paid < total_amount
        ORDER BY reste DESC LIMIT 8`, []),
    // Dépenses validées du jour, par catégorie
    q(`SELECT COALESCE(d.categorie, 'Autre') AS categorie, COUNT(*)::int AS nb, COALESCE(SUM(d.montant), 0) AS montant
         FROM app.depenses d WHERE ${dayOf('d.created_at')} = $1 AND d.statut = 'valide'
        GROUP BY 1 ORDER BY 3 DESC`),
    q(`SELECT COUNT(*)::int AS nb, COALESCE(SUM(d.montant), 0) AS montant
         FROM app.depenses d WHERE ${dayOf('d.created_at')} = $1 AND d.statut = 'en_attente'`),
    // Mouvements de stock du jour (hors mouvements annulés)
    q(`SELECT p.name AS produit, sm.movement_subtype AS motif, SUM(sm.quantity)::int AS qte
         FROM app.stock_mouvement sm LEFT JOIN app.products p ON p.id = sm.product_id
        WHERE sm.movement_type = 'out' AND ${dayOf('sm.created_at')} = $1 AND COALESCE(sm.status, '') <> 'cancelled'
        GROUP BY 1, 2 ORDER BY 3 DESC`),
    q(`SELECT p.name AS produit, sm.movement_subtype AS motif, SUM(sm.quantity)::int AS qte
         FROM app.stock_mouvement sm LEFT JOIN app.products p ON p.id = sm.product_id
        WHERE sm.movement_type = 'in' AND ${dayOf('sm.created_at')} = $1 AND COALESCE(sm.status, '') <> 'cancelled'
        GROUP BY 1, 2 ORDER BY 3 DESC`),
    // Travail des employés : ventes créées, encaissements, mouvements de stock, dépenses saisies
    q(`WITH act AS (
         SELECT o.created_by AS uid, 1 AS ventes, o.total_amount AS montant_ventes, 0 AS encaisse, 0 AS mouvements, 0 AS depenses
           FROM app.orders o WHERE ${dayOf('o.placed_at')} = $1 AND o.status <> 'cancelled'
         UNION ALL
         SELECT p.created_by, 0, 0, p.amount, 0, 0
           FROM app.payments p WHERE p.status = 'paid' AND ${dayOf('p.paid_at')} = $1
         UNION ALL
         SELECT sm.created_by, 0, 0, 0, 1, 0
           FROM app.stock_mouvement sm WHERE ${dayOf('sm.created_at')} = $1 AND COALESCE(sm.status, '') <> 'cancelled'
         UNION ALL
         SELECT d.created_by, 0, 0, 0, 0, 1
           FROM app.depenses d WHERE ${dayOf('d.created_at')} = $1
       )
       SELECT COALESCE(u.full_name, u.email, 'Non attribué') AS employe,
              SUM(ventes)::int AS ventes, SUM(montant_ventes) AS montant_ventes, SUM(encaisse) AS encaisse,
              SUM(mouvements)::int AS mouvements, SUM(depenses)::int AS depenses
         FROM act LEFT JOIN app.users u ON u.id = act.uid
        GROUP BY 1 ORDER BY montant_ventes DESC, encaisse DESC`),
  ]);

  const v = ventes[0];
  const ca = num(v.ca);
  const caServices = Math.round(num(v.ca_services));
  const enc = encaissements[0];
  const depensesTotal = depenses.reduce((s, d) => s + num(d.montant), 0);
  const statut = (s) => ventesParStatut.find((x) => x.status === s) || { nb: 0, montant: 0 };

  return {
    date,
    ventes: {
      nb: v.nb,
      ca,
      ca_produits: ca - caServices,
      ca_services: caServices,
      marge: num(v.marge),
      en_attente: statut('pending').nb,
      annulees: statut('cancelled').nb,
    },
    encaissements: {
      total: num(enc.total),
      ventes_du_jour: num(enc.ventes_du_jour),
      recouvre: num(enc.recouvre),
      nb: enc.nb,
      par_moyen: encaissementsParMoyen.map((x) => ({ moyen: x.moyen, montant: num(x.montant) })),
    },
    recouvrement: {
      nb: aRecouvrer[0].nb,
      montant: num(aRecouvrer[0].montant),
      top: topRecouvrer.map((x) => ({ client: x.client, total: num(x.total_amount), paye: num(x.paid), reste: num(x.reste), placed_at: x.placed_at })),
    },
    depenses: {
      total: depensesTotal,
      par_categorie: depenses.map((d) => ({ categorie: d.categorie, nb: d.nb, montant: num(d.montant) })),
      en_attente: { nb: depensesEnAttente[0].nb, montant: num(depensesEnAttente[0].montant) },
    },
    stock: {
      sorties: sorties.map((s) => ({ produit: s.produit || '—', motif: s.motif, qte: s.qte })),
      entrees: entrees.map((s) => ({ produit: s.produit || '—', motif: s.motif, qte: s.qte })),
    },
    employes: employes.map((e) => ({
      employe: e.employe, ventes: e.ventes, montant_ventes: num(e.montant_ventes), encaisse: num(e.encaisse),
      mouvements: e.mouvements, depenses: e.depenses,
    })),
    // Trésorerie du jour : argent réellement entré moins dépenses validées
    solde_caisse: num(enc.total) - depensesTotal,
  };
}

module.exports = { getBusinessReportData, todayDakar };
