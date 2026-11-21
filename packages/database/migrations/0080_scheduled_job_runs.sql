-- Migration 0080 : trace d'exécution du planificateur (apps/api/src/scheduler).
-- Une ligne par exécution d'une tâche périodique : nom, début, fin, statut, détail.
CREATE TABLE IF NOT EXISTS scheduled_job_runs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_name    VARCHAR(80) NOT NULL,
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status      VARCHAR(12) NOT NULL DEFAULT 'en_cours'
              CHECK (status IN ('en_cours', 'succes', 'echec', 'ignore')),
  detail      JSONB,
  deleted_at  timestamptz
);
CREATE INDEX IF NOT EXISTS idx_scheduled_job_runs_job
  ON scheduled_job_runs (job_name, started_at DESC);
-- Pas de DELETE : les traces sont conservées (soft delete uniquement).
GRANT SELECT, INSERT, UPDATE ON scheduled_job_runs TO asuka_app;
