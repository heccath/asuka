-- 0032_platform_onboarding_finalize.sql
-- Finalisation de la configuration d'un opérateur depuis la console plateforme
-- (US-P-01 → 06, complément) : après la création (0014), le super admin
-- plateforme peut :
--   - mettre à jour la configuration d'un tenant (identité, pays, devise) ;
--   - lister et créer les utilisateurs initiaux de l'opérateur (comptes) ;
--   - lister et créer le catalogue de produits de l'opérateur (produits).
-- Toutes les fonctions sont SECURITY DEFINER : la RLS FORCE du tenant est
-- contournée (le super admin plateforme n'a pas de tenant), l'autorisation
-- est vérifiée via app_platform_is_superadmin et l'audit via app_audit.

-- ---------------------------------------------------------------------------
-- Mise à jour de la configuration d'un tenant (US-P-01 — complément).
-- Le code reste immuable (clé d'identification, référencée partout).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_platform_update_tenant(
  p_user_id uuid,
  p_tenant_id uuid,
  p_name varchar,
  p_country char(2),
  p_currency char(3),
  p_config jsonb DEFAULT '{}'
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row jsonb;
BEGIN
  IF NOT app_platform_is_superadmin(p_user_id) THEN
    RAISE EXCEPTION 'super admin plateforme requis' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM tenants WHERE id = p_tenant_id AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'tenant introuvable' USING ERRCODE = 'P0002';
  END IF;
  IF p_name IS NULL OR length(trim(p_name)) = 0 THEN
    RAISE EXCEPTION 'nom tenant requis' USING ERRCODE = '22004';
  END IF;
  IF p_country IS NULL OR length(trim(p_country)) <> 2 THEN
    RAISE EXCEPTION 'pays requis (ISO 3166, 2 lettres)' USING ERRCODE = '22004';
  END IF;
  IF p_currency IS NULL OR length(trim(p_currency)) <> 3 THEN
    RAISE EXCEPTION 'devise requise (ISO 4217, 3 lettres)' USING ERRCODE = '22004';
  END IF;

  UPDATE tenants
  SET name = trim(p_name),
      country = upper(trim(p_country)),
      base_currency = upper(trim(p_currency)),
      config = CASE WHEN p_config = '{}'::jsonb THEN config ELSE p_config END,
      updated_at = now()
  WHERE id = p_tenant_id
  RETURNING to_jsonb(tenants) INTO v_row;

  PERFORM app_audit(
    p_tenant_id, p_user_id, 'onboarding.tenant_updated', 'tenant', p_tenant_id,
    NULL, NULL, NULL, jsonb_build_object('code', v_row->>'code', 'name', v_row->>'name')
  );
  RETURN v_row;
END;
$$;

-- ---------------------------------------------------------------------------
-- Liste des utilisateurs d'un opérateur (comptes initiaux — US-P-05 complément).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_platform_list_tenant_users(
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
    SELECT us.id, us.email, us.level, us.status, us.last_login_at, us.created_at,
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

-- ---------------------------------------------------------------------------
-- Création d'un utilisateur de l'opérateur (comptes initiaux — US-P-05).
-- Le mot de passe est haché côté API (bcrypt), jamais transmis en clair ici.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_platform_create_tenant_user(
  p_user_id uuid,
  p_tenant_id uuid,
  p_structure_id uuid,
  p_email varchar,
  p_password_hash varchar,
  p_role_codes jsonb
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

  INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status, created_by)
  VALUES (p_tenant_id, p_structure_id, 'operateur', lower(trim(p_email)), p_password_hash, 'actif', p_user_id)
  RETURNING id INTO v_user_id;

  INSERT INTO user_roles (user_id, role_id)
  SELECT v_user_id, id FROM roles
  WHERE tenant_id = p_tenant_id AND code = ANY(v_codes);

  SELECT to_jsonb(u) INTO v_row
  FROM (
    SELECT us.id, us.email, us.level, us.status,
           (SELECT jsonb_agg(r.code ORDER BY r.code)
            FROM user_roles ur JOIN roles r ON r.id = ur.role_id
            WHERE ur.user_id = us.id) AS roles
    FROM users us WHERE us.id = v_user_id
  ) u;

  PERFORM app_audit(
    p_tenant_id, p_user_id, 'onboarding.user_created', 'user', v_user_id,
    NULL, NULL, NULL, jsonb_build_object('email', lower(trim(p_email)), 'roles', p_role_codes)
  );
  RETURN v_row;
END;
$$;

-- ---------------------------------------------------------------------------
-- Liste du catalogue produits d'un opérateur (US-P-06 complément).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_platform_list_tenant_products(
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

  SELECT coalesce(jsonb_agg(p ORDER BY p.code), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT pr.id, pr.code, pr.name, pr.type, pr.status, pr.currencies,
           coalesce(
             (SELECT jsonb_object_agg(pp.key, pp.value)
              FROM product_parameters pp WHERE pp.product_id = pr.id),
             '{}'::jsonb
           ) AS params,
           coalesce(
             (SELECT jsonb_agg(jsonb_build_object(
                'fee_type', pf.fee_type, 'mode', pf.mode,
                'value', pf.value, 'imputation', pf.imputation)
              ORDER BY pf.fee_type)
              FROM product_fees pf WHERE pf.product_id = pr.id),
             '[]'::jsonb
           ) AS fees
    FROM products pr
    WHERE pr.tenant_id = p_tenant_id
  ) p;

  RETURN v_rows;
END;
$$;

-- ---------------------------------------------------------------------------
-- Création d'un produit de l'opérateur (US-P-06 complément).
-- p_params : objet { cle: valeur } vers product_parameters.
-- p_fees   : tableau [{ fee_type, mode, value, imputation }] vers product_fees.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_platform_create_tenant_product(
  p_user_id uuid,
  p_tenant_id uuid,
  p_code varchar,
  p_name varchar,
  p_type varchar,
  p_currency char(3),
  p_params jsonb DEFAULT '{}',
  p_fees jsonb DEFAULT '[]'
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_product_id uuid;
  v_row jsonb;
  v_fee jsonb;
  v_type_valid boolean;
BEGIN
  IF NOT app_platform_is_superadmin(p_user_id) THEN
    RAISE EXCEPTION 'super admin plateforme requis' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM tenants WHERE id = p_tenant_id AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'tenant introuvable' USING ERRCODE = 'P0002';
  END IF;
  IF p_code IS NULL OR length(trim(p_code)) = 0 THEN
    RAISE EXCEPTION 'code produit requis' USING ERRCODE = '22004';
  END IF;
  IF p_name IS NULL OR length(trim(p_name)) = 0 THEN
    RAISE EXCEPTION 'nom produit requis' USING ERRCODE = '22004';
  END IF;
  SELECT p_type IN ('credit_individuel','credit_groupe','credit_micro_entreprise',
                    'epargne','tontine','compose')
  INTO v_type_valid;
  IF NOT v_type_valid THEN
    RAISE EXCEPTION 'type de produit invalide' USING ERRCODE = '22023';
  END IF;
  IF p_currency IS NULL OR length(trim(p_currency)) <> 3 THEN
    RAISE EXCEPTION 'devise requise (ISO 4217, 3 lettres)' USING ERRCODE = '22004';
  END IF;
  IF EXISTS (SELECT 1 FROM products WHERE tenant_id = p_tenant_id AND code = upper(trim(p_code))) THEN
    RAISE EXCEPTION 'code produit déjà utilisé' USING ERRCODE = '23505';
  END IF;

  INSERT INTO products (tenant_id, code, name, type, currencies, status)
  VALUES (p_tenant_id, upper(trim(p_code)), trim(p_name), p_type::product_type,
          ARRAY[upper(trim(p_currency))], 'actif')
  RETURNING id INTO v_product_id;

  INSERT INTO product_parameters (product_id, key, value)
  SELECT v_product_id, kv.key, kv.value
  FROM jsonb_each(p_params) AS kv(key, value)
  ON CONFLICT (product_id, key) DO NOTHING;

  FOR v_fee IN SELECT * FROM jsonb_array_elements(p_fees) LOOP
    INSERT INTO product_fees (product_id, fee_type, mode, value, imputation)
    VALUES (v_product_id,
            (v_fee->>'fee_type'),
            coalesce((v_fee->>'mode'), 'pourcentage'),
            (coalesce((v_fee->>'value')::numeric, 0)),
            coalesce((v_fee->>'imputation'), 'client'))
    ON CONFLICT (product_id, fee_type) DO NOTHING;
  END LOOP;

  SELECT to_jsonb(p) INTO v_row
  FROM (
    SELECT pr.id, pr.code, pr.name, pr.type, pr.status, pr.currencies,
           (SELECT jsonb_object_agg(pp.key, pp.value)
            FROM product_parameters pp WHERE pp.product_id = pr.id) AS params,
           (SELECT jsonb_agg(jsonb_build_object(
              'fee_type', pf.fee_type, 'mode', pf.mode,
              'value', pf.value, 'imputation', pf.imputation)
            ORDER BY pf.fee_type)
            FROM product_fees pf WHERE pf.product_id = pr.id) AS fees
    FROM products pr WHERE pr.id = v_product_id
  ) p;

  PERFORM app_audit(
    p_tenant_id, p_user_id, 'onboarding.product_created', 'products', v_product_id,
    NULL, NULL, NULL, jsonb_build_object('code', upper(trim(p_code)), 'type', p_type)
  );
  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION app_platform_update_tenant(uuid, uuid, varchar, char, char, jsonb) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_list_tenant_users(uuid, uuid) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_create_tenant_user(uuid, uuid, uuid, varchar, varchar, jsonb) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_list_tenant_products(uuid, uuid) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_create_tenant_product(uuid, uuid, varchar, varchar, varchar, char, jsonb, jsonb) TO asuka_app;
