-- ============================================================================
-- 0052 — Opérateur unique (ADR-007)
--
-- Remplace le multi-tenant (ADR-003) : l'application ne sert qu'UN opérateur.
--   - la table `tenants` devient `operator` (ligne unique) ;
--   - les 38 tables portant `tenant_id` perdent la colonne et sa FK ;
--   - le RLS tenant (31 policies `tenant_isolation`) est supprimé ;
--   - les tables plateforme (support_sessions, tenant_wizard_steps,
--     tenant_feature_flags) disparaissent ; leur contenu est porté par
--     `operator`.
--
-- Le RLS STRUCTURE (périmètre agence) est CONSERVÉ : c'est un besoin métier
-- indépendant de l'opérateur (un directeur régional ne voit pas tout).
--
-- ⚠️ Migration destructive : elle suppose une base vide (les données
--    multi-opérateurs sont purgées). cf. ADR-007 §Contexte.
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 0. Nettoyage avant toute contrainte
--    On désactive les triggers le temps du purge : le RLS tenant bloquerait
--    sinon les DELETE.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT schemaname, tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE %I.%I DISABLE TRIGGER ALL', r.schemaname, r.tablename);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 1. Suppression du RLS tenant
--    On retire les policies `tenant_isolation` quelle que soit la table.
--    `structure_isolation` et `provider_read` sont conservées.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  p record;
BEGIN
  FOR p IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE policyname = 'tenant_isolation'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I',
                   p.policyname, p.schemaname, p.tablename);
  END LOOP;
END $$;

-- Une table avec RLS activé mais PLUS AUCUNE policy est inaccessible à tout
-- le monde (y compris l'app) : on retire donc le RLS quand il ne reste rien.
DO $$
DECLARE
  r record;
  n integer;
BEGIN
  FOR r IN
    SELECT c.relname AS tablename
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
  LOOP
    SELECT count(*) INTO n FROM pg_policies
    WHERE tablename = r.tablename AND schemaname = 'public';
    IF n = 0 THEN
      EXECUTE format('ALTER TABLE %I DISABLE ROW LEVEL SECURITY', r.tablename);
      EXECUTE format('ALTER TABLE %I NO FORCE ROW LEVEL SECURITY', r.tablename);
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Suppression des tables plateforme
--    (support_sessions / tenant_wizard_steps / tenant_feature_flags — voir 3b)
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 3. Suppression de la colonne tenant_id
--    Liste relevee sur la base (46 colonnes) : elle inclut des tables qui
--    n'existent pas dans le schema Drizzle (aml_*, campaigns, insurances,
--    status_history, sync_queue, integration_configs, audit_log, structures,
--    support_sessions) — le DROP est conditionnel, donc les tables absentes
--    sont simplement ignorees.
--    CASCADE emporte contraintes, index et policies qui en dependent.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  t text;
  tables text[] := ARRAY[
    'accounting_periods','aml_alerts','aml_declarations','arrears',
    'asset_depreciations','audit_log','bank_accounts','bank_statements',
    'billing_invoices','billing_payments','campaigns','cash_operations',
    'cash_registers','chart_accounts','clients','contracts','disbursements',
    'fixed_assets','import_jobs','installments','insurances',
    'integration_configs','internal_transfers','journal_entries','journal_lines',
    'kyc_refusals','notification_templates','notifications','permission_groups',
    'products','provisions','reconciliation_items','report_definitions',
    'role_delegations','roles','savings_accounts','solidary_groups',
    'status_history','structures','sync_queue','tontines','transit_accounts',
    'users'
  ];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = t AND column_name = 'tenant_id'
    ) THEN
      EXECUTE format('ALTER TABLE %I DROP COLUMN tenant_id CASCADE', t);
      RAISE NOTICE 'tenant_id supprimé de %', t;
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 3b. Suppression des tables plateforme
-- ---------------------------------------------------------------------------
DROP TABLE IF EXISTS support_sessions CASCADE;
DROP TABLE IF EXISTS tenant_wizard_steps CASCADE;
DROP TABLE IF EXISTS tenant_feature_flags CASCADE;

-- ---------------------------------------------------------------------------
-- 4. `tenants` → `operator` (singleton)
--
-- La base de développement peut contenir plusieurs opérateurs de test
-- (les fixtures `TEST*` laissent des lignes derrière elles). Les données étant
-- jetables pour ce refactoring (ADR-007), on PURGE toutes les lignes et on
-- garde une seule ligne « op ».
-- ---------------------------------------------------------------------------

