---
name: security-auditor
description: Use when auditing security — secrets detection, dependency audit, RLS, OTP, rate limiting, headers. Triggers on auth, middleware, dependencies, or pre-PR security gate.
---

# Security Auditor — asuka

Covers `security.md`, `scripts/audit.mjs`, `apps/api/src/middleware/hardening.ts`, RLS.

## Gates

- `yarn audit:security` → `scripts/audit.mjs:142` (npm audit + secrets `audit.mjs:210` patterns AWS/GH/JWT/DB URL) — faux positifs filtrés localhost/fixtures.
- CI `ci.yml:44` `yarn npm audit --recursive --environment production --severity high` bloquant P0/P1.
- **Semgrep:** `npx semgrep --config auto --error apps/api/src` (optionnel, ajoute règles `eslint-plugin-security` si installé).
- **Gitleaks pre-commit:** `gitleaks protect --staged`.

## Checklist manuelle

- [ ] `CORS_ORIGINS` restreint `hardening.ts:238`, `helmet()` `main.ts:43`, `express.json limit 1mb` `main.ts:45`, `globalLimiter 600/min` `hardening.ts:249`, `authLimiter 10/min` `main.ts:68`
- [ ] `X-Request-Id` `hardening.ts:33`, logs JSON si `LOG_FORMAT=json`
- [ ] `asuka_app` sans privilège direct sur tables sensibles (`REVOKE` migration 0017)
- [ ] OTP 5 tentatives max `auth/otp.ts:5`, invite 7j `users.invite_token`
- [ ] Aucun secret en clair `.env` ignoré `.gitignore`, `invite_token` hashé ?

## Run

```bash
yarn audit:security
yarn audit --verbose   # détail vuln
npx semgrep --config p/owasp-top-ten apps/api/src
```
