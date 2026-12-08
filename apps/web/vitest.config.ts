import { defineConfig } from 'vitest/config';

// Le flag `--no-experimental-webstorage` n'existe qu'à partir de Node 22 —
// CI (.github/workflows/ci.yml) épingle Node 20, où Node n'a pas encore ce
// store expérimental (jsdom fonctionne déjà normalement) ET où un flag CLI
// inconnu ferait échouer le process Node immédiatement. Conditionné sur la
// version réelle plutôt que supposé disponible partout.
const NODE_MAJOR = Number(process.versions.node.split('.')[0]);
const WEBSTORAGE_EXEC_ARGV = NODE_MAJOR >= 22 ? ['--no-experimental-webstorage'] : [];

// Tests unitaires + composants du web (SP2-T3) — environnement jsdom pour les
// composants React, exécutés par `yarn workspace @repo/web test`.
// Vite 7 est supporté par Vitest ≥ 3.2 (version épinglée dans package.json).
// ⚠️ Vitest est en ^3.2.0 PARTOUT (racine, api, web) : si une workspace retombait
// en vitest 2.x, deux @vitest/expect cohabitent dans le process web et cassent
// `.rejects.toThrow(string)` (double wrap chai `throws` → TypeError indexOf).
export default defineConfig({
  test: {
    environment: 'jsdom',
    // Phase 9 (fin-F1/tests web) : sans URL explicite, jsdom traite le
    // document par défaut comme une origine opaque (proche de `about:blank`)
    // — `window.localStorage` y est alors `undefined` (pas une exception,
    // directement `undefined`), ce qui cassait silencieusement TOUT code
    // appelant `.setItem`/`.getItem`/`.removeItem` (25 tests sur 5 fichiers :
    // session.ts, auth.ts, theme.ts, ScopeSelector, api.ts). Une origine
    // http(s) explicite donne à jsdom une origine non opaque, où le Storage
    // standard fonctionne normalement.
    environmentOptions: { jsdom: { url: 'http://localhost:3004' } },
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
    css: false,

    // Node ≥ 22 expose un `globalThis.localStorage` expérimental (flag
    // `--experimental-webstorage`, actif par défaut sur cette version de
    // Node) qui masque le Storage fourni par jsdom sur `window` — un
    // `window.localStorage.setItem(...)` lève alors "Cannot read
    // properties of undefined" (le store expérimental de Node exige
    // `--localstorage-file` pour exister réellement, jsdom n'est jamais
    // consulté). Sans ce flag passé AVANT le démarrage du worker Node
    // (test.env ne suffit pas : trop tard, les flags sont déjà figés),
    // c'est TOUT code appelant `window.localStorage` qui casse — 25 tests
    // sur 5 fichiers (session.ts, auth.ts, theme.ts, ScopeSelector, api.ts).
    poolOptions: {
      forks: { execArgv: WEBSTORAGE_EXEC_ARGV },
      threads: { execArgv: WEBSTORAGE_EXEC_ARGV },
    },

    // ⚠️ NODE_ENV doit être `test`, jamais `production`.
    //
    // Le `.env` racine porte `NODE_ENV=production` (requis par le build
    // Next 16, cf. docs/contributing.md), et cette variable est héritée dans
    // le processus. React Testing Library résout alors `react-dom` vers son
    // build PRODUCTION, où `act()` n'existe pas :
    //   TypeError: React.act is not a function
    // → les 27 tests de composants échouent.
    // On l'impose donc au runner, comme côté API.
    env: {
      NODE_ENV: 'test',
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      thresholds: { lines: 65, branches: 55, functions: 65, statements: 65 },
      exclude: ['node_modules/', 'dist/', '**/*.config.*', '**/*.stories.*', '**/types/'],
    },
  },
});
