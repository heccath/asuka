-- ============================================================================
-- 0054 — Contraintes d'unicité sans tenant (suite de 0052, ADR-007)
--
-- Les index uniques multi-opérateurs étaient portés par la colonne
-- `tenant_id` (ex. uq_chart_accounts_tenant_code UNIQUE (tenant_id, code)).
-- Après la suppression de `tenant_id`, le DROP CASCADE de la colonne a
-- emporté ces index : les unicités ont disparu avec. Or le seed 0006 s'appuie
-- sur ON CONFLICT (code) pour être idempotent.
--
-- On rétablit les unicités **par colonne** sur les tables qui en avaient une,
-- l'opérateur étant désormais unique.
-- ============================================================================

-- Plan comptable : un compte par code.
CREATE UNIQUE INDEX IF NOT EXISTS uq_chart_accounts_code ON chart_accounts (code);

-- Comptes bancaires : un compte courant « BQ-PRINCIPALE ».
CREATE UNIQUE INDEX IF NOT EXISTS uq_bank_accounts_account_no ON bank_accounts (account_no);

-- Pièces comptables : un numéro d'écriture par journal + numéro.
CREATE UNIQUE INDEX IF NOT EXISTS uq_journal_entries_journal_entry_no
  ON journal_entries (journal, entry_no);

-- Exercice comptable : un par année + mois.
CREATE UNIQUE INDEX IF NOT EXISTS uq_accounting_periods_year_month
  ON accounting_periods (year, month);

-- Rôles : un code par opérateur.
CREATE UNIQUE INDEX IF NOT EXISTS uq_roles_code ON roles (code);

-- Produits : un code par opérateur.
CREATE UNIQUE INDEX IF NOT EXISTS uq_products_code ON products (code);

-- Contrats : un numéro de contrat par opérateur.
CREATE UNIQUE INDEX IF NOT EXISTS uq_contracts_contract_no ON contracts (contract_no);

-- Comptes d'épargne : un numéro de compte par opérateur.
CREATE UNIQUE INDEX IF NOT EXISTS uq_savings_accounts_account_no ON savings_accounts (account_no);

-- Règles de permissions : un module + une action par rôle.
CREATE UNIQUE INDEX IF NOT EXISTS uq_role_permissions_role_module_action
  ON role_permissions (role_id, module, action);

-- Modèles de notifications : un code par opérateur.
CREATE UNIQUE INDEX IF NOT EXISTS uq_notification_templates_code
  ON notification_templates (code);
