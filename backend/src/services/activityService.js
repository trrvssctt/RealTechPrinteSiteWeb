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
    const { rows } = await client.query(
      `INSERT INTO app.activity_events (company, type, title, body, amount, entity_type, entity_id, actor, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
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
    schedulePush(rows[0].id, client !== pool);
  } catch (err) {
    // Table absente tant que la migration n'est pas passée : on ne casse rien
    if (err.code !== '42P01') console.warn('[Activité] Journalisation impossible :', err.message);
  }
}

// Notification push : relit l'événement depuis le pool, donc un événement écrit
// dans une transaction annulée n'est jamais notifié (attente du COMMIT).
function schedulePush(id, inTransaction) {
  setTimeout(async () => {
    try {
      const { rows } = await pool.query('SELECT * FROM app.activity_events WHERE id = $1', [id]);
      if (rows[0]) await require('./pushService').notifyActivity(rows[0]);
    } catch (err) {
      if (err.code !== '42P01') console.warn('[Push]', err.message);
    }
  }, inTransaction ? 3000 : 0).unref?.();
}

// Variante fire-and-forget pour les contrôleurs
function emitActivity(e) {
  setImmediate(() => logActivity(e));
}

module.exports = { logActivity, emitActivity };
