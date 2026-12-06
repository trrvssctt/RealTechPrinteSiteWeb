// ─────────────────────────────────────────────────────────────────────────────
// Journal d'activité (app.activity_events) : tout ce qui se passe sur la
// plateforme (ventes, encaissements, factures, loyers…). C'est le fil que lit
// l'application mobile du patron. Jamais bloquant : une erreur est seulement loguée.
// ─────────────────────────────────────────────────────────────────────────────
const pool = require('../config/db');

/**
 * @param {object} e
 * @param {'realtech'|'albouraq'} [e.company]
 * @param {string} e.type      ex. 'immo.payment'
 * @param {string} e.title     ligne principale affichée
 * @param {string} [e.body]
 * @param {number} [e.amount]
 * @param {string} [e.entityType]
 * @param {string} [e.entityId]
 * @param {string} [e.actor]   nom ou email de l'auteur
 * @param {object} [e.metadata]
 * @param {object} [client]    client pg d'une transaction en cours (sinon le pool)
 */
async function logActivity(e, client = pool) {
  try {
    await client.query(
      `INSERT INTO app.activity_events (company, type, title, body, amount, entity_type, entity_id, actor, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        e.company || 'realtech',
        e.type,
        String(e.title).slice(0, 300),
        e.body || null,
        e.amount ?? null,
        e.entityType || null,
        e.entityId != null ? String(e.entityId) : null,
        e.actor || null,
        e.metadata ? JSON.stringify(e.metadata) : null,
      ]
    );
  } catch (err) {
    // Table absente tant que la migration n'est pas passée : on ne casse rien
    if (err.code !== '42P01') console.warn('[Activité] Journalisation impossible :', err.message);
  }
}

// Variante fire-and-forget pour les contrôleurs
function emitActivity(e) {
  setImmediate(() => logActivity(e));
}

module.exports = { logActivity, emitActivity };
