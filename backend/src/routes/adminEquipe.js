// ─────────────────────────────────────────────────────────────────────────────
// Supervision des employés par le patron (/api/admin/equipe, phase 4, S1 à S12)
//   • Équipe du jour, activité d'un employé, journal de l'équipe, points à surveiller
//   • Dépenses des employés : vérifier, valider, refuser (retenue sur salaire), rembourser
//   • Preuve de livraison, caisse d'un employé et remise d'espèces
// Réservé au patron (rôle admin). Les employés n'y ont jamais accès.
// ─────────────────────────────────────────────────────────────────────────────
const express = require('express');
const pool = require('../config/db');
const adminAuth = require('../middleware/adminAuth');
const requireRole = require('../middleware/requireRole');
const hr = require('../services/hr/hrService');
const calc = require('../services/hr/hrCalc');
const { paidSql } = require('../services/orderPayments');
const { emitActivity } = require('../services/activityService');
const n8n = require('../services/n8nWebhookService');
const { TILES, NO_RECEIPT } = require('./portailDepenses');

const router = express.Router();
router.use(adminAuth, requireRole('admin'));

const q = (text, values) => pool.query(text, values);
const TZ = 'Africa/Dakar';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = (res, status, error) => res.status(status).json({ error });
const wrap = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (e.status && e.message) return bad(res, e.status, e.message);
    if (e.code === '42703' || e.code === '42P01') return bad(res, 503, 'Supervision pas encore disponible : exécutez backend/sql/20261213_depenses_caisse.sql');
    if (e.code === '22P02') return bad(res, 400, 'Valeur invalide');
    next(e);
  }
};
const F = (n) => `${Math.round(Number(n) || 0).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ')} F`;
const ref = (id) => `CMD-${String(id).slice(0, 8).toUpperCase()}`;
const PAY = { cash: 'espèces', wave: 'Wave', orange_money: 'Orange Money', om: 'Orange Money', free_money: 'Free Money', card: 'carte', bank: 'virement', cheque: 'chèque', transfer: 'virement' };
const payName = (p) => PAY[p] || p || '';
const todayDakar = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const hhmmDakar = () => new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
const tileOf = (categorie) => TILES.find((t) => t.categorie === categorie) || null;
const catLabel = (categorie) => tileOf(categorie)?.label || categorie || 'Dépense';

// Début de période (heure de Dakar) : jour, semaine, mois, année
const UNITS = { day: 'day', week: 'week', month: 'month', year: 'year' };
const startOf = (unit) => `(date_trunc('${UNITS[unit] || 'day'}', now() AT TIME ZONE '${TZ}') AT TIME ZONE '${TZ}')`;

// Employés suivis : Realtech, avec un compte, pas sortis
async function team() {
  const { rows } = await q(
    `SELECT e.id AS employee_id, e.user_id, e.first_name, e.last_name, e.position, e.phone
       FROM app.hr_employees e
      WHERE e.deleted_at IS NULL AND e.user_id IS NOT NULL AND e.company = 'realtech' AND COALESCE(e.status, '') <> 'SORTI'
      ORDER BY e.first_name, e.last_name`);
  return rows.map((r) => ({ ...r, name: `${r.first_name} ${r.last_name}`.trim() }));
}

// État du jour : arrivé, en retard, absent, en congé, pas encore arrivé, repos
async function presence(members) {
  const s = await hr.getSettings();
  const today = todayDakar();
  const ids = members.map((m) => m.employee_id);
  const [{ rows: att }, { rows: leaves }] = await Promise.all([
    q(`SELECT employee_id, clock_in, clock_out, late_minutes FROM app.hr_attendance WHERE day = $1 AND employee_id = ANY($2::uuid[])`, [today, ids]),
    q(`SELECT employee_id, kind FROM app.hr_leaves WHERE status = 'VALIDEE' AND $1::date BETWEEN start_date AND end_date AND employee_id = ANY($2::uuid[])`, [today, ids]),
  ]);
  const workday = calc.isWorkday(today, s);
  // Absent : toujours pas pointé une heure après le début de journée (tolérance comprise)
  const mins = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
  const startedBy = mins(hhmmDakar()) > mins(s.work_start || '08:00') + (s.late_tolerance || 0) + 60;
  const out = {};
  for (const mb of members) {
    const a = att.find((x) => x.employee_id === mb.employee_id);
    const l = leaves.find((x) => x.employee_id === mb.employee_id);
    let state;
    if (a?.clock_in) state = a.late_minutes > (s.late_tolerance || 0) ? 'late' : 'present';
    else if (l && l.kind !== 'JUSTIFICATION') state = 'leave';
    else if (l) state = 'excused';
    else if (!workday) state = 'off';
    else state = startedBy ? 'absent' : 'not_yet';
    out[mb.user_id] = { state, clock_in: a?.clock_in || null, clock_out: a?.clock_out || null, late_minutes: a?.late_minutes || 0 };
  }
  return out;
}

// Chiffres d'une période pour une liste d'utilisateurs
async function figures(userIds, unit) {
  const since = startOf(unit);
  const [{ rows: sales }, { rows: cash }, { rows: spent }] = await Promise.all([
    q(`SELECT created_by AS u, count(*)::int AS n FROM app.orders
        WHERE created_by = ANY($1::uuid[]) AND placed_at >= ${since} AND status <> 'cancelled' GROUP BY created_by`, [userIds]),
    q(`SELECT created_by AS u, COALESCE(sum(amount), 0)::float AS total FROM app.payments
        WHERE created_by = ANY($1::uuid[]) AND status = 'paid' AND COALESCE(created_at, paid_at) >= ${since} GROUP BY created_by`, [userIds]),
    q(`SELECT created_by AS u, COALESCE(sum(montant), 0)::float AS total, count(*)::int AS n FROM app.depenses
        WHERE created_by = ANY($1::uuid[]) AND statut IN ('en_attente', 'valide') AND created_at >= ${since} GROUP BY created_by`, [userIds]),
  ]);
  const by = (rows, u, k, d = 0) => rows.find((r) => r.u === u)?.[k] ?? d;
  return Object.fromEntries(userIds.map((u) => [u, { sales: by(sales, u, 'n'), collected: by(cash, u, 'total'), spent: by(spent, u, 'total') }]));
}

