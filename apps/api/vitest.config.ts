import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { config } from 'dotenv';
import { defineConfig } from 'vitest/config';

import { assertTestDatabase } from '../../scripts/assert-test-database.mjs';

// Les tests d'intégration lisent DATABASE_URL / APP_DATABASE_URL (et JWT_*).
// Sans ce chargement, ils retombent sur leurs valeurs par défaut et se mettent
// en `skip` quand la base est injoignable — une suite « verte » à vide.
//
// ⚠️ Le chemin est résolu depuis l'emplacement de CE fichier, pas depuis le
// CWD : `yarn workspace @repo/api test` s'exécute à la racine du monorepo, où
// vitest.config.ts racine chargeait un `.env` NEUTRE (`NODE_ENV=production`),
// ce qui faisait échouer auth.test.ts sur « JWT_SECRET obligatoire ».
//
// `override: false` : les variables déjà présentes dans l'environnement
// (CI, appel en ligne de commande) gardent la priorité sur le .env.
const here = dirname(fileURLToPath(import.meta.url));

// BASE DE TEST DÉDIÉE (en local). Les suites purgent les données métier en
// `beforeAll` : elles ne doivent JAMAIS viser la base de recette (`asuka`) ni la
// base d'un autre projet (le `.env` pointe sur le port 5432 d'un autre projet).
// `apps/api/.env.test` (non versionné, voir `.env.test.example`) force donc la
// base `asuka_test` et écrase les variables déjà présentes dans le shell.
// En CI, aucun `.env.test` : la base est celle du service éphémère fourni par le job.
const testEnv = join(here, '.env.test');
if (existsSync(testEnv)) config({ path: testEnv, override: true });
config({ path: join(here, '.env'), override: false });

// Garde partagée (règles et bypass CI=true documentés dans le fichier).
assertTestDatabase({
  env: process.env,
  urls: {
    DATABASE_URL: process.env.DATABASE_URL,
    APP_DATABASE_URL: process.env.APP_DATABASE_URL,
  },
});

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.{test,spec}.ts'],
    // src/multi-imf/isolation.test.ts a besoin d'ASUKA_CONTROL_URL/ASUKA_BASE_URL
    // posées AVANT le chargement du module db/establishments.ts (constante lue
    // une seule fois à l'import) : il ne peut PAS tourner dans cette suite, qui
    // ne les pose jamais. Invocation dédiée : scripts/run-multi-imf-isolation-test.mjs.
    exclude: ['**/node_modules/**', 'src/multi-imf/**'],

    // ⚠️ NODE_ENV est forcé à `test`, pas `development`.
    //
    // Le `.env` racine porte `NODE_ENV=production` (requis par le build
    // Next 16), et cette variable est héritée dans le processus. Or
    // src/auth/tokens.ts refuse de démarrer sans JWT_SECRET en production :
    // tous les fichiers qui importent le service d'auth échouaient alors au
    // chargement. Ni le chargement du .env (il n'écrase pas une variable
    // déjà présente) ni le CWD ne suffisent : il faut l'imposer ici.
    env: {
      NODE_ENV: 'test',
    },

    // SÉRIALISATION OBLIGATOIRE (ADR-007, opérateur unique).
    //
    // Avant le passage à l'opérateur unique, chaque fichier de test créait son
    // PROPRE tenant et la RLS les séparait : deux suites pouvait partager la
    // base en parallèle sans se voir. Il n'y a plus qu'un opérateur : toutes
    // les suites partagent les mêmes lignes, et chacune purge les données
    // métier en `beforeAll` (resetBusinessData). En parallèle, le TRUNCATE
    // d'un fichier efface les fixtures d'un autre en cours d'exécution — on
    // obtenait des échecs aléatoires, différents à chaque exécution.
    //
    // `fileParallelism: false` sérialise les FICHIERS. Les tests d'un même
    // fichier restent parallèles au sein du `describe`, ce qui préserve la
    // vitesse sur les tests purement unitaires.
    fileParallelism: false,

    // Chaque fichier purge la base : on laisse le temps aux transactions
    // ouvertes de se refermer entre deux fichiers.
    teardownTimeout: 10_000,
  },
});
