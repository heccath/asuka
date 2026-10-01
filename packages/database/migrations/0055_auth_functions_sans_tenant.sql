-- ============================================================================
-- 0055 — Fonctions d'authentification sans tenant (suite de 0052, ADR-007)
--
-- La migration 0052 a supprimé la table `tenants` et les colonnes
-- `tenant_id`, mais quatre fonctions SECURITY DEFINER continuaient de lire
-- `users.tenant_id` dans leur corps. PostgreSQL ne valide le corps d'une
-- fonction qu'à l'exécution : ces fonctions échouaient donc AU MOMENT DE
-- L'APPEL, pas à la création de la migration.
--
-- Conséquences réelles avant cette migration :
--   - `app_auth_find_user`      → TOUT login échoue (colonne « tenant_id » inexistante)
--   - `app_auth_reset_password` → toute réinitialisation de mot de passe échoue
--   - l'impersonation a été supprimée avec les autres `app_platform_*` (0052)
--     alors que `auth/service.ts` l'appelle toujours.
--
-- On réécrit ces fonctions sans tenant. Le scopage STRUCTURE reste inchangé.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. app_auth_find_user — le login
--    Retour : (id, structure_id, level, email, phone, password_hash, status,
--             mfa_enabled, failed_attempts, locked_until)
--    L'ordre par id reste (migration 0004) : le login est global, et l'email
--    est désormais unique puisqu'il n'y a plus qu'un opérateur.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS app_auth_find_user(text);

CREATE FUNCTION app_auth_find_user(p_identifier text)
RETURNS TABLE (
  id              uuid,
  structure_id    uuid,
  level           user_level,
  email           varchar,
  phone           varchar,
  password_hash   varchar,
  status          user_status,
  mfa_enabled     boolean,
  failed_attempts smallint,
  locked_until    timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.id, u.structure_id, u.level, u.email, u.phone, u.password_hash,
         u.status, u.mfa_enabled, u.failed_attempts, u.locked_until
    FROM users u
   WHERE (u.email = p_identifier OR u.phone = p_identifier)
     AND u.deleted_at IS NULL
   ORDER BY u.id
   LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION app_auth_find_user(text) TO asuka_app;

-- ---------------------------------------------------------------------------
-- 2. app_auth_reset_password
--    `p_operator_id` reste : c'est l'auteur de la réinitialisation (le compte
--    lui-même par défaut). L'audit n'a plus de tenant (0053).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_auth_reset_password(
  p_user_id       uuid,
  p_password_hash varchar,
  p_operator_id   uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user users%ROWTYPE;
BEGIN
  SELECT * INTO v_user FROM users WHERE id = p_user_id FOR UPDATE;
  IF v_user.id IS NULL THEN
    RAISE EXCEPTION 'Utilisateur introuvable.' USING ERRCODE = '02000';
  END IF;

  -- Révoque les sessions actives (le nouveau mot de passe repart de zéro).
  DELETE FROM user_sessions WHERE user_id = p_user_id;
  DELETE FROM otp_codes WHERE user_id = p_user_id AND purpose = 'reset_password';

  UPDATE users SET password_hash = p_password_hash, updated_at = now() WHERE id = p_user_id;

  PERFORM app_audit(
    COALESCE(p_operator_id, p_user_id), 'auth.password_reset',
    'users', p_user_id, NULL
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Impersonation — recréée SANS tenant.
--
--    0052 a supprimé `app_platform_start/stop_impersonation` au titre de la
--    suppression des `app_platform_*`. C'était excessif : l'impersonation est
--    une fonctionnalité OPÉRATEUR (un administrateur prend un compte pour
--    diagnostiquer), pas une fonction plateforme. Seule la notion de « même
--    tenant » disparaît — il n'y a plus qu'un opérateur.
--
--    Autorisation : rôle `system` (racine) ou `super_admin` (ADR-007).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_auth_start_impersonation(
  p_operator uuid,
  p_target   uuid,
  p_motif    varchar
)
RETURNS TABLE (
  user_id        uuid,
  email          varchar,
  first_name     varchar,
  last_name      varchar,
  level          user_level,
  structure_id   uuid,
  structure_name varchar,
  role_codes     text[]
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_is_admin boolean;
  v_target   users%ROWTYPE;
BEGIN
  IF p_motif IS NULL OR btrim(p_motif) = '' THEN
    RAISE EXCEPTION 'Motif d''impersonation obligatoire.' USING ERRCODE = '22023';
  END IF;

  SELECT EXISTS (
    SELECT 1
      FROM user_roles ur
      JOIN roles r ON r.id = ur.role_id
     WHERE ur.user_id = p_operator
       AND r.code IN ('system', 'super_admin')
  ) INTO v_is_admin;

  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Seul un administrateur de l''opérateur peut ouvrir une session d''impersonation.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_target FROM users WHERE id = p_target;
  IF v_target.id IS NULL THEN
    RAISE EXCEPTION 'Compte cible introuvable.' USING ERRCODE = '22023';
  END IF;
  IF v_target.id = p_operator THEN
    RAISE EXCEPTION 'Impossible de s''impersonner soi-même.' USING ERRCODE = '22023';
  END IF;
  IF v_target.status <> 'actif' THEN
    RAISE EXCEPTION 'Le compte cible doit être actif.' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
    SELECT u.id, u.email, u.first_name, u.last_name, u.level,
           u.structure_id, s.name,
           COALESCE(
             (array_agg(r.code ORDER BY r.code) FILTER (WHERE r.code IS NOT NULL))::text[],
             '{}'::text[]
           )
      FROM users u
      LEFT JOIN structures s ON s.id = u.structure_id
      LEFT JOIN user_roles ur ON ur.user_id = u.id
      LEFT JOIN roles r ON r.id = ur.role_id
     WHERE u.id = p_target
     GROUP BY u.id, u.email, u.first_name, u.last_name, u.level, u.structure_id, s.name;

  PERFORM app_audit(
    p_operator, 'auth.impersonation_started', 'user', p_target, NULL
  );
END;
$$;

CREATE OR REPLACE FUNCTION app_auth_stop_impersonation(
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
    p_operator, 'auth.impersonation_stopped', 'user', p_target, NULL
  );
END;
$$;

GRANT EXECUTE ON FUNCTION app_auth_start_impersonation(uuid, uuid, varchar) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_auth_stop_impersonation(uuid, uuid, varchar) TO asuka_app;
