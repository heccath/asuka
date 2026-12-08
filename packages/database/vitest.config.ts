import { defineConfig } from 'vitest/config';

// Tests du runner multi-cibles (PLAN-P1-tests-runner, phase 2 du plan ERP
// global). Pas de .env chargé ici : chaque test lit ses cibles depuis une
// variable d'environnement explicite (ASUKA_TEST_ADMIN_URL — connexion admin
// vers le SERVEUR, pas une base précise) et se passe silencieusement
// (skip, pas d'échec) si elle est absente, comme le reste du dépôt
// (`reachable`, apps/api/src/db/*.test.ts).
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['test/**/*.{test,spec}.mjs'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
