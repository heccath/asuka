---
name: commit-hygiene
description: Use when committing, branching, or reviewing commit messages — conventional commits, branch from dev, PR to dev, no push without gates. Triggers on .git, commitlint.config.js, .lintstagedrc.cjs.
---

# Commit Hygiene — asuka

- **Conventional commits** `commitlint.config.js:4` `feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert` ≤100 chars. `subject-case` disabled.
- Branche depuis `dev`, PR vers `dev` (`deployment.md:5`).
- **⛔ Règle GIT STRICT AGENTS.md:** JAMAIS `git commit`/`push`/`gh pr create` sans que l'utilisateur ait écrit explicitement « commit », « pousse », « push » ou « crée la PR ». Même si les gates sont verts, présenter `git status`/`git diff` et attendre l'ordre.
- **Avant commit/push demandé:** `yarn lint && yarn typecheck && yarn build` + tests concernés, corriger toutes les erreurs, puis commit. Ne pas committer si un gate échoue.
- **lint-staged** `.lintstagedrc.cjs:2` `eslint --fix` + `prettier --write` sur `*.ts`.
- **No push sans gates:** `yarn lint && yarn typecheck && yarn build` avant commit.

## Hooks

- `.husky/pre-commit` → `lint-staged`
- `commit-msg` → `commitlint`
- `pre-push` → `gitleaks protect`

## CI

`ci.yml:3` concurrency `ci-${{ github.ref }}` cancel-in-progress, gates sur PR `dev/main`.
