-- ============================================================================
-- 0060 — Audit : restaurer before / after / structure (correctif de 0053)
--
-- La migration 0053 a réduit `app_audit()` à 5 paramètres pour supprimer le
-- tenant. Au passage, elle a retiré trois paramètres qui n'avaient RIEN à
-- voir avec le multi-tenant :
--
--   p_structure_id  → la structure (agence) qui est l'affaire de l'opérateur
--   p_before        → l'état avant, exigé par security.md §3
--   p_after         → l'état après
--
-- Les COLONNES existent toujours dans `audit_log` (`structure_id`, `before`,
-- `after`, `impersonated_by`) — seule l'écriture avait disparu. Conséquence :
-- TOUTES les écritures d'audit de l'API perdaient le diff d'état, et
-- repository.ts (qui appelle auditWrite) documentait des `before`/`after`
-- sans plus jamais les voir en base. La traçabilité métier était amputée
-- sans que ce soit nécessaire au passage à l'opérateur unique.
--
-- On rétablit une signature à 9 paramètres : tenant en moins, tout le reste
-- conservé. `structure_id` et `impersonated_by` sont dérivés du contexte de
-- requête par la fonction elle-même (comme le fait `app_current_structure()`),
-- ce qui évite au code applicatif de les passer.
-- ============================================================================

DROP FUNCTION IF EXISTS app_audit(uuid, varchar, varchar, uuid, text);

CREATE OR REPLACE FUNCTION app_audit(
  p_user_id     uuid,
  p_action      varchar,
  p_entity_type varchar,
  p_entity_id   uuid,
  p_terminal    text,
  p_before      jsonb DEFAULT NULL,
  p_after       jsonb DEFAULT NULL
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO audit_log (
    user_id, action, entity_type, entity_id, terminal,
    before, after, structure_id, impersonated_by
  )
  VALUES (
    p_user_id, p_action, p_entity_type, p_entity_id, p_terminal,
    p_before, p_after,
    app_current_structure(),
    app_current_impersonator()
  );
$$;

GRANT EXECUTE ON FUNCTION app_audit(uuid, varchar, varchar, uuid, text, jsonb, jsonb) TO asuka_app;
