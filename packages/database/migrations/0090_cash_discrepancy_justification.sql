-- D6 — Procédure de contrôle d'un écart de caisse : justification du superviseur
-- et trace de qui a régularisé (séparation des tâches, procès-verbal).
ALTER TABLE discrepancy_procedures
  ADD COLUMN IF NOT EXISTS justification text,
  ADD COLUMN IF NOT EXISTS resolved_by uuid REFERENCES users(id);