// ─── Caisse d'un employé (S11) ──────────────────────────────────────────────
// Reste à remettre = espèces encaissées − dépenses payées avec la caisse − remises.
// Une dépense refusée sans retenue sur salaire reste due : l'argent doit revenir.
async function cashSince() {
  const { rows } = await q(`SELECT value->>'since' AS since FROM app.settings WHERE key = 'cash_tracking'`).catch(() => ({ rows: [] }));
  return rows[0]?.since || new Date(new Date().setHours(0, 0, 0, 0)).toISOString();
}
async function cashOf(userId, withMoves = false) {
  const since = await cashSince();
  const [{ rows: inn }, { rows: outs }, { rows: given }] = await Promise.all([
    q(`SELECT p.id, p.amount::float AS amount, COALESCE(p.created_at, p.paid_at) AS at, p.order_id,
              COALESCE(c.full_name, NULLIF(o.metadata->'customer'->>'name', '')) AS client
         FROM app.payments p LEFT JOIN app.orders o ON o.id = p.order_id LEFT JOIN app.clients c ON c.id = o.client_id
        WHERE p.created_by = $1 AND p.provider = 'cash' AND p.status = 'paid' AND COALESCE(p.created_at, p.paid_at) >= $2
        ORDER BY at DESC`, [userId, since]),
    q(`SELECT id, montant::float AS amount, created_at AS at, categorie, description, receipt_url, statut
         FROM app.depenses
        WHERE created_by = $1 AND paid_with = 'caisse' AND created_at >= $2
          AND (statut IN ('en_attente', 'valide') OR (statut = 'rejete' AND retenue_id IS NOT NULL))
        ORDER BY created_at DESC`, [userId, since]),
    q(`SELECT h.id, h.amount::float AS amount, h.created_at AS at, u.full_name AS by_name
         FROM app.cash_handovers h LEFT JOIN app.users u ON u.id = h.confirmed_by
        WHERE h.user_id = $1 AND h.created_at >= $2 ORDER BY h.created_at DESC`, [userId, since]),
  ]);
  const sum = (rows) => rows.reduce((t, r) => t + Number(r.amount), 0);
  const collected = sum(inn);
  const spent = sum(outs);
  const handed = sum(given);
  const owed = Math.round(collected - spent - handed);
  const res = { since, collected, spent, handed, owed, last_cash_at: inn[0]?.at || null };
  if (!withMoves) return res;
  const lastHand = given[0]?.at ? new Date(given[0].at) : null;
  const recent = (r) => !lastHand || new Date(r.at) > new Date(lastHand.getTime() - 3 * 86400000);
  res.moves = [
    ...inn.filter(recent).map((p) => ({ id: p.id, at: p.at, kind: 'in', title: `Encaissement${p.client ? ` · ${p.client}` : ''}`, sub: p.order_id ? ref(p.order_id) : null, amount: p.amount, link: p.order_id ? `/patron/livraison/${p.order_id}` : null })),
    ...outs.filter(recent).map((d) => ({ id: d.id, at: d.at, kind: 'out', title: d.description || catLabel(d.categorie), sub: d.receipt_url ? 'reçu joint' : 'sans reçu', amount: -d.amount, link: `/patron/depenses/${d.id}` })),
    ...given.map((h) => ({ id: h.id, at: h.at, kind: 'handover', title: 'Remise au patron', sub: h.by_name ? `comptée par ${h.by_name}` : null, amount: -h.amount, link: null })),
  ].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 40);
  return res;
}

