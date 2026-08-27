---
name: commit-hygiene
description: Use when committing, branching, or reviewing commit messages — conventional commits, branch from dev, PR to dev, no push without gates. Triggers on .git, commitlint.config.js, .lintstagedrc.cjs.
---

# Commit Hygiene — asuka

- **Conventional commits** `commitlint.config.js:4` `feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert` ≤100 chars. `subject-case` disabled.
- Branche depuis `dev`, PR vers `dev` (`deployment.md:5`).
- **Règle AGENTS.md:** jamais `git commit`/`push` sans demande explicite + gates `lint` `typecheck` `build` verts.
- **lint-staged** `.lintstagedrc.cjs:2` `eslint --fix` + `prettier --write` sur `*.ts`.
- **No push sans gates:** `yarn lint && yarn typecheck && yarn build` avant commit.

## Hooks

- `.husky/pre-commit` → `lint-staged`
- `commit-msg` → `commitlint`
- `pre-push` → `gitleaks protect`

## CI

`ci.yml:3` concurrency `ci-${{ github.ref }}` cancel-in-progress, gates sur PR `dev/main`.
