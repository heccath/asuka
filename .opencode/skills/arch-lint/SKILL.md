---
name: arch-lint
description: Use when checking architecture boundaries — dependency-cruiser, module imports, RLS bypass, layering Nest modules. Triggers on **/src/**/*.ts, tsconfig paths, import order.
---

# Arch Lint — dependency boundaries — asuka

Empêche les imports sauvages entre domaines microfinance.

## Règles dependency-cruiser (à configurer `.dependency-cruiser.js`)

- `common` ne dépend d'aucun domaine (`auth`, `credits`, `cash`...).
- `db` n'est importé que via `repository.ts`/`context.ts` — interdire `pool.query` direct hors `auth/service.ts:5` (login avant tenant) et `health`.
- `portal`/`platform` isolés.
- `apps/web/src/lib/api.ts:5` seul fetch centralisé — interdire `fetch(` direct ailleurs.

## ESLint import order

`/.eslintrc.js:41` `import/order` error: builtin → external → `@repo/*` → relative. `import/no-duplicates:error`.

## Checks interdits

- Jamais ` Bypass RLS` via `pool` sans `app_set_current_tenant`. Vérifier `middleware/tenant.ts:84` `app_set_current_tenant`.
- Jamais `DELETE` physique — `repository.ts:161` `softDelete` seul.
- Jamais `tsx` pour API `AGENTS.md`.

## Run

```bash
yarn dep-cruise
yarn lint
```
