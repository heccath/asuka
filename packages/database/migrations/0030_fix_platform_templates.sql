-- =============================================================================
-- Migration 0030 : réparation des templates plateforme (matrice 0014 amendée)
--
-- La matrice 0014 a été complétée (utilisateurs.configurer/approuver pour le
-- dg, tableau_de_bord.exporter pour l'agent) APRÈS application sur certaines
-- bases locales : les templates plateforme étaient donc incomplets, et tout
-- opérateur créé via /pf/operateurs héritait de permissions manquantes.
-- Idempotent (ON CONFLICT DO NOTHING) : ne fait rien sur les bases à jour.
-- =============================================================================

-- dg : gestion des utilisateurs (création comptes opérateurs, rôles).
INSERT INTO role_permissions (role_id, module, action)
SELECT t.id, p.module, p.action
FROM roles t
CROSS JOIN (VALUES
  ('utilisateurs','configurer'),
  ('utilisateurs','approuver')
) AS p(module, action)
WHERE t.tenant_id IS NULL AND t.code = 'dg'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- agent : export tableau de bord (partage des indicateurs terrain).
INSERT INTO role_permissions (role_id, module, action)
SELECT t.id, p.module, p.action
FROM roles t
CROSS JOIN (VALUES
  ('tableau_de_bord','exporter')
) AS p(module, action)
WHERE t.tenant_id IS NULL AND t.code = 'agent'
ON CONFLICT (role_id, module, action) DO NOTHING;