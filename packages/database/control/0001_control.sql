-- =============================================================================
-- Registre « asuka_control » — phase 2 du plan ERP global (ADR-008, PLAN-P1-registre)
--
-- Base séparée, sans aucune donnée métier : elle ne fait que le lien entre le
-- slug d'une IMF et sa base PostgreSQL, et trace les exécutions de migration.
-- Appliquée par scripts/control-migrate.mjs à ASUKA_CONTROL_URL — PAS par
-- scripts/migrate.mjs, qui cible les bases d'IMF.
-- =============================================================================

CREATE TABLE IF NOT EXISTS establishments (
  slug           text PRIMARY KEY CHECK (slug ~ '^[a-z0-9]([a-z0-9-]{1,30}[a-z0-9])?$'),
  database_name  text NOT NULL UNIQUE,
  display_name   text NOT NULL,
  status         text NOT NULL DEFAULT 'essai'
                   CHECK (status IN ('essai', 'actif', 'suspendu', 'ferme')),
  schema_version text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS migration_runs (
  id          bigserial PRIMARY KEY,
  slug        text NOT NULL REFERENCES establishments(slug) ON DELETE CASCADE,
  migration   text NOT NULL,
  result      text NOT NULL CHECK (result IN ('ok', 'ko')),
  error       text,
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_migration_runs_slug ON migration_runs (slug, started_at DESC);

-- `updated_at` suit toute modification de la ligne (statut, version de schéma).
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_establishments_updated_at ON establishments;
CREATE TRIGGER trg_establishments_updated_at
  BEFORE UPDATE ON establishments
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
