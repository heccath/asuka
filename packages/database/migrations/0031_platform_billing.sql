-- =============================================================================
-- Migration 0031 : facturation plateforme (vue super admin, US-P-19 → 21)
--
-- Fonction SECURITY DEFINER : liste les factures de TOUS les opérateurs avec
-- le code/nom du tenant + sommes agrégées (CA abonnements, impayés). Le super
-- admin voit la facturation consolidée sans les données métier des clients.
-- =============================================================================

CREATE OR REPLACE FUNCTION app_platform_list_invoices(
  p_user_id uuid,
  p_period varchar DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rows jsonb;
BEGIN
  IF NOT app_platform_is_superadmin(p_user_id) AND NOT app_platform_is_support(p_user_id) THEN
    RAISE EXCEPTION 'super admin plateforme requis' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(jsonb_agg(row_to_json(x) ORDER BY x.period DESC, x.tenant_code), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT bi.id, bi.tenant_id, t.code AS tenant_code, t.name AS tenant_name,
           to_char(bi.period, 'YYYY-MM') AS period,
           bi.amount, bi.amount_paid, bi.status
    FROM billing_invoices bi
    JOIN tenants t ON t.id = bi.tenant_id
    WHERE (p_period IS NULL OR to_char(bi.period, 'YYYY-MM') = p_period)
  ) x;

  RETURN jsonb_build_object(
    'invoices', v_rows,
    'totals', (
      SELECT jsonb_build_object(
        'ca_abonnements', coalesce(sum(bi.amount), 0),
        'factures_emises', count(*),
        'factures_impayees', count(*) FILTER (WHERE bi.status IN ('emise', 'partielle') AND bi.amount > bi.amount_paid),
        'total_impaye', coalesce(sum(bi.amount - bi.amount_paid) FILTER (WHERE bi.amount > bi.amount_paid), 0)
      )
      FROM billing_invoices bi
      JOIN tenants t ON t.id = bi.tenant_id
      WHERE (p_period IS NULL OR to_char(bi.period, 'YYYY-MM') = p_period)
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION app_platform_list_invoices(uuid, varchar) TO asuka_app;
