-- =============================================================================
-- Migration 0019 : gestion des utilisateurs par le super admin plateforme
--
-- Plan RG-1/RG-2/RG-3 : le super admin (seul) gère les comptes de toute la
-- plateforme — y compris la désactivation d'un DG. La doctrine soft-delete du
-- repo (audit immuable, aucun DELETE physique sur users : l'audit_log référence
-- users.id) impose une désactivation DÉFINITIVE : status 'desactive' +
-- révocation des sessions + audit motivé. Le compte ne peut plus se connecter
-- (auth.service.ts rejette les statuts non 'actif').
--
-- Fonctions SECURITY DEFINER (même motif que 0014) : l'opérateur est passé en
-- paramètre et re-vérifié via app_platform_is_superadmin.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Liste de tous les utilisateurs de la plateforme (tous tenants + plateforme)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_platform_list_users(p_operator uuid)
RETURNS TABLE (
  id          uuid,
  email       varchar,
  phone       varchar,
  level       user_level,
  status      user_status,
  tenant_id   uuid,
  tenant_code varchar,
  role_codes  text[]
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
    SELECT u.id, u.email, u.phone, u.level, u.status, u.tenant_id, t.code,
           COALESCE((array_agg(r.code ORDER BY r.code) FILTER (WHERE r.code IS NOT NULL))::text[], '{}'::text[])
    FROM users u
    LEFT JOIN tenants t ON t.id = u.tenant_id
    LEFT JOIN user_roles ur ON ur.user_id = u.id
    LEFT JOIN roles r ON r.id = ur.role_id
    GROUP BY u.id, u.email, u.phone, u.level, u.status, u.tenant_id, t.code;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Création d'un compte plateforme (super_admin | support), sans tenant
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_platform_create_user(
  p_operator       uuid,
  p_email          varchar,
  p_password_hash  varchar,
  p_role_code      varchar
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_operator_ok boolean;
  v_role_id uuid;
  v_user_id uuid;
BEGIN
  IF NOT app_platform_is_superadmin(p_operator) THEN
    RAISE EXCEPTION 'Accès console plateforme requis.' USING ERRCODE = '42501';
  END IF;
  IF p_role_code NOT IN ('super_admin', 'support') THEN
    RAISE EXCEPTION 'Rôle plateforme invalide : %', p_role_code USING ERRCODE = '22023';
  END IF;

  SELECT id INTO v_role_id FROM roles WHERE tenant_id IS NULL AND code = p_role_code;
  IF v_role_id IS NULL THEN
    RAISE EXCEPTION 'Rôle plateforme introuvable : %', p_role_code USING ERRCODE = '22023';
  END IF;

  INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
  VALUES (NULL, NULL, 'plateforme', lower(p_email), p_password_hash, 'actif')
  RETURNING id INTO v_user_id;

  INSERT INTO user_roles (user_id, role_id) VALUES (v_user_id, v_role_id);

  PERFORM app_audit(
    NULL, p_operator, 'platform.user_created', 'user', v_user_id, NULL, NULL, NULL,
    jsonb_build_object('email', lower(p_email), 'role', p_role_code)
  );

  RETURN v_user_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Désactivation définitive d'un utilisateur (RG-2/RG-3)
--    - seul le super admin peut le faire ;
--    - interdiction de se désactiver soi-même ;
--    - motif obligatoire (traçabilité opposable) ;
--    - révocation des sessions actives.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_platform_disable_user(
  p_operator uuid,
  p_user_id  uuid,
  p_motif    varchar
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_target users%ROWTYPE;
BEGIN
  IF NOT app_platform_is_superadmin(p_operator) THEN
    RAISE EXCEPTION 'Accès console plateforme requis.' USING ERRCODE = '42501';
  END IF;
  IF p_operator = p_user_id THEN
    RAISE EXCEPTION 'Impossible de désactiver son propre compte (RG-3).' USING ERRCODE = '22023';
  END IF;
  IF p_motif IS NULL OR btrim(p_motif) = '' THEN
    RAISE EXCEPTION 'Motif de désactivation obligatoire (RG-2).' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_target FROM users WHERE id = p_user_id FOR UPDATE;
  IF v_target.id IS NULL THEN
    RAISE EXCEPTION 'Utilisateur introuvable.' USING ERRCODE = '22023';
  END IF;

  -- Révocation des sessions actives (le compte ne peut plus appeler l'API).
  DELETE FROM user_sessions WHERE user_id = p_user_id;
  DELETE FROM otp_codes WHERE user_id = p_user_id;

  UPDATE users SET status = 'desactive', updated_at = now() WHERE id = p_user_id;

  PERFORM app_audit(
    v_target.tenant_id, p_operator, 'platform.user_disabled', 'user', p_user_id, NULL, NULL,
    jsonb_build_object('email', v_target.email, 'status', v_target.status),
    jsonb_build_object('motif', p_motif, 'status', 'desactive')
  );
END;
$$;

GRANT EXECUTE ON FUNCTION app_platform_list_users(uuid) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_create_user(uuid, varchar, varchar, varchar) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_disable_user(uuid, uuid, varchar) TO asuka_app;
