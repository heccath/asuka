-- ============================================================================
-- 0059 — Suppression de l'ancienne surcharge d'app_audit (10 paramètres)
--
-- 0053 a créé la version sans tenant (5 paramètres) mais n'a pas supprimé
-- la version à 10 paramètres introduite par la migration 0006 : son DROP
-- visait la signature à 6 arguments. Les deux coexistaient.
--
-- Celle à 10 paramètres écrit dans `audit_log.tenant_id`, colonne supprimée
-- par 0052 : un appel hérité échouerait en SQL. Aucun appelant ne l'utilise
-- (le code applicatif appelle la version à 5 paramètres, cf.
-- src/auth/service.ts et src/db/audit.ts) — on la supprime pour lever la
-- dernière référence au tenant dans le schéma vivant.
-- ============================================================================
DROP FUNCTION IF EXISTS app_audit(
  uuid, uuid, varchar, varchar, uuid, text, uuid, jsonb, jsonb, uuid
);
