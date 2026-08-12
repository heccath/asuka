-- =============================================================================
-- asuka — Migration 0011_accounting : socle comptabilité (le DDL 0001 couvre
-- déjà chart_accounts, journal_entries, journal_lines, accounting_periods et
-- le trigger d'équilibre débit=crédit par pièce, ADR-005).
-- Références : user-stories US-O-14 → 18, 21 ; accounting.md §3-6.
-- Sprint 10–11.
--
-- 1. Idempotence des écritures automatiques : une opération = une pièce
--    (accounting.md §3). Index unique partiel (tenant, source_type, source_id)
--    — les pièces manuelles (source NULL) restent libres ;
-- 2. Rapprochement bancaire (US-O-18, cash-management.md §7) : comptes banque,
--    relevés importés, lignes de relevé, lettrage / écarts justifiés ;
-- 3. RLS : banques (tenant_id, pattern 0002 §3.1).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Idempotence des écritures (accounting.md §3 — « une opération = une pièce »)
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS uq_journal_entries_source
  ON journal_entries (tenant_id, source_type, source_id)
  WHERE source_type IS NOT NULL AND source_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2. Rapprochement bancaire (US-O-18)
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE bank_statement_status AS ENUM ('importe', 'en_rapprochement', 'valide');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE reconciliation_status AS ENUM ('lettre', 'en_attente', 'ecart', 'justifie');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Comptes bancaires de l'opérateur (un par compte en banque, relié au compte
-- SYSCOHADA de classe 5, ex. 521000 Banques — comptes à vue).
CREATE TABLE IF NOT EXISTS bank_accounts (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES tenants(id),
  account_no       VARCHAR(40) NOT NULL,
  bank_name        VARCHAR(120) NOT NULL,
  label            VARCHAR(120) NOT NULL,
  currency         CHAR(3) NOT NULL DEFAULT 'XOF',
  chart_account_id UUID NOT NULL REFERENCES chart_accounts(id),
  is_active        BOOLEAN NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, account_no)
);
CREATE INDEX IF NOT EXISTS idx_bank_accounts_tenant ON bank_accounts (tenant_id);

-- Relevé bancaire importé (CSV/OFX/API — US-O-18) : en-tête de période.
CREATE TABLE IF NOT EXISTS bank_statements (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES tenants(id),
  bank_account_id  UUID NOT NULL REFERENCES bank_accounts(id),
  period_start     DATE NOT NULL,
  period_end       DATE NOT NULL,
  opening_balance  NUMERIC(19,2) NOT NULL DEFAULT 0,
  closing_balance  NUMERIC(19,2) NOT NULL DEFAULT 0,
  status           bank_statement_status NOT NULL DEFAULT 'importe',
  file_name        VARCHAR(255),
  imported_by      UUID REFERENCES users(id),
  imported_at      timestamptz NOT NULL DEFAULT now(),
  validated_by     UUID REFERENCES users(id),
  validated_at     timestamptz
);
CREATE INDEX IF NOT EXISTS idx_bank_statements_account ON bank_statements (bank_account_id, period_start);

-- Lignes du relevé : une ligne = un mouvement en banque (signe = sens).
CREATE TABLE IF NOT EXISTS bank_statement_lines (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  statement_id    UUID NOT NULL REFERENCES bank_statements(id) ON DELETE CASCADE,
  line_date       DATE NOT NULL,
  label           VARCHAR(255) NOT NULL,
  amount          NUMERIC(19,2) NOT NULL,          -- + crédit banque / − débit banque
  ref             VARCHAR(80),                     -- référence (pièce, n° opération…)
  balance_after   NUMERIC(19,2)                   -- solde après mouvement (si fourni)
);
CREATE INDEX IF NOT EXISTS idx_bank_statement_lines_stmt ON bank_statement_lines (statement_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bank_statement_lines_stmt
  ON bank_statement_lines (statement_id, line_date, amount, COALESCE(ref, ''));

-- Lettrage : chaque ligne de relevé est rapprochée d'une pièce comptable
-- (journal_entries, source = opération de caisse / remboursement) ou listée
-- comme écart à justifier (commentaire obligatoire — US-O-18).
CREATE TABLE IF NOT EXISTS reconciliation_items (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES tenants(id),
  statement_line_id UUID NOT NULL REFERENCES bank_statement_lines(id) ON DELETE CASCADE,
  entry_id          UUID REFERENCES journal_entries(id),   -- NULL = pas de correspondance
  status            reconciliation_status NOT NULL DEFAULT 'en_attente',
  justification     TEXT,                                  -- obligatoire si écart justifié
  matched_by        UUID REFERENCES users(id),
  matched_at        timestamptz,
  UNIQUE (statement_line_id)
);
CREATE INDEX IF NOT EXISTS idx_reconciliation_items_stmt ON reconciliation_items (statement_line_id);

-- ---------------------------------------------------------------------------
-- 3. RLS — banques (tenant_id, pattern 0002 §3.1)
-- ---------------------------------------------------------------------------
ALTER TABLE bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE bank_accounts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON bank_accounts;
CREATE POLICY tenant_isolation ON bank_accounts
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

ALTER TABLE bank_statements ENABLE ROW LEVEL SECURITY;
ALTER TABLE bank_statements FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON bank_statements;
CREATE POLICY tenant_isolation ON bank_statements
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- bank_statement_lines n'a pas de tenant_id (table enfant) : scopage par le
-- statement parent (motif applicatif — même logique que les tables enfants
-- du sprint 2 : couvert par le scopage applicatif, sécurité par le parent).
ALTER TABLE bank_statement_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE bank_statement_lines FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON bank_statement_lines;
CREATE POLICY tenant_isolation ON bank_statement_lines
  USING (EXISTS (
    SELECT 1 FROM bank_statements s
    WHERE s.id = bank_statement_lines.statement_id
      AND s.tenant_id = app_current_tenant()
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM bank_statements s
    WHERE s.id = bank_statement_lines.statement_id
      AND s.tenant_id = app_current_tenant()
  ));

ALTER TABLE reconciliation_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE reconciliation_items FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON reconciliation_items;
CREATE POLICY tenant_isolation ON reconciliation_items
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- =============================================================================
-- NOTES
--  * L'index unique partiel uq_journal_entries_source garantit en base qu'une
--    opération ne peut pas produire deux pièces (retry / double exécution) ;
--    les pièces manuelles (source_type NULL) ne sont pas concernées.
--  * Le rapprochement (US-O-18) : import → auto-lettrage (montant + fenêtre de
--    date + référence) → écarts listés → justification obligatoire → validation
--    du relevé (le solde final du relevé doit rejoindre le solde comptable
--    « banque » après lettrage).
--  * Les écritures restent IRREVERSIBLES : la correction passe par une
--    contre-passation (nouvelle pièce, source_type = 'contre_passation') —
--    accounting.md §3.
-- =============================================================================