// ─── Fil d'activité (S2, S3) ────────────────────────────────────────────────
// Chaque source est lue à part puis fusionnée par date. `group` sert aux filtres.
async function feed({ userIds, since = null, before = null, limit = 60 }) {
  // Fenêtre de temps : $2 = depuis, $3 = avant (NULL = sans borne)
  const time = (col) => ` AND ($2::timestamptz IS NULL OR ${col} >= $2) AND ($3::timestamptz IS NULL OR ${col} < $3)`;
  const L = Math.min(Math.max(limit, 10), 200);
  const run = async (fn) => (await q(fn(), [userIds, since, before])).rows;
  const [orders, pays, deliveries, deps, att, prods, invs, reqs, hands] = await Promise.all([
    run(() => `SELECT o.id, o.placed_at AS at, o.created_by AS u, o.total_amount::float AS total, o.status,
                      COALESCE(c.full_name, NULLIF(o.metadata->'customer'->>'name', '')) AS client,
                      (SELECT json_agg(json_build_object('amount', p.amount::float, 'provider', p.provider)) FROM app.payments p
                        WHERE p.order_id = o.id AND p.status = 'paid' AND p.created_by IS NOT DISTINCT FROM o.created_by
                          AND abs(extract(epoch FROM (COALESCE(p.created_at, p.paid_at) - o.placed_at))) < 120) AS first_pay,
                      EXISTS (SELECT 1 FROM app.invoices i WHERE i.order_id = o.id) AS invoiced
                 FROM app.orders o LEFT JOIN app.clients c ON c.id = o.client_id
                WHERE o.created_by = ANY($1::uuid[]) ${time('o.placed_at')} ORDER BY o.placed_at DESC LIMIT ${L}`),
    run(() => `SELECT p.id, COALESCE(p.created_at, p.paid_at) AS at, p.created_by AS u, p.amount::float AS amount, p.provider, p.order_id,
                      COALESCE(c.full_name, NULLIF(o.metadata->'customer'->>'name', '')) AS client
                 FROM app.payments p JOIN app.orders o ON o.id = p.order_id LEFT JOIN app.clients c ON c.id = o.client_id
                WHERE p.created_by = ANY($1::uuid[]) AND p.status = 'paid'
                  AND (p.created_by IS DISTINCT FROM o.created_by OR abs(extract(epoch FROM (COALESCE(p.created_at, p.paid_at) - o.placed_at))) >= 120) ${time('COALESCE(p.created_at, p.paid_at)')}
                ORDER BY at DESC LIMIT ${L}`),
    run(() => `SELECT o.id, (l.v->>'at')::timestamptz AS at, (l.v->>'user_id')::uuid AS u, l.i - 1 AS idx, l.v->>'proof_url' AS proof, l.v->>'handed_to' AS handed_to,
                      COALESCE(c.full_name, NULLIF(o.metadata->'customer'->>'name', '')) AS client
                 FROM app.orders o
                 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(o.metadata->'delivery'->'log') = 'array' THEN o.metadata->'delivery'->'log' ELSE '[]'::jsonb END) WITH ORDINALITY AS l(v, i)
                 LEFT JOIN app.clients c ON c.id = o.client_id
                WHERE (l.v->>'user_id') = ANY($1::text[]) ${time("(l.v->>'at')::timestamptz")} ORDER BY at DESC LIMIT ${L}`),
    run(() => `SELECT d.id, d.created_at AS at, d.created_by AS u, d.montant::float AS amount, d.categorie, d.description, d.receipt_url, d.statut, d.no_receipt_reason
                 FROM app.depenses d WHERE d.created_by = ANY($1::uuid[]) AND d.statut <> 'annule' ${time('d.created_at')} ORDER BY d.created_at DESC LIMIT ${L}`),
    run(() => `SELECT a.id, a.clock_in, a.clock_out, a.late_minutes, e.user_id AS u FROM app.hr_attendance a JOIN app.hr_employees e ON e.id = a.employee_id
                WHERE e.user_id = ANY($1::uuid[]) AND a.clock_in IS NOT NULL ${time('a.clock_in')} ORDER BY a.clock_in DESC LIMIT ${L}`),
    run(() => `SELECT a.id, a.created_at AS at, (a.metadata->>'user_id')::uuid AS u, a.title, a.body, a.entity_id, (a.metadata->>'photos')::int AS photos
                 FROM app.activity_events a WHERE a.type = 'product.created' AND (a.metadata->>'user_id') = ANY($1::text[]) ${time('a.created_at')}
                ORDER BY a.created_at DESC LIMIT ${L}`).catch(() => []),
    run(() => `SELECT i.id, i.finished_at AS at, i.started_by AS u, i.label,
                      count(*) FILTER (WHERE l.counted IS NOT NULL AND l.counted <> l.expected)::int AS gaps,
                      count(*) FILTER (WHERE l.status IN ('EN_ATTENTE') OR (l.status = 'REFUSE') OR (l.status = 'APPLIQUE' AND l.counted <> l.expected AND EXISTS (
                        SELECT 1 FROM app.staff_requests r WHERE r.kind = 'inventory' AND r.entity_id = i.id)))::int AS sent
                 FROM app.inventories i LEFT JOIN app.inventory_lines l ON l.inventory_id = i.id
                WHERE i.started_by = ANY($1::uuid[]) AND i.status = 'TERMINE' ${time('i.finished_at')}
                GROUP BY i.id ORDER BY i.finished_at DESC LIMIT ${L}`).catch(() => []),
    run(() => `SELECT r.id, r.created_at AS at, r.requested_by AS u, r.kind, r.entity_id, r.payload, r.status,
                      COALESCE(c.full_name, NULLIF(o.metadata->'customer'->>'name', '')) AS client
                 FROM app.staff_requests r LEFT JOIN app.orders o ON r.kind = 'order_cancel' AND o.id = r.entity_id LEFT JOIN app.clients c ON c.id = o.client_id
                WHERE r.requested_by = ANY($1::uuid[]) AND r.kind <> 'inventory' ${time('r.created_at')} ORDER BY r.created_at DESC LIMIT ${L}`).catch(() => []),
    run(() => `SELECT h.id, h.created_at AS at, h.user_id AS u, h.amount::float AS amount FROM app.cash_handovers h
                WHERE h.user_id = ANY($1::uuid[]) ${time('h.created_at')} ORDER BY h.created_at DESC LIMIT ${L}`).catch(() => []),
  ]);
  const items = [];
  for (const o of orders) {
    const fp = o.first_pay || [];
    const paid = fp.reduce((t, p) => t + p.amount, 0);
    const payTxt = !fp.length ? 'rien payé' : paid >= o.total - 0.5 ? `payé ${fp.map((p) => payName(p.provider)).join(' + ')}` : `acompte ${fp.map((p) => payName(p.provider)).join(' + ')} ${F(paid)}`;
    items.push({
      id: `o:${o.id}`, at: o.at, u: o.u, group: 'ventes', icon: 'sale', title: `vente · ${o.client || 'client comptoir'}`,
      body: `${F(o.total)} · ${payTxt}${o.status === 'cancelled' ? ' · annulée' : ''}`, link: `/patron/livraison/${o.id}`,
      attachment: o.invoiced ? { label: 'Facture faite', url: null } : null,
    });
  }
  for (const p of pays) {
    items.push({ id: `p:${p.id}`, at: p.at, u: p.u, group: 'ventes', icon: 'cash', title: 'encaissement', body: `${F(p.amount)} ${payName(p.provider)}${p.client ? ` · ${p.client}` : ''}`, link: `/patron/livraison/${p.order_id}` });
  }
  for (const d of deliveries) {
    items.push({
      id: `l:${d.id}:${d.idx}`, at: d.at, u: d.u, group: 'ventes', icon: 'delivery', title: 'livraison faite', body: `${ref(d.id)}${d.client ? ` · ${d.client}` : ''}${d.handed_to ? ` · remise à ${d.handed_to}` : ''}`,
      link: `/patron/livraison/${d.id}?i=${d.idx}`, attachment: d.proof ? { label: 'Bon signé', url: `/patron/livraison/${d.id}?i=${d.idx}` } : null,
    });
  }
  for (const d of deps) {
    items.push({
      id: `d:${d.id}`, at: d.at, u: d.u, group: 'depenses', icon: 'expense', title: `dépense ${catLabel(d.categorie).toLowerCase()}`,
      body: `${F(d.amount)} · ${d.description}${d.statut === 'rejete' ? ' · refusée' : ''}`, link: `/patron/depenses/${d.id}`,
      attachment: d.receipt_url ? { label: 'Reçu joint', url: `/patron/depenses/${d.id}` } : { label: 'Sans reçu', url: `/patron/depenses/${d.id}`, warn: true },
    });
  }
  for (const a of att) {
    items.push({ id: `a:${a.id}`, at: a.clock_in, u: a.u, group: 'presence', icon: a.late_minutes > 0 ? 'late' : 'clock', title: a.late_minutes > 0 ? 'arrivée en retard' : 'pointage arrivée', body: a.late_minutes > 0 ? `${a.late_minutes} min` : "À l'heure" });
    if (a.clock_out && (!since || new Date(a.clock_out) >= new Date(since)) && (!before || new Date(a.clock_out) < new Date(before))) {
      items.push({ id: `a2:${a.id}`, at: a.clock_out, u: a.u, group: 'presence', icon: 'clock', title: 'pointage départ', body: null });
    }
  }
  for (const p of prods) {
    items.push({
      id: `pr:${p.id}`, at: p.at, u: p.u, group: 'stock', icon: 'product', title: 'produit créé', body: `${String(p.title).replace(/^Nouveau produit : /, '')} · ${p.body || ''}`.replace(/ · $/, ''),
      link: null, attachment: p.photos ? { label: `${p.photos} photo${p.photos > 1 ? 's' : ''}`, url: null } : null,
    });
  }
  for (const i of invs) {
    items.push({ id: `i:${i.id}`, at: i.at, u: i.u, group: 'stock', icon: 'inventory', title: 'inventaire', body: `${i.label.replace(/^Catégorie /, '')} · ${i.gaps} écart${i.gaps > 1 ? 's' : ''}${i.sent ? ` · ${i.sent} envoyé${i.sent > 1 ? 's' : ''} pour validation` : ''}`, link: null });
  }
  for (const r of reqs) {
    const sale = r.kind === 'order_cancel';
    items.push({
      id: `r:${r.id}`, at: r.at, u: r.u, group: sale ? 'ventes' : 'stock', icon: 'cancel', title: sale ? 'annulation demandée' : 'suppression demandée',
      body: sale ? `${ref(r.entity_id)}${r.client ? ` · ${r.client}` : ''}` : r.payload?.name || 'Produit', link: '/patron/valider',
    });
  }
  for (const h of hands) {
    items.push({ id: `h:${h.id}`, at: h.at, u: h.u, group: 'depenses', icon: 'cash', title: "remise d'espèces", body: `${F(h.amount)} comptés par le patron`, link: `/patron/equipe/${h.u}/caisse` });
  }
  return items.sort((a, b) => new Date(b.at) - new Date(a.at));
}

