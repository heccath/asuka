-- =============================================================================
-- Migration 0049 — Fuseau horaire des dates métier : UTC partout (BUG-1-002)
--
-- Problème (campagne de recette 1) : cash_operations.operation_date et
-- cash_closures.closure_date ont pour défaut CURRENT_DATE, évalué dans le
-- fuseau de la session. Le pool applicatif héritait du fuseau du serveur
-- (Europe/Paris en dev) : après minuit local, CURRENT_DATE passait au jour
-- suivant alors que les opérations écrites portaient encore la date UTC du
-- jour précédent → solde théorique de clôture = 0 (au lieu de 60 000), écart
-- fictif, PV faux ; numéro de reçu réutilisable (collision d'unicité).
--
-- Correctif :
--   1. Les défauts de colonnes passent de CURRENT_DATE à
--      (now() AT TIME ZONE 'UTC')::date — déterministe, quel que soit le
--      fuseau de la session qui insère.
--   2. Le pool applicatif (db/client.ts) épine désormais `timezone=UTC` sur
--      chaque session (hors migration — changement de code) : toutes les
--      bornes de dates SQL (aging, contentieux, KYC, clôtures) partagent la
--      même référence. L'affichage local reste du ressort du front.
-- =============================================================================

-- 1. Défauts de colonnes en UTC déterministe.
ALTER TABLE cash_operations
  ALTER COLUMN operation_date SET DEFAULT (now() AT TIME ZONE 'UTC')::date;

ALTER TABLE cash_closures
  ALTER COLUMN closure_date SET DEFAULT (now() AT TIME ZONE 'UTC')::date;

-- 2. Rattrapage des lignes déjà écrites « à la Paris » : les opérations de la
--    date courante locale (Europe/Paris) qui portent la date UTC-1 sont
--    re-datelées au jour UTC de leur horodatage de création.
UPDATE cash_operations
SET operation_date = (created_at AT TIME ZONE 'UTC')::date
WHERE operation_date <> (created_at AT TIME ZONE 'UTC')::date
  AND receipt_no IS NULL;

-- Les clôtures ne sont pas re-datées (documents signés PV) : toute clôture
-- passée reste ce qu'elle était au moment de sa validation.
