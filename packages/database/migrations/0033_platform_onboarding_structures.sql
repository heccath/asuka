-- 0033_platform_onboarding_structures.sql
-- Complément finalisation opérateur (US-P-04) : le super admin plateforme crée
-- les agences / points de service d'un opérateur depuis la console plateforme.
-- La structure siège est déjà provisionnée à la création du tenant (0014) ;
-- ces agences servent de rattachement aux utilisateurs de l'opérateur (US-P-05).
-- SECURITY DEFINER : RLS FORCE contournée, autorisation app_platform_is_superadmin,
-- audit via app_audit.

CREATE OR REPLACE FUNCTION app_platform_create_tenant_structure(
  p_user_id uuid,
  p_tenant_id uuid,
  p_name varchar,
  p_type varchar DEFAULT 'agence',
  p_zone varchar DEFAULT NULL,
  p_parent_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_structure_id uuid;
  v_parent_id uuid;
  v_row jsonb;
  v_type_valid boolean;
BEGIN
  IF NOT app_platform_is_superadmin(p_user_id) THEN
    RAISE EXCEPTION 'super admin plateforme requis' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM tenants WHERE id = p_tenant_id AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'tenant introuvable' USING ERRCODE = 'P0002';
  END IF;
  IF p_name IS NULL OR length(trim(p_name)) = 0 THEN
    RAISE EXCEPTION 'nom de structure requis' USING ERRCODE = '22004';
  END IF;
  SELECT p_type IN ('siege','agence','point_de_service')
  INTO v_type_valid;
  IF NOT v_type_valid THEN
    RAISE EXCEPTION 'type de structure invalide' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM structures
             WHERE tenant_id = p_tenant_id AND name = trim(p_name) AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'une structure de ce nom existe déjà dans cet opérateur' USING ERRCODE = '23505';
  END IF;

  -- Parent par défaut : la structure siège de l'opérateur (sinon l'agence serait
  -- hors de l'arbre visible et inutilisable — RLS 0005).
  IF p_parent_id IS NULL THEN
    SELECT id INTO v_parent_id FROM structures
    WHERE tenant_id = p_tenant_id AND type = 'siege' AND deleted_at IS NULL
    ORDER BY created_at LIMIT 1;
  ELSE
    v_parent_id := p_parent_id;
  END IF;
  IF v_parent_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM structures
                     WHERE id = v_parent_id AND tenant_id = p_tenant_id) THEN
    RAISE EXCEPTION 'structure parente inconnue ou hors tenant' USING ERRCODE = '22023';
  END IF;

  INSERT INTO structures (tenant_id, parent_id, type, name, zone)
  VALUES (p_tenant_id, v_parent_id, p_type::structure_type, trim(p_name), trim(p_zone))
  RETURNING id INTO v_structure_id;

  SELECT to_jsonb(s) INTO v_row
  FROM (
    SELECT id, parent_id, type, name, zone
    FROM structures WHERE id = v_structure_id
  ) s;

  PERFORM app_audit(
    p_tenant_id, p_user_id, 'onboarding.structure_created', 'structures', v_structure_id,
    NULL, NULL, NULL,
    jsonb_build_object('name', trim(p_name), 'type', p_type, 'zone', trim(p_zone))
  );
  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION app_platform_create_tenant_structure(uuid, uuid, varchar, varchar, varchar, uuid) TO asuka_app;