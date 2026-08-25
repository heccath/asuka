-- =============================================================================
-- Migration 0039 : noms des utilisateurs (first_name / last_name)
--
-- Les listes d'utilisateurs (web bo/utilisateurs, pf/utilisateurs) affichaient
-- uniquement l'email. Cette migration ajoute des colonnes first_name / last_name
-- à la table users et met à jour toutes les fonctions SQL SECURITY DEFINER qui
-- listent ou créent des utilisateurs pour inclure ces champs.
-- =============================================================================

-- 1. Nouvelles colonnes (nullable — données existantes non affectées).
ALTER TABLE users ADD COLUMN IF NOT EXISTS first_name varchar(80);
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_name  varchar(80);

-- 2. app_me_get : profil de l'utilisateur connecté — ajoute first_name, last_name.
DROP FUNCTION IF EXISTS app_me_get(uuid);
CREATE FUNCTION app_me_get(p_user_id uuid)
RETURNS TABLE (
  id             uuid,
  email          varchar,
  phone          varchar,
  first_name     varchar,
  last_name      varchar,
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
  SELECT u.id, u.email, u.phone, u.first_name, u.last_name,
         u.level, u.status, u.mfa_enabled,
         u.structure_id, s.name AS structure_name, s.type AS structure_type,
         u.tenant_id, t.name AS tenant_name, t.code AS tenant_code
  FROM users u
  LEFT JOIN structures s ON s.id = u.structure_id
  LEFT JOIN tenants t ON t.id = u.tenant_id
  WHERE u.id = p_user_id
$$;

-- 3. app_platform_list_users : tous les utilisateurs plateforme — ajoute first/last_name.
DROP FUNCTION IF EXISTS app_platform_list_users(uuid);
CREATE FUNCTION app_platform_list_users(p_operator uuid)
RETURNS TABLE (
  id          uuid,
  email       varchar,
  phone       varchar,
  first_name  varchar,
  last_name   varchar,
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
    SELECT u.id, u.email, u.phone, u.first_name, u.last_name,
           u.level, u.status, u.tenant_id, t.code,
           COALESCE((array_agg(r.code ORDER BY r.code) FILTER (WHERE r.code IS NOT NULL))::text[], '{}'::text[])
    FROM users u
    LEFT JOIN tenants t ON t.id = u.tenant_id
    LEFT JOIN user_roles ur ON ur.user_id = u.id
    LEFT JOIN roles r ON r.id = ur.role_id
    GROUP BY u.id, u.email, u.phone, u.first_name, u.last_name,
             u.level, u.status, u.tenant_id, t.code;
END;
$$;

-- 4. app_platform_create_user : crée un compte plateforme — ajoute p_first_name, p_last_name.
DROP FUNCTION IF EXISTS app_platform_create_user(uuid, varchar, varchar, varchar);
CREATE FUNCTION app_platform_create_user(
  p_operator       uuid,
  p_email          varchar,
  p_password_hash  varchar,
  p_role_code      varchar,
  p_first_name     varchar DEFAULT NULL,
  p_last_name      varchar DEFAULT NULL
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

  INSERT INTO users (tenant_id, structure_id, level, email, first_name, last_name, password_hash, status)
  VALUES (NULL, NULL, 'plateforme', lower(p_email), p_first_name, p_last_name, p_password_hash, 'actif')
  RETURNING id INTO v_user_id;

  INSERT INTO user_roles (user_id, role_id) VALUES (v_user_id, v_role_id);

  PERFORM app_audit(
    NULL, p_operator, 'platform.user_created', 'user', v_user_id, NULL, NULL, NULL,
    jsonb_build_object('email', lower(p_email), 'first_name', p_first_name, 'last_name', p_last_name, 'role', p_role_code)
  );

  RETURN v_user_id;
END;
$$;

-- 5. app_platform_list_tenant_users : utilisateurs d'un opérateur — ajoute first/last_name.
DROP FUNCTION IF EXISTS app_platform_list_tenant_users(uuid, uuid);
CREATE FUNCTION app_platform_list_tenant_users(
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

  SELECT coalesce(jsonb_agg(u ORDER BY u.created_at), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT us.id, us.email, us.first_name, us.last_name,
           us.level, us.status, us.last_login_at, us.created_at,
           st.name AS structure_name, st.type AS structure_type,
           coalesce(
             (SELECT jsonb_agg(r.code ORDER BY r.code)
              FROM user_roles ur JOIN roles r ON r.id = ur.role_id
              WHERE ur.user_id = us.id),
             '[]'::jsonb
           ) AS roles
    FROM users us
    LEFT JOIN structures st ON st.id = us.structure_id
    WHERE us.tenant_id = p_tenant_id AND us.deleted_at IS NULL
  ) u;

  RETURN v_rows;
END;
$$;

-- 6. app_platform_create_tenant_user : crée un utilisateur opérateur — ajoute p_first_name, p_last_name.
DROP FUNCTION IF EXISTS app_platform_create_tenant_user(uuid, uuid, uuid, varchar, varchar, jsonb);
CREATE FUNCTION app_platform_create_tenant_user(
  p_user_id uuid,
  p_tenant_id uuid,
  p_structure_id uuid,
  p_email varchar,
  p_password_hash varchar,
  p_role_codes jsonb,
  p_first_name varchar DEFAULT NULL,
  p_last_name  varchar DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid;
  v_role_count integer;
  v_codes text[];
  v_row jsonb;
BEGIN
  IF NOT app_platform_is_superadmin(p_user_id) THEN
    RAISE EXCEPTION 'super admin plateforme requis' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM tenants WHERE id = p_tenant_id AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'tenant introuvable' USING ERRCODE = 'P0002';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM structures WHERE id = p_structure_id AND tenant_id = p_tenant_id) THEN
    RAISE EXCEPTION 'structure inconnue ou hors tenant' USING ERRCODE = '22023';
  END IF;
  IF p_email IS NULL OR position('@' in p_email) = 0 THEN
    RAISE EXCEPTION 'email invalide' USING ERRCODE = '22004';
  END IF;
  IF p_password_hash IS NULL OR length(p_password_hash) < 20 THEN
    RAISE EXCEPTION 'mot de passe invalide' USING ERRCODE = '22004';
  END IF;
  IF p_role_codes IS NULL OR jsonb_typeof(p_role_codes) <> 'array' OR jsonb_array_length(p_role_codes) = 0 THEN
    RAISE EXCEPTION 'au moins un rôle requis' USING ERRCODE = '22004';
  END IF;
  IF EXISTS (SELECT 1 FROM users WHERE tenant_id = p_tenant_id AND email = lower(trim(p_email)) AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'email déjà utilisé dans cet opérateur' USING ERRCODE = '23505';
  END IF;

  SELECT array_agg(elem) INTO v_codes
  FROM jsonb_array_elements_text(p_role_codes) AS t(elem);

  SELECT count(*) INTO v_role_count
  FROM roles
  WHERE tenant_id = p_tenant_id AND code = ANY(v_codes);
  IF v_role_count <> cardinality(v_codes) THEN
    RAISE EXCEPTION 'rôle inconnu dans cet opérateur' USING ERRCODE = '22023';
  END IF;

  INSERT INTO users (tenant_id, structure_id, level, email, first_name, last_name, password_hash, status, created_by)
  VALUES (p_tenant_id, p_structure_id, 'operateur', lower(trim(p_email)), p_first_name, p_last_name, p_password_hash, 'actif', p_user_id)
  RETURNING id INTO v_user_id;

  INSERT INTO user_roles (user_id, role_id)
  SELECT v_user_id, id FROM roles
  WHERE tenant_id = p_tenant_id AND code = ANY(v_codes);

  SELECT to_jsonb(u) INTO v_row
  FROM (
    SELECT us.id, us.email, us.first_name, us.last_name, us.level, us.status,
           (SELECT jsonb_agg(r.code ORDER BY r.code)
            FROM user_roles ur JOIN roles r ON r.id = ur.role_id
            WHERE ur.user_id = us.id) AS roles
    FROM users us WHERE us.id = v_user_id
  ) u;

  PERFORM app_audit(
    p_tenant_id, p_user_id, 'onboarding.user_created', 'user', v_user_id,
    NULL, NULL, NULL, jsonb_build_object('email', lower(trim(p_email)), 'first_name', p_first_name, 'last_name', p_last_name, 'roles', p_role_codes)
  );
  RETURN v_row;
END;
$$;

-- Grant des fonctions mises à jour.
GRANT EXECUTE ON FUNCTION app_me_get(uuid) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_list_users(uuid) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_create_user(uuid, varchar, varchar, varchar, varchar, varchar) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_list_tenant_users(uuid, uuid) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_create_tenant_user(uuid, uuid, uuid, varchar, varchar, jsonb, varchar, varchar) TO asuka_app;
