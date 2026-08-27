-- =============================================================================
-- Migration 0044 : alias camelCase pour firstName/lastName dans les fonctions
-- plateforme qui listent/créent des utilisateurs d'opérateur.
--
-- Contexte : la liste des comptes de l'opérateur (GET /api/v1/platform/tenants/:id/users)
-- affichait "—" pour Nom/Prénom après création d'un opérateur ou d'un compte :
--   - SQL retournait first_name / last_name (snake_case) via jsonb_agg
--   - Frontend ApiTenantUser attend firstName / lastName (camelCase)
-- Résultat : r.firstName === undefined → colonne "—".
-- Cette migration aligne le JSON sur l'interface web (firstName/lastName).
-- =============================================================================

-- 1. app_platform_list_tenant_users : retourner firstName/lastName + garder
--    les autres clés snake_case déjà attendues par le front (last_login_at, etc.)
--    pour ne pas casser la compatibilité.
DROP FUNCTION IF EXISTS app_platform_list_tenant_users(uuid, uuid);
CREATE OR REPLACE FUNCTION app_platform_list_tenant_users(
  p_user_id uuid,
  p_tenant_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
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
    SELECT us.id,
           us.email,
           us.first_name AS "firstName",
           us.last_name  AS "lastName",
           us.level,
           us.status,
           us.last_login_at,
           us.created_at,
           st.name AS structure_name,
           st.type AS structure_type,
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

GRANT EXECUTE ON FUNCTION app_platform_list_tenant_users(uuid, uuid) TO asuka_app;

-- 2. app_platform_create_tenant_user (8 args, jsonb) : retourner firstName/lastName
--    en camelCase pour que POST /api/v1/platform/tenants/:id/users renvoie
--    directement l'utilisateur créé avec ses noms (évite un refresh).
DROP FUNCTION IF EXISTS app_platform_create_tenant_user(uuid, uuid, uuid, varchar, varchar, jsonb, varchar, varchar);
CREATE OR REPLACE FUNCTION app_platform_create_tenant_user(
  p_user_id uuid,
  p_tenant_id uuid,
  p_structure_id uuid,
  p_email varchar,
  p_password_hash varchar,
  p_role_codes jsonb,
  p_first_name varchar,
  p_last_name  varchar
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
  IF p_first_name IS NULL OR trim(p_first_name) = '' THEN
    RAISE EXCEPTION 'Le prénom est requis.' USING ERRCODE = '22023';
  END IF;
  IF p_last_name IS NULL OR trim(p_last_name) = '' THEN
    RAISE EXCEPTION 'Le nom est requis.' USING ERRCODE = '22023';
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
  VALUES (p_tenant_id, p_structure_id, 'operateur', lower(trim(p_email)), trim(p_first_name), trim(p_last_name), p_password_hash, 'actif', p_user_id)
  RETURNING id INTO v_user_id;

  INSERT INTO user_roles (user_id, role_id)
  SELECT v_user_id, id FROM roles
  WHERE tenant_id = p_tenant_id AND code = ANY(v_codes);

  SELECT to_jsonb(u) INTO v_row
  FROM (
    SELECT us.id,
           us.email,
           us.first_name AS "firstName",
           us.last_name  AS "lastName",
           us.level,
           us.status,
           (SELECT jsonb_agg(r.code ORDER BY r.code)
            FROM user_roles ur JOIN roles r ON r.id = ur.role_id
            WHERE ur.user_id = us.id) AS roles
    FROM users us WHERE us.id = v_user_id
  ) u;

  PERFORM app_audit(
    p_tenant_id, p_user_id, 'onboarding.user_created', 'user', v_user_id,
    NULL, NULL, NULL, jsonb_build_object('email', lower(trim(p_email)), 'first_name', trim(p_first_name), 'last_name', trim(p_last_name), 'roles', p_role_codes)
  );
  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION app_platform_create_tenant_user(uuid, uuid, uuid, varchar, varchar, jsonb, varchar, varchar) TO asuka_app;

-- Nettoyage de l'ancienne surcharge 6 args (character varying[]) obsolète depuis 0040
-- Elle n'est plus appelée par l'API (8 args jsonb) mais laissons-la pour compatibilité
-- ou supprimons-la pour éviter la confusion. On la garde mais on s'assure que
-- la version 8 args est bien la référence.
-- DROP FUNCTION IF EXISTS app_platform_create_tenant_user(uuid, uuid, uuid, varchar, varchar, character varying[]) ;
