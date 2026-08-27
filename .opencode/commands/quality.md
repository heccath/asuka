---
description: Run full quality gates (lint, typecheck, build, tests, coverage, audit) — blocking.
---

Run the full quality suite for asuka:

1. `yarn lint`
2. `yarn typecheck`
3. `yarn build`
4. `yarn test` (or `yarn workspace @repo/api test` if DB available)
5. `yarn audit:quality`

Surface errors with `file:line` and fix before commit. Never commit if any gate fails.

$ARGUMENTS
