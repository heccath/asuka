-- =============================================================================
-- Migration 0017 — Supervision & support tracé (Sprint 20, US-P-25/26, SP20-T3)
-- -----------------------------------------------------------------------------
-- * rôle template plateforme « support » (tenant NULL) : accès limité en
--   lecture + module « support » (lire / ouvrir / cloturer) ;
-- * support_sessions : accès d'assistance limité, temporaire et entièrement
--   tracé (US-P-26) — jamais d'accès silencieux ; table sans GRANT direct à
--   asuka_app (accès exclusivement via les fonctions SECURITY DEFINER) ;
-- * app_platform_supervision : vue plateforme des opérateurs avec KPI d'usage
--   (compteurs uniquement — jamais les données métier des clients, US-P-25) ;
-- * app_platform_tenant_health : santé détaillée d'un tenant (activité,
--   jobs d'import, file de synchro) pour le monitoring (SP20-T3).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Rôle template « support » (référentiel US-P-05) + matrice RBAC
-- ---------------------------------------------------------------------------
INSERT INTO roles (tenant_id, code, name, is_template)
SELECT NULL, 'support', 'Support technique', true
WHERE NOT EXISTS (SELECT 1 FROM roles WHERE tenant_id IS NULL AND code = 'support');

-- Matrice : lecture seule sur les modules utiles à l'assistance.
INSERT INTO role_permissions (role_id, module, action)
SELECT t.id, m.module, a.action
FROM roles t
CROSS JOIN (VALUES
  ('tableau_de_bord'), ('prospects'), ('clients'), ('demandes'), ('credits'),
  ('caisse'), ('recouvrement'), ('parametrage'), ('facturation')
) AS m(module)
CROSS JOIN (VALUES ('lire')) AS a(action)
WHERE t.tenant_id IS NULL AND t.code = 'support'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- Module « support » : lecture des sessions + ouverture/clôture.
INSERT INTO role_permissions (role_id, module, action)
SELECT t.id, 'support', a.action
FROM roles t
CROSS JOIN (VALUES ('lire'), ('ouvrir'), ('cloturer')) AS a(action)
WHERE t.tenant_id IS NULL AND t.code IN ('support', 'super_admin')
ON CONFLICT (role_id, module, action) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. Sessions de support (US-P-26) — accès temporaire et tracé
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS support_sessions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  opened_by    UUID NOT NULL REFERENCES users(id),   -- agent support
  reason       VARCHAR(240) NOT NULL,                -- motif / n° de ticket
  opened_at    timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,                 -- accès limité dans le temps
  closed_at    timestamptz,
  closed_by    UUID REFERENCES users(id),
  status       VARCHAR(12) NOT NULL DEFAULT 'active' -- active / cloturee / expiree
);

