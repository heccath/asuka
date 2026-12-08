-- =============================================================================
-- Migration 0105 : consentement client (RGPD, phase 6 — fin-A4a/CONF-C01)
--
-- CONSTAT (plan-conformite.md §3.1, confirmé toujours vrai en phase 6) :
-- aucune table de consentement n'existait. `loan_applications.consent_version`
-- et `.consent_at` existent depuis la migration 0001 mais ne sont ni lus ni
-- écrits par le code applicatif (décoratifs).
--
-- `purpose` et `legal_basis` sont volontairement des VARCHAR libres, pas un
-- ENUM : la qualification exacte (quelle finalité, quelle base légale au sens
-- de la loi 2024-016 — le consentement N'EST PAS la base légale pour les
-- traitements LCB-FT, voir decisions-phase6.md) est une décision de conformité,
-- pas une décision technique. Un ENUM figerait prématurément un choix qui
-- revient au DPO/juriste, pas à ce chantier.
-- =============================================================================

CREATE TABLE IF NOT EXISTS client_consents (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id    UUID NOT NULL REFERENCES clients(id),
  purpose      VARCHAR(40) NOT NULL,
  legal_basis  VARCHAR(40) NOT NULL,
  version      VARCHAR(20) NOT NULL,
  granted      BOOLEAN NOT NULL DEFAULT true,
  proof        TEXT,
  collected_by UUID REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  revoked_at   timestamptz
);

CREATE INDEX IF NOT EXISTS idx_client_consents_client ON client_consents (client_id);

-- RLS : même principe que les autres tables enfants de `clients` (migration
-- 0057) — l'isolation par structure hérite transitivement du parent.
ALTER TABLE client_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE client_consents FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS structure_isolation ON client_consents;
CREATE POLICY structure_isolation ON client_consents
  USING (EXISTS (SELECT 1 FROM clients p WHERE p.id = client_consents.client_id))
  WITH CHECK (EXISTS (SELECT 1 FROM clients p WHERE p.id = client_consents.client_id));

GRANT SELECT, INSERT, UPDATE ON client_consents TO asuka_app;