// ─── Points à surveiller (S4) ───────────────────────────────────────────────
async function watchList(members, pres) {
  const ids = members.map((m) => m.user_id);
  const who = Object.fromEntries(members.map((m) => [m.user_id, m]));
  const out = [];
  const [{ rows: noReceipt }, { rows: gaps }] = await Promise.all([
    q(`SELECT id, created_by AS u, montant::float AS amount, categorie, no_receipt_reason, created_at FROM app.depenses
        WHERE created_by = ANY($1::uuid[]) AND receipt_url IS NULL AND statut IN ('en_attente', 'valide') AND created_at > now() - interval '7 days'
        ORDER BY created_at DESC`, [ids]),
    q(`SELECT l.product_id, p.name, count(*)::int AS n, max(l.counted_at) AS at
         FROM app.inventory_lines l JOIN app.products p ON p.id = l.product_id
        WHERE l.counted < l.expected AND l.counted_at > now() - interval '30 days' AND l.status IN ('APPLIQUE', 'EN_ATTENTE')
        GROUP BY l.product_id, p.name HAVING count(*) >= 2 ORDER BY max(l.counted_at) DESC LIMIT 10`).catch(() => ({ rows: [] })),
  ]);
  for (const d of noReceipt) {
    out.push({
      id: `nr:${d.id}`, kind: 'no_receipt', at: d.created_at, title: 'Dépense sans reçu',
      body: `${who[d.u]?.name || 'Employé'} · ${catLabel(d.categorie).toLowerCase()} ${F(d.amount)}${d.no_receipt_reason ? ` · « ${d.no_receipt_reason} »` : ''}`,
      action: { label: 'Voir la dépense', to: `/patron/depenses/${d.id}` },
    });
  }
  for (const m of members) {
    const c = await cashOf(m.user_id);
    if (c.owed >= 1000) {
      out.push({
        id: `cash:${m.user_id}`, kind: 'cash', at: c.last_cash_at || new Date().toISOString(), title: 'Espèces pas encore remises',
        body: `${m.name} garde ${F(c.owed)}${c.last_cash_at ? ` · dernier encaissement le ${new Date(c.last_cash_at).toLocaleString('fr-FR', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}`,
        action: { label: 'Voir sa caisse', to: `/patron/equipe/${m.user_id}/caisse` },
      });
    }
    if (pres[m.user_id]?.state === 'absent') {
      out.push({
        id: `abs:${m.user_id}`, kind: 'absence', at: new Date().toISOString(), title: 'Absence non justifiée', body: `${m.name} · pas de pointage ni de message`,
        action: m.phone ? { label: 'Appeler', tel: m.phone } : { label: 'Voir son activité', to: `/patron/equipe/${m.user_id}` },
      });
    }
  }
  for (const g of gaps) {
    out.push({
      id: `gap:${g.product_id}`, kind: 'inventory', at: g.at, title: "Écart d'inventaire répété", body: `${g.name} : ${g.n}e écart négatif en un mois`,
      action: { label: 'Voir le journal', to: `/patron/equipe/journal?q=${encodeURIComponent(g.name)}` },
    });
  }
  return out.sort((a, b) => new Date(b.at) - new Date(a.at));
}

// GET /team?range=day|week|month (S1)
router.get('/team', wrap(async (req, res) => {
  const unit = ['day', 'week', 'month'].includes(req.query.range) ? req.query.range : 'day';
  const members = await team();
  const ids = members.map((m) => m.user_id);
  const [pres, fig] = await Promise.all([presence(members), figures(ids, unit)]);
  const watch = await watchList(members, pres);
  const today = new Date().toISOString().slice(0, 10);
  const rows = members.map((m) => ({ ...m, presence: pres[m.user_id], ...fig[m.user_id] }));
  const present = rows.filter((r) => ['present', 'late'].includes(r.presence.state)).length;
  const expected = rows.filter((r) => !['leave', 'off'].includes(r.presence.state)).length;
  res.json({
    data: {
      range: unit, updated_at: new Date().toISOString(), present, expected,
      collected: rows.reduce((t, r) => t + r.collected, 0), spent: rows.reduce((t, r) => t + r.spent, 0),
      watch_today: watch.filter((w) => String(w.at).slice(0, 10) === today || w.kind === 'absence' || w.kind === 'cash').length,
      rows,
    },
  });
}));

// GET /employee/:uid?range=day|week|month (S2)
router.get('/employee/:uid', wrap(async (req, res) => {
  const uid = req.params.uid;
  if (!UUID_RE.test(uid)) return bad(res, 404, 'Employé introuvable');
  const unit = ['day', 'week', 'month'].includes(req.query.range) ? req.query.range : 'day';
  const members = await team();
  const m = members.find((x) => x.user_id === uid);
  if (!m) return bad(res, 404, 'Employé introuvable');
  const [pres, fig, since] = await Promise.all([presence([m]), figures([uid], unit), q(`SELECT ${startOf(unit)} AS s`).then((r) => r.rows[0].s)]);
  const [items, { rows: counts }] = await Promise.all([
    feed({ userIds: [uid], since, limit: 80 }),
    q(`SELECT
         (SELECT count(*) FROM app.activity_events WHERE type = 'product.created' AND metadata->>'user_id' = $1::text AND created_at >= $2)::int AS products,
         (SELECT count(*) FROM app.inventories WHERE started_by = $1 AND status = 'TERMINE' AND finished_at >= $2)::int AS inventories,
         (SELECT count(*) FROM app.staff_requests WHERE requested_by = $1 AND created_at >= $2)::int
           + (SELECT count(*) FROM app.depenses WHERE created_by = $1 AND source = 'app' AND created_at >= $2)::int AS requests`, [uid, since])
      .catch(() => ({ rows: [{ products: 0, inventories: 0, requests: 0 }] })),
  ]);
  res.json({ data: { ...m, presence: pres[uid], range: unit, ...fig[uid], ...counts[0], items } });
}));

// GET /journal?group=ventes|depenses|stock|presence&q=&before= (S3)
router.get('/journal', wrap(async (req, res) => {
  const members = await team();
  const who = Object.fromEntries(members.map((m) => [m.user_id, m]));
  const before = req.query.before && !Number.isNaN(Date.parse(req.query.before)) ? req.query.before : null;
  let items = await feed({ userIds: members.map((m) => m.user_id), before, limit: 80 });
  if (['ventes', 'depenses', 'stock', 'presence'].includes(req.query.group)) items = items.filter((i) => i.group === req.query.group);
  const needle = String(req.query.q || '').trim().toLowerCase();
  items = items.map((i) => ({ ...i, who: who[i.u]?.first_name || '', who_name: who[i.u]?.name || '' }));
  if (needle) items = items.filter((i) => `${i.who_name} ${i.title} ${i.body || ''}`.toLowerCase().includes(needle));
  const page = items.slice(0, 60);
  res.json({ data: { items: page, next: items.length > 60 || page.length === 60 ? page[page.length - 1]?.at : null } });
}));

// GET /watch (S4)
router.get('/watch', wrap(async (req, res) => {
  const members = await team();
  const pres = await presence(members);
  res.json({ data: await watchList(members, pres) });
}));

// ─── Dépenses des employés (S5 à S9) ────────────────────────────────────────
const EXP_SELECT = `SELECT d.id, d.description, d.montant::float AS amount, d.categorie, d.statut, d.created_at, d.validated_at, d.commentaire_admin,
       d.reject_code, d.receipt_url, d.receipt_source, d.no_receipt_reason, d.paid_with, d.order_id, d.reimbursed_at, d.retenue_id, d.source,
       d.created_by, u.full_name AS employee, v.full_name AS decided_by_name
  FROM app.depenses d
  LEFT JOIN app.users u ON u.id = d.created_by
  LEFT JOIN app.users v ON v.id = d.validated_by`;

// GET /expenses?status=pending|valid|rejected&user= (S5)
router.get('/expenses', wrap(async (req, res) => {
  const members = await team();
  const ids = members.map((m) => m.user_id);
  const st = { pending: 'en_attente', valid: 'valide', rejected: 'rejete' }[req.query.status] || 'en_attente';
  const params = [ids, st];
  let where = `d.created_by = ANY($1::uuid[]) AND d.statut = $2`;
  if (UUID_RE.test(String(req.query.user || ''))) { params.push(req.query.user); where += ` AND d.created_by = $${params.length}`; }
  const [{ rows }, { rows: tot }] = await Promise.all([
    q(`${EXP_SELECT} WHERE ${where} ORDER BY d.created_at DESC LIMIT 200`, params),
    q(`SELECT COALESCE(sum(montant) FILTER (WHERE statut = 'en_attente'), 0)::float AS pending_total,
              count(*) FILTER (WHERE statut = 'en_attente')::int AS pending,
              COALESCE(sum(montant) FILTER (WHERE statut IN ('en_attente', 'valide') AND created_at >= ${startOf('month')}), 0)::float AS month_total
         FROM app.depenses WHERE created_by = ANY($1::uuid[])`, [ids]),
  ]);
  const people = members.filter((m) => rows.some((r) => r.created_by === m.user_id) || m.user_id === req.query.user)
    .map((m) => ({ user_id: m.user_id, first_name: m.first_name }));
  res.json({ data: { rows: rows.map((r) => ({ ...r, category: catLabel(r.categorie), tile: tileOf(r.categorie)?.id || 'autre' })), ...tot[0], people } });
}));

// GET /expenses/summary?period=month|prev|year (S9)
router.get('/expenses/summary', wrap(async (req, res) => {
  const period = ['month', 'prev', 'year'].includes(req.query.period) ? req.query.period : 'month';
  const members = await team();
  const ids = members.map((m) => m.user_id);
  const M = `date_trunc('month', now() AT TIME ZONE '${TZ}')`;
  const [from, to, pFrom, pTo] = period === 'year'
    ? [`date_trunc('year', now() AT TIME ZONE '${TZ}')`, `${M} + interval '1 month'`, `date_trunc('year', now() AT TIME ZONE '${TZ}') - interval '1 year'`, `date_trunc('year', now() AT TIME ZONE '${TZ}')`]
    : period === 'prev'
      ? [`${M} - interval '1 month'`, M, `${M} - interval '2 months'`, `${M} - interval '1 month'`]
      : [M, `${M} + interval '1 month'`, `${M} - interval '1 month'`, M];
  const local = `(d.created_at AT TIME ZONE '${TZ}')`;
  const [{ rows: lines }, { rows: prev }, { rows: lbl }] = await Promise.all([
    q(`SELECT d.created_by AS u, d.categorie, d.statut, (d.receipt_url IS NULL) AS no_receipt, d.montant::float AS amount
         FROM app.depenses d WHERE d.created_by = ANY($1::uuid[]) AND d.statut IN ('en_attente', 'valide', 'rejete')
          AND ${local} >= ${from} AND ${local} < ${to}`, [ids]),
    q(`SELECT COALESCE(sum(d.montant), 0)::float AS total FROM app.depenses d WHERE d.created_by = ANY($1::uuid[]) AND d.statut IN ('en_attente', 'valide')
          AND ${local} >= ${pFrom} AND ${local} < ${pTo}`, [ids]),
    q(`SELECT to_char(${from}, 'YYYY-MM') AS from_month, to_char(${pFrom}, 'YYYY-MM') AS prev_month`),
  ]);
  const kept = lines.filter((l) => l.statut !== 'rejete');
  const total = kept.reduce((t, l) => t + l.amount, 0);
  const per = members.map((m) => {
    const mine = kept.filter((l) => l.u === m.user_id);
    const cats = {};
    for (const l of mine) cats[l.categorie] = (cats[l.categorie] || 0) + l.amount;
    return {
      user_id: m.user_id, name: m.name, total: mine.reduce((t, l) => t + l.amount, 0),
      no_receipt: mine.filter((l) => l.no_receipt).length,
      categories: Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([c, v]) => ({ category: catLabel(c), tile: tileOf(c)?.id || 'autre', total: v })),
    };
  }).filter((p) => p.total > 0).sort((a, b) => b.total - a.total);
  res.json({
    data: {
      period, month: lbl[0].from_month, prev_month: lbl[0].prev_month, total, prev_total: prev[0].total,
      count: kept.length, no_receipt: kept.filter((l) => l.no_receipt).length, rejected: lines.filter((l) => l.statut === 'rejete').length, per,
    },
  });
}));

// GET /expenses/:id (S6) : détail, vérifications, chiffres du mois de l'employé
router.get('/expenses/:id', wrap(async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return bad(res, 404, 'Dépense introuvable');
  const { rows } = await q(`${EXP_SELECT} WHERE d.id = $1`, [req.params.id]);
  const d = rows[0];
  if (!d) return bad(res, 404, 'Dépense introuvable');
  const [{ rows: order }, { rows: usual }, { rows: month }, { rows: emp }] = await Promise.all([
    d.order_id ? q(`SELECT o.id, o.placed_at, COALESCE(c.full_name, NULLIF(o.metadata->'customer'->>'name', '')) AS client,
                           (SELECT (l->>'at') FROM jsonb_array_elements(CASE WHEN jsonb_typeof(o.metadata->'delivery'->'log') = 'array' THEN o.metadata->'delivery'->'log' ELSE '[]'::jsonb END) l
                             WHERE l->>'user_id' = $2::text ORDER BY l->>'at' DESC LIMIT 1) AS delivered_by_him_at
                      FROM app.orders o LEFT JOIN app.clients c ON c.id = o.client_id WHERE o.id = $1`, [d.order_id, d.created_by]) : { rows: [] },
    q(`SELECT count(*)::int AS n, COALESCE(avg(montant), 0)::float AS avg FROM app.depenses
        WHERE created_by = $1 AND categorie = $2 AND statut = 'valide' AND id <> $3 AND created_at > now() - interval '90 days'`, [d.created_by, d.categorie, d.id]),
    q(`SELECT count(*)::int AS n, COALESCE(sum(montant), 0)::float AS total FROM app.depenses
        WHERE created_by = $1 AND statut IN ('en_attente', 'valide') AND created_at >= ${startOf('month')}`, [d.created_by]),
    q(`SELECT first_name, phone FROM app.hr_employees WHERE user_id = $1 AND deleted_at IS NULL LIMIT 1`, [d.created_by]),
  ]);
  const checks = [];
  if (!d.receipt_url) checks.push({ ok: false, text: `Pas de reçu${d.no_receipt_reason ? ` : « ${d.no_receipt_reason} »` : ''}` });
  else if (d.receipt_source === 'camera') checks.push({ ok: true, text: "Photo prise avec l'appareil photo, au moment de la saisie" });
  else if (d.receipt_source === 'galerie') checks.push({ ok: null, text: 'Photo choisie dans la galerie du téléphone' });
  else checks.push({ ok: null, text: d.source === 'app' ? "Reçu ajouté par un lien" : 'Saisie depuis l\'administration web' });
  const o = order[0];
  if (o) {
    checks.push({ ok: true, text: `Liée à ${ref(o.id)}${o.client ? ` · ${o.client}` : ''}` });
    if (o.delivered_by_him_at) {
      const same = new Date(o.delivered_by_him_at).toLocaleDateString('fr-FR', { timeZone: TZ }) === new Date(d.created_at).toLocaleDateString('fr-FR', { timeZone: TZ });
      checks.push({ ok: same ? true : null, text: same ? 'Livraison faite par lui le même jour' : 'Livraison faite par lui un autre jour' });
    }
  }
  const u = usual[0];
  if (u.n >= 3) {
    const high = d.amount > u.avg * 1.5;
    checks.push({ ok: high ? null : true, text: high ? `Plus élevé que d'habitude (moyenne ${F(u.avg)} sur ${u.n} dépenses)` : `Dans ses montants habituels (moyenne ${F(u.avg)})` });
  }
  res.json({
    data: {
      ...d, category: catLabel(d.categorie), tile: tileOf(d.categorie)?.id || 'autre', first_name: emp[0]?.first_name || (d.employee || '').split(' ')[0],
      order: o ? { id: o.id, ref: ref(o.id), client: o.client } : null, checks, month: month[0],
    },
  });
}));

const decided = async (d, statut, userId) => {
  emitActivity({
    type: statut === 'valide' ? 'expense.validated' : 'expense.rejected',
    title: `Dépense ${statut === 'valide' ? 'validée' : 'refusée'} : ${d.description}`, body: `${d.employe_name || ''} · ${F(d.montant)}`,
    amount: Number(d.montant), entityType: 'depense', entityId: d.id, metadata: { user_id: d.created_by, by: userId },
  });
};

// POST /expenses/:id/approve
router.post('/expenses/:id/approve', wrap(async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return bad(res, 404, 'Dépense introuvable');
  const { rows } = await q(
    `UPDATE app.depenses d SET statut = 'valide', validated_by = $2, validated_at = now(), commentaire_admin = NULL
      WHERE id = $1 AND statut = 'en_attente'
      RETURNING d.*, (SELECT full_name FROM app.users WHERE id = d.created_by) AS employe_name`, [req.params.id, req.user.id]);
  if (!rows[0]) return bad(res, 409, 'Dépense déjà traitée');
  decided(rows[0], 'valide', req.user.id);
  setImmediate(() => n8n.notifyDepenseValidated(rows[0], req.user?.full_name || req.user?.email).catch(() => {}));
  res.json({ data: { id: rows[0].id, statut: 'valide' } });
}));

// POST /expenses/:id/reject { code, message, retenue }
const REJECT = { illisible: 'Reçu illisible ou absent', non_prevue: 'Dépense non prévue', trop_eleve: 'Montant trop élevé', autre: 'Autre' };
router.post('/expenses/:id/reject', wrap(async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return bad(res, 404, 'Dépense introuvable');
  const code = REJECT[req.body?.code] ? req.body.code : null;
  const message = String(req.body?.message || '').trim().slice(0, 500);
  if (!code) return bad(res, 400, 'Choisissez un motif');
  if (code === 'autre' && message.length < 3) return bad(res, 400, "Écrivez un message à l'employé");
  const note = message ? `${REJECT[code]} : ${message}` : REJECT[code];
  const tx = await pool.connect();
  try {
    await tx.query('BEGIN');
    const { rows } = await tx.query(
      `SELECT d.*, u.full_name AS employe_name FROM app.depenses d LEFT JOIN app.users u ON u.id = d.created_by WHERE d.id = $1 FOR UPDATE OF d`, [req.params.id]);
    const d = rows[0];
    if (!d) { await tx.query('ROLLBACK'); return bad(res, 404, 'Dépense introuvable'); }
    if (d.statut !== 'en_attente') { await tx.query('ROLLBACK'); return bad(res, 409, 'Dépense déjà traitée'); }
    let retenueId = null;
    if (req.body?.retenue === true) {
      if (d.paid_with !== 'caisse') { await tx.query('ROLLBACK'); return bad(res, 400, "Retenue possible seulement si la dépense a été payée avec la caisse"); }
      const { rows: e } = await tx.query(`SELECT id FROM app.hr_employees WHERE user_id = $1 AND deleted_at IS NULL LIMIT 1`, [d.created_by]);
      if (!e[0]) { await tx.query('ROLLBACK'); return bad(res, 400, "Cet utilisateur n'a pas de fiche employé"); }
      const amount = Math.round(Number(d.montant));
      const { rows: a } = await tx.query(
        `INSERT INTO app.hr_advances (employee_id, kind, amount, months, monthly, first_period, reason, status, paid_out_at, decided_by, decided_at, decision_note, created_by)
         VALUES ($1, 'RETENUE', $2, 1, $2, $3, $4, 'EN_COURS', now(), $5, now(), $6, $5) RETURNING id`,
        [e[0].id, amount, todayDakar().slice(0, 7), `dépense refusée « ${String(d.description).slice(0, 60)} »`, req.user.id, note]);
      retenueId = a[0].id;
    }
    await tx.query(
      `UPDATE app.depenses SET statut = 'rejete', validated_by = $2, validated_at = now(), commentaire_admin = $3, reject_code = $4, retenue_id = $5 WHERE id = $1`,
      [d.id, req.user.id, note, code, retenueId]);
    await tx.query('COMMIT');
    decided(d, 'rejete', req.user.id);
    setImmediate(() => n8n.notifyDepenseRejected({ ...d, statut: 'rejete', commentaire_admin: note }, req.user?.full_name || req.user?.email).catch(() => {}));
    res.json({ data: { id: d.id, statut: 'rejete', retenue: !!retenueId } });
  } catch (e) {
    await tx.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    tx.release();
  }
}));

