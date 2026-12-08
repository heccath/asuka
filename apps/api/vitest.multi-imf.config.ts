import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { config } from 'dotenv';
import { defineConfig } from 'vitest/config';

import { assertTestDatabase } from '../../scripts/assert-test-database.mjs';

// Configuration DÉDIÉE à src/multi-imf/isolation.test.ts (PLAN-P3-isolation-tests).
// Ce test a besoin d'ASUKA_CONTROL_URL/ASUKA_BASE_URL posées AVANT le premier
// import de db/establishments.ts — vitest.config.ts (la config principale)
// EXCLUT ce dossier pour ne jamais les poser par erreur dans la suite
// normale. Invocation : scripts/run-multi-imf-isolation-test.mjs (il pose
// ces variables et choisit CETTE config, --config vitest.multi-imf.config.ts).
const here = dirname(fileURLToPath(import.meta.url));
const testEnv = join(here, '.env.test');
if (existsSync(testEnv)) config({ path: testEnv, override: true });
config({ path: join(here, '.env'), override: false });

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
    include: ['src/multi-imf/**/*.{test,spec}.ts'],
    env: { NODE_ENV: 'test' },
    testTimeout: 30_000,
  },
});
