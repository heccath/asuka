-- =============================================================================
-- asuka — Migration 0004_auth_find_user : résolution déterministe du login
--
-- `UNIQUE (tenant_id, email)` autorise le même email dans plusieurs tenants :
-- app_auth_find_user devait renvoyer une ligne ARBITRAIRE (LIMIT 1 sans ordre).
-- On ordonne par id (déterministe) et on documente la limite : le login reste
-- global (l'identifiant seul ne suffit pas à lever un doublon inter-tenants) —
-- un scope par tenant (p_tenant_id optionnel) est prévu au sprint 2.
-- =============================================================================
CREATE OR REPLACE FUNCTION app_auth_find_user(p_identifier text)
RETURNS TABLE (
  id              uuid,
  tenant_id       uuid,
  level           user_level,
  email           varchar,
  phone           varchar,
  password_hash   varchar,
  status          user_status,
  mfa_enabled     boolean,
  failed_attempts smallint,
  locked_until    timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT id, tenant_id, level, email, phone, password_hash, status, mfa_enabled,
         failed_attempts, locked_until
  FROM users
  WHERE (email = p_identifier OR phone = p_identifier)
    AND deleted_at IS NULL
  ORDER BY id
  LIMIT 1;
$$;
