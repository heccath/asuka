-- ============================================================================
-- 0075 — Circuit de crédit à l'écran (plan de finalisation, D1)
--
--  * loan_applications.group_id : crédit de groupe (obligatoire pour un produit
--    credit_groupe, vérifié par l'API : groupe actif + demandeur membre) ;
--  * loan_applications.cancelled_reason / cancelled_at : annulation motivée ;
--  * loan_application_events : historique daté des étapes d'une demande
--    (soumission, évaluation, vote, décision, compléments, annulation, octroi,
--    décaissement) — alimente la frise du détail de demande ;
--  * guarantees.application_id : une garantie peut être déclarée AVANT l'octroi
--    (la décision d'un produit à garantie obligatoire l'exige) et rattachée au
--    contrat à l'octroi — contract_id devient donc nullable ;
--  * contracts.application_id : lien contrat → demande d'origine (empêche un
--    double octroi et permet le détail de demande → contrat).
-- ============================================================================

ALTER TABLE loan_applications
  ADD COLUMN IF NOT EXISTS group_id         UUID REFERENCES solidary_groups(id),
  ADD COLUMN IF NOT EXISTS cancelled_reason TEXT,
  ADD COLUMN IF NOT EXISTS cancelled_at     timestamptz;
CREATE INDEX IF NOT EXISTS idx_loan_apps_group ON loan_applications (group_id)
  WHERE group_id IS NOT NULL;

ALTER TABLE guarantees
  ALTER COLUMN contract_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS application_id UUID REFERENCES loan_applications(id);
CREATE INDEX IF NOT EXISTS idx_guarantees_application ON guarantees (application_id)
  WHERE application_id IS NOT NULL;
ALTER TABLE guarantees DROP CONSTRAINT IF EXISTS guarantees_rattachement_check;
ALTER TABLE guarantees ADD CONSTRAINT guarantees_rattachement_check
  CHECK (contract_id IS NOT NULL OR application_id IS NOT NULL);

ALTER TABLE contracts
  ADD COLUMN IF NOT EXISTS application_id UUID REFERENCES loan_applications(id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_contracts_application
  ON contracts (application_id) WHERE application_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS loan_application_events (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id  UUID NOT NULL REFERENCES loan_applications(id) ON DELETE CASCADE,
  kind            VARCHAR(40) NOT NULL,
                  -- soumise / modifiee / evaluee / vote / decision / complements_demandes /
                  -- complements_fournis / annulee / octroyee / decaissee
  from_status     application_status,
  to_status       application_status,
  actor_id        UUID REFERENCES users(id),
  comment         TEXT,
  payload         JSONB NOT NULL DEFAULT '{}',
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_loan_app_events_application
  ON loan_application_events (application_id, created_at);

-- RLS : enfant de loan_applications (lui-même scopé par la structure du client).
ALTER TABLE loan_application_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE loan_application_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS structure_isolation ON loan_application_events;
CREATE POLICY structure_isolation ON loan_application_events
  USING (EXISTS (SELECT 1 FROM loan_applications a WHERE a.id = application_id))
  WITH CHECK (EXISTS (SELECT 1 FROM loan_applications a WHERE a.id = application_id));

GRANT SELECT, INSERT, UPDATE ON loan_application_events TO asuka_app;
-- Journal en ajout seul : pas de suppression physique.
REVOKE DELETE ON loan_application_events FROM asuka_app;
