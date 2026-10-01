import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { config } from 'dotenv';
import { defineConfig } from 'vitest/config';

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
config({ path: join(here, '.env'), override: false });

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.{test,spec}.ts'],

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
