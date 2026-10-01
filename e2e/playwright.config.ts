// Config E2E Playwright (test-strategy.md §2 — « E2E web ») :
//   - Parcours API réel KYC → crédit → caisse → clôture (projet journey-api,
//     sans navigateur — Playwright `request`) ;
//   - Smoke UI du back-office (projet web-shell, Chromium) — activé avec
//     E2E_WEB=1 (le serveur web démarre alors via webServer).
// L'API est démarrée automatiquement (ou réutilisée si déjà sur 4004) ; la
// base `asuka` locale doit être migrée/seeddée (voir docs/getting-started.md).
import { defineConfig, devices } from '@playwright/test';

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
    reuseExistingServer: true,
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
  expect: { timeout: 10_000 },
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
