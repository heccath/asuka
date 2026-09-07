-- =============================================================================
-- Migration 0050 — BUG-3-001 : le rôle dg doit pouvoir DÉCIDER les crédits
-- (campagne de recette 3, cas DG-03)
--
-- Problème : le template du rôle dg (0014) accordait ('credits','approuver'),
-- mais cette action n'est exploitée par aucune route : la décision finale et
-- le vote en comité passent par le gate `credits.decider` (US-C-20/21).
-- Le DG se retrouvait donc en 403 sur la décision de crédit — le cœur de son
-- rôle (voir docs/tracking/campagne-2026-09-07, campagne 3, DG-03).
--
-- Correctif : ajout de ('credits','decider') au template global dg ET à tous
-- les rôles dg déjà copiés dans les tenants existants (idempotent).
-- =============================================================================

-- 1. Template global (futurs tenants).
INSERT INTO role_permissions (role_id, module, action)
SELECT t.id, 'credits', 'decider'
FROM roles t
WHERE t.tenant_id IS NULL AND t.code = 'dg'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- 2. Rôles dg déjà instanciés dans les tenants existants.
INSERT INTO role_permissions (role_id, module, action)
SELECT t.id, 'credits', 'decider'
FROM roles t
WHERE t.tenant_id IS NOT NULL AND t.code = 'dg'
ON CONFLICT (role_id, module, action) DO NOTHING;
