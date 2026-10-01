-- ============================================================================
-- 0062 — Fin du vocabulaire « tenant » dans les types PostgreSQL
--
-- Correctif de 0052 (ADR-007).
--
-- 0052 a supprimé la table `tenants` et la colonne `tenant_id` partout, mais
-- un nom de type est resté, parce qu'il n'est pas « dans » une table :
-- l'enum `tenant_status` (essai, actif, suspendu, sortie), désormais porté par
-- la colonne `operator.status`.
--
-- Effet avant ce correctif : toute lecture de `pg_enum` / information_schema
-- sur le statut de l'opérateur renvoie « tenant_status » — le vocabulaire du
-- multi-tenant reste visible dans la base alors qu'il n'a plus de sens.
--
-- Renommer un enum suppose de le recréer puis de recaster la colonne. L'enum
-- n'étant utilisé que par `operator.status` (vérifié via pg_depend), l'opération
-- est sans risque pour les fonctions applicatives.
--
-- §2 documente un second résidu NON corrigé ici (`user_level.plateforme`).
-- ============================================================================

BEGIN;

-- --- 1. Enum tenant_status → operator_status -------------------------------
--   On recrée d'abord sous le nouveau nom, ce qui rend la suppression de
--   l'ancien sans danger pour les données de `operator.status`.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_type t
             JOIN pg_namespace n ON n.oid = t.typnamespace
             WHERE n.nspname = 'public' AND t.typname = 'tenant_status') THEN

    CREATE TYPE operator_status AS ENUM ('essai', 'actif', 'suspendu', 'sortie');

    -- Recast de la colonne : elle passe au nouveau type, valeurs conservées.
    ALTER TABLE operator
      ALTER COLUMN status DROP DEFAULT,
      ALTER COLUMN status TYPE operator_status
        USING status::text::operator_status,
      ALTER COLUMN status SET DEFAULT 'essai'::operator_status;

    DROP TYPE tenant_status;
    RAISE NOTICE 'enum renommé : tenant_status → operator_status';
  END IF;
END
$$;

-- --- 2. Valeur `plateforme` de user_level : REPORTÉ ---------------------------
--    La valeur est MORTE (0 utilisateur de niveau `plateforme` : les tables
--    plateforme ont été supprimées en 0052) mais son enum est référencé par
--    trois fonctions d'authentification vivantes, toutes créées en 0055/0058 :
--
--        app_auth_find_user(text)
--        app_auth_start_impersonation(uuid, uuid, varchar)
--        app_me_get(uuid)
--
--    Les recréer ici obligerait à recopier leurs corps SECURITY DEFINER dans
--    une migration de correction : le risque de régression sur le login est
--    disproportionné par rapport au bénéfice cosmétique. On laisse donc la
--    valeur en place, et on la supprime avec les fonctions, dans une migration
--    de refonte de la couche auth.
--
--    Conséquence résiduelle assumée : `user_level` accepte encore
--    'plateforme'. Aucun code ne le produit (cf. grep : seul auth.test.ts
--    l'utilisait, remplacé par 'operateur').
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_enum e
             WHERE e.enumtypid = 'user_level'::regtype
               AND e.enumlabel = 'plateforme') THEN
    RAISE NOTICE
      'reporté : suppression de user_level.plateforme (3 fonctions auth en dépendent) — cf. entête 0062 §2';
  END IF;
END
$$;

COMMIT;
