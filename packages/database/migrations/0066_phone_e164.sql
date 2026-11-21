-- =============================================================================
-- Migration 0066 : normalisation E.164 des téléphones + entretien des sessions
--   (docs/plan-finalisation.md A3 et A5 ; plan-conformite.md V-02, décision RG n°2)
--
-- 1. app_normalize_phone : même règle que apps/api/src/common/phone.ts
--    (à garder alignées).
-- 2. Reprise des données : clients.phone, users.phone ramenés au format E.164.
--    Si deux numéros deviennent identiques une fois normalisés, la migration
--    ÉCHOUE en les listant (même principe que 0065) : la fusion de fiches ou la
--    délégation relève d'une décision métier, jamais d'un choix silencieux.
--    Les numéros inutilisables (trop courts, lettres) sont laissés tels quels
--    et signalés dans un NOTICE : ils seront refusés à la prochaine saisie.
-- 3. client_sessions : droit de purge (entretien périodique de l'API).
--
-- Indicatif par défaut des numéros nationaux : '221'. Pour un autre pays,
-- adapter la valeur ci-dessous ET `DEFAULT_PHONE_COUNTRY_CODE` côté API.
-- =============================================================================

CREATE OR REPLACE FUNCTION app_normalize_phone(p text, p_cc text DEFAULT '221')
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  s text;
  digits text;
BEGIN
  IF p IS NULL THEN
    RETURN NULL;
  END IF;
  s := regexp_replace(btrim(p), '[\s.\-()]', '', 'g');
  IF s = '' THEN
    RETURN NULL;
  END IF;
  IF left(s, 2) = '00' THEN
    s := '+' || substr(s, 3);
  END IF;
  IF left(s, 1) = '+' THEN
    digits := substr(s, 2);
  ELSE
    digits := regexp_replace(s, '^0', '');
    -- Numéro national : au moins 8 chiffres (même règle que phone.ts).
    IF length(digits) < 8 THEN
      RETURN NULL;
    END IF;
    digits := p_cc || digits;
  END IF;
  IF digits !~ '^[1-9][0-9]{7,14}$' THEN
    RETURN NULL;
  END IF;
  RETURN '+' || digits;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Collisions après normalisation : rapport bloquant
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_clients text;
  v_users   text;
BEGIN
  SELECT string_agg(n || ' (' || cnt || ' fiches)', ', ' ORDER BY n)
    INTO v_clients
    FROM (SELECT app_normalize_phone(phone) AS n, count(*) AS cnt
            FROM clients
           WHERE deleted_at IS NULL AND app_normalize_phone(phone) IS NOT NULL
           GROUP BY 1 HAVING count(*) > 1) d;
  IF v_clients IS NOT NULL THEN
    RAISE EXCEPTION 'clients.phone : numéros identiques après normalisation E.164, à résoudre : %', v_clients;
  END IF;

  SELECT string_agg(n || ' (' || cnt || ' comptes)', ', ' ORDER BY n)
    INTO v_users
    FROM (SELECT app_normalize_phone(phone) AS n, count(*) AS cnt
            FROM users
           WHERE deleted_at IS NULL AND app_normalize_phone(phone) IS NOT NULL
           GROUP BY 1 HAVING count(*) > 1) d;
  IF v_users IS NOT NULL THEN
    RAISE EXCEPTION 'users.phone : numéros identiques après normalisation E.164, à résoudre : %', v_users;
  END IF;
END
$$;

-- Numéros inutilisables : on les laisse, on les signale.
DO $$
DECLARE
  v_bad int;
BEGIN
  SELECT (SELECT count(*) FROM clients
           WHERE deleted_at IS NULL AND phone IS NOT NULL AND phone <> ''
             AND app_normalize_phone(phone) IS NULL)
       + (SELECT count(*) FROM users
           WHERE deleted_at IS NULL AND phone IS NOT NULL AND phone <> ''
             AND app_normalize_phone(phone) IS NULL)
    INTO v_bad;
  IF v_bad > 0 THEN
    RAISE NOTICE '% numéro(s) inutilisable(s) laissé(s) tel quel (à corriger à la main).', v_bad;
  END IF;
END
$$;

UPDATE clients
   SET phone = app_normalize_phone(phone)
 WHERE phone IS NOT NULL AND phone <> ''
   AND app_normalize_phone(phone) IS NOT NULL
   AND phone <> app_normalize_phone(phone);

UPDATE users
   SET phone = app_normalize_phone(phone)
 WHERE phone IS NOT NULL AND phone <> ''
   AND app_normalize_phone(phone) IS NOT NULL
   AND phone <> app_normalize_phone(phone);

-- ---------------------------------------------------------------------------
-- 3. Entretien : l'API purge les sessions clientes anciennes (traces gardées
--    90 jours, cf. apps/api/src/maintenance).
-- ---------------------------------------------------------------------------
GRANT DELETE ON client_sessions TO asuka_app;
