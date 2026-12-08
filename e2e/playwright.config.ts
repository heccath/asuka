// Config E2E Playwright (test-strategy.md §2 — « E2E web ») :
//   - Parcours API réel KYC → crédit → caisse → clôture (projet journey-api,
//     sans navigateur — Playwright `request`) ;
//   - Smoke UI du back-office (projet web-shell, Chromium) — activé avec
//     E2E_WEB=1 (le serveur web démarre alors via webServer).
// L'API est démarrée automatiquement (ou réutilisée si déjà sur 4004) ; la
// base `asuka` locale doit être migrée/seeddée (voir docs/getting-started.md).
import { defineConfig, devices } from '@playwright/test';

import { assertTestDatabase } from '../scripts/assert-test-database.mjs';

// Garde avant tout démarrage : le webServer (API) hérite de ces variables et
// les écrit ; `apps/api/dev.mjs` ne charge `.env` que pour les variables absentes.
assertTestDatabase({
  env: process.env,
  urls: {
    DATABASE_URL: process.env.DATABASE_URL,
    APP_DATABASE_URL: process.env.APP_DATABASE_URL,
  },
});

const API_URL = process.env.API_URL ?? 'http://localhost:4004';
const WEB_URL = process.env.WEB_URL ?? 'http://localhost:3004';
const RUN_WEB = process.env.E2E_WEB === '1';

const webServer: {
  command: string;
  url: string;
  reuseExistingServer: boolean;
  timeout: number;
}[] = [
  {
    command: 'yarn workspace @repo/api dev',
    url: `${API_URL}/health`,
    // Jamais réutiliser une API déjà lancée : elle pourrait pointer une autre base
    // que celle que la garde vient de valider. Une API occupant le port échoue.
    reuseExistingServer: false,
    timeout: 90_000,
  },
];

if (RUN_WEB) {
  webServer.push({
    command: 'yarn workspace @repo/web dev',
    url: WEB_URL,
    reuseExistingServer: true,
    timeout: 120_000,
  });
}

export default defineConfig({
  testDir: './tests',
  // Le parcours partage un seul fixture de test (état séquentiel) — jamais de
  // parallélisme (workers 1) pour garder l'isolation des données.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  timeout: 60_000,
  // Phase 9 (fin-F1) : 10 s ne suffisait pas toujours à la première
  // navigation vers une page lourde (ex. /bo) en mode dev Next.js — premier
  // accès = compilation à la demande, pas seulement un rendu déjà prêt.
  expect: { timeout: 20_000 },
  use: {
    baseURL: API_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'journey-api',
      testMatch: /journey\.spec\.ts/,
    },
    {
      name: 'web-shell',
      testMatch: /web-shell\.spec\.ts/,
      use: { baseURL: WEB_URL, ...devices['Desktop Chrome'] },
    },
  ],
  webServer,
});
