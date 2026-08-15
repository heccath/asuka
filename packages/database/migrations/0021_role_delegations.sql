-- =============================================================================
-- Migration 0021 : délégations par montant (P5 — point-systeme-complet.md)
--
-- « Valide selon délégation » (actors.md) : un rôle reçoit un plafond de
-- validation par action. Exemple : le rôle chef_agence peut approuver des
-- crédits jusqu'à 500 000 FCFA (au-delà : comité).
-- =============================================================================

CREATE TABLE IF NOT EXISTS role_delegations (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID NOT NULL REFERENCES tenants(id),
  role_id    UUID NOT NULL REFERENCES roles(id),
  action     VARCHAR(40) NOT NULL,               -- ex. 'credits.decider', 'caisse.encaisser'
  max_amount NUMERIC(19,2) NOT NULL CHECK (max_amount > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (role_id, action)
);

ALTER TABLE role_delegations ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_delegations FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation ON role_delegations;
CREATE POLICY tenant_isolation ON role_delegations
USING (tenant_id = app_current_tenant());

GRANT SELECT, INSERT, UPDATE, DELETE ON role_delegations TO asuka_app;
