# AGENTS.md

Microfinance platform monorepo (multi-tenant, multi-operator). Product docs are in French; architecture in `docs/`.

## Repo layout

- **Turborepo + Yarn 4 PnP**: no `node_modules` — `.pnp.cjs`, `yarn.lock`, `.yarn/` are committed. Add deps with `yarn workspace <pkg> add ...`.
- `apps/api` (`@repo/api`) — NestJS 11 API on Express 5, port **4004**. Modules in `src/<domain>/`, shared infra in `src/common/`. DB layer in `src/db/` (Drizzle + repository + audit).
- `apps/web` (`@repo/web`) — Next.js 16 App Router on React 19, port **3004**. Tailwind v4 (CSS-first `@theme` in `tokens.css`, no `tailwind.config`). Storybook on port 6006.
- `apps/{mobile_agent,mobile_client,desktop_operator}` — Flutter apps (pub, **not** Yarn workspaces). `packages/offline_sync` is a shared pure-Dart package consumed by path.
- `packages/database` (`@repo/database`) — SQL migrations (plain `.sql` in `migrations/`, applied by `scripts/migrate.mjs`) + seeds. PostgreSQL 16.
- `packages/api-contracts` — OpenAPI spec + mock sync server.
- `packages/config` — shared TypeScript base config.
- `e2e/` — Playwright (API journey + web smoke). Shared `TESTE2E` tenant.

## Commands

- Root (turbo): `yarn lint`, `yarn typecheck`, `yarn build`, `yarn test`. CI gates: lint → typecheck → build. `yarn test` depends on `build` (builds first). `yarn lint` depends on `^build` (upstream build).
- **Scoped test**: `yarn workspace @repo/api test`, `yarn workspace @repo/web test`.
- **Dev API**: `yarn workspace @repo/api dev` (runs `dev.mjs` — sync `tsc` first, then `tsc --watch` + `node --watch`). **Never use `tsx`** (see Gotchas).
- **Dev web**: `yarn workspace @repo/web dev` (uses `--webpack` flag — required).
- Local DB: `yarn docker:dev` → `yarn workspace @repo/database migrate` → `yarn workspace @repo/database seed`. `yarn workspace @repo/database db:reset` redo both. Env: `DATABASE_URL` (postgres role), `APP_DATABASE_URL` (app role) → `localhost:5432/asuka`.
- E2E: `yarn e2e` (needs API running + migrated DB). `yarn e2e:ui` for web-shell. `yarn e2e:install` fetches Chromium.

## Rules — GIT STRICT

- **⛔ JAMAIS de `git commit` ni `git push` sans demande explicite de l'utilisateur** : ne jamais exécuter `git commit`, `git commit --amend`, `git push`, `gh pr create` ou tout alias équivalent tant que l'utilisateur n'a pas écrit explicitement « commit », « pousse », « push » ou « crée la PR ». Même si les gates sont verts, présenter les résultats et attendre l'ordre explicite.
- **Avant tout commit/push demandé** : exécuter obligatoirement `yarn lint`, `yarn typecheck`, et les tests concernés (`yarn workspace @repo/api test`, `yarn workspace @repo/web test`, `yarn build`), corriger toutes les erreurs, puis présenter le `git status`/`git diff` à l'utilisateur. Ne pas committer/pousser si un gate échoue.
- **Validate before finishing / committing**: at the end of every task, AND every time the user asks to commit or push, run the quality gates first — `yarn lint`, `yarn typecheck`, and the affected tests (`yarn workspace @repo/api test`, `yarn workspace @repo/web test`, `yarn build`) — fix every error they surface before continuing or committing. Do not commit or push if any gate fails.
- **Monitor long-running commands**: every command with a long timeout must be polled for progress and must never run unattended. If it exceeds a reasonable time, check its output/log, kill the stuck process, and retry or report.
- Server startup / long-running dev processes (`dev`, `e2e`) are started in background with output redirected to a log file under `%TEMP%\opencode\`; poll the log + health endpoint instead of blocking. Check port liveness (`Invoke-WebRequest` / `Test-NetConnection`) before starting a second instance — `EADDRINUSE` means one is already up.

## Gotchas

- **API tests require live PostgreSQL** (211 tests): connect as `postgres` (create/cleanup tenants) and `asuka_app` (RLS). Fails without a migrated DB — by design, not flake. Tests run in parallel; each suite must use unique tenant codes to avoid `tenants_code_key` collisions (e.g. `TESTDB`/`TESTDB2` for `db.test.ts`, `TESTA` for `auth.test.ts`).
- **Drizzle schema + migrations are hand-synced**: there is no drizzle-kit generate — write the plain `.sql` migration yourself in `packages/database/migrations/NNNN_*.sql`, then run `yarn workspace @repo/database migrate`. Adding a column to `src/db/schema.ts` without applying the migration makes API tests fail with `column ... does not exist`.
- **User creation supports invitation flow** (migration 0037): `password` is optional in `POST /portal/users` and `/platform/users`. When absent, an invite token (`users.invite_token`, 7-day TTL) is generated and the user sets their password via public `GET/POST /api/v1/auth/invite/*` on web page `/invite?token=xxx`. Keep both paths working when touching user creation or auth.
- **Never run the API with `tsx`**: esbuild doesn't emit `design:paramtypes`, Nest DI breaks. `yarn workspace @repo/api dev` uses `dev.mjs` (sync `tsc` → `tsc --watch` + `node --watch`). Build = `tsc`, start = `node dist/main.js`.
- **RLS multi-tenant**: API connects as `asuka_app` so RLS applies. Every request runs in a transaction with `app_set_current_tenant/structure/user`. Never add manual tenant filters and never bypass `src/db/repository.ts`. Soft delete only (`deleted_at`); physical DELETE is blocked.
- **`apps/web/AGENTS.md` is auto-generated by `next dev`** — Next.js 16 APIs differ from training data; read `node_modules/next/dist/docs/` before writing web code. Don't remove that block from diffs (it regenerates).
- **Yarn PnP pins**: vite pinned to `^7` (vite 8 crashes on Windows PnP zip paths), storybook unplugged, `packageExtensions` in `.yarnrc.yml` — do not "fix" these.
- **Vitest is `^3.2.0` everywhere** (root, api, web): if any workspace drifts back to vitest 2.x, two `@vitest/expect` copies register on the same chai and `.rejects.toThrow(string)` breaks with `TypeError: indexOf` (web suite). Keep versions aligned.
- **Tailwind v4 `@theme` colors**: only colors defined in `tokens.css` `@theme` block generate utility classes. `--brand-600`/`--brand-700` in `:root` do NOT — use `primary-*` (defined in `@theme` as `--color-primary-*`). `brand-*` classes compile to nothing.
- HTTP contract (routes, statuses, payloads, `{error, message}` errors) is locked by E2E + Vitest — keep it stable when changing API code.

## Conventions

- Conventional commits (commitlint): `feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert`, subject ≤ 100 chars. Branch from `dev`; PRs target `dev` (CI gates lint/typecheck/build + DB integration).
- ESLint enforces import order (node builtins → external → `@repo/*` → relative), `no-floating-promises` is error, no `console.*` in app code.
- Web uses ESLint 9 flat config (`eslint-config-next`), API uses ESLint 8.
- Docs live in `docs/` (French); update them for behavior changes (see `docs/contributing.md`).