-- Purge de la table `tenants` elle-même : c'est la seule qui porte
-- plusieurs lignes en dev (36 opérateurs de test). Elle n'est pas dans la
-- liste ci-dessus (aucune donnée métier à préserver de toute façon).
TRUNCATE TABLE tenants CASCADE;

-- Purge des données existantes (l'ordre respecte les FK : enfants d'abord).
DO $$
DECLARE
  t text;
  tables text[] := ARRAY[
    'accounting_periods','aml_alerts','aml_declarations','arrears',
    'asset_depreciations','audit_log','bank_accounts','bank_statements',
    'billing_invoices','billing_line_items','billing_payments','campaigns',
    'cash_closures','cash_counts','cash_operations','cash_registers',
    'cash_transfers','chart_accounts','client_documents','client_otps','clients',
    'collection_actions','committee_votes','complaints','contracts',
    'disbursements','discrepancy_procedures','fixed_assets','group_cycles',
    'group_members','guarantees','import_errors','import_jobs','insurances',
    'integration_configs','installments','internal_transfers','journal_entries',
    'journal_lines','kyc_checks','kyc_refusals','litigation_cases',
    'litigation_costs','litigation_events','loan_applications','loan_evaluations',
    'loan_schedules','notification_deliveries','notification_templates',
    'notifications','otp_codes','permission_groups','product_fees',
    'product_parameters','products','provisions','reconciliation_items',
    'report_definitions','report_runs','repayments','reschedings',
    'role_delegations','role_permissions','roles','sanctioned_persons',
    'savings_accounts','savings_transactions','solidary_groups','status_history',
    'structures','sync_queue','tontine_contributions','tontine_members',
    'tontine_sessions','tontines','transit_accounts','user_delegations',
    'user_groups','user_roles','user_sessions','users','write_offs',
    'application_decisions'
  ];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    IF to_regclass(format('public.%I', t)) IS NOT NULL THEN
      EXECUTE format('TRUNCATE TABLE %I CASCADE', t);
    END IF;
  END LOOP;
  RAISE NOTICE 'données multi-opérateurs purgées';
END $$;

ALTER TABLE tenants RENAME TO operator;

COMMENT ON TABLE operator IS
  'Opérateur unique de la plateforme (singleton — ADR-007).';
COMMENT ON COLUMN operator.status IS
  'Statut de l''opérateur. Plus de cycle de vie multi-opérateurs (ADR-007).';

-- Ligne unique : l'opérateur de l'application.
INSERT INTO operator (code, name, country, base_currency, status)
VALUES ('OP', 'Opérateur', 'SN', 'XOF', 'actif')
ON CONFLICT (code) DO NOTHING;

-- Singleton : l'index sur une constante true rend impossible l'insertion
-- d'un second opérateur.
CREATE UNIQUE INDEX operator_singleton_idx ON operator ((true));

-- ---------------------------------------------------------------------------
-- 5. Nettoyage des fonctions
--
-- 5a. Session tenant : plus utilisable, le RLS correspondant a été supprimé.
--     `app_set_current_structure/user/impersonator` sont CONSERVÉS : ils
--     portent le RLS structure (périmètre agence) et l'audit.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS app_current_tenant();
DROP FUNCTION IF EXISTS app_set_current_tenant(uuid);

-- 5b. Console plateforme : les 26 fonctions `app_platform_*` supervitaient
--     plusieurs opérateurs (listage, onboarding, support, impersonation
--     inter-opérateurs). Elles n'ont plus d'objet : l'administrateur est
--     désormais le rôle `super_admin` de l'opérateur.
--     On les supprime par PRÉFIXE : la liste évolue à chaque version, on ne
--     veut pas en oublier une (CASCADE nettoie les dépendances).
DO $$
DECLARE
  f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (p.proname LIKE 'app_platform_%' OR p.proname = 'app_require_tenant')
  LOOP
    EXECUTE format('DROP FUNCTION IF EXISTS %s CASCADE', f.sig);
    RAISE NOTICE 'fonction plateforme supprimée : %', f.sig;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 6. Triggers applicatifs réactivés
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT schemaname, tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE TRIGGER USER', r.schemaname, r.tablename);
  END LOOP;
END $$;

