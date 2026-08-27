# Skills & Agents qualité — asuka

Pack installé le 2026-08-27 — 10 skills projet + 4 agents + 6 skills externes.

## Externes (`.agents/skills/`)

| Skill                                                                                        | Source                          | Usage                      |
| -------------------------------------------------------------------------------------------- | ------------------------------- | -------------------------- |
| `vercel-react-best-practices`                                                                | `vercel-labs/agent-skills`      | Next/React perf, patterns  |
| `webapp-testing`                                                                             | `anthropics/skills`             | Playwright + Vitest (142k) |
| `code-review-excellence`                                                                     | `wshobson/agents`               | Review PR deep             |
| `code-security`                                                                              | `semgrep/skills`                | SAST Owasp                 |
| `accessibility` / `best-practices` / `performance` / `core-web-vitals` / `web-quality-audit` | `addyosmani/web-quality-skills` | A11y, CWV, audit           |
| `javascript-testing-patterns` / `typescript-advanced-types`                                  | `wshobson/agents`               | Tests TS                   |

Install : `npx skills add <owner/repo@skill> -y` (déjà fait, `.agents/skills/`).

## Projet (`.opencode/skills/*/SKILL.md`)

| Skill                   | Trigger                                 | Gate                                       |
| ----------------------- | --------------------------------------- | ------------------------------------------ |
| `quality-gate`          | `yarn lint/typecheck/build`, pre-commit | 0 error, coverage thresholds               |
| `db-guardian`           | `schema.ts`, `migrations/*.sql`         | Drift Drizzle↔SQL, RLS REVOKE              |
| `security-auditor`      | `auth/**`, `middleware/**`, deps        | `audit:security`, semgrep, gitleaks        |
| `api-contract-guardian` | `*.controller.ts`, `api-contracts`      | OpenAPI + E2E journey                      |
| `typescript-strict`     | `*.ts`                                  | no-any, no-floating, branded ids           |
| `test-strategist`       | `*.test.ts`                             | Vitest 3.2, tenant isolation               |
| `frontend-a11y`         | `*.tsx`, `tokens.css`                   | Tailwind v4 @theme, Button, Storybook a11y |
| `arch-lint`             | `src/**/*.ts`                           | dep-cruiser boundaries                     |
| `perf-budget`           | `next build`, `/metrics`                | First Load <250kB, p95                     |
| `commit-hygiene`        | `git commit`                            | conventional, branch dev, husky            |

## Agents (`.opencode/agents/*.md`)

- `quality-gate` — bloque commit si gate rouge
- `security-auditor` — secrets + RLS + hardening
- `db-guardian` — drift + RLS bypass
- `arch-guardian` — boundaries + design

## Tooling

- `knip.json` + `yarn knip` (dead code)
- `.dependency-cruiser.cjs` + `yarn dep-cruise` (common no domain, no direct pool, web no direct fetch)
- `vitest.config.ts` thresholds 70/60 (root) 65/55 (web)
- `.husky/pre-commit` → `lint-staged`, `commit-msg` → `commitlint`
- `.gitleaks.toml` allowlist localhost/fixtures
- `scripts/check-drizzle-drift.mjs` + `scripts/check-openapi.mjs`
- `package.json` scripts `knip`, `dep-cruise`, `drift:*`, `quality`
- `turbo.json` tâches `knip`, `dep-cruise`
- CI `ci.yml` : `quality` enrichi format/knip/dep-cruise/drift + `security` secrets + `perf` web build

## Usage

```bash
# Avant commit/PR
yarn quality
yarn audit:security
yarn dep-cruise
yarn knip

# Via opencode
/opencode:quality
/opencode:security
```

Restart opencode après édition `opencode.json` (config non hot-reload).
