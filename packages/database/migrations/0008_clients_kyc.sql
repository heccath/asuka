-- =============================================================================
-- asuka — Migration 0008_clients_kyc : parcours Clients & KYC (Sprint 3–4,
-- US-C-01 → 11). Complète le socle (clients, client_documents, kyc_checks) :
--   1. kyc_status 'refuse' (US-C-07 — refus motivé, opposable) ;
--   2. clients : aml_status (gel des avoirs US-C-03), kyc_refusal_motif,
--      onboarding_channel (en_ligne / guichet / agent — traçabilité du parcours) ;
--   3. kyc_refusals : historique tracé des refus (opposable, US-C-07) ;
--   4. client_documents : index sur valid_until (US-C-06 — pièce expirée →
--      blocage des opérations sensibles) ;
--   5. app_visible_structures reste la source du scopage structure (0005).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. kyc_status accepte 'refuse'
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  ALTER TYPE kyc_status ADD VALUE IF NOT EXISTS 'refuse';
EXCEPTION
  WHEN duplicate_object THEN NULL;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. clients — colonnes complémentaires du parcours KYC
-- ---------------------------------------------------------------------------
ALTER TABLE clients
  ADD COLUMN IF NOT EXISTS aml_status         aml_status  NOT NULL DEFAULT 'ok',
  ADD COLUMN IF NOT EXISTS kyc_refusal_motif  TEXT,                 -- motif opposable (US-C-07)
  ADD COLUMN IF NOT EXISTS onboarding_channel VARCHAR(20) NOT NULL DEFAULT 'guichet'
    CHECK (onboarding_channel IN ('en_ligne', 'guichet', 'agent')),
  ADD COLUMN IF NOT EXISTS kyc_decided_by     UUID REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS kyc_decided_at     timestamptz;

CREATE INDEX IF NOT EXISTS idx_clients_phone        ON clients (phone);
CREATE INDEX IF NOT EXISTS idx_clients_kyc_status   ON clients (kyc_status)
  WHERE kyc_status IN ('a_valider', 'pieces_demandees', 'bloque');

-- ---------------------------------------------------------------------------
-- 3. kyc_refusals — historique des refus (opposable, tracé, RLS tenant)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS kyc_refusals (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id),
  client_id   UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  refused_by  UUID NOT NULL REFERENCES users(id),
  motif       TEXT NOT NULL,                    -- opposable (US-C-07)
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_kyc_refusals_client ON kyc_refusals (client_id);

ALTER TABLE kyc_refusals ENABLE ROW LEVEL SECURITY;
ALTER TABLE kyc_refusals FORCE ROW LEVEL SECURITY;

-- Scopage tenant (identité du tenant via app_current_tenant, ADR-003)
DROP POLICY IF EXISTS tenant_isolation ON kyc_refusals;
CREATE POLICY tenant_isolation ON kyc_refusals
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- Scopage structure : l'agent ne voit que les refus des dossiers de sa structure
-- (le client est lui-même scopé par structure — 0005).
DROP POLICY IF EXISTS structure_isolation ON kyc_refusals;
CREATE POLICY structure_isolation ON kyc_refusals
  USING (
    app_current_structure() IS NULL
    OR EXISTS (
      SELECT 1 FROM clients c
      WHERE c.id = kyc_refusals.client_id
        AND c.structure_id = ANY (app_visible_structures())
    )
  )
  WITH CHECK (
    app_current_structure() IS NULL
    OR EXISTS (
      SELECT 1 FROM clients c
      WHERE c.id = kyc_refusals.client_id
        AND c.structure_id = ANY (app_visible_structures())
    )
  );

-- ---------------------------------------------------------------------------
-- 4. client_documents — index valid_until (pièces expirées → blocage US-C-06)
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_client_documents_valid_until ON client_documents (valid_until);
CREATE INDEX IF NOT EXISTS idx_client_documents_client     ON client_documents (client_id);

-- =============================================================================
-- NOTES
--  * Le parcours : prospect (en_ligne) → a_valider → pieces_demandees / valide
--    / refuse (US-C-05 → 07) ; l'activation du compte client (US-C-08) se fait
--    à la validation KYC (status prospect_qualifie → client à l'octroi).
--  * Le contrôle de gel (US-C-03) pose aml_status/aml_checked_at à
--    l'inscription ; un aml_status = 'gel' bloque le parcours (alerte de
--    conformité tracée côté sécurité — security.md §8.4).
-- =============================================================================
