-- Ajoute first_name / last_name à la fonction d'impersonation pour affichage côté front.
-- La fonction retourne maintenant les noms de la cible.

DROP FUNCTION IF EXISTS app_platform_start_impersonation(uuid, uuid, varchar);

CREATE OR REPLACE FUNCTION app_platform_start_impersonation(
  p_operator uuid,
  p_target   uuid,
  p_motif    varchar
)
RETURNS TABLE (
  user_id       uuid,
  email         varchar,
  first_name    varchar,
  last_name     varchar,
  level         user_level,
  tenant_id     uuid,
  tenant_code   varchar,
  structure_id  uuid,
  structure_name varchar,
  role_codes    text[]
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_operator_tenant uuid;
  v_operator_is_platform boolean;
  v_operator_is_tenant_admin boolean;
  v_target_row users%ROWTYPE;
BEGIN
  IF p_motif IS NULL OR btrim(p_motif) = '' THEN
    RAISE EXCEPTION 'Motif d''impersonation obligatoire.' USING ERRCODE = '22023';
  END IF;

  SELECT u.tenant_id INTO v_operator_tenant FROM users u WHERE u.id = p_operator;
  IF v_operator_tenant IS NULL THEN
    v_operator_is_platform := app_platform_is_superadmin(p_operator);
    v_operator_is_tenant_admin := false;
    IF NOT v_operator_is_platform THEN
      RAISE EXCEPTION 'Accès console plateforme requis.' USING ERRCODE = '42501';
    END IF;
  ELSE
    v_operator_is_platform := false;
    SELECT EXISTS (
      SELECT 1
      FROM user_roles ur
      JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = p_operator AND r.tenant_id = v_operator_tenant AND r.code = 'super_admin'
    ) INTO v_operator_is_tenant_admin;
    IF NOT v_operator_is_tenant_admin THEN
      RAISE EXCEPTION 'Seul le super admin de l''opérateur peut ouvrir une session d''impersonation.' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT * INTO v_target_row FROM users WHERE id = p_target;
  IF v_target_row.id IS NULL THEN
    RAISE EXCEPTION 'Compte cible introuvable.' USING ERRCODE = '22023';
  END IF;
  IF v_target_row.id = p_operator THEN
    RAISE EXCEPTION 'Impossible de s''impersonner soi-même.' USING ERRCODE = '22023';
  END IF;

  IF v_target_row.status <> 'actif' THEN
    RAISE EXCEPTION 'Le compte cible doit être actif.' USING ERRCODE = '22023';
  END IF;

  IF NOT v_operator_is_platform
     AND (v_target_row.tenant_id IS NULL OR v_target_row.tenant_id <> v_operator_tenant) THEN
    RAISE EXCEPTION 'Compte hors de votre opérateur.' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
    SELECT u.id, u.email, u.first_name, u.last_name, u.level, u.tenant_id, t.code,
           u.structure_id, s.name,
           COALESCE((array_agg(r.code ORDER BY r.code) FILTER (WHERE r.code IS NOT NULL))::text[], '{}'::text[])
    FROM users u
    LEFT JOIN tenants t ON t.id = u.tenant_id
    LEFT JOIN structures s ON s.id = u.structure_id
    LEFT JOIN user_roles ur ON ur.user_id = u.id
    LEFT JOIN roles r ON r.id = ur.role_id
    WHERE u.id = p_target
    GROUP BY u.id, u.email, u.first_name, u.last_name, u.level, u.tenant_id, t.code, u.structure_id, s.name;

  PERFORM app_audit(
    v_target_row.tenant_id, p_operator, 'auth.impersonation_started', 'user', p_target,
    NULL, NULL, NULL, jsonb_build_object('motif', p_motif)
  );
END;
$$;

-- Revoke/re-grant after signature change
REVOKE ALL ON FUNCTION app_platform_start_impersonation(uuid, uuid, varchar) FROM asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_start_impersonation(uuid, uuid, varchar) TO asuka_app;
