import { defineConfig } from 'vitest/config';

// ⚠️ Ce fichier ne sert plus qu'aux tests de la racine et du web. L'API a sa
// propre configuration (apps/api/vitest.config.ts) : c'est elle qui charge
// `apps/api/.env` et qui sérialise les fichiers de test — obligatoire depuis
// le passage à l'opérateur unique (toutes les suites partagent la même base).
import { config } from 'dotenv';
config({ path: '.env' });

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['**/*.{test,spec}.{ts,tsx}'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: ['node_modules/', 'dist/', '**/*.config.*', '**/*.d.ts', '**/types/'],
      thresholds: {
        lines: 70,
        branches: 60,
        functions: 70,
        statements: 70,
      },
    },
  },
});
