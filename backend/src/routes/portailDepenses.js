// ─────────────────────────────────────────────────────────────────────────────
// Application des employés : dépenses (/api/portail/work, phase 4, E24 et E25)
// Monté derrière employeeAuth + accès travail, comme portailWork.
// Une dépense saisie dans l'application attend toujours la décision du patron
// (statut en_attente). L'employé ne peut ni la modifier ni la supprimer.
// ─────────────────────────────────────────────────────────────────────────────
const express = require('express');
const pool = require('../config/db');
const n8n = require('../services/n8nWebhookService');
const { emitActivity } = require('../services/activityService');

const router = express.Router();
const q = (text, values) => pool.query(text, values);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = (res, status, error) => res.status(status).json({ error });
const wrap = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (e.code === '42703' || e.code === '42P01') return bad(res, 503, 'Dépenses pas encore disponibles : exécutez backend/sql/20261213_depenses_caisse.sql');
    if (e.code === '22P02') return bad(res, 400, 'Valeur invalide');
    next(e);
  }
};

// Tuiles de l'application → catégories des dépenses (mêmes libellés que l'admin web)
const TILES = [
  { id: 'transport', label: 'Transport', categorie: 'Transport / Livraison' },
  { id: 'carburant', label: 'Carburant', categorie: 'Carburant' },
  { id: 'fournitures', label: 'Fournitures', categorie: 'Fournitures de bureau' },
  { id: 'repas', label: 'Repas', categorie: 'Alimentation / Repas' },
  { id: 'electricite', label: 'Électricité', categorie: 'Électricité' },
  { id: 'autre', label: 'Autre', categorie: 'Autre' },
];
const NO_RECEIPT = { perdu: 'Reçu perdu', pas_de_recu: 'Pas de reçu donné', autre: 'Autre raison' };

const SELECT = `SELECT d.id, d.description, d.montant::float AS amount, d.categorie, d.statut, d.commentaire_admin, d.reject_code,
       d.created_at, d.validated_at, d.receipt_url, d.no_receipt_reason, d.paid_with, d.reimbursed_at, d.order_id, d.retenue_id IS NOT NULL AS retenue
  FROM app.depenses d`;

// GET /work/expenses?status=all|pending|valid|rejected
router.get('/expenses', wrap(async (req, res) => {
  const st = { pending: 'en_attente', valid: 'valide', rejected: 'rejete' }[req.query.status];
  const params = [req.userId];
  let where = `d.created_by = $1 AND d.statut <> 'annule'`;
  if (st) { params.push(st); where += ` AND d.statut = $${params.length}`; }
  const [{ rows }, { rows: month }, { rows: counts }] = await Promise.all([
    q(`${SELECT} WHERE ${where} ORDER BY d.created_at DESC LIMIT 100`, params),
    q(`SELECT count(*)::int AS n, COALESCE(sum(montant), 0)::float AS total FROM app.depenses
        WHERE created_by = $1 AND statut IN ('en_attente', 'valide')
          AND date_trunc('month', created_at AT TIME ZONE 'Africa/Dakar') = date_trunc('month', now() AT TIME ZONE 'Africa/Dakar')`, [req.userId]),
    q(`SELECT count(*) FILTER (WHERE statut = 'en_attente')::int AS pending FROM app.depenses WHERE created_by = $1`, [req.userId]),
  ]);
  res.json({ data: { rows, month: month[0], pending: counts[0].pending } });
}));

router.get('/expense-categories', (req, res) => res.json({ data: { tiles: TILES, no_receipt: NO_RECEIPT } }));

// POST /work/expenses { tile, amount, description, paid_with, receipt_url, receipt_source, no_receipt_reason, order_id }
router.post('/expenses', wrap(async (req, res) => {
  const b = req.body || {};
  const tile = TILES.find((t) => t.id === b.tile);
  const amount = Math.round(Number(b.amount));
  const description = String(b.description || '').trim().slice(0, 300);
  const receipt = typeof b.receipt_url === 'string' && /^https?:\/\/\S+$/i.test(b.receipt_url) ? b.receipt_url.slice(0, 500) : null;
  const source = ['camera', 'galerie', 'lien'].includes(b.receipt_source) ? b.receipt_source : null;
  const noReceipt = receipt ? null : String(b.no_receipt_reason || '').trim().slice(0, 200);
  const paidWith = b.paid_with === 'perso' ? 'perso' : 'caisse';
  const orderId = UUID_RE.test(String(b.order_id || '')) ? b.order_id : null;
  if (!tile) return bad(res, 400, 'Choisissez une catégorie');
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000) return bad(res, 400, 'Indiquez le montant');
  if (description.length < 3) return bad(res, 400, 'Décrivez la dépense en quelques mots');
  if (!receipt && noReceipt.length < 3) return bad(res, 400, 'Ajoutez la photo du reçu ou dites pourquoi il manque');
  if (orderId && !(await q('SELECT 1 FROM app.orders WHERE id = $1', [orderId])).rows[0]) return bad(res, 400, 'Commande introuvable');

  const { rows } = await q(
    `INSERT INTO app.depenses (description, montant, categorie, created_by, statut, receipt_url, receipt_source, no_receipt_reason, paid_with, order_id, source)
     VALUES ($1, $2, $3, $4, 'en_attente', $5, $6, $7, $8, $9, 'app') RETURNING id`,
    [description, amount, tile.categorie, req.userId, receipt, receipt ? source : null, noReceipt || null, paidWith, orderId]);
  const { rows: full } = await q(
    `SELECT d.*, u.full_name AS employe_name FROM app.depenses d LEFT JOIN app.users u ON u.id = d.created_by WHERE d.id = $1`, [rows[0].id]);
  const d = full[0];
  emitActivity({
    type: 'expense.created', title: `Dépense à vérifier : ${tile.label.toLowerCase()} ${amount.toLocaleString('fr-FR')} F`,
    body: [d.employe_name, description, receipt ? null : 'sans reçu'].filter(Boolean).join(' · '),
    amount, entityType: 'depense', entityId: d.id, actor: d.employe_name, metadata: { user_id: req.userId },
  });
  setImmediate(() => n8n.notifyDepenseCreated(d, d.employe_name).catch(() => {}));
  res.status(201).json({ data: { id: d.id } });
}));

module.exports = router;
module.exports.TILES = TILES;
module.exports.NO_RECEIPT = NO_RECEIPT;
