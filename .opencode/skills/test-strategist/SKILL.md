---
name: test-strategist
description: Use when writing or reviewing tests — Vitest, Playwright E2E, coverage thresholds, tenant isolation, DB integration. Triggers on **/*.test.ts, playwright.config.ts, vitest.config.ts.
---

# Test Strategist — asuka

`test-strategy.md` + `AGENTS.md` Gotchas API tests require live PG.

## Stack

- Vitest `^3.2.0` partout `vitest.config.ts:4`, coverage v8 `provider:v8`.
- E2E Playwright `e2e/playwright.config.ts:16` workers 1 séquentiel (tenant partagé `TESTE2E`).
- Web `apps/web/vitest.config.ts` jsdom + Testing Library.

## Seuils (à configurer)

```ts
// vitest.config.ts
coverage: { thresholds: { lines: 80, branches: 70, functions: 80 } }
```

## Règles tenant

- Chaque suite utilise `code` unique (`TESTDB`/`TESTDB2` `db.test.ts`).
- Cleanup via `postgres` role, tests via `asuka_app` RLS.

## Workflow

- Sans DB: `yarn workspace @repo/web test` seulement.
- Avec DB: `yarn docker:dev` → `yarn workspace @repo/database migrate && seed` → `yarn workspace @repo/api test` (211 tests) → `yarn e2e` → `yarn e2e:ui` si API+WEB up.

## E2E web-shell

Vérifie http contract + anti-404 menu `/pf/*` `/bo/*`.
