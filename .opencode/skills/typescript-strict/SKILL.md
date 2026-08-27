---
name: typescript-strict
description: Use when writing or reviewing TypeScript — enforces strict types, no any, branded ids, no floating promises, explicit returns. Triggers on **/*.ts, **/*.tsx, tsconfig, eslint.
---

# TypeScript Strict — asuka

Surcouche `typescript-advanced-types` pour asuka (Nest 11 + Drizzle + Next 16).

## Règles à appliquer

- `tsconfig.json:14` `strict:true` + `noImplicitAny:true` + `strictNullChecks:true` — ne jamais `skipLibCheck` pour app.
- ESLint `/.eslintrc.js:37` `no-floating-promises:error` + `await-thenable:error` bloquants. Passer `no-explicit-any` de `warn` à `error` progressivement; interdire `any` dans `repository.ts:128` hors cast local documenté.
- Interdire `tsx` pour run API (`AGENTS.md`): `dev.mjs` `tsc --watch` + `node --watch` obligatoire (design:paramtypes).

## Patterns recommandés

- Branded types `TenantId`, `StructureId`, `UserId` pour éviter confusion `string`.
- `noUncheckedIndexedAccess` envisageable (à évaluer).
- Toujours typer `getDb()`/`getPrisma()` retours, pas `any`.
- `repository.ts:19` générique `createRepository<T>` — préserver cast local commenté.

## Run

```bash
yarn typecheck
yarn lint   # no-floating-promises
```
