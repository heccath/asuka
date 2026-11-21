-- ============================================================================
-- 0076 — Garanties déclarées au stade de la demande (plan de finalisation, D1)
--
-- Correctif de 0075 : plutôt que de rendre guarantees.contract_id nullable
-- (le recouvrement et le contentieux lisent cette colonne comme obligatoire),
-- les garanties du stade « demande » vivent dans leur propre table et sont
-- copiées dans `guarantees` (rattachées au contrat) à l'octroi.
-- ============================================================================

ALTER TABLE guarantees DROP CONSTRAINT IF EXISTS guarantees_rattachement_check;
DROP INDEX IF EXISTS idx_guarantees_application;
ALTER TABLE guarantees DROP COLUMN IF EXISTS application_id;
-- Aucune ligne sans contrat n'a pu être créée (colonne nullable < 1 migration).
DELETE FROM guarantees WHERE contract_id IS NULL;
ALTER TABLE guarantees ALTER COLUMN contract_id SET NOT NULL;

CREATE TABLE IF NOT EXISTS loan_application_guarantees (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id  UUID NOT NULL REFERENCES loan_applications(id) ON DELETE CASCADE,
  type            guarantee_type NOT NULL,
  description     VARCHAR(255),
  valuation       NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (valuation >= 0),
  -- Renseigné à l'octroi : la garantie « contrat » créée à partir de celle-ci.
  guarantee_id    UUID REFERENCES guarantees(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  created_by      UUID REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_loan_app_guarantees_application
  ON loan_application_guarantees (application_id);

ALTER TABLE loan_application_guarantees ENABLE ROW LEVEL SECURITY;
ALTER TABLE loan_application_guarantees FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS structure_isolation ON loan_application_guarantees;
CREATE POLICY structure_isolation ON loan_application_guarantees
  USING (EXISTS (SELECT 1 FROM loan_applications a WHERE a.id = application_id))
  WITH CHECK (EXISTS (SELECT 1 FROM loan_applications a WHERE a.id = application_id));

GRANT SELECT, INSERT, UPDATE ON loan_application_guarantees TO asuka_app;
REVOKE DELETE ON loan_application_guarantees FROM asuka_app;
