---
name: db-guardian
description: Use when touching Drizzle schema, SQL migrations, RLS, or DB repository. Checks hand-sync drizzle-orm vs SQL migrations and RLS/tenant isolation for asuka.
---

# DB Guardian — Drizzle ↔ SQL ↔ RLS

Asuka n'utilise PAS `drizzle-kit generate`. Le DDL SQL est source de vérité.

## Règles (AGENTS.md Gotchas)

- Toute colonne ajoutée à `apps/api/src/db/schema.ts` DOIT avoir une migration `packages/database/migrations/NNNN_*.sql` + `yarn workspace @repo/database migrate`.
- Test `apps/api/src/db/db.test.ts:TESTDB` — chaque suite utilise `code` tenant unique.
- RLS via `asuka_app` (`apps/api/src/db/client.ts:11`). Jamais de filtre tenant manuel, passer par `apps/api/src/db/repository.ts:59` + `apps/api/src/db/context.ts:14` `requestContext`.

## Checks

1. **Drift schema vs DDL:**

   ```bash
   yarn workspace @repo/database migrate --dry-run   # ou diff columns
   node scripts/check-drizzle-drift.mjs
   ```

   Script compare `schema.ts` tables/columns/enums vs `information_schema` après migrate.

2. **RLS tables sensibles:** toute nouvelle table avec `REVOKE ALL ... FROM asuka_app` si accès via `SECURITY DEFINER` uniquement (`security.md:46`, migration 0017 `support_sessions`). Vérifier `supervision.test.ts`.

3. **Migration idempotente:** `CREATE IF NOT EXISTS`, `DO $$` pour enums.

## Workflow

- Écrire `NNNN_description.sql` → `yarn workspace @repo/database migrate` → `yarn workspace @repo/database seed` → `yarn workspace @repo/api test` (211 tests).
