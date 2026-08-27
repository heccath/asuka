---
name: quality-gate
description: Use when running quality gates — yarn lint, typecheck, build, test with coverage, format:check, knip, dep-cruiser. Aggregates local gates before commit/PR for asuka monorepo.
---

# Quality Gate — asuka

Gate unique qui reproduit la CI locale avant tout commit/PR.

## Commande canonique

```bash
yarn lint && yarn typecheck && yarn build && yarn test:coverage && yarn format:check && yarn knip && yarn dep-cruise
```

## Seuils

- lint: 0 error, 0 warning toléré hors `no-console` warn listé (`apps/api/src/auth/otp.ts:34`)
- typecheck: 0 error (`tsc --noEmit`)
- coverage: lines 80% / branches 70% (vitest v8)
- knip: 0 fichier/export inutilisé
- dep-cruiser: 0 violation

## Turbo

- `turbo.json:8` `lint/typecheck` dépendent de `^build` (upstream), `test` dépend de `build`. Toujours `yarn lint` avant `typecheck`.

## Procédure avant commit

1. `yarn lint` → fix
2. `yarn typecheck`
3. `yarn build`
4. `yarn test` (ou `yarn workspace @repo/api test` si DB disponible)
5. Si échec → ne pas committer.

## Références

- `scripts/audit.mjs:388` ESLint+TS
- `.github/workflows/ci.yml:18` jobs quality
