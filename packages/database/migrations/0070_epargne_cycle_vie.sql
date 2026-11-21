-- ============================================================================
-- 0070 — Épargne : cycle de vie du compte (plan-finalisation D2)
--
-- - savings_accounts : date et motif de clôture, auteur de l'ouverture ;
-- - savings_account_events : historique (ouverture, blocage, déblocage,
--   clôture) avec motif ;
-- - savings_interest_accruals : un enregistrement par compte et par mois
--   (UNIQUE) → le calcul des intérêts est idempotent ;
-- - séquence des numéros de compte.
-- ============================================================================
ALTER TABLE savings_accounts
  ADD COLUMN IF NOT EXISTS closed_at    timestamptz,
  ADD COLUMN IF NOT EXISTS close_reason text,
  ADD COLUMN IF NOT EXISTS opened_by    uuid REFERENCES users(id);

CREATE TABLE IF NOT EXISTS savings_account_events (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES savings_accounts(id),
  type       VARCHAR(20) NOT NULL
             CHECK (type IN ('ouverture', 'blocage', 'deblocage', 'cloture')),
  amount     NUMERIC(19,2) NOT NULL DEFAULT 0,
  reason     TEXT,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by UUID REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_savings_events_account ON savings_account_events (account_id);

CREATE TABLE IF NOT EXISTS savings_interest_accruals (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES savings_accounts(id),
  period     CHAR(7) NOT NULL,              -- AAAA-MM
  amount     NUMERIC(19,2) NOT NULL CHECK (amount > 0),
  rate       NUMERIC(7,4) NOT NULL,
  txn_id     UUID REFERENCES savings_transactions(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, period)
);

CREATE SEQUENCE IF NOT EXISTS savings_account_no_seq START 1;
GRANT USAGE, SELECT ON SEQUENCE savings_account_no_seq TO asuka_app;
