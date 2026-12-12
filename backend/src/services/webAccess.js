const db = require('../config/db');

// Qui peut ouvrir l'administration web (/admin) ?
// - le super administrateur (app.users.is_super_admin), s'il est aussi admin ;
// - tant qu'aucun super administrateur n'est désigné, tous les admins (transition) ;
// - jamais un employé : il utilise l'application RealTech (/equipe).
// Sans la migration 20261214, on garde l'ancien comportement (admins).
async function webAccess(userId, roles = []) {
  const isAdmin = roles.map((r) => String(r || '').toLowerCase()).includes('admin');
  try {
    const { rows } = await db.query(
      `SELECT COALESCE((SELECT is_super_admin FROM app.users WHERE id = $1), false) AS me,
              EXISTS (SELECT 1 FROM app.users WHERE is_super_admin AND is_active
                        AND COALESCE(status, 'actif') <> 'supprimé') AS any`,
      [userId]
    );
    const me = !!rows[0]?.me;
    return { is_super_admin: me && isAdmin, web_admin: isAdmin && (me || !rows[0]?.any) };
  } catch (e) {
    if (e.code !== '42703') throw e; // colonne absente : migration pas encore passée
    return { is_super_admin: false, web_admin: isAdmin };
  }
}

module.exports = { webAccess };