// POST /expenses/:id/reimburse : dépense validée payée avec son argent, remboursée par le patron
router.post('/expenses/:id/reimburse', wrap(async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return bad(res, 404, 'Dépense introuvable');
  const { rows } = await q(
    `UPDATE app.depenses SET reimbursed_at = now(), reimbursed_by = $2
      WHERE id = $1 AND statut = 'valide' AND paid_with = 'perso' AND reimbursed_at IS NULL RETURNING id`, [req.params.id, req.user.id]);
  if (!rows[0]) return bad(res, 409, 'Rien à rembourser pour cette dépense');
  res.json({ data: { id: rows[0].id } });
}));

// ─── Preuve de livraison (S10) ──────────────────────────────────────────────
router.get('/delivery/:orderId', wrap(async (req, res) => {
  const id = req.params.orderId;
  if (!UUID_RE.test(id)) return bad(res, 404, 'Commande introuvable');
  const { rows } = await q(
    `SELECT o.id, o.status, o.placed_at, o.total_amount::float AS total, o.metadata, o.created_by, u.full_name AS created_by_name,
            COALESCE(c.full_name, NULLIF(o.metadata->'customer'->>'name', '')) AS client, ${paidSql('o')}::float AS paid
       FROM app.orders o LEFT JOIN app.clients c ON c.id = o.client_id LEFT JOIN app.users u ON u.id = o.created_by WHERE o.id = $1`, [id]);
  const o = rows[0];
  if (!o) return bad(res, 404, 'Commande introuvable');
  const log = Array.isArray(o.metadata?.delivery?.log) ? o.metadata.delivery.log : [];
  const [{ rows: pays }, { rows: names }, { rows: items }] = await Promise.all([
    q(`SELECT p.amount::float AS amount, p.provider, COALESCE(p.created_at, p.paid_at) AS at, p.created_by, u.full_name AS by_name
         FROM app.payments p LEFT JOIN app.users u ON u.id = p.created_by WHERE p.order_id = $1 AND p.status = 'paid' ORDER BY at`, [id]),
    q(`SELECT id, full_name FROM app.users WHERE id = ANY($1::uuid[])`, [log.map((l) => l.user_id).filter((x) => UUID_RE.test(String(x || '')))]),
    q(`SELECT product_id, COALESCE(product_name, service_name) AS name, quantity FROM app.order_items WHERE order_id = $1 ORDER BY id`, [id]),
  ]);
  const nameOf = (uid, fallback) => names.find((n) => n.id === uid)?.full_name || fallback || null;
  const idx = Math.min(Math.max(parseInt(req.query.i, 10), 0) || (log.length ? log.length - 1 : 0), Math.max(0, log.length - 1));
  const entry = log[idx] || null;
  const atDelivery = entry ? pays.filter((p) => Math.abs(new Date(p.at) - new Date(entry.at)) < 5 * 60000).reduce((t, p) => t + p.amount, 0) : 0;
  const itemName = (pid, n) => n || items.find((i) => i.product_id === pid)?.name || 'Article';
  const steps = [{ done: true, title: `Vente enregistrée${o.created_by_name ? ` par ${o.created_by_name.split(' ')[0]}` : ''}`, at: o.placed_at, sub: null }];
  log.forEach((l) => steps.push({ done: true, title: `Livrée${l.items?.length && o.metadata?.delivery?.delivery_status === 'partial' ? ' en partie' : ''} par ${(nameOf(l.user_id, l.by) || 'un employé').split(' ')[0]}`, at: l.at, sub: l.proof_url ? 'bon signé' : l.handed_to ? `remise à ${l.handed_to}` : null }));
  const due = Math.max(0, Math.round(o.total - o.paid));
  steps.push(due <= 0
    ? { done: true, title: 'Paiement complet', at: pays[pays.length - 1]?.at || null, sub: null }
    : { done: false, title: 'Paiement complet', at: null, sub: `Reste ${F(due)}` });
  res.json({
    data: {
      id: o.id, ref: ref(o.id), client: o.client, status: o.status, delivery_status: o.metadata?.delivery?.delivery_status || 'none',
      total: o.total, paid: o.paid, due, count: log.length, index: idx,
      entry: entry && {
        at: entry.at, by: nameOf(entry.user_id, entry.by), by_user_id: entry.user_id || null, handed_to: entry.handed_to, proof_url: entry.proof_url,
        items: (entry.items || []).map((it) => ({ name: itemName(it.product_id, it.name), qty: it.qty })), collected: atDelivery,
      },
      items: items.map((i) => ({ name: i.name, qty: i.quantity })),
      payments: pays.map((p) => ({ amount: p.amount, method: payName(p.provider), at: p.at, by: p.by_name })),
      steps,
    },
  });
}));

