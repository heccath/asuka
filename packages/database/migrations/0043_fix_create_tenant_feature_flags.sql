-- Correctif : migration 0041 a oublié les tenant_feature_flags par défaut
-- lors de la réécriture de app_platform_create_tenant.

-- Ajout des feature flags par défaut pour les tenants déjà créés sans flags
-- (ceux créés depuis 0041 qui n'ont pas de flags).
INSERT INTO tenant_feature_flags (tenant_id, flag_key, enabled)
SELECT t.id, f.k, f.v
FROM tenants t
CROSS JOIN (VALUES
  ('multi_devises', true), ('multi_langues', true),
  ('mobile_money', true), ('hors_ligne', true), ('audit_complet', true)
) AS f(k, v)
WHERE NOT EXISTS (
  SELECT 1 FROM tenant_feature_flags tff
  WHERE tff.tenant_id = t.id AND tff.flag_key = f.k
)
ON CONFLICT DO NOTHING;

-- Met à jour la function pour inclure les feature flags à l'avenir.
CREATE OR REPLACE FUNCTION app_platform_create_tenant(
  p_created_by uuid,
  p_code varchar,
  p_name varchar,
  p_country char(2),
  p_currency char(3),
  p_admin_email varchar,
  p_admin_password_hash varchar,
  p_admin_first_name varchar DEFAULT '',
  p_admin_last_name varchar DEFAULT '',
  p_config jsonb DEFAULT '{}'
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant_id     uuid;
  v_structure_id  uuid;
  v_admin_id      uuid;
  v_roles         integer;
  v_products      integer;
BEGIN
  IF NOT app_platform_is_superadmin(p_created_by) THEN
    RAISE EXCEPTION 'super admin plateforme requis' USING ERRCODE = '42501';
  END IF;

  IF p_code IS NULL OR length(trim(p_code)) = 0 THEN
    RAISE EXCEPTION 'code tenant requis' USING ERRCODE = '22004';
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
  IF p_admin_email IS NULL OR position('@' in p_admin_email) = 0 THEN
    RAISE EXCEPTION 'email admin invalide' USING ERRCODE = '22004';
  END IF;
  IF p_admin_password_hash IS NULL OR length(p_admin_password_hash) < 20 THEN
    RAISE EXCEPTION 'mot de passe admin invalide' USING ERRCODE = '22004';
  END IF;
  IF EXISTS (SELECT 1 FROM tenants WHERE code = upper(trim(p_code))) THEN
    RAISE EXCEPTION 'code tenant déjà utilisé' USING ERRCODE = '23505';
  END IF;

  INSERT INTO tenants (code, name, country, base_currency, status, config, created_by)
  VALUES (upper(trim(p_code)), p_name, upper(trim(p_country)), upper(trim(p_currency)),
          'essai', p_config, p_created_by)
  RETURNING id INTO v_tenant_id;

  INSERT INTO structures (tenant_id, type, name)
  VALUES (v_tenant_id, 'siege', 'Siège social')
  RETURNING id INTO v_structure_id;

  INSERT INTO roles (tenant_id, code, name, is_template)
  SELECT v_tenant_id, code, name, false
  FROM roles WHERE tenant_id IS NULL AND is_template AND code <> 'support';

  INSERT INTO role_permissions (role_id, module, action)
  SELECT nr.id, rp.module, rp.action
  FROM roles tr
  JOIN role_permissions rp ON rp.role_id = tr.id
  JOIN roles nr ON nr.tenant_id = v_tenant_id AND nr.code = tr.code
  WHERE tr.tenant_id IS NULL AND tr.is_template;

  SELECT count(*) INTO v_roles FROM roles WHERE tenant_id = v_tenant_id;

  INSERT INTO users (tenant_id, structure_id, level, email, first_name, last_name, password_hash, status, created_by)
  VALUES (v_tenant_id, v_structure_id, 'operateur', lower(trim(p_admin_email)),
          trim(p_admin_first_name), trim(p_admin_last_name),
          p_admin_password_hash, 'actif', p_created_by)
  RETURNING id INTO v_admin_id;

  INSERT INTO user_roles (user_id, role_id)
  SELECT v_admin_id, id FROM roles WHERE tenant_id = v_tenant_id AND code = 'super_admin';

  INSERT INTO products (tenant_id, code, name, type, currencies, status)
  VALUES
    (v_tenant_id, 'MCI', 'Micro-crédit individuel', 'credit_individuel', ARRAY['XOF'], 'actif'),
    (v_tenant_id, 'EPN', 'Épargne nanoprog', 'epargne', ARRAY['XOF'], 'actif'),
    (v_tenant_id, 'TON', 'Tontine solidaire', 'tontine', ARRAY['XOF'], 'actif')
  ON CONFLICT DO NOTHING;

  SELECT count(*) INTO v_products FROM products WHERE tenant_id = v_tenant_id;

  INSERT INTO tenant_wizard_steps (tenant_id, step_key, status)
  SELECT v_tenant_id, s.key, 'a_faire'
  FROM (VALUES
    ('identite_localisation'), ('devises_langues'), ('structure_organisationnelle'),
    ('profils_roles'), ('catalogue_produits'), ('parametres_financiers'),
    ('integrations'), ('branding'), ('utilisateurs_initiaux'), ('import_donnees')
  ) AS s(key)
  ON CONFLICT DO NOTHING;

  -- Feature flags par défaut (config du tenant, activables en self-service).
  INSERT INTO tenant_feature_flags (tenant_id, flag_key, enabled)
  SELECT v_tenant_id, f.k, f.v
  FROM (VALUES
    ('multi_devises', true), ('multi_langues', true),
    ('mobile_money', true), ('hors_ligne', true), ('audit_complet', true)
  ) AS f(k, v);

  PERFORM app_audit(
    v_tenant_id, p_created_by, 'platform.tenant_created', 'tenants', v_tenant_id,
    NULL, NULL, NULL,
    jsonb_build_object('code', upper(trim(p_code)), 'name', p_name, 'admin_email', lower(trim(p_admin_email)))
  );

  RETURN jsonb_build_object(
    'tenant_id', v_tenant_id, 'code', upper(trim(p_code)), 'structure_id', v_structure_id, 'admin_user_id', v_admin_id,
    'roles', v_roles, 'products', v_products
  );
END;
$$;

GRANT EXECUTE ON FUNCTION app_platform_create_tenant(uuid, varchar, varchar, char, char, varchar, varchar, varchar, varchar, jsonb) TO asuka_app;
