-- Phase 5 : l'administration web est réservée au super administrateur
-- (le gestionnaire technique). Les employés passent par l'application RealTech,
-- le patron par son application (/patron).
--
-- Tant qu'aucun compte n'est super administrateur, les comptes admin gardent
-- l'accès au web (rien ne change le jour de la migration). Pour activer la règle,
-- désigner le ou les gestionnaires :
--   UPDATE app.users SET is_super_admin = true WHERE email = '<adresse du gestionnaire>';
-- Ce compte doit aussi avoir le rôle admin.

ALTER TABLE app.users ADD COLUMN IF NOT EXISTS is_super_admin boolean NOT NULL DEFAULT false;
