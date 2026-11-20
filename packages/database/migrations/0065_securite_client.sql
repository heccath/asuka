-- =============================================================================
-- Migration 0065 : sécurité de l'espace client et unicité des identifiants
--   (docs/plan-conformite.md : V-01, V-02, V-03, V-10 ; décision RG n°2 de
--   docs/plan-rg-decisions.md : unicité stricte du téléphone client)
--
-- 1. Unicité — clients.phone, users.email, users.phone.
--    La migration 0052 (opérateur unique) avait emporté les contraintes
--    UNIQUE (tenant_id, …) via `DROP COLUMN tenant_id CASCADE`. On NE pose PAS
--    l'index sur une base dont on n'a pas inspecté les collisions : le bloc DO
--    ci-dessous échoue en LISTANT les doublons. Il faut alors les résoudre
--    (fusion de fiches, délégation / mandataire, clôture) puis relancer.
-- 2. client_sessions — sessions clientes serveur (jti), pour la révocation.
-- 3. app_client_find_by_phone — plus de LIMIT 1 silencieux sur un identifiant
--    d'authentification : la fonction rend TOUTES les lignes, l'appelant refuse
--    tout résultat ambigu.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Rapport de doublons puis index uniques partiels
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_clients text;
  v_emails  text;
  v_phones  text;
BEGIN
  SELECT string_agg(phone || ' (' || n || ' fiches)', ', ' ORDER BY phone)
    INTO v_clients
    FROM (SELECT phone, count(*) AS n FROM clients
           WHERE deleted_at IS NULL AND phone IS NOT NULL AND phone <> ''
           GROUP BY phone HAVING count(*) > 1) d;
  IF v_clients IS NOT NULL THEN
    RAISE EXCEPTION 'clients.phone : doublons à résoudre avant la contrainte d''unicité : %', v_clients;
  END IF;

  SELECT string_agg(e || ' (' || n || ' comptes)', ', ' ORDER BY e)
    INTO v_emails
    FROM (SELECT lower(email) AS e, count(*) AS n FROM users
           WHERE deleted_at IS NULL AND email IS NOT NULL AND email <> ''
           GROUP BY lower(email) HAVING count(*) > 1) d;
  IF v_emails IS NOT NULL THEN
    RAISE EXCEPTION 'users.email : doublons à résoudre avant la contrainte d''unicité : %', v_emails;
  END IF;

  SELECT string_agg(phone || ' (' || n || ' comptes)', ', ' ORDER BY phone)
    INTO v_phones
    FROM (SELECT phone, count(*) AS n FROM users
           WHERE deleted_at IS NULL AND phone IS NOT NULL AND phone <> ''
           GROUP BY phone HAVING count(*) > 1) d;
  IF v_phones IS NOT NULL THEN
    RAISE EXCEPTION 'users.phone : doublons à résoudre avant la contrainte d''unicité : %', v_phones;
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS clients_phone_key
  ON clients (phone)
  WHERE deleted_at IS NULL AND phone IS NOT NULL AND phone <> '';

CREATE UNIQUE INDEX IF NOT EXISTS users_email_key
  ON users (lower(email))
  WHERE deleted_at IS NULL AND email IS NOT NULL AND email <> '';

CREATE UNIQUE INDEX IF NOT EXISTS users_phone_key
  ON users (phone)
  WHERE deleted_at IS NULL AND phone IS NOT NULL AND phone <> '';

-- ---------------------------------------------------------------------------
-- 2. Sessions clientes (révocables)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS client_sessions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id   UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  jti         UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  issued_at   timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz,
  user_agent  VARCHAR(255),
  ip          VARCHAR(64)
);

CREATE INDEX IF NOT EXISTS idx_client_sessions_client
  ON client_sessions (client_id, revoked_at, expires_at);

-- Pas de DELETE : une session révoquée reste comme trace.
GRANT SELECT, INSERT, UPDATE ON client_sessions TO asuka_app;

-- Fenêtre de comptage des tentatives OTP par client (V-01).
CREATE INDEX IF NOT EXISTS idx_client_otps_window
  ON client_otps (client_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 3. Résolution du téléphone sans LIMIT 1
-- ---------------------------------------------------------------------------
-- Même signature que 0058 (id, phone) : CREATE OR REPLACE suffit.
CREATE OR REPLACE FUNCTION app_client_find_by_phone(p_phone varchar)
RETURNS TABLE (id uuid, phone varchar)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT c.id, c.phone
    FROM clients c
   WHERE c.phone = p_phone AND c.deleted_at IS NULL
   ORDER BY c.id;
$$;

GRANT EXECUTE ON FUNCTION app_client_find_by_phone(varchar) TO asuka_app;
