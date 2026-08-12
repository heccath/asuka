-- =============================================================================
-- asuka — Migration 0010_repayments_collections : transferts internes + socle
-- recouvrement/clôture (le DDL 0001 couvre déjà repayments, installments,
-- arrears, collection_actions, reschedulings, cash_closures, cash_counts,
-- discrepancy_procedures, transit_accounts, savings_transactions).
-- Références : user-stories US-C-36 (transfert interne entre clients),
--   ancillary-services.md §6.3, cash-management.md §6 (clôture), collections.md.
-- Sprint 7–8.
--
-- 1. internal_transfers : paire débit/crédit tracée entre deux comptes
--    d'épargne (US-C-36) — montant, commission configurable, statut ;
-- 2. arrears.next_action_due : plan d'escalade J+1 → J+90 (US-C-37) —
--    prochaine action datée (dérivée de next_action + jours) ;
-- 3. RLS : internal_transfers (tenant_id, pattern 0002 §3.1).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. internal_transfers — transfert interne entre clients (US-C-36)
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE internal_transfer_status AS ENUM ('initie', 'execute', 'echoue', 'annule');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS internal_transfers (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES tenants(id),
  from_account_id  UUID NOT NULL REFERENCES savings_accounts(id),
  to_account_id    UUID NOT NULL REFERENCES savings_accounts(id),
  amount           NUMERIC(19,2) NOT NULL CHECK (amount > 0),
  fee              NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (fee >= 0), -- commission configurable
  status           internal_transfer_status NOT NULL DEFAULT 'initie',
  -- Références des écritures (débit émetteur / crédit bénéficiaire) — paire
  -- tracée dans savings_transactions (type 'transfert', même receipt_ref).
  debit_txn_id     UUID REFERENCES savings_transactions(id),
  credit_txn_id    UUID REFERENCES savings_transactions(id),
  client_uuid      UUID,                            -- idempotence hors-ligne
  sync_status      sync_status NOT NULL DEFAULT 'confirme',
  created_at       timestamptz NOT NULL DEFAULT now(),
  created_by       UUID REFERENCES users(id),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_internal_transfers_client_uuid
  ON internal_transfers (client_uuid)
  WHERE client_uuid IS NOT NULL AND sync_status = 'confirme';

-- ---------------------------------------------------------------------------
-- 2. arrears.next_action_due — plan d'escalade daté (US-C-37)
-- ---------------------------------------------------------------------------
ALTER TABLE arrears ADD COLUMN IF NOT EXISTS next_action_due DATE;

-- ---------------------------------------------------------------------------
-- 3. RLS — internal_transfers (tenant_id, pattern 0002 §3.1)
-- ---------------------------------------------------------------------------
ALTER TABLE internal_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE internal_transfers FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON internal_transfers;
CREATE POLICY tenant_isolation ON internal_transfers
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());
CREATE INDEX IF NOT EXISTS idx_internal_transfers_tenant ON internal_transfers (tenant_id);

-- =============================================================================
-- NOTES
--  * La paire d'écritures (debit_txn_id / credit_txn_id) permet de reconstituer
--    un transfert complet : débit du compte émetteur, crédit du bénéficiaire,
--    commission prélevée sur l'émetteur (ancillary-services.md §6.3).
--  * L'escalade (J+1 SMS, J+3 appel, J+7 lettre, J+14 visite, J+21 caution,
--    J+30 contentieux) est calculée au moment du scan des impayés : chaque
--    action planifiée est datée (next_action + next_action_due) et tracée dans
--    collection_actions lors de son exécution (US-C-37).
-- =============================================================================
