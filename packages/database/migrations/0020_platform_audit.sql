-- =============================================================================
-- Migration 0020 : journal d'audit plateforme (super admin)
--
-- Vue trans-tenant du journal d'audit (audit_log) pour le super admin — les
-- lignes plateforme (tenant NULL) et celles de tous les opérateurs. Fonction
-- SECURITY DEFINER (même motif que 0014/0019) : l'opérateur est passé en
-- paramètre et re-vérifié via app_platform_is_superadmin.
-- =============================================================================

CREATE OR REPLACE FUNCTION app_platform_list_audit(
  p_operator  uuid,
  p_tenant_code varchar DEFAULT NULL,
  p_limit     int DEFAULT 100
)
RETURNS TABLE (
  id          bigint,
  action      varchar,
  entity_type varchar,
  entity_id   uuid,
  actor_email varchar,
  tenant_code varchar,
  terminal    varchar,
  created_at  timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT app_platform_is_superadmin(p_operator) THEN
    RAISE EXCEPTION 'Accès console plateforme requis.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT a.id, a.action, a.entity_type, a.entity_id, u.email AS actor_email,
           t.code AS tenant_code, a.terminal, a.created_at
    FROM audit_log a
    LEFT JOIN users u ON u.id = a.user_id
    LEFT JOIN tenants t ON t.id = a.tenant_id
    WHERE (p_tenant_code IS NULL OR t.code = p_tenant_code)
    ORDER BY a.id DESC
    LIMIT LEAST(p_limit, 500);
END;
$$;

GRANT EXECUTE ON FUNCTION app_platform_list_audit(uuid, varchar, int) TO asuka_app;