CREATE INDEX IF NOT EXISTS idx_support_sessions_tenant ON support_sessions (tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_support_sessions_opened ON support_sessions (opened_by, opened_at);

-- Aucun GRANT à asuka_app : la table est uniquement accessible par les
-- fonctions SECURITY DEFINER ci-dessous (qui re-vérifient l'autorisation).

-- ---------------------------------------------------------------------------
-- 3. Garde d'autorisation : super admin OU rôle support plateforme
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_platform_is_support(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM users u
    JOIN user_roles ur ON ur.user_id = u.id
    JOIN roles r ON r.id = ur.role_id
    WHERE u.id = p_user_id
      AND u.deleted_at IS NULL
      AND u.level = 'plateforme'
      AND r.tenant_id IS NULL
      AND r.code = 'support'
  );
$$;

-- ---------------------------------------------------------------------------
-- 4. Supervision des opérateurs (US-P-25) — KPI par tenant, jamais les
--    données métier des clients (« configuration et état » uniquement).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_platform_supervision(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rows jsonb;
BEGIN
  IF NOT (app_platform_is_superadmin(p_user_id) OR app_platform_is_support(p_user_id)) THEN
    RAISE EXCEPTION 'accès supervision plateforme requis' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(jsonb_agg(row_to_json(t)::jsonb ORDER BY t.created_at DESC), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT tn.id, tn.code, tn.name, tn.country, tn.base_currency, tn.status,
           tn.created_at,
           (SELECT count(*) FROM tenant_wizard_steps w
            WHERE w.tenant_id = tn.id AND w.status = 'fait') AS wizard_done,
           (SELECT count(*) FROM tenant_wizard_steps w WHERE w.tenant_id = tn.id) AS wizard_total,
           (SELECT count(*) FROM users u WHERE u.tenant_id = tn.id AND u.deleted_at IS NULL) AS users,
           (SELECT count(*) FROM products p WHERE p.tenant_id = tn.id AND p.status = 'actif') AS products,
           (SELECT count(*) FROM structures s WHERE s.tenant_id = tn.id AND s.deleted_at IS NULL) AS structures,
           (SELECT count(*) FROM contracts c
            WHERE c.tenant_id = tn.id AND c.status = 'actif') AS contracts_actifs,
           (SELECT count(*) FROM clients cl
            WHERE cl.tenant_id = tn.id AND cl.status = 'client' AND cl.deleted_at IS NULL) AS clients,
           (SELECT coalesce(sum(amount - amount_paid), 0)
            FROM billing_invoices bi
            WHERE bi.tenant_id = tn.id AND bi.status IN ('emise', 'partielle')) AS impaye_facturation,
           (SELECT max(created_at) FROM audit_log a WHERE a.tenant_id = tn.id) AS derniere_activite
    FROM tenants tn
    WHERE tn.deleted_at IS NULL
  ) t;

  RETURN v_rows;
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Santé d'un tenant (SP20-T3 — monitoring) : activité récente, jobs
--    d'import, file de synchro, sessions support actives.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_platform_tenant_health(p_user_id uuid, p_tenant_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_health jsonb;
BEGIN
  IF NOT (app_platform_is_superadmin(p_user_id) OR app_platform_is_support(p_user_id)) THEN
    RAISE EXCEPTION 'accès supervision plateforme requis' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'tenant_id', tn.id,
    'code', tn.code,
    'status', tn.status,
    'nb_utilisateurs_actifs',
      (SELECT count(*) FROM users u WHERE u.tenant_id = tn.id AND u.status = 'actif' AND u.deleted_at IS NULL),
    'jobs_import_recents',
      coalesce((SELECT jsonb_agg(jsonb_build_object('id', j.id, 'type', j.import_type,
        'status', j.status, 'imported', j.imported_rows, 'errors', j.error_rows, 'at', j.created_at))
       FROM (SELECT * FROM import_jobs WHERE tenant_id = tn.id
             ORDER BY created_at DESC LIMIT 5) j), '[]'::jsonb),
    'sync_en_attente',
      (SELECT count(*) FROM sync_queue q WHERE q.tenant_id = tn.id AND q.status IN ('en_attente', 'en_cours')),
    'sessions_support_actives',
      (SELECT count(*) FROM support_sessions ss
       WHERE ss.tenant_id = tn.id AND ss.status = 'active' AND ss.expires_at > now()),
    'evenements_audit_7j',
      (SELECT count(*) FROM audit_log a
       WHERE a.tenant_id = tn.id AND a.created_at >= now() - interval '7 days')
  ) INTO v_health
  FROM tenants tn
  WHERE tn.id = p_tenant_id AND tn.deleted_at IS NULL;

  IF v_health IS NULL THEN
    RAISE EXCEPTION 'tenant introuvable' USING ERRCODE = '02000';
  END IF;

  RETURN v_health;
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Sessions support : ouvrir / clôturer / lister (US-P-26)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_platform_open_support_session(
  p_user_id uuid,
  p_tenant_id uuid,
  p_reason varchar,
  p_duration_minutes int DEFAULT 30
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
  v_row jsonb;
BEGIN
  IF NOT (app_platform_is_superadmin(p_user_id) OR app_platform_is_support(p_user_id)) THEN
    RAISE EXCEPTION 'accès support requis' USING ERRCODE = '42501';
  END IF;
  IF p_duration_minutes < 5 OR p_duration_minutes > 240 THEN
    RAISE EXCEPTION 'durée de session invalide (5 à 240 min)' USING ERRCODE = '22023';
  END IF;

  INSERT INTO support_sessions (tenant_id, opened_by, reason, expires_at)
  VALUES (p_tenant_id, p_user_id, p_reason, now() + make_interval(mins => p_duration_minutes))
  RETURNING id INTO v_id;

  -- Vue complète (mêmes champs que app_platform_list_support_sessions).
  SELECT to_jsonb(t) INTO v_row FROM (
    SELECT ss.id, ss.tenant_id, tn.code AS tenant_code, ss.opened_by,
           u.email AS opened_by_email, ss.reason, ss.opened_at, ss.expires_at,
           ss.closed_at, ss.status, ss.status AS status_effectif
    FROM support_sessions ss
    JOIN tenants tn ON tn.id = ss.tenant_id
    JOIN users u ON u.id = ss.opened_by
    WHERE ss.id = v_id
  ) t;

  PERFORM app_audit(
    NULL, p_user_id, 'support.session_opened', 'support_sessions',
    v_id, NULL, NULL, NULL,
    jsonb_build_object('tenant_id', p_tenant_id, 'reason', p_reason,
                       'expires_at', v_row->>'expires_at')
  );

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION app_platform_close_support_session(p_user_id uuid, p_session_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row jsonb;
BEGIN
  IF NOT (app_platform_is_superadmin(p_user_id) OR app_platform_is_support(p_user_id)) THEN
    RAISE EXCEPTION 'accès support requis' USING ERRCODE = '42501';
  END IF;

  UPDATE support_sessions
  SET status = 'cloturee', closed_at = now(), closed_by = p_user_id
  WHERE id = p_session_id AND status = 'active'
  RETURNING to_jsonb(support_sessions) INTO v_row;

  IF v_row IS NULL THEN
    RAISE EXCEPTION 'session active introuvable' USING ERRCODE = '02000';
  END IF;

  PERFORM app_audit(
    NULL, p_user_id, 'support.session_closed', 'support_sessions',
    p_session_id, NULL, NULL, NULL,
    jsonb_build_object('closed_by', p_user_id)
  );

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION app_platform_list_support_sessions(
  p_user_id uuid,
  p_tenant_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rows jsonb;
BEGIN
  IF NOT (app_platform_is_superadmin(p_user_id) OR app_platform_is_support(p_user_id)) THEN
    RAISE EXCEPTION 'accès support requis' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(jsonb_agg(row_to_json(t)::jsonb ORDER BY t.opened_at DESC), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT ss.id, ss.tenant_id, tn.code AS tenant_code, ss.opened_by,
           u.email AS opened_by_email, ss.reason, ss.opened_at, ss.expires_at,
           ss.closed_at, ss.status,
           CASE WHEN ss.status = 'active' AND ss.expires_at < now()
                THEN 'expiree' ELSE ss.status END AS status_effectif
    FROM support_sessions ss
    JOIN tenants tn ON tn.id = ss.tenant_id
    JOIN users u ON u.id = ss.opened_by
    WHERE (p_tenant_id IS NULL OR ss.tenant_id = p_tenant_id)
  ) t;

  RETURN v_rows;
END;
$$;

-- ---------------------------------------------------------------------------
-- 7. GRANTs (fonctions uniquement — la table reste hors d'atteinte directe)
-- ---------------------------------------------------------------------------
-- Contre-mesure au ALTER DEFAULT PRIVILEGES global (0002 : arwd sur toutes les
-- tables) : la table support_sessions ne doit JAMAIS être accessible en direct
-- par asuka_app — uniquement via les fonctions SECURITY DEFINER ci-dessous.
REVOKE ALL ON TABLE support_sessions FROM asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_is_support(uuid) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_supervision(uuid) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_tenant_health(uuid, uuid) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_open_support_session(uuid, uuid, varchar, int) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_close_support_session(uuid, uuid) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_list_support_sessions(uuid, uuid) TO asuka_app;