// ─── Caisse d'un employé (S11) et remise d'espèces (S12) ────────────────────
router.get('/cash/:uid', wrap(async (req, res) => {
  const uid = req.params.uid;
  const m = (await team()).find((x) => x.user_id === uid);
  if (!m) return bad(res, 404, 'Employé introuvable');
  res.json({ data: { ...m, ...(await cashOf(uid, true)) } });
}));

router.post('/cash/:uid/handover', wrap(async (req, res) => {
  const uid = req.params.uid;
  const m = (await team()).find((x) => x.user_id === uid);
  if (!m) return bad(res, 404, 'Employé introuvable');
  const amount = Math.round(Number(req.body?.amount));
  if (!Number.isFinite(amount) || amount <= 0) return bad(res, 400, 'Indiquez le montant reçu');
  if (req.body?.counted !== true) return bad(res, 400, 'Comptez les billets avant de confirmer');
  const c = await cashOf(uid);
  if (amount > Math.max(c.owed, 0) + 100) return bad(res, 400, `Montant supérieur au reste à remettre (${F(c.owed)})`);
  const { rows } = await q(
    `INSERT INTO app.cash_handovers (user_id, amount, expected, note, confirmed_by) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [uid, amount, c.owed, String(req.body?.note || '').trim().slice(0, 300) || null, req.user.id]);
  emitActivity({
    type: 'cash.handover', title: `Remise d'espèces : ${m.name}`, body: `${F(amount)} comptés${amount < c.owed ? ` · reste ${F(c.owed - amount)}` : ''}`,
    amount, entityType: 'cash_handover', entityId: rows[0].id, metadata: { user_id: uid },
  });
  res.status(201).json({ data: { id: rows[0].id, owed: c.owed - amount } });
}));

module.exports = router;
module.exports.REJECT = REJECT;
module.exports.NO_RECEIPT = NO_RECEIPT;
