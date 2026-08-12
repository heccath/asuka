-- =============================================================================
-- Migration 0015 : intégrations & imports (SP17, US-P-07 → 10, integrations.md)
--   1. integration_providers : référentiel des fournisseurs (mobile money,
--      banque, SMS, email) — données de référence, lecture pour tous les
--      tenants (pas de RLS d'isolation : catalogue partagé).
--   2. integration_configs : configuration par opérateur (sandbox d'abord,
--      mise en production après validation des tests — integrations.md §7) ;
--      les secrets sont CHIFFRÉS au niveau applicatif (AES-256-GCM) avant
--      insertion (colonne credentials jsonb — jamais de clés en clair).
--   3. import_jobs + import_errors : import de migration initiale tracé
--      (qui, quand, fichier, compteurs) avec contrôle qualité ligne à ligne
--      (aucune ligne invalide importée, rapport d'erreurs — US-P-10).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Référentiel des fournisseurs (catalogue partagé, lecture seule côté app)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS integration_providers (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code           VARCHAR(40) NOT NULL UNIQUE,        -- WAVE / ORANGE_MONEY / MTN_MOMO / SYSCOHADA_BANK / SMS_GW…
  name           VARCHAR(120) NOT NULL,
  category       VARCHAR(20) NOT NULL,               -- mobile_money / banque / sms / email
  is_aggregator  BOOLEAN NOT NULL DEFAULT false,     -- agrégateur multi-opérateurs (décision actée §8.1)
  supports_webhooks BOOLEAN NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- Données de référence (idempotent). Seuls les agrégateurs/plateformes types
-- sont listés : le catalogue peut être étendu par le super admin plateforme.
INSERT INTO integration_providers (code, name, category, is_aggregator) VALUES
  ('WAVE', 'Wave Mobile Money', 'mobile_money', false),
  ('ORANGE_MONEY', 'Orange Money', 'mobile_money', false),
  ('MTN_MOMO', 'MTN MoMo', 'mobile_money', false),
  ('AGGREGATOR', 'Agrégateur mobile money', 'mobile_money', true),
  ('BANK_WS', 'Banque — API partenaire', 'banque', false),
  ('SMS_GW', 'Passerelle SMS', 'sms', false),
  ('EMAIL_SMTP', 'SMTP transactionnel', 'email', false)
ON CONFLICT (code) DO NOTHING;

-- Référentiel partagé : lisible par tous les utilisateurs authentifiés,
-- modifiable uniquement par le rôle de migration (pas de policy d'écriture).
ALTER TABLE integration_providers ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  EXECUTE format('DROP POLICY IF EXISTS provider_read ON integration_providers');
  EXECUTE format('CREATE POLICY provider_read ON integration_providers FOR SELECT USING (true)');
END $$;

-- ---------------------------------------------------------------------------
-- 2. Configurations d'intégration par opérateur
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS integration_configs (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  provider_id           UUID NOT NULL REFERENCES integration_providers(id),
  environment           VARCHAR(12) NOT NULL DEFAULT 'sandbox', -- sandbox / production
  status                VARCHAR(12) NOT NULL DEFAULT 'configured', -- configured / tested / active / suspended
  credentials           JSONB NOT NULL DEFAULT '{}',  -- secrets CHIFFRÉS (AES-256-GCM, app layer)
  merchant_code         VARCHAR(60),                  -- numéro marchand / compte technique
  thresholds            JSONB NOT NULL DEFAULT '{}',  -- seuils par opération (min/max)
  fees                  JSONB NOT NULL DEFAULT '{}',  -- frais de transaction (qui supporte, montants)
  sandbox_validated_at  timestamptz,                  -- test sandbox réussi (integrations.md §7)
  activated_at          timestamptz,
  created_by            UUID REFERENCES users(id),
  updated_by            UUID REFERENCES users(id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, provider_id, environment)
);

CREATE INDEX IF NOT EXISTS idx_integration_configs_tenant ON integration_configs (tenant_id);

ALTER TABLE integration_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration_configs FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON integration_configs');
  EXECUTE format(
    'CREATE POLICY tenant_isolation ON integration_configs
     USING (tenant_id = app_current_tenant())
     WITH CHECK (tenant_id = app_current_tenant())'
  );
END $$;

-- ---------------------------------------------------------------------------
-- 3. Imports de migration initiale (traçabilité + contrôle qualité)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS import_jobs (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  import_type  VARCHAR(30) NOT NULL,                  -- clients / contracts / savings / tontines
  filename     VARCHAR(255) NOT NULL,
  status       VARCHAR(12) NOT NULL DEFAULT 'en_attente', -- en_attente / en_cours / termine / partiel / echec
  total_rows   INTEGER NOT NULL DEFAULT 0,
  valid_rows   INTEGER NOT NULL DEFAULT 0,
  error_rows   INTEGER NOT NULL DEFAULT 0,
  imported_rows INTEGER NOT NULL DEFAULT 0,
  report       JSONB NOT NULL DEFAULT '{}',           -- résumé (dont listes d'erreurs agrégées)
  created_by   UUID NOT NULL REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz
);

CREATE INDEX IF NOT EXISTS idx_import_jobs_tenant ON import_jobs (tenant_id);

CREATE TABLE IF NOT EXISTS import_errors (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  import_job_id UUID NOT NULL REFERENCES import_jobs(id) ON DELETE CASCADE,
  row_number    INTEGER NOT NULL,
  column_name   VARCHAR(80),
  message       TEXT NOT NULL,
  raw_row       JSONB NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_import_errors_job ON import_errors (import_job_id);

-- RLS : les imports sont tenantes (l'opérateur ne voit que ses imports).
ALTER TABLE import_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE import_jobs FORCE ROW LEVEL SECURITY;
ALTER TABLE import_errors ENABLE ROW LEVEL SECURITY;
ALTER TABLE import_errors FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
  EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON import_jobs');
  EXECUTE format(
    'CREATE POLICY tenant_isolation ON import_jobs
     USING (tenant_id = app_current_tenant())
     WITH CHECK (tenant_id = app_current_tenant())'
  );
  EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON import_errors');
  EXECUTE format(
    'CREATE POLICY tenant_isolation ON import_errors
     USING (import_job_id IN (SELECT id FROM import_jobs WHERE tenant_id = app_current_tenant()))
     WITH CHECK (import_job_id IN (SELECT id FROM import_jobs WHERE tenant_id = app_current_tenant()))'
  );
END $$;

GRANT SELECT ON integration_providers TO asuka_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON integration_configs TO asuka_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON import_jobs TO asuka_app;
GRANT SELECT, INSERT, DELETE ON import_errors TO asuka_app;
