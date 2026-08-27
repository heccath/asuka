---
name: api-contract-guardian
description: Use when changing API routes, controllers, DTOs, or OpenAPI spec. Ensures HTTP contract {error,message}, status codes, and packages/api-contracts sync.
---

# API Contract Guardian — asuka

Contrat HTTP verrouillé par E2E + Vitest (AGENTS.md: HTTP contract locked).

## Contrat canonique

- Erreurs: `{ error, message }` via `apps/api/src/common/filters/all-exceptions.filter.ts:46` (mapping `AuthError`/`HttpError`/`HttpException` 404→`not_found`).
- Statuts stables, payloads stables.
- Préfixe: `/api/v1/*`, health `/health` + `/api/v1/health/db` + `/metrics` (Prometheus) `main.ts:54`.

## Checks

1. **OpenAPI drift:** `packages/api-contracts/openapi.yaml` doit refléter tout nouveau controller. Run:
   ```bash
   yarn workspace @repo/api build && node scripts/check-openapi.mjs
   ```
2. **E2E journey:** `e2e/tests/journey.spec.ts` KYC→crédit→caisse→clôture tenant `TESTE2E` séquentiel `workers:1`.
3. **Smoke:** `curl -sf http://localhost:4004/health && curl -sf http://localhost:4004/metrics | grep http_requests_total` (`ci.yml:128`).

## Règle

Jamais changer route/status/payload sans mettre à jour `packages/api-contracts` + `e2e/` + tests Vitest. Garder `ValidationPipe` `main.ts:88` en `whitelist:false` progressif.
