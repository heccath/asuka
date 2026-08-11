-- =============================================================================
-- asuka — Migration 0003_auth : socle d'authentification (SP1-T3, security.md §2)
--
--  * users : verrouillage après échecs répétés + dernière connexion ;
--  * user_sessions : jetons émis (jti) révocables à distance (US-P-12 :
--    désactivation d'un utilisateur → sessions révoquées) ;
--  * fonctions SECURITY DEFINER : le login a lieu AVANT la pose du tenant —
--    le RLS (tenant_id = app_current_tenant()) empêcherait de retrouver
--    l'utilisateur par email/téléphone depuis le rôle asuka_app.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. users : verrouillage + historique de connexion
-- ---------------------------------------------------------------------------
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS failed_attempts SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS locked_until   timestamptz,
  ADD COLUMN IF NOT EXISTS last_login_at  timestamptz;

-- ---------------------------------------------------------------------------
-- 2. user_sessions : session jetons (révocation à distance)
--    Sans tenant_id : pas de RLS (cohérent avec otp_codes) — le scopage est
--    applicatif (le middleware vérifie la session du jeton courant).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_sessions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_jti   VARCHAR(64) NOT NULL UNIQUE,          -- identifiant du jeton JWT
  ip          VARCHAR(45),                          -- IPv4/IPv6 (historique §2)
  user_agent  VARCHAR(255),
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz                           -- non NULL = session révoquée
);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions (user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON user_sessions TO asuka_app;

-- ---------------------------------------------------------------------------
-- 3. Fonctions SECURITY DEFINER (login avant pose du tenant)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_auth_find_user(p_identifier text)
RETURNS TABLE (
  id              uuid,
  tenant_id       uuid,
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
  SELECT id, tenant_id, level, email, phone, password_hash, status, mfa_enabled,
         failed_attempts, locked_until
  FROM users
  WHERE (email = p_identifier OR phone = p_identifier)
    AND deleted_at IS NULL
  LIMIT 1;
$$;

-- Comptabilise un échec ; verrouille après MAX_FAILED_ATTEMPTS (5) pour 15 min.
-- Renvoie le nouveau locked_until (NULL si pas encore verrouillé) — les
-- constantes sont alignées sur apps/api/src/auth/service.ts.
CREATE OR REPLACE FUNCTION app_auth_record_failure(p_user_id uuid)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_locked_until timestamptz := NULL;
BEGIN
  UPDATE users
     SET failed_attempts = failed_attempts + 1,
         locked_until = CASE
           WHEN failed_attempts + 1 >= 5 THEN now() + interval '15 minutes'
           ELSE locked_until
         END
   WHERE id = p_user_id
   RETURNING locked_until INTO v_locked_until;
  RETURN v_locked_until;
END;
$$;

-- Réinitialise le compteur et horodate la connexion réussie.
CREATE OR REPLACE FUNCTION app_auth_record_success(p_user_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE users
     SET failed_attempts = 0, locked_until = NULL, last_login_at = now()
   WHERE id = p_user_id;
$$;

-- ---------------------------------------------------------------------------
-- 4. app_audit : écriture d'audit hors contexte tenant (login pré-tenant) —
--    audit_log est en écriture seule (security.md §3) et scopé RLS.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_audit(
  p_tenant_id    uuid,
  p_user_id      uuid,
  p_action       varchar,
  p_entity_type  varchar,
  p_entity_id    uuid,
  p_terminal     text
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO audit_log (tenant_id, user_id, action, entity_type, entity_id, terminal)
  VALUES (p_tenant_id, p_user_id, p_action, p_entity_type, p_entity_id, p_terminal);
$$;

-- =============================================================================
-- NOTES
--  * Les constantes de sécurité (5 échecs / 15 min) sont dupliquées dans le
--    service applicatif — garder les deux en phase (voir src/auth/service.ts).
--  * user_sessions n'a pas de RLS : le jeton est la preuve d'authenticité, et
--    l'accès est contrôlé au niveau middleware (session du jeton courant).
--  * Les fonctions sont SECURITY DEFINER mais restreignent search_path
--    (public, pg_temp) pour éviter tout détournement de type.
-- =============================================================================
