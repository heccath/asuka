-- =============================================================================
-- Migration 0101 — Suivi des envois d'une campagne de relance (D10a)
-- -----------------------------------------------------------------------------
-- Une ligne par destinataire et par exécution (`run_id`). Le statut dit ce qui
-- s'est passé : envoye · echec (le transport a refusé) · ignore (pas de contact
-- exploitable pour le canal, client gelé LCB-FT…). Pas de suppression physique.
-- =============================================================================

CREATE TABLE IF NOT EXISTS campaign_dispatches (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id     UUID NOT NULL REFERENCES campaigns(id),
  run_id          UUID NOT NULL,
  client_id       UUID NOT NULL REFERENCES clients(id),
  channel         VARCHAR(20) NOT NULL,
  contact         VARCHAR(160),
  status          VARCHAR(12) NOT NULL CHECK (status IN ('envoye', 'echec', 'ignore')),
  notification_id UUID REFERENCES notifications(id),
  error           TEXT,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_campaign_dispatches_campaign
  ON campaign_dispatches (campaign_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_campaign_dispatches_run
  ON campaign_dispatches (run_id);

ALTER TABLE campaign_dispatches ENABLE ROW LEVEL SECURITY;
ALTER TABLE campaign_dispatches FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS structure_isolation ON campaign_dispatches;
CREATE POLICY structure_isolation ON campaign_dispatches
  USING (EXISTS (SELECT 1 FROM campaigns p WHERE p.id = campaign_dispatches.campaign_id))
  WITH CHECK (EXISTS (SELECT 1 FROM campaigns p WHERE p.id = campaign_dispatches.campaign_id));

GRANT SELECT, INSERT, UPDATE ON campaign_dispatches TO asuka_app;
