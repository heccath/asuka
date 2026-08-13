// Setup Vitest (apps/web/vitest.config.ts) — matchers DOM + cleanup React.
// `globals: false` dans la config : testing-library ne peut pas s'auto-enregistrer,
// on appelle donc explicitement cleanup() après chaque test.
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => {
  cleanup();
});
