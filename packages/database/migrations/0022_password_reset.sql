-- =============================================================================
-- Migration 0022 : réinitialisation de mot de passe (P7/E7)
--
-- Mise à jour du hash par le flux « mot de passe oublié » : SECURITY DEFINER
-- (la requête publique n'a pas de tenant posé), révocation des sessions
-- actives et audit tracé.
-- =============================================================================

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
    v_user.tenant_id, COALESCE(p_operator_id, p_user_id), 'auth.password_reset',
    'users', p_user_id, NULL, v_user.structure_id,
    jsonb_build_object('status', v_user.status),
    jsonb_build_object('reset', true)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION app_auth_reset_password(uuid, varchar, uuid) TO asuka_app;
