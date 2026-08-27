---
name: perf-budget
description: Use when checking performance — bundle size, Next build, API metrics, rate limiting, timeout. Triggers on next.config, webpack, metrics, hardening.
---

# Perf Budget — asuka

- **Web:** Next `build --webpack` `apps/web/package.json:7` requis (`--webpack` flag). Budget: JS <250kB first load, vérifier `next build` output. `performance` skill externe + `core-web-vitals`.
- **API:** `/metrics` Prometheus `apps/api/src/metrics/metrics.ts`, scrape `ci.yml:132` `http_requests_total`. Objectif p95 <300ms (à mesurer `scripts/mesure-sla.ts`).
- **Hardening:** `globalLimiter 600/min` `hardening.ts:249`, `timeout 30s` `hardening.ts:266`, `body 1mb` `main.ts:45`. Vérifier `trust proxy` `main.ts:40`.

## Run

```bash
yarn workspace @repo/web build 2>&1 | grep -E "First Load|Route"
curl -sf http://localhost:4004/metrics | grep http_request_duration
yarn workspace @repo/api sla:measure
```
