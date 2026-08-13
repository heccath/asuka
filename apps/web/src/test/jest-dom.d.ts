// Contournement PnP (Yarn) : les types de `@testing-library/jest-dom/vitest`
// résolvent `vitest` depuis le cache global → ils augmentent le vitest 2 de la
// racine, pas le vitest 3 du workspace web. On déclare ici l'augmentation dans
// le workspace (qui résout bien le vitest local).
import type { TestingLibraryMatchers } from '@testing-library/jest-dom/matchers';

declare module 'vitest' {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-empty-object-type
  interface Assertion<T = any> extends TestingLibraryMatchers<any, T> {}
}
