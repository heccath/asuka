-- =============================================================================
-- Migration 0025 : gestion des utilisateurs et des caisses par le DG
-- (point-systeme-complet.md — test direction)
--
-- Le DG (rôle template dg, tenant DEMO) reçoit :
--   1. utilisateurs.configurer : création d'utilisateurs du tenant avec rôles
--      + agence (POST /api/v1/portal/users), changement de rôles et statut ;
--   2. caisse.creer : création de caisses rattachées à une agence
--      (POST /api/v1/cash/registers).
-- Synchronise les bases existantes avec le seed 0003 mis à jour.
-- =============================================================================

INSERT INTO role_permissions (role_id, module, action)
SELECT r.id, p.module, p.action
FROM roles r
JOIN tenants t ON t.id = r.tenant_id
CROSS JOIN (VALUES
  ('utilisateurs','configurer'),
  ('caisse','creer')
) AS p(module, action)
WHERE t.code = 'DEMO' AND r.code = 'dg'
ON CONFLICT (role_id, module, action) DO NOTHING;
