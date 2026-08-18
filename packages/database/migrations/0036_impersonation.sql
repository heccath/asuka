-- =============================================================================
-- Migration 0036 : impersonation (agir en tant qu'un autre compte)
--
-- Le compte system (racine seedé en prod, 0035) et les super admins plateforme
-- peuvent se connecter en tant que n'importe quel compte ; un super admin
-- opérateur (rôle super_admin de SON tenant) peut se connecter en tant que les
-- comptes de son opérateur. Chaque action effectuée sous impersonation est
-- tracée : audit_log.impersonated_by porte l'acteur réel (celui qui a ouvert
-- la session d'impersonation), tandis que user_id reste l'utilisateur au nom
-- duquel l'action est faite (le contexte RLS / le compte de la session).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Schéma : colonnes d'impersonation
-- ---------------------------------------------------------------------------

-- Session : user_id = compte impersonné ; impersonator_id = acteur réel
-- (NULL pour une session normale).
ALTER TABLE user_sessions
  ADD COLUMN IF NOT EXISTS impersonator_id UUID REFERENCES users(id);

CREATE INDEX IF NOT EXISTS idx_user_sessions_impersonator
  ON user_sessions (impersonator_id) WHERE impersonator_id IS NOT NULL;

-- Audit : l'acteur réel de l'action (NULL = action directe de user_id).
ALTER TABLE audit_log
  ADD COLUMN IF NOT EXISTS impersonated_by UUID REFERENCES users(id);

-- ---------------------------------------------------------------------------
-- 2. Contexte d'impersonation (SESSION, jamais le client)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_set_current_impersonator(p_user_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT set_config('app.impersonator_id', p_user_id::text, true);
$$;

CREATE OR REPLACE FUNCTION app_current_impersonator()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT NULLIF(current_setting('app.impersonator_id', true), '')::uuid;
$$;

-- ---------------------------------------------------------------------------
-- 3. app_audit étendu (10 arguments) : p_impersonated_by explicite, sinon
--    l'acteur d'impersonation du contexte de session. DROP d'abord
--    (changement de signature — 0006 définissait la version à 9 arguments).
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS app_audit(uuid, uuid, varchar, varchar, uuid, text, uuid, jsonb, jsonb);
CREATE OR REPLACE FUNCTION app_audit(
  p_tenant_id       uuid,
  p_user_id         uuid,
  p_action          varchar,
  p_entity_type     varchar,
  p_entity_id       uuid,
  p_terminal        text,
  p_structure_id    uuid DEFAULT NULL,
  p_before          jsonb DEFAULT NULL,
  p_after           jsonb DEFAULT NULL,
  p_impersonated_by uuid DEFAULT NULL
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO audit_log (tenant_id, structure_id, user_id, action, entity_type, entity_id, before, after, terminal, impersonated_by)
  VALUES (p_tenant_id, p_structure_id, p_user_id, p_action, p_entity_type, p_entity_id, p_before, p_after, p_terminal,
          COALESCE(p_impersonated_by, app_current_impersonator()));
$$;

-- ---------------------------------------------------------------------------
-- 4. Ouverture d'une session d'impersonation (SECURITY DEFINER)
--    p_operator : l'acteur réel (le compte qui ouvre la session).
--    p_target    : le compte impersonné.
--    Règles :
--      * system / super admin plateforme → n'importe quel compte ;
--      * super admin opérateur → comptes de SON tenant uniquement ;
--      * cible active, jamais l'acteur lui-même ;
--      * motif obligatoire (traçabilité opposable).
--    Retourne les claims de la cible (tid/sid/lvl) pour signer le jeton.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_platform_start_impersonation(
  p_operator uuid,
  p_target   uuid,
  p_motif    varchar
)
RETURNS TABLE (
  user_id       uuid,
  email         varchar,
  level         user_level,
  tenant_id     uuid,
  tenant_code   varchar,
  structure_id  uuid,
  structure_name varchar,
  role_codes    text[]
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_operator_tenant uuid;
  v_operator_is_platform boolean;
  v_operator_is_tenant_admin boolean;
  v_target_row users%ROWTYPE;
BEGIN
  IF p_motif IS NULL OR btrim(p_motif) = '' THEN
    RAISE EXCEPTION 'Motif d''impersonation obligatoire.' USING ERRCODE = '22023';
  END IF;

  SELECT u.tenant_id INTO v_operator_tenant FROM users u WHERE u.id = p_operator;
  IF v_operator_tenant IS NULL THEN
    -- Compte plateforme (system / super admin) : accès à tous les comptes.
    v_operator_is_platform := app_platform_is_superadmin(p_operator);
    v_operator_is_tenant_admin := false;
    IF NOT v_operator_is_platform THEN
      RAISE EXCEPTION 'Accès console plateforme requis.' USING ERRCODE = '42501';
    END IF;
  ELSE
    -- Compte opérateur : super admin de SON tenant uniquement.
    v_operator_is_platform := false;
    SELECT EXISTS (
      SELECT 1
      FROM user_roles ur
      JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = p_operator AND r.tenant_id = v_operator_tenant AND r.code = 'super_admin'
    ) INTO v_operator_is_tenant_admin;
    IF NOT v_operator_is_tenant_admin THEN
      RAISE EXCEPTION 'Seul le super admin de l''opérateur peut ouvrir une session d''impersonation.' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT * INTO v_target_row FROM users WHERE id = p_target;
  IF v_target_row.id IS NULL THEN
    RAISE EXCEPTION 'Compte cible introuvable.' USING ERRCODE = '22023';
  END IF;
  IF v_target_row.id = p_operator THEN
    RAISE EXCEPTION 'Impossible de s''impersonner soi-même.' USING ERRCODE = '22023';
  END IF;
  IF v_target_row.status <> 'actif' THEN
    RAISE EXCEPTION 'Le compte cible doit être actif.' USING ERRCODE = '22023';
  END IF;

  -- Un admin opérateur ne peut impersonner que les comptes de SON tenant.
  IF NOT v_operator_is_platform
     AND (v_target_row.tenant_id IS NULL OR v_target_row.tenant_id <> v_operator_tenant) THEN
    RAISE EXCEPTION 'Compte hors de votre opérateur.' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
    SELECT u.id, u.email, u.level, u.tenant_id, t.code,
           u.structure_id, s.name,
           COALESCE((array_agg(r.code ORDER BY r.code) FILTER (WHERE r.code IS NOT NULL))::text[], '{}'::text[])
    FROM users u
    LEFT JOIN tenants t ON t.id = u.tenant_id
    LEFT JOIN structures s ON s.id = u.structure_id
    LEFT JOIN user_roles ur ON ur.user_id = u.id
    LEFT JOIN roles r ON r.id = ur.role_id
    WHERE u.id = p_target
    GROUP BY u.id, u.email, u.level, u.tenant_id, t.code, u.structure_id, s.name;

  PERFORM app_audit(
    v_target_row.tenant_id, p_operator, 'auth.impersonation_started', 'user', p_target,
    NULL, NULL, NULL, jsonb_build_object('motif', p_motif)
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Fin d'une session d'impersonation (SECURITY DEFINER)
--    Révoque la session courante et trace l'acteur réel.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_platform_stop_impersonation(
  p_operator uuid,
  p_target   uuid,
  p_jti      varchar
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE user_sessions
     SET revoked_at = now()
   WHERE token_jti = p_jti AND user_id = p_target;

  PERFORM app_audit(
    (SELECT tenant_id FROM users WHERE id = p_target),
    p_operator, 'auth.impersonation_stopped', 'user', p_target,
    NULL, NULL, NULL, jsonb_build_object('jti', p_jti)
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Désactivation d'un compte : révoque AUSSI les impersonations qu'il a
--    ouvertes (impersonator_id = p_user_id) — ses sessions « en tant que »
--    prennent fin immédiatement. Surcharge de 0035 (garde system inchangée).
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
  v_is_system boolean;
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

  SELECT EXISTS (
    SELECT 1 FROM user_roles ur
    JOIN roles r ON r.id = ur.role_id
    WHERE ur.user_id = p_user_id AND r.tenant_id IS NULL AND r.code = 'system'
  ) INTO v_is_system;
  IF v_is_system THEN
    RAISE EXCEPTION 'Le compte system (racine) ne peut pas être désactivé.' USING ERRCODE = '22023';
  END IF;

  -- Révocation des sessions actives ET des impersonations ouvertes par ce compte.
  DELETE FROM user_sessions WHERE user_id = p_user_id OR impersonator_id = p_user_id;
  DELETE FROM otp_codes WHERE user_id = p_user_id;

  UPDATE users SET status = 'desactive', updated_at = now() WHERE id = p_user_id;

  PERFORM app_audit(
    v_target.tenant_id, p_operator, 'platform.user_disabled', 'user', p_user_id, NULL, NULL,
    jsonb_build_object('email', v_target.email, 'status', v_target.status),
    jsonb_build_object('motif', p_motif, 'status', 'desactive')
  );
END;
$$;

GRANT EXECUTE ON FUNCTION app_platform_start_impersonation(uuid, uuid, varchar) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_stop_impersonation(uuid, uuid, varchar) TO asuka_app;