-- =============================================================================
-- Migration 0085 : tontines de bout en bout (plan de finalisation, D4)
--   - paramètres de retard/pénalité sur la tontine ;
--   - traçabilité des cotisations (défaut, retard, date de paiement) ;
--   - unicité d'une cotisation par membre et par session ;
--   - traçabilité de la levée (opération de caisse, date, auteur, motif de défaut) ;
--   - compte 418000 « Dettes envers les tontiniers ».
-- =============================================================================
ALTER TABLE tontines
  ADD COLUMN IF NOT EXISTS penalty_amount NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (penalty_amount >= 0),
  ADD COLUMN IF NOT EXISTS grace_days SMALLINT NOT NULL DEFAULT 0 CHECK (grace_days >= 0),
  ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ;

ALTER TABLE tontine_sessions
  ADD COLUMN IF NOT EXISTS levy_cash_operation_id UUID REFERENCES cash_operations(id),
  ADD COLUMN IF NOT EXISTS levied_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS levied_by UUID REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS levy_note TEXT;

ALTER TABLE tontine_contributions
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS late BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS default_reason TEXT,
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_tontine_contributions_session_member
  ON tontine_contributions (session_id, member_id);

INSERT INTO chart_accounts (code, label, class, type, is_system)
VALUES ('418000', 'Dettes envers les tontiniers', 4, 'passif', true)
ON CONFLICT (code) DO NOTHING;
