-- =============================================================================
-- Migration 0040 : first_name / last_name obligatoires
--
-- Rend les colonnes first_name et last_name de la table users NOT NULL.
-- Les lignes existantes sans nom reçoivent une valeur par défaut vide ('').
-- =============================================================================
-- Backup des valeurs nulles pour audit (optionnel).
-- UPDATE users SET first_name = '' WHERE first_name IS NULL;
-- UPDATE users SET last_name  = '' WHERE last_name  IS NULL;

-- 1. Remplir les valeurs NULL existantes (évite la contrainte NOT NULL).
UPDATE users SET first_name = '' WHERE first_name IS NULL;
UPDATE users SET last_name  = '' WHERE last_name  IS NULL;

-- 2. Contrainte NOT NULL.
ALTER TABLE users ALTER COLUMN first_name SET NOT NULL;
ALTER TABLE users ALTER COLUMN last_name  SET NOT NULL;

-- 3. Valeurs par défaut pour les futurs INSERT (sécurité).
ALTER TABLE users ALTER COLUMN first_name SET DEFAULT '';
ALTER TABLE users ALTER COLUMN last_name  SET DEFAULT '';

-- =============================================================================
-- 4. Mettre à jour les fonctions SQL qui créent des utilisateurs
--    pour exiger first_name / last_name (plus de DEFAULT NULL).
-- =============================================================================

-- 4a. app_platform_create_user — rendre p_first_name / p_last_name obligatoires.
DROP FUNCTION IF EXISTS app_platform_create_user(uuid, varchar, varchar, varchar, varchar, varchar);
CREATE FUNCTION app_platform_create_user(
  p_operator       uuid,
  p_email          varchar,
  p_password_hash  varchar,
  p_role_code      varchar,
  p_first_name     varchar,
  p_last_name      varchar
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role_id uuid;
  v_user_id uuid;
BEGIN
  IF NOT app_platform_is_superadmin(p_operator) THEN
    RAISE EXCEPTION 'Accès console plateforme requis.' USING ERRCODE = '42501';
  END IF;
  IF p_first_name IS NULL OR trim(p_first_name) = '' THEN
    RAISE EXCEPTION 'Le prénom est requis.' USING ERRCODE = '22023';
  END IF;
  IF p_last_name IS NULL OR trim(p_last_name) = '' THEN
    RAISE EXCEPTION 'Le nom est requis.' USING ERRCODE = '22023';
  END IF;
  IF p_role_code NOT IN ('super_admin', 'support') THEN
    RAISE EXCEPTION 'Rôle plateforme invalide : %', p_role_code USING ERRCODE = '22023';
  END IF;

  SELECT id INTO v_role_id FROM roles WHERE tenant_id IS NULL AND code = p_role_code;
  IF v_role_id IS NULL THEN
    RAISE EXCEPTION 'Rôle plateforme introuvable : %', p_role_code USING ERRCODE = '22023';
  END IF;

  INSERT INTO users (tenant_id, structure_id, level, email, first_name, last_name, password_hash, status)
  VALUES (NULL, NULL, 'plateforme', lower(p_email), trim(p_first_name), trim(p_last_name), p_password_hash, 'actif')
  RETURNING id INTO v_user_id;

  INSERT INTO user_roles (user_id, role_id) VALUES (v_user_id, v_role_id);

  PERFORM app_audit(
    NULL, p_operator, 'platform.user_created', 'user', v_user_id, NULL, NULL, NULL,
    jsonb_build_object('email', lower(p_email), 'first_name', trim(p_first_name), 'last_name', trim(p_last_name), 'role', p_role_code)
  );

  RETURN v_user_id;
END;
$$;

-- 4b. app_platform_create_tenant_user — rendre p_first_name / p_last_name obligatoires.
DROP FUNCTION IF EXISTS app_platform_create_tenant_user(uuid, uuid, uuid, varchar, varchar, jsonb, varchar, varchar);
CREATE FUNCTION app_platform_create_tenant_user(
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
    SELECT us.id, us.email, us.first_name, us.last_name, us.level, us.status,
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

-- Grant des fonctions mises à jour.
GRANT EXECUTE ON FUNCTION app_platform_create_user(uuid, varchar, varchar, varchar, varchar, varchar) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_create_tenant_user(uuid, uuid, uuid, varchar, varchar, jsonb, varchar, varchar) TO asuka_app;
