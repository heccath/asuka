---
name: frontend-a11y
description: Use when building UI in apps/web — Tailwind v4 tokens, shadcn/ui, Storybook, accessibility, CloudBoard design system. Triggers on **/*.tsx, tokens.css, components/ui.
---

# Frontend A11y & Design — asuka

Surcouche de `frontend-design` + `shadcn-ui` + `accessibility` externe pour asuka web.

## Tokens (AGENTS.md)

- Tailwind v4 CSS-first `@theme` dans `apps/web/src/app/tokens.css` — seules couleurs définies en `@theme` génèrent classes. `primary-*` OK, `brand-600/700` `:root` = 0 classe. Vérifier avant usage.

## Composants

- `Card`, `StatCard`, `DataTable`, `Button` `apps/web/src/components/ui/Button.tsx:26` `rounded-xl` obligatoire. Chercher `<button` brut hors `components/ui` → 0 toléré (`plan-amelioration.md:44` 24 `rounded-md` corrigés).
- `DetailGrid` pour détails modale, `Tabs`, `Input`, `Select`, `Modal` harmonisés.

## A11y gates

- Storybook `addon-a11y` `apps/web/package.json:22` → `yarn workspace @repo/web build-storybook` + a11y checks.
- ESLint Next `no-location-assign` `apps/web/src/components/auth/AuthGate.tsx:267` warning connu.
- Vérifier `aria-*`, focus visible, labels sur chaque nouveau composant.

## Run

```bash
yarn workspace @repo/web lint
yarn workspace @repo/web build-storybook
```

## Next 16 specifics

Lire `node_modules/next/dist/docs/` avant coding (App Router breaking changes `apps/web/AGENTS.md`).
