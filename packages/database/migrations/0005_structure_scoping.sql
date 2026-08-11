-- =============================================================================
-- asuka — Migration 0005_structure_scoping : isolation des tables enfants + scopage par structure
-- Références : multi-tenant.md §7 (base partagée), actors.md §2 (entités : « un
-- chargé de crédit d'une agence ne voit que les clients de son agence »,
-- « le siège peut consulter toutes les agences »), database-schema.md §13.
--
-- 1. Fonctions de structure : app.structure_id (session) + sous-arbre visible ;
-- 2. app_auth_find_user enrichi (structure_id) — le jeton portera sid (SP2) ;
-- 3. RLS sur les ~33 tables enfants SANS tenant_id : politique `EXISTS` sur le
--    parent direct (lui-même scopé RLS → l'isolation tenant/structure hérite) ;
-- 4. Scopage par structure sur les 7 tables avec structure_id : le filtre
--    structure ne s'applique que si une structure est posée (sinon repli tenant,
--    préserve l'accès dev/plateforme) ;
-- 5. status_history (polymorphe, sans FK) : colonne tenant_id posée à l'insert ;
--    sanctioned_persons (liste AML globale plateforme) : volontairement NON scopée.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Fonctions de structure
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_set_current_structure(p_structure_id uuid)
RETURNS void
LANGUAGE sql
AS $$
  -- true = portée transaction : oublié à la fin de la transaction
  SELECT set_config('app.structure_id', p_structure_id::text, true);
$$;

CREATE OR REPLACE FUNCTION app_current_structure()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.structure_id', true), '')::uuid;
$$;

-- Structures visibles : sa structure + toutes ses descendantes (transitivité
-- actors.md §2 — le siège, racine, couvre donc tout l'opérateur).
-- Lit `structures` sous RLS (tenant) : un utilisateur ne voit de toute façon
-- que les structures de son tenant — aucun élévation de privilège.
CREATE OR REPLACE FUNCTION app_visible_structures()
RETURNS uuid[]
LANGUAGE sql
STABLE
AS $$
  WITH RECURSIVE subtree AS (
    SELECT id FROM structures WHERE id = app_current_structure()
    UNION ALL
    SELECT s.id FROM structures s JOIN subtree st ON s.parent_id = st.id
  )
  SELECT array_agg(id) FROM subtree;
$$;

-- ---------------------------------------------------------------------------
-- 2. app_auth_find_user enrichi : renvoie structure_id (claim JWT `sid`)
--    DROP d'abord : PostgreSQL interdit de changer le type de retour via
--    CREATE OR REPLACE (ajout de structure_id à la TABLE de retour).
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS app_auth_find_user(text);
CREATE FUNCTION app_auth_find_user(p_identifier text)
RETURNS TABLE (
  id              uuid,
  tenant_id       uuid,
  structure_id    uuid,
  level           user_level,
  email           varchar,
  phone           varchar,
  password_hash   varchar,
  status          user_status,
  mfa_enabled     boolean,
  failed_attempts smallint,
  locked_until    timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT id, tenant_id, structure_id, level, email, phone, password_hash, status,
         mfa_enabled, failed_attempts, locked_until
  FROM users
  WHERE (email = p_identifier OR phone = p_identifier)
    AND deleted_at IS NULL
  ORDER BY id
  LIMIT 1;
$$;

-- ---------------------------------------------------------------------------
-- 3. RLS sur les tables enfants (sans tenant_id) — politique via le parent
-- ---------------------------------------------------------------------------
-- 3.1 Niveau 1 : le parent porte déjà tenant_id + RLS
DO $$
DECLARE pol record;
BEGIN
  FOR pol IN SELECT * FROM (VALUES
    ('billing_line_items',       'billing_invoices',   'invoice_id'),
    ('campaign_targets',         'campaigns',          'campaign_id'),
    ('cash_closures',            'cash_registers',     'register_id'),
    ('cash_transfers',           'cash_registers',     'from_register'),
    ('client_documents',         'clients',            'client_id'),
    ('collection_actions',       'arrears',            'arrear_id'),
    ('complaints',               'clients',            'client_id'),
    ('group_cycles',             'solidary_groups',    'group_id'),
    ('group_members',            'solidary_groups',    'group_id'),
    ('guarantees',               'contracts',          'contract_id'),
    ('kyc_checks',               'clients',            'client_id'),
    ('litigation_cases',         'contracts',          'contract_id'),
    ('loan_applications',        'clients',            'client_id'),
    ('loan_schedules',           'contracts',          'contract_id'),
    ('notification_deliveries',  'notifications',      'notification_id'),
    ('product_fees',             'products',           'product_id'),
    ('product_parameters',       'products',           'product_id'),
    ('repayments',               'contracts',          'contract_id'),
    ('report_runs',              'report_definitions', 'definition_id'),
    ('reschedulings',            'contracts',          'contract_id'),
    ('role_permissions',         'roles',              'role_id'),
    ('savings_transactions',     'savings_accounts',   'account_id'),
    ('tontine_members',          'tontines',           'tontine_id'),
    ('tontine_sessions',         'tontines',           'tontine_id'),
    ('user_delegations',         'users',              'grantor_id'),
    ('user_groups',              'users',              'user_id'),
    ('write_offs',               'contracts',          'contract_id')
  ) AS t(child, parent, fk)
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', pol.child);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', pol.child);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', pol.child);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (EXISTS (SELECT 1 FROM %I p WHERE p.id = %I.%I))
       WITH CHECK (EXISTS (SELECT 1 FROM %I p WHERE p.id = %I.%I))',
      pol.child, pol.parent, pol.child, pol.fk, pol.parent, pol.child, pol.fk);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_%s_%s ON %I (%I)', pol.child, pol.fk, pol.child, pol.fk);
  END LOOP;
END $$;

-- 3.2 Niveau 2 : le parent est lui-même une table enfant (2 sauts) —
--     ordre : après 3.1 (loan_applications, cash_closures, litigation_cases,
--     tontine_sessions sont déjà scopées au niveau 1)
DO $$
DECLARE pol record;
BEGIN
  FOR pol IN SELECT * FROM (VALUES
    ('application_decisions',   'loan_applications', 'application_id'),
    ('committee_votes',         'loan_applications', 'application_id'),
    ('cash_counts',             'cash_closures',     'closure_id'),
    ('discrepancy_procedures',  'cash_closures',     'closure_id'),
    ('litigation_costs',        'litigation_cases',  'case_id'),
    ('litigation_events',       'litigation_cases',  'case_id'),
    ('tontine_contributions',   'tontine_sessions',  'session_id')
  ) AS t(child, parent, fk)
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', pol.child);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', pol.child);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', pol.child);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (EXISTS (SELECT 1 FROM %I p WHERE p.id = %I.%I))
       WITH CHECK (EXISTS (SELECT 1 FROM %I p WHERE p.id = %I.%I))',
      pol.child, pol.parent, pol.child, pol.fk, pol.parent, pol.child, pol.fk);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_%s_%s ON %I (%I)', pol.child, pol.fk, pol.child, pol.fk);
  END LOOP;
