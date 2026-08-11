-- =============================================================================
-- asuka — Migration 0002_rls : isolation multi-tenant par Row-Level Security
-- Décision : ADR-003 (base partagée + RLS) · Référence : database-schema.md §13.1
--
-- Principe :
--   1. Le middleware applicatif ouvre une transaction et appelle
--      app_set_current_tenant(<tenant_id>) — variable de session app.tenant_id ;
--   2. Toute requête passe par les politiques RLS : seules les lignes du tenant
--      courant sont visibles/modifiables ;
--   3. Rôle applicatif `asuka_app` : LOGIN, SANS BYPASSRLS — le RLS s'applique
--      toujours (même au propriétaire des tables grâce à FORCE ROW LEVEL SECURITY).
--
-- ⚠️ Dev : le rôle asuka_app est créé avec un mot de passe de bootstrap
--    (`asuka_dev_app`) — à changer en production (variable d'environnement).
-- ⚠️ Le superuser postgres contourne le RLS (comportement PostgreSQL) : les
--    migrations/recettes passent par lui, l'application se connecte en asuka_app.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Fonctions de tenant
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_set_current_tenant(p_tenant_id uuid)
RETURNS void
LANGUAGE sql
AS $$
  -- true = portée transaction : le tenant est oublié à la fin de la transaction
  SELECT set_config('app.tenant_id', p_tenant_id::text, true);
$$;

CREATE OR REPLACE FUNCTION app_current_tenant()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid;
$$;

-- Utilitaire de garde-fou : à appeler en tête de service si le tenant est requis
CREATE OR REPLACE FUNCTION app_require_tenant()
RETURNS uuid
LANGUAGE plpgsql
AS $$
DECLARE
  t uuid := app_current_tenant();
BEGIN
  IF t IS NULL THEN
    RAISE EXCEPTION 'tenant non défini (app.tenant_id absent)';
  END IF;
  RETURN t;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Rôle applicatif (non-superuser, RLS appliqué)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'asuka_app') THEN
    CREATE ROLE asuka_app LOGIN PASSWORD 'asuka_dev_app' NOSUPERUSER NOBYPASSRLS;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO asuka_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO asuka_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO asuka_app;
-- Les tables créées par les prochaines migrations héritent des mêmes droits
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO asuka_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO asuka_app;

-- audit_log reste en écriture seule (security.md §3)
REVOKE UPDATE, DELETE ON audit_log FROM asuka_app;

-- ---------------------------------------------------------------------------
-- 3. Activation RLS + politiques
-- ---------------------------------------------------------------------------
-- 3.1 Tables standard (tenant_id non nul) — politique commune
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT unnest(ARRAY[
    'tenant_feature_flags','billing_invoices','structures','clients','campaigns',
    'products','contracts','installments','solidary_groups','tontines',
    'savings_accounts','insurances','cash_registers','cash_operations',
    'transit_accounts','sync_queue','chart_accounts','journal_entries',
    'journal_lines','accounting_periods','fixed_assets','provisions','arrears',
    'report_definitions','notification_templates','notifications','aml_alerts',
    'aml_declarations'
  ])
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_current_tenant())
       WITH CHECK (tenant_id = app_current_tenant())', t);
  END LOOP;
END $$;

-- 3.2 tenants — le tenant courant ne voit que sa propre ligne
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tenants
  USING (id = app_current_tenant())
  WITH CHECK (id = app_current_tenant());

-- 3.3 users — les comptes plateforme (tenant_id NULL) sont invisibles aux opérateurs
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON users
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- 3.4 roles & permission_groups — les profils templates plateforme (tenant NULL)
--     restent lisibles (copiés par l'opérateur, US-P-05) mais non modifiables
ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON roles
  USING (tenant_id = app_current_tenant() OR tenant_id IS NULL)
  WITH CHECK (tenant_id = app_current_tenant());

ALTER TABLE permission_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE permission_groups FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON permission_groups
  USING (tenant_id = app_current_tenant() OR tenant_id IS NULL)
  WITH CHECK (tenant_id = app_current_tenant());

-- 3.5 audit_log — traçabilité scopée par tenant
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON audit_log
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- ---------------------------------------------------------------------------
-- NOTES
--  * Tables enfants sans colonne tenant_id (client_documents, repayments,
--    billing_line_items, …) : couvertes par le scopage applicatif — à poser au
--    sprint 2 (scopage par structure inclus, non encore implémenté).
--  * Un accès sans tenant défini renvoie 0 ligne (pas d'erreur) — les endpoints
--    sensibles appellent app_require_tenant().
--  * PROD : (a) le rôle asuka_app est provisionné par secrets/env, PAS par cette
--    migration (mot de passe bootstrap de dev committé ici) ; (b) le rôle qui
--    exécute les migrations/seeds doit être BYPASSRLS (ou superuser), sinon
--    FORCE ROW LEVEL SECURITY bloque les INSERT des seeds (WITH CHECK) —
--    en dev, postgres (superuser) contourne le RLS, ce qui masque le problème.
--  * La création de rôle est cluster-wide : si un autre tenant/base en a besoin,
--    le DO block IF NOT EXISTS protège la double création.
-- =============================================================================
