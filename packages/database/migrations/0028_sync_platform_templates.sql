-- =============================================================================
-- Migration 0028 : synchronisation des templates plateforme avec les seeds
-- (les opérateurs créés via /pf/operateurs clonent ces templates — si les
-- permissions manquent, l'admin opérateur n'a pas accès à tous les modules).
--
-- Modules ajoutés au template dg plateforme :
--   remboursements (lire, executer), caisse (creer), roles (lire, creer, modifier)
-- Modules ajoutés au super_admin plateforme : roles, remboursements
-- =============================================================================

-- 1. dg — ajout des permissions manquantes
INSERT INTO role_permissions (role_id, module, action)
SELECT t.id, p.module, p.action
FROM roles t
CROSS JOIN (VALUES
  ('remboursements', 'lire'),
  ('remboursements', 'executer'),
  ('caisse', 'creer'),
  ('roles', 'lire'),
  ('roles', 'creer'),
  ('roles', 'modifier')
) AS p(module, action)
WHERE t.tenant_id IS NULL AND t.code = 'dg'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- 2. super_admin — ajout modules manquants
INSERT INTO role_permissions (role_id, module, action)
SELECT t.id, m.module, a.action
FROM roles t
CROSS JOIN (VALUES
  ('roles'), ('remboursements')
) AS m(module)
CROSS JOIN (VALUES
  ('lire'), ('creer'), ('modifier'), ('supprimer'), ('approuver'),
  ('executer'), ('exporter'), ('configurer')
) AS a(action)
WHERE t.tenant_id IS NULL AND t.code = 'super_admin'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- 3. agent — ajout remboursements
INSERT INTO role_permissions (role_id, module, action)
SELECT t.id, p.module, p.action
FROM roles t
CROSS JOIN (VALUES
  ('remboursements', 'lire'),
  ('remboursements', 'executer')
) AS p(module, action)
WHERE t.tenant_id IS NULL AND t.code = 'agent'
ON CONFLICT (role_id, module, action) DO NOTHING;
