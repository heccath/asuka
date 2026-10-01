-- ============================================================================
-- 0057 — RESTAURATION du RLS par structure (correctif de 0052, ADR-007)
--
-- ⚠️ FAILLE DE SÉCURITÉ introduite par 0052, corrigée ici.
--
-- 0052 exécutait `ALTER TABLE … DROP COLUMN tenant_id CASCADE`. Le CASCADE
-- emporte les policies qui référencent la colonne supprimée — y compris les
-- policies de SCOPAGE PAR STRUCTURE, qui testaient
-- `tenant_id = app_current_tenant() AND structure_id = ANY(app_visible_structures())`.
-- Une fois la colonne retirée, plus aucune policy ne restait.
--
-- 0052 enchaînait alors sur un bloc qui désactive le RLS de toute table
-- dépourvue de policy. Résultat : les 100+ tables de la base se sont
-- retrouvées SANS RLS. Le rôle applicatif `asuka_app` voyait alors TOUTES les
-- lignes — n'importe quel chargé d'agence pouvait lire les clients, contrats
-- et comptes des autres agences. Le scopage par structure, cœur de
-- l'isolation métier, ne s'appliquait plus.
--
-- Cette migration réécrit le RLS SANS tenant :
--   - tables racines (clients, contracts, users, …) : filtrage par
--     `app_visible_structures()` ;
--   - tables enfants (client_documents, kyc_checks, …) : EXISTS sur le
--     parent, lui-même scopé — l'isolation hérite transitivement.
--
-- `app_visible_structures()` (migration 0005) reste inchangée : elle ne
-- référence pas `tenant_id`, seulement la hiérarchie `structures.parent_id`.
-- Une session sans structure posée (`app_current_structure() IS NULL`) reste
-- non restreinte, comme avant : c'est le cas des routes publiques et des
-- scripts d'administration.
-- ============================================================================
-- scripts d'administration.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Tables racines : filtrage direct par la structure visible
-- ---------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT unnest(ARRAY[
    'clients', 'contracts', 'cash_registers', 'journal_lines', 'users',
    'campaigns', 'bank_statements', 'bank_accounts', 'products',
    'cash_operations', 'journal_entries', 'notification_templates',
    'permission_groups', 'fixed_assets', 'installments', 'disbursements',
    'provisions', 'internal_transfers', 'import_jobs', 'integration_configs',
    'accounting_periods', 'chart_accounts', 'insurances', 'client_otps',
    'aml_alerts', 'aml_declarations', 'arrears', 'asset_depreciations',
    'audit_log', 'bank_statement_lines', 'cash_closures', 'cash_counts',
    'cash_transfers', 'collection_actions', 'notification_deliveries',
    'client_documents'
  ])
  LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      CONTINUE;
    END IF;
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format('DROP POLICY IF EXISTS structure_isolation ON %I', t);
    -- Les tables sans `structure_id` propre (products, chart_accounts) sont
    -- des référentiels globaux : elles restent lisibles par tous.
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = t AND column_name = 'structure_id'
    ) THEN
      EXECUTE format(
        'CREATE POLICY structure_isolation ON %I
         USING (app_current_structure() IS NULL
                OR structure_id = ANY(app_visible_structures()))
         WITH CHECK (app_current_structure() IS NULL
                     OR structure_id = ANY(app_visible_structures()))', t);
    ELSE
      EXECUTE format(
        'CREATE POLICY structure_isolation ON %I USING (true) WITH CHECK (true)', t);
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Tables enfants : EXISTS sur le parent (déjà scopé par la structure)
--    L'isolation se propage transitivement : si le parent n'est pas visible,
--    l'EXISTS est faux et la ligne disparaît.
-- ---------------------------------------------------------------------------
DO $$
DECLARE pol record;
BEGIN
  FOR pol IN SELECT * FROM (VALUES
    ('campaign_targets',         'campaigns',          'campaign_id'),
    ('cash_closures',            'cash_registers',     'register_id'),
    ('cash_transfers',           'cash_registers',     'from_register'),
    ('client_documents',         'clients',            'client_id'),
    ('collection_actions',       'arrears',            'arrear_id'),
    ('complaints',               'clients',            'client_id'),
    ('kyc_checks',               'clients',            'client_id'),
    ('kyc_refusals',             'clients',            'client_id'),
    ('litigation_cases',         'contracts',          'contract_id'),
    ('litigation_costs',         'litigation_cases',   'case_id'),
    ('litigation_events',        'litigation_cases',   'case_id'),
    ('loan_applications',        'clients',            'client_id'),
    ('loan_schedules',           'contracts',          'contract_id'),
    ('notification_deliveries',  'notifications',      'notification_id'),
    ('product_fees',             'products',           'product_id'),
    ('product_parameters',       'products',           'product_id'),
    ('repayments',               'contracts',          'contract_id'),
    ('reschedulings',            'contracts',          'contract_id'),
    ('role_permissions',         'roles',              'role_id'),
    ('user_delegations',         'users',              'grantor_id'),
    ('user_groups',              'users',              'user_id'),
    ('write_offs',               'contracts',          'contract_id')
  ) AS t(child, parent, fk)
  LOOP
    IF to_regclass('public.' || pol.child) IS NULL
       OR to_regclass('public.' || pol.parent) IS NULL THEN
      CONTINUE;
    END IF;
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', pol.child);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', pol.child);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', pol.child);
    EXECUTE format('DROP POLICY IF EXISTS structure_isolation ON %I', pol.child);
    EXECUTE format(
      'CREATE POLICY structure_isolation ON %I
       USING (EXISTS (SELECT 1 FROM %I p WHERE p.id = %I.%I))
       WITH CHECK (EXISTS (SELECT 1 FROM %I p WHERE p.id = %I.%I))',
      pol.child, pol.parent, pol.child, pol.fk, pol.parent, pol.child, pol.fk);
    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS idx_%s_%s ON %I (%I)',
      pol.child, pol.fk, pol.child, pol.fk);
  END LOOP;
END $$;
