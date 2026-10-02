-- =============================================================================
-- Audit `clients.phone` avant pose de l'index unique (décision RG D2)
--
-- LANCEZ CE SCRIPT SUR LA BASE DE PRODUCTION AVANT D'APPLIQUER LA CONTRAINTE.
-- Il ne modifie RIEN : SELECT purs, aucune écriture.
--
-- Contexte : `UNIQUE (tenant_id, phone)` (0001_init.sql l. 232) a disparu avec
-- la colonne `tenant_id`, supprimée en `DROP COLUMN tenant_id CASCADE` par la
-- migration 0052. Or `app_client_find_by_phone` (migration 0058 l. 63-74)
-- résout le client par `WHERE c.phone = p_phone ... LIMIT 1`. Sans unicité,
-- deux clients au même numéro : l'un reçoit le code de l'autre et voit son
-- portefeuille (encours, échéances, épargne). Divulgation entre personnes
-- physiques — RGPD art. 32.
--
-- §3 et §5 sont les deux causes d'échec de l'index unique. Tant qu'un seul
-- groupe y est listé, la migration de contrainte échouera.
-- =============================================================================

\echo '=== 1. CONTRAINTES ET INDEX SUR clients ==='
SELECT conname, pg_get_constraintdef(oid) AS definition
  FROM pg_constraint
 WHERE conrelid = 'clients'::regclass AND contype IN ('u','p');

SELECT indexname, indexdef
  FROM pg_indexes
 WHERE tablename = 'clients' AND indexdef ILIKE '%phone%';

\echo ''
\echo '=== 2. VOLUMETRIE ==='
SELECT count(*) FILTER (WHERE deleted_at IS NULL)                             AS clients_vivants,
       count(*) FILTER (WHERE deleted_at IS NULL AND phone IS NOT NULL)       AS avec_telephone,
       count(*) FILTER (WHERE deleted_at IS NULL
                          AND (phone IS NULL OR btrim(phone) = ''))           AS sans_telephone,
       count(*) FILTER (WHERE deleted_at IS NOT NULL)                         AS soft_supprimes
  FROM clients;

\echo ''
\echo '=== 3. DOUBLONS EXACTS — BLOQUANTS ==='
-- Si cette liste est non vide, chaque ligne doit être arbitrée AVANT la
-- contrainte : numéros partagés (délégation/mandataire) ou fiches à fusionner.
SELECT phone,
       count(*)                                    AS occurrences,
       array_agg(id::text)                         AS ids,
       array_agg(last_name)                        AS noms,
       array_agg(structure_id::text)               AS structures
  FROM clients
 WHERE deleted_at IS NULL AND phone IS NOT NULL AND btrim(phone) <> ''
 GROUP BY phone
HAVING count(*) > 1
 ORDER BY occurrences DESC, phone;

\echo ''
\echo '=== 4. FORMATS HETEROGENES — à normaliser en E.164 au point d\'écriture ==='
SELECT count(*) FILTER (WHERE phone LIKE '+%')                AS debut_plus,
       count(*) FILTER (WHERE phone ~ '^[0-9]+$')             AS que_des_chiffres,
       count(*) FILTER (WHERE phone ~ '[[:space:]]')          AS contient_espaces,
       count(*) FILTER (WHERE phone ~ '[-()./]')              AS contient_ponctuation,
       count(*) FILTER (WHERE length(phone) < 8)              AS longueur_insuffisante,
       min(length(phone))                                     AS longueur_min,
       max(length(phone))                                     AS longueur_max
  FROM clients
 WHERE deleted_at IS NULL AND phone IS NOT NULL AND btrim(phone) <> '';

\echo ''
\echo '=== 5. COLLISIONS SUR L''INDICATIF + 8 CHIFFRES — LE VRAI BLOQUANT ==='
-- Deux écritures différentes du MÊME numéro font échouer l'equality match
-- de `app_client_find_by_phone` : le client tape l'une, la fonction ne
-- trouve rien, la connexion échoue. Et une contrainte UNIQUE posée SANS
-- normalisation préalable ne protège pas réellement l'identité.
-- On retire les séparateurs puis on compare indicatif + 8 premiers chiffres.
WITH digits AS (
  SELECT id, phone, last_name,
         regexp_replace(phone, '[^0-9]', '', 'g') AS d
    FROM clients
   WHERE deleted_at IS NULL AND phone IS NOT NULL AND btrim(phone) <> ''
), grouped AS (
  SELECT substr(d, 1, 3)            AS indicatif_plus_8,
         count(*)                   AS occurrences,
         array_agg(phone)           AS telephones,
         array_agg(last_name)       AS noms,
         array_agg(id::text)        AS ids
    FROM digits
   WHERE length(d) >= 8
   GROUP BY 1
  HAVING count(*) > 1
)
SELECT * FROM grouped ORDER BY occurrences DESC, indicatif_plus_8;

\echo ''
\echo '=== 5-bis. MEME NUMERO NATIONAL AVEC / SANS INDICATIF — CONTROLE MANUEL ==='
-- Cas volontairement ÉCHAPPÉ au §5 : « 221775554433 » et « 775554433 » sont
-- le même numéro écrit avec et sans indicatif. Aucune règle automatique ne
-- doit fusionner ces fiches : un numéro national peut être réellement partagé,
-- ou correspondre à deux personnes distinctes. Arbitrage humain.
WITH digits AS (
  SELECT phone, regexp_replace(phone, '[^0-9]', '', 'g') AS d
    FROM clients
   WHERE deleted_at IS NULL AND phone IS NOT NULL AND btrim(phone) <> ''
), suffix AS (
  SELECT right(d, 9) AS national, phone FROM digits WHERE length(d) >= 9
)
SELECT national, count(*) AS occurrences, array_agg(phone) AS telephones
  FROM suffix GROUP BY 1 HAVING count(*) > 1
 ORDER BY occurrences DESC LIMIT 50;

\echo ''
\echo '=== 6. TELEPHONES SUSPECTS (contrôle manuel) ==='
-- Entrées manifestement invalides : trop courtes, ou contenant des lettres.
SELECT id, phone, last_name, kyc_status, status
  FROM clients
 WHERE deleted_at IS NULL
   AND phone IS NOT NULL
   AND (length(regexp_replace(phone, '\D', '', 'g')) < 8
        OR phone ~ '[^0-9+[:space:]()./-]')
 ORDER BY length(phone)
 LIMIT 100;