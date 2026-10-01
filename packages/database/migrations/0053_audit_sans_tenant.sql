-- ============================================================================
-- 0053 — Audit sans tenant (suite de 0052, ADR-007)
--
-- La migration 0052 a supprimé `audit_log.tenant_id`, mais la fonction
-- `app_audit()` (migration 0003) écrivait encore dedans : l'écriture d'audit
-- était donc cassée (erreur SQL sur chaque écriture).
--
-- On remplace la fonction par une version sans tenant_id, et on supprime la
-- colonne `structure_id` du corps si elle existe (déjà absente du DDL).
--
-- La signature change (6 paramètres -> 5) : les appelants applicatifs sont mis
-- à jour dans apps/api/src/auth/service.ts.
-- ============================================================================

-- Ancienne signature (tenant) : on la supprime pour éviter l'ambiguïté.
DROP FUNCTION IF EXISTS app_audit(uuid, uuid, varchar, varchar, uuid, text);

CREATE OR REPLACE FUNCTION app_audit(
  p_user_id       uuid,
  p_action        varchar,
  p_entity_type   varchar,
  p_entity_id     uuid,
  p_terminal      text
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO audit_log (user_id, action, entity_type, entity_id, terminal)
  VALUES (p_user_id, p_action, p_entity_type, p_entity_id, p_terminal);
$$;

GRANT EXECUTE ON FUNCTION app_audit(uuid, varchar, varchar, uuid, text) TO asuka_app;
