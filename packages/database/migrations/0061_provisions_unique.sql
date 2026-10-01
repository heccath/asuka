-- ============================================================================
-- 0061 — Contrainte UNIQUE de `provisions` sur (period, category)
--
-- Correctif de 0052 (ADR-007).
--
-- L'index `provisions (period, category)` a disparu avec le
-- `DROP COLUMN tenant_id CASCADE`. Il ne restait que la clé primaire sur
-- `id` — plus aucune unicité métier.
--
-- Effet réel : `computeProvisions()` (src/accounting/closing.ts) fait
--     INSERT ... ON CONFLICT (period, category) DO UPDATE
-- PostgreSQL répondait `42P10: there is no unique or exclusion constraint
-- matching the ON CONFLICT specification`. Toute clôture mensuelle avec
-- provisions échouait — la fonctionnalité était hors service depuis 0052.
--
-- On rétablit la contrainte SANS tenant : il n'y a plus qu'un opérateur,
-- donc (period, category) suffit à identifier une provision.
-- ============================================================================
CREATE UNIQUE INDEX IF NOT EXISTS provisions_period_category_key
  ON provisions (period, category);