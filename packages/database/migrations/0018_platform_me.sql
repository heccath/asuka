-- =============================================================================
-- Migration 0018 : profil du super admin plateforme (GET /api/v1/me)
--
-- Le super admin plateforme (level 'plateforme', tenant_id NULL) est invisible
-- pour la RLS tenant : users.tenant_id = app_current_tenant() avec un tenant
-- NULL → la condition NULL = NULL est fausse, la ligne ne matche jamais.
-- /api/v1/me doit pourtant renvoyer son profil (l'app web l'aiguille vers la
-- console /pf). On ajoute une fonction SECURITY DEFINER dédiée — même motif
-- que app_user_permissions (migration 0007) : l'identité est passée en
-- paramètre, aucune élévation de privilège, les données restent tenantes.
-- =============================================================================

CREATE OR REPLACE FUNCTION app_me_get(p_user_id uuid)
RETURNS TABLE (
  id             uuid,
  email          varchar,
  phone          varchar,
  level          user_level,
  status         user_status,
  mfa_enabled    boolean,
  structure_id   uuid,
  structure_name varchar,
  structure_type varchar,
  tenant_id      uuid,
  tenant_name    varchar,
  tenant_code    varchar
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.id, u.email, u.phone, u.level, u.status, u.mfa_enabled,
         u.structure_id, s.name AS structure_name, s.type AS structure_type,
         u.tenant_id, t.name AS tenant_name, t.code AS tenant_code
  FROM users u
  LEFT JOIN structures s ON s.id = u.structure_id
  LEFT JOIN tenants t ON t.id = u.tenant_id
  WHERE u.id = p_user_id
$$;

GRANT EXECUTE ON FUNCTION app_me_get(uuid) TO asuka_app;
