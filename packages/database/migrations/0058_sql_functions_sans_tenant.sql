-- ============================================================================
-- 0058 — Fonctions SQL restantes sans tenant (suite de 0052, ADR-007)
--
-- Même famille de bugs que 0055 : des fonctions SQL continuaient de
-- référencer `tenants` / `tenant_id` après la suppression de 0052.
-- PostgreSQL ne validant le corps qu'à l'exécution, ces fonctions
-- fonctionnaient… jusqu'à ce qu'on les appelle, puis levaient
-- « la relation tenants n'existe pas ».
--
-- Impact réel avant cette migration :
--   - `GET /api/v1/me` (app_me_get)          → 500 sur CHAQUE requête
--   - portail client (app_client_find_by_phone) → 500 sur la connexion OTP
--
-- `app_seed_chart_of_accounts` n'est plus appelée par le code (le plan
-- comptable est seedé par packages/database/seeds/0006_accounting.sql, sans
-- tenant) : on la supprime plutôt que de la réécrire.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. app_me_get — profil de l'utilisateur courant
--    Retour : id, email, phone, first_name, last_name, level, status,
--             mfa_enabled, structure_id, structure_name, structure_type
--    Les colonnes tenant_* disparaissent du contrat de retour.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS app_me_get(uuid);

CREATE FUNCTION app_me_get(p_user_id uuid)
RETURNS TABLE (
  id             uuid,
  email          varchar,
  phone          varchar,
  first_name     varchar,
  last_name      varchar,
  level          user_level,
  status         user_status,
  mfa_enabled    boolean,
  structure_id   uuid,
  structure_name varchar,
  structure_type varchar
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.id, u.email, u.phone, u.first_name, u.last_name,
         u.level, u.status, u.mfa_enabled,
         u.structure_id, s.name, s.type
    FROM users u
    LEFT JOIN structures s ON s.id = u.structure_id
   WHERE u.id = p_user_id;
$$;

GRANT EXECUTE ON FUNCTION app_me_get(uuid) TO asuka_app;

-- ---------------------------------------------------------------------------
-- 2. app_client_find_by_phone — résolution du numéro pour le portail client
--    Retour : id, phone  (plus tenant_id, sans lequel le portail ne pouvait
--    plus rattacher le client à son périmètre).
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS app_client_find_by_phone(varchar);

CREATE FUNCTION app_client_find_by_phone(p_phone varchar)
RETURNS TABLE (id uuid, phone varchar)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT c.id, c.phone
    FROM clients c
   WHERE c.phone = p_phone AND c.deleted_at IS NULL
   LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION app_client_find_by_phone(varchar) TO asuka_app;

-- ---------------------------------------------------------------------------
-- 3. app_seed_chart_of_accounts — supprimée
--    Elle prenait un `p_tenant_id` et écrivait `chart_accounts.tenant_id`,
--    deux choses qui n'existent plus. Le plan comptable est provisionné par
--    le seed 0006 (87 comptes SYSCOHADA), au niveau de l'opérateur unique.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS app_seed_chart_of_accounts(uuid);
