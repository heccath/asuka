import { defineConfig } from 'vitest/config';

// Tests unitaires + composants du web (SP2-T3) — environnement jsdom pour les
// composants React, exécutés par `yarn workspace @repo/web test`.
// Vite 7 est supporté par Vitest ≥ 3.2 (version épinglée dans package.json).
export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
});
