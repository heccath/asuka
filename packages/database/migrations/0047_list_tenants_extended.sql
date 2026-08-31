-- =============================================================================
-- Migration 0047 : app_platform_list_tenants retourne les nouveaux champs 0046
--
-- La fonction SECURITY DEFINER app_platform_list_tenants (0014) ne retournait
-- que id, code, name, country, base_currency, status, created_at, wizard_done,
-- wizard_total. On ajoute les colonnes 0046 pour que la console /pf/operateurs
-- et la page /bo/parametrage puissent afficher les infos étendues.
-- =============================================================================

DROP FUNCTION IF EXISTS app_platform_list_tenants(uuid);
CREATE OR REPLACE FUNCTION app_platform_list_tenants(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenants jsonb;
BEGIN
  IF NOT app_platform_is_superadmin(p_user_id) THEN
    RAISE EXCEPTION 'super admin plateforme requis' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(jsonb_agg(row_to_json(t)::jsonb ORDER BY t.created_at DESC), '[]'::jsonb)
  INTO v_tenants
  FROM (
    SELECT tn.id, tn.code, tn.name, tn.country, tn.base_currency, tn.status,
           tn.created_at,
           tn.legal_name, tn.sigle, tn.registration_number, tn.tax_id,
           tn.license_number, tn.license_date, tn.incorporation_date,
           tn.headquarters_address, tn.city, tn.region, tn.postal_code,
           tn.contact_phone, tn.contact_email, tn.website,
           tn.director_name, tn.director_email,
           tn.display_name, tn.logo_url, tn.logo_dark_url, tn.favicon_url,
           tn.primary_color, tn.secondary_color,
           (SELECT count(*) FROM tenant_wizard_steps w
            WHERE w.tenant_id = tn.id AND w.status = 'fait') AS wizard_done,
           (SELECT count(*) FROM tenant_wizard_steps w WHERE w.tenant_id = tn.id) AS wizard_total,
           (SELECT count(*) FROM users u WHERE u.tenant_id = tn.id AND u.deleted_at IS NULL) AS users,
           (SELECT count(*) FROM products p WHERE p.tenant_id = tn.id) AS products,
           (SELECT count(*) FROM structures s WHERE s.tenant_id = tn.id AND s.deleted_at IS NULL) AS structures
    FROM tenants tn
    WHERE tn.deleted_at IS NULL
  ) t;

  RETURN v_tenants;
END;
$$;

GRANT EXECUTE ON FUNCTION app_platform_list_tenants(uuid) TO asuka_app;
