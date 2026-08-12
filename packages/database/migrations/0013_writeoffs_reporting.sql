-- =============================================================================
-- asuka — Migration 0013 : radiation & reporting (Sprint 14–15, US-O-31,
-- US-C-42, US-O-37 → 40).
-- Le DDL 0001 couvre déjà arrears, collection_actions, reschedulings,
-- litigation_cases/events/costs, write_offs, report_definitions et
-- report_runs ; la RLS des tables enfants est posée par la migration 0005
-- (scopage par parent).
--
-- 1. Radiation (US-O-31) : statut explicite (proposee → validee / rejetee),
--    motif obligatoire, écriture comptable de sortie + suivi hors bilan ;
-- 2. Reporting (US-O-37 → 40) : index de performance sur report_runs et
--    arrière-plan pour la planification (next_run_at) ;
-- 3. RLS : report_runs (0005 §3.2) déjà couvert — complément report_definitions.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Radiation — statut + motif (US-O-31)
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE write_off_status AS ENUM ('proposee', 'validee', 'rejetee');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE write_offs
  ADD COLUMN IF NOT EXISTS status  write_off_status NOT NULL DEFAULT 'proposee',
  ADD COLUMN IF NOT EXISTS reason  TEXT,
  ADD COLUMN IF NOT EXISTS rejected_by UUID REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS rejected_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_write_offs_status ON write_offs (status);

-- ---------------------------------------------------------------------------
-- 2. Reporting — planification & traçabilité (US-O-38)
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE report_periodicity AS ENUM ('quotidien', 'hebdomadaire', 'mensuel', 'a_la_demande');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE report_definitions
  ADD COLUMN IF NOT EXISTS periodicity report_periodicity NOT NULL DEFAULT 'mensuel',
  ADD COLUMN IF NOT EXISTS next_run_at timestamptz,
  ADD COLUMN IF NOT EXISTS enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS format VARCHAR(10) NOT NULL DEFAULT 'csv'; -- csv / xlsx / pdf

CREATE INDEX IF NOT EXISTS idx_report_runs_definition
  ON report_runs (definition_id, run_at DESC);

-- ---------------------------------------------------------------------------
-- 3. RLS — report_definitions (tenant, pattern 0002 §3.1)
-- ---------------------------------------------------------------------------
ALTER TABLE report_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE report_definitions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON report_definitions;
CREATE POLICY tenant_isolation ON report_definitions
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- =============================================================================
-- NOTES
--  * write_offs est une table enfant scopée par contrat (0005 §3.2) : la
--    double validation (US-O-31) exige 2 approbateurs distincts + OTP ;
--    l'écriture de radiation est postée via le moteur comptable
--    (source_type = 'write_off', D 651 | C 411) et la créance radiée reste
--    suivie hors bilan (off_balance_since + statut contrat 'radie').
--  * Le recouvrement post-radiation est encaissé en produits exceptionnels
--    (D caisse | C 771, source_type = 'write_off_recovery').
--  * report_definitions porte la période (quotidien/hebdo/mensuel) et
--    next_run_at pour l'horloge de planification (US-O-38) ; chaque
--    génération est archivée dans report_runs (params + file_ref).
-- =============================================================================
