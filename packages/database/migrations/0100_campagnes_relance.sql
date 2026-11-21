-- =============================================================================
-- Migration 0100 — Campagnes de relance programmées (plan de finalisation D10a)
-- -----------------------------------------------------------------------------
-- La table `campaigns` (0001) ne portait que les campagnes terrain (zone,
-- objectifs par agent). On y ajoute la notion de campagne de RELANCE : une
-- cible (segment), un canal, un modèle ou un message libre, et une
-- planification (date + récurrence). Les campagnes terrain existantes gardent
-- `kind = 'terrain'`.
--
-- Statuts (inchangés, colonne `status`) :
--   en_preparation = brouillon · active = planifiée · terminee · annulee
-- =============================================================================

ALTER TABLE campaigns
  ADD COLUMN IF NOT EXISTS kind          VARCHAR(20) NOT NULL DEFAULT 'terrain',
  ADD COLUMN IF NOT EXISTS channel       VARCHAR(20),
  ADD COLUMN IF NOT EXISTS template_code VARCHAR(40),
  ADD COLUMN IF NOT EXISTS message_body  TEXT,
  ADD COLUMN IF NOT EXISTS audience      JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS scheduled_at  timestamptz,
  ADD COLUMN IF NOT EXISTS recurrence    VARCHAR(20) NOT NULL DEFAULT 'unique',
  ADD COLUMN IF NOT EXISTS next_run_at   timestamptz,
  ADD COLUMN IF NOT EXISTS last_run_at   timestamptz,
  ADD COLUMN IF NOT EXISTS created_by    UUID REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS updated_at    timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS deleted_at    timestamptz;

ALTER TABLE campaigns
  ADD CONSTRAINT campaigns_kind_check
    CHECK (kind IN ('terrain', 'relance')),
  ADD CONSTRAINT campaigns_channel_check
    CHECK (channel IS NULL OR channel IN ('sms', 'email', 'in_app', 'whatsapp')),
  ADD CONSTRAINT campaigns_recurrence_check
    CHECK (recurrence IN ('unique', 'quotidien', 'hebdomadaire', 'mensuel'));

-- Index du planificateur : campagnes de relance planifiées à échéance.
CREATE INDEX IF NOT EXISTS idx_campaigns_due
  ON campaigns (next_run_at)
  WHERE kind = 'relance' AND status = 'active' AND deleted_at IS NULL;
