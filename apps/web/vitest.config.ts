import { defineConfig } from 'vitest/config';

// Tests unitaires + composants du web (SP2-T3) — environnement jsdom pour les
// composants React, exécutés par `yarn workspace @repo/web test`.
// Vite 7 est supporté par Vitest ≥ 3.2 (version épinglée dans package.json).
// ⚠️ Vitest est en ^3.2.0 PARTOUT (racine, api, web) : si une workspace retombait
// en vitest 2.x, deux @vitest/expect cohabitent dans le process web et cassent
// `.rejects.toThrow(string)` (double wrap chai `throws` → TypeError indexOf).
export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      thresholds: { lines: 65, branches: 55, functions: 65, statements: 65 },
      exclude: ['node_modules/', 'dist/', '**/*.config.*', '**/*.stories.*', '**/types/'],
    },
  },
});
