-- =============================================================================
-- Migration 0096 : règles métier persistées (plan de finalisation D7)
--
-- Avant : la fenêtre « règles métier » de /bo/parametrage simulait
-- l'enregistrement (setTimeout) ; rien n'était stocké.
--
-- 1. business_rules — une règle par (clé, portée) : globale, par produit ou par
--    agence ; valeur JSONB validée par un schéma par clé côté API ; plage de
--    validité ; statut ; auteur.
-- 2. business_rule_history — historique en ajout seul de chaque changement.
-- =============================================================================

CREATE TABLE IF NOT EXISTS business_rules (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key         VARCHAR(80) NOT NULL,
  scope_type  VARCHAR(10) NOT NULL DEFAULT 'global'
              CHECK (scope_type IN ('global', 'produit', 'agence')),
  scope_id    UUID,
  value       JSONB NOT NULL,
  valid_from  DATE,
  valid_to    DATE,
  status      VARCHAR(10) NOT NULL DEFAULT 'brouillon'
              CHECK (status IN ('brouillon', 'actif', 'inactif')),
  version     INTEGER NOT NULL DEFAULT 1,
  created_by  UUID REFERENCES users(id),
  updated_by  UUID REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at  TIMESTAMPTZ,
  CONSTRAINT ck_business_rules_scope
    CHECK ((scope_type = 'global' AND scope_id IS NULL)
        OR (scope_type <> 'global' AND scope_id IS NOT NULL)),
  CONSTRAINT ck_business_rules_validity
    CHECK (valid_to IS NULL OR valid_from IS NULL OR valid_to >= valid_from)
);

-- Une seule règle vivante par clé et par portée.
CREATE UNIQUE INDEX IF NOT EXISTS business_rules_key_scope_key
  ON business_rules (key, scope_type, COALESCE(scope_id, '00000000-0000-0000-0000-000000000000'::uuid))
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_business_rules_lookup
  ON business_rules (key, status) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS business_rule_history (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id     UUID NOT NULL REFERENCES business_rules(id) ON DELETE CASCADE,
  version     INTEGER NOT NULL,
  action      VARCHAR(20) NOT NULL
              CHECK (action IN ('creation', 'modification', 'activation', 'desactivation', 'suppression')),
  value       JSONB NOT NULL,
  status      VARCHAR(10) NOT NULL,
  valid_from  DATE,
  valid_to    DATE,
  reason      TEXT,
  changed_by  UUID REFERENCES users(id),
  changed_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_business_rule_history_rule
  ON business_rule_history (rule_id, version DESC);

CREATE OR REPLACE FUNCTION business_rule_history_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'business_rule_history est en ajout seul : aucune modification.';
END;
$$;

DROP TRIGGER IF EXISTS trg_business_rule_history_immutable ON business_rule_history;
CREATE TRIGGER trg_business_rule_history_immutable
  BEFORE UPDATE ON business_rule_history
  FOR EACH ROW EXECUTE FUNCTION business_rule_history_immutable();

-- Suppression logique uniquement (deleted_at) ; l'historique reste en ajout seul.
GRANT SELECT, INSERT, UPDATE ON business_rules TO asuka_app;
GRANT SELECT, INSERT ON business_rule_history TO asuka_app;
