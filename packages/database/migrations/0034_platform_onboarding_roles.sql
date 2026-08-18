-- 0034_platform_onboarding_roles.sql
-- Rôles & profils de l'opérateur (US-P-05 complément) : le super admin plateforme
-- consulte les profils provisionnés à la création (clonés depuis les templates,
-- 0014) et crée des profils personnalisés avec leurs permissions (RBAC).
-- SECURITY DEFINER : RLS FORCE contournée, autorisation app_platform_is_superadmin,
-- audit via app_audit.

-- ---------------------------------------------------------------------------
-- Liste des rôles de l'opérateur (provisionnés + personnalisés) avec permissions
-- et nombre de membres.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_platform_list_tenant_roles(
  p_user_id uuid,
  p_tenant_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rows jsonb;
BEGIN
  IF NOT app_platform_is_superadmin(p_user_id) THEN
    RAISE EXCEPTION 'super admin plateforme requis' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM tenants WHERE id = p_tenant_id AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'tenant introuvable' USING ERRCODE = 'P0002';
  END IF;

  SELECT coalesce(jsonb_agg(r ORDER BY r.code), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT r.id, r.code, r.name, r.is_template,
           coalesce(
             (SELECT jsonb_agg(jsonb_build_object('module', rp.module, 'action', rp.action)
                              ORDER BY rp.module, rp.action)
              FROM role_permissions rp WHERE rp.role_id = r.id),
             '[]'::jsonb
           ) AS permissions,
           (SELECT count(*)::int FROM user_roles ur WHERE ur.role_id = r.id) AS members
    FROM roles r
    WHERE r.tenant_id = p_tenant_id
  ) r;

  RETURN v_rows;
END;
$$;

-- ---------------------------------------------------------------------------
-- Création d'un rôle personnalisé de l'opérateur (US-P-05).
-- p_permissions : tableau [{ module, action }] vers role_permissions.
-- Les permissions doivent exister dans le référentiel (module/action connus) —
-- on valide qu'elles correspondent à au moins une permission d'un rôle de la
-- plateforme (référentiel RBAC) pour éviter l'écriture de permissions arbitraires.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_platform_create_tenant_role(
  p_user_id uuid,
  p_tenant_id uuid,
  p_code varchar,
  p_name varchar,
  p_permissions jsonb DEFAULT '[]'
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role_id uuid;
  v_row jsonb;
  v_perm jsonb;
  v_known boolean;
BEGIN
  IF NOT app_platform_is_superadmin(p_user_id) THEN
    RAISE EXCEPTION 'super admin plateforme requis' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM tenants WHERE id = p_tenant_id AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'tenant introuvable' USING ERRCODE = 'P0002';
  END IF;
  IF p_code IS NULL OR length(trim(p_code)) = 0 THEN
    RAISE EXCEPTION 'code rôle requis' USING ERRCODE = '22004';
  END IF;
  IF p_name IS NULL OR length(trim(p_name)) = 0 THEN
    RAISE EXCEPTION 'nom rôle requis' USING ERRCODE = '22004';
  END IF;
  IF p_permissions IS NULL OR jsonb_typeof(p_permissions) <> 'array' THEN
    RAISE EXCEPTION 'permissions invalides' USING ERRCODE = '22004';
  END IF;
  IF EXISTS (SELECT 1 FROM roles
             WHERE tenant_id = p_tenant_id AND code = lower(trim(p_code))) THEN
    RAISE EXCEPTION 'code rôle déjà utilisé dans cet opérateur' USING ERRCODE = '23505';
  END IF;

  -- Chaque permission demandée doit exister dans le référentiel RBAC
  -- (rôles templates de la plateforme — tenant_id NULL).
  FOR v_perm IN SELECT * FROM jsonb_array_elements(p_permissions) LOOP
    SELECT EXISTS (
      SELECT 1 FROM role_permissions rp
      JOIN roles r ON r.id = rp.role_id
      WHERE r.tenant_id IS NULL AND rp.module = v_perm->>'module'
        AND rp.action = v_perm->>'action'
    ) INTO v_known;
    IF NOT v_known THEN
      RAISE EXCEPTION 'permission inconnue dans le référentiel: % / %',
        v_perm->>'module', v_perm->>'action' USING ERRCODE = '22023';
    END IF;
  END LOOP;

  INSERT INTO roles (tenant_id, code, name, is_template)
  VALUES (p_tenant_id, lower(trim(p_code)), trim(p_name), false)
  RETURNING id INTO v_role_id;

  INSERT INTO role_permissions (role_id, module, action)
  SELECT v_role_id, perm->>'module', perm->>'action'
  FROM jsonb_array_elements(p_permissions) AS perm
  ON CONFLICT (role_id, module, action) DO NOTHING;

  SELECT to_jsonb(r) INTO v_row
  FROM (
    SELECT r.id, r.code, r.name, r.is_template,
           (SELECT jsonb_agg(jsonb_build_object('module', rp.module, 'action', rp.action))
            FROM role_permissions rp WHERE rp.role_id = r.id) AS permissions,
           0 AS members
    FROM roles r WHERE r.id = v_role_id
  ) r;

  PERFORM app_audit(
    p_tenant_id, p_user_id, 'onboarding.role_created', 'roles', v_role_id,
    NULL, NULL, NULL,
    jsonb_build_object('code', lower(trim(p_code)), 'name', trim(p_name),
                       'permissions', p_permissions)
  );
  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION app_platform_list_tenant_roles(uuid, uuid) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_create_tenant_role(uuid, uuid, varchar, varchar, jsonb) TO asuka_app;