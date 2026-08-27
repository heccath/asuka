-- =============================================================================
-- Migration 0045 : DG — accès au menu Profils (rôles)
--
-- L'admin opérateur (DG, super_admin du tenant) doit pouvoir gérer les profils
-- de son opérateur (créer des rôles, définir leurs actions) sans toucher aux
-- templates globaux. Le template DG n'avait pas les droits roles.* → le menu
-- /bo/roles était filtré (MENU_DEFINITION can(roles)) et invisible.
-- On ajoute roles.lire/creer/modifier/supprimer au profil DG (template + clones).
-- =============================================================================

INSERT INTO role_permissions (role_id, module, action)
SELECT r.id, p.module, p.action
FROM roles r
CROSS JOIN (VALUES
  ('roles','lire'),
  ('roles','creer'),
  ('roles','modifier'),
  ('roles','supprimer')
) AS p(module, action)
WHERE r.code = 'dg'
ON CONFLICT (role_id, module, action) DO NOTHING;