END $$;

-- 3.3 status_history : table polymorphe (entity_type/entity_id, aucune FK
--     d'appartenance) → colonne tenant_id posée à l'INSERT (WITH CHECK) ;
--     les lignes existantes sans tenant (aucune en prod à ce stade) restent
--     invisibles aux tenants.
ALTER TABLE status_history ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES tenants(id);
ALTER TABLE status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE status_history FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON status_history;
CREATE POLICY tenant_isolation ON status_history
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());
CREATE INDEX IF NOT EXISTS idx_status_history_tenant ON status_history (tenant_id);

-- 3.4 ⚠️ sanctioned_persons : liste AML GLOBALE (flux national/international,
--     security.md §8.4) partagée entre tenants — volontairement NON scopée
--     (accès contrôlé au niveau applicatif / rôle plateforme).

-- ---------------------------------------------------------------------------
-- 4. Scopage par structure (tables avec structure_id)
--    Le filtre structure s'applique quand une structure est posée (jeton sid) ;
--    sinon repli sur le scopage tenant seul (dev, plateforme, tests).
--    4.1 Tables racines (tenant_id présent)
--    4.2 Tables enfants (billing_line_items, campaign_targets) : politique
--        EXISTS sur le parent + garde structure.
-- ---------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT unnest(ARRAY[
    'clients','contracts','cash_registers','journal_lines','users'
  ])
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
       USING (tenant_id = app_current_tenant()
              AND (app_current_structure() IS NULL
                   OR structure_id = ANY(app_visible_structures())))
       WITH CHECK (tenant_id = app_current_tenant()
                   AND (app_current_structure() IS NULL
                        OR structure_id = ANY(app_visible_structures())))', t);
  END LOOP;
END $$;

DO $$
DECLARE pol record;
BEGIN
  FOR pol IN SELECT * FROM (VALUES
    ('billing_line_items', 'billing_invoices', 'invoice_id'),
    ('campaign_targets',   'campaigns',        'campaign_id')
  ) AS t(child, parent, fk)
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', pol.child);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
       USING (EXISTS (SELECT 1 FROM %I p WHERE p.id = %I.%I)
              AND (app_current_structure() IS NULL
                   OR %I.structure_id = ANY(app_visible_structures())))
       WITH CHECK (EXISTS (SELECT 1 FROM %I p WHERE p.id = %I.%I)
                   AND (app_current_structure() IS NULL
                        OR %I.structure_id = ANY(app_visible_structures())))',
      pol.child, pol.parent, pol.child, pol.fk,
      pol.child,
      pol.parent, pol.child, pol.fk,
      pol.child);
  END LOOP;
END $$;

-- =============================================================================
-- NOTES
--  * Les politiques enfants reposent sur le parent : si le parent devient
--    scopé par structure (clients, contracts, cash_registers…), les enfants
--    (client_documents, repayments, cash_closures…) héritent automatiquement.
--  * Toutes les FK d'appartenance utilisées par les politiques sont NOT NULL
--    (vérifié en base) : aucune ligne orpheline ne devient invisible.
--  * PERF (amélioration future) : app_visible_structures() est évalué par
--    ligne. Optimisation possible : matérialiser le sous-arbre UNE FOIS par
--    transaction dans app_set_current_structure (set_config) et lire la
--    variable de session dans les politiques — à noter au backlog.
--  * Les tables systèmes (otp_codes, user_sessions) restent sans RLS :
--    scopage applicatif (documenté en 0003) — jamais exposées par tenant.
--  * sanctioned_persons / status_history : voir commentaires ci-dessus.
-- =============================================================================
