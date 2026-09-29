# Guide de contribution

Merci de contribuer à **asuka** ! Ce guide décrit le workflow à suivre pour tous les
changements sur le monorepo.

## Prérequis

- **Node.js** 20+
- **Yarn 4** (`corepack enable`)
- **Git**
- **Docker** (optionnel, pour les services)
- **Flutter SDK** (uniquement pour les apps mobile / desktop)

## Installation

```bash
# Cloner le dépôt
git clone <url-du-depot> asuka
cd asuka

# Installer les dépendances
yarn install

# Vérifier l'état du projet
yarn typecheck
yarn lint
```

## Workflow de développement

### 1. Créer une branche

```bash
# Toujours partir de la branche dev (branche de développement principale)
git checkout dev
git pull origin dev
git checkout -b feature/ma-fonctionnalite
```

### Conventions de nommage des branches

| Préfixe     | Usage                   |
| ----------- | ----------------------- |
| `feature/`  | Nouvelle fonctionnalité |
| `fix/`      | Correction de bug       |
| `docs/`     | Documentation           |
| `refactor/` | Refactorisation         |
| `test/`     | Tests                   |
| `chore/`    | Maintenance             |

> Exemples : `feature/multi-tenant`, `fix/calcul-interets`, `docs/architecture`.

### 2. Développer

```bash
# Lancer le mode dev
yarn dev

# Dans un autre terminal, vérifier le code
yarn lint
yarn typecheck
yarn test

# Web : vérifier que les deux thèmes (clair/sombre) restent lisibles (WCAG AA)
yarn workspace @repo/web check:contrast
```

> **Couleurs du web** : n'écrivez **jamais** de couleur Tailwind en dur
> (`text-slate-900`, `bg-white`, `text-primary-700`…). Utilisez les **rôles
> sémantiques** générés par `apps/web/src/styles/tokens.css` — `bg-canvas`,
> `bg-surface`, `bg-elevated`, `bg-subtle`, `text-ink`, `text-muted`,
> `text-faint`, `border-hairline`, `text-on-accent`, `bg-accent-solid`…
> Ils sont définis une fois en clair (`:root`) et une fois en sombre
> (`[data-theme='dark']`), donc un même composant reste lisible dans les deux
> thèmes sans code supplémentaire. Toute nouvelle couleur doit être ajoutée
> dans les **deux** blocs, sinon `check:contrast` échoue.

> **`@source` obligatoire** : `apps/web/src/app/globals.css` déclare
> `@source '../../'`. Sans lui, Tailwind v4 (détection automatique depuis la
> racine du monorepo) **ne génère pas les classes de couleur arbitraire**
> (`bg-[#1A1225]`, `from-[#…]`, `to-[#…]`). Symptôme rencontré : l'aplat de
> marque du login perdait son dégradé sombre, et son texte blanc devenait
> **illisible sur fond blanc**. Après toute modification de `globals.css`,
> vérifier que `.from-\[#…\]` est bien présent dans le CSS servi.

> **HeroUI retiré** : la feuille `@heroui/styles` injecte `--muted`,
> `--surface`, `--background` **hors de tout `@layer`**, donc elle écrasait
> les tokens de `tokens.css` — symptôme observé : texte secondaire **noir sur
> fond noir**. `Button.tsx` est redevenu un `<button>` natif (API identique) et
> `globals.css` n'importe plus HeroUI. **Ne pas réintroduire `@heroui/styles`
> sans vérifier les collisions de variables** (`--muted`, `--surface`,
> `--background`, `--border` sont des rôles de l'app).

### 3. Committer

Le message de commit est validé par **commitlint** :

```bash
git add .
git commit -m "feat: add new feature"
```

### Conventions de commit

Format : `<type>: <description>`

| Type       | Description                           |
| ---------- | ------------------------------------- |
| `feat`     | Nouvelle fonctionnalité               |
| `fix`      | Correction de bug                     |
| `docs`     | Documentation                         |
| `style`    | Formatage (pas de changement de code) |
| `refactor` | Refactorisation                       |
| `perf`     | Amélioration des performances         |
| `test`     | Ajout ou modification de tests        |
| `build`    | Changements de build ou dépendances   |
| `ci`       | Configuration CI                      |
| `chore`    | Autres changements                    |
| `revert`   | Annulation d'un commit                |

Règles commitlint appliquées dans ce projet :

- Type dans la liste ci-dessus (obligatoire) ;
- Sujet ≤ **100 caractères** ;
- Casse du sujet libre.

**Exemples :**

```bash
git commit -m "feat: add operator configuration"
git commit -m "fix: resolve loan interest calculation"
git commit -m "docs: update deployment guide"
```

### 4. Push et Pull Request

```bash
git push origin feature/ma-fonctionnalite
```

Créez une Pull Request vers **`dev`**.

### Structure d'une Pull Request

```markdown
## Description

Brève description des changements.

## Changements

- Liste des modifications
- Fichiers ajoutés/modifiés

## Tests

Comment tester les changements :

1. Étape 1
2. Étape 2

## Checklist

- [ ] Tests ajoutés/mis à jour
- [ ] Lint et typecheck passent
- [ ] Documentation mise à jour
```

## Guidelines de code

### TypeScript (strict)

```typescript
// ✅ Bon
function calculateTotal(items: Item[]): number {
  return items.reduce((sum, item) => sum + item.price, 0);
}

// ❌ Mauvais
function calculateTotal(items: any): any {
  // ...
}
```

Règles :

- Toujours typer les paramètres et les retours ;
- Éviter `any`, préférer `unknown` ;
- Pas de `console.log` dans le code applicatif (`no-console` warn — utiliser le logger).

### Ordre des imports (imposé par ESLint)

1. Modules Node.js natifs ;
2. Packages externes ;
3. Packages du monorepo (`@repo/*`) ;
4. Imports relatifs.

```typescript
import { readFile } from 'node:fs';
import { useState } from 'react';
import { formatDate } from '@repo/utils';
import { UserCard } from './components/UserCard';
```

### Nommage

| Type             | Convention       | Exemple           |
| ---------------- | ---------------- | ----------------- |
| Variables        | camelCase        | `userName`        |
| Constantes       | UPPER_SNAKE_CASE | `MAX_RETRIES`     |
| Fonctions        | camelCase        | `getUserById`     |
| Classes          | PascalCase       | `UserService`     |
| Interfaces/Types | PascalCase       | `UserProfile`     |
| Fichiers         | kebab-case       | `user-service.ts` |
| Composants React | PascalCase       | `UserCard.tsx`    |

### Error handling

```typescript
import { tryCatchAsync, match } from '@repo/result';

const result = await tryCatchAsync(() => fetchUser(id));
return match(result, {
  ok: user => user,
  err: error => {
    logger.error('Failed to fetch user', { id, error });
    throw new AppError('USER_NOT_FOUND', error.message);
  },
});
```

### Promises

`@typescript-eslint/no-floating-promises` est en **error** : toutes les promesses
doivent être gérées (`await`, `.catch()`, `void` explicite).

## Tests

Les tests utilisent **Vitest** :

```typescript
// packages/utils/src/__tests__/string.test.ts
import { describe, it, expect } from 'vitest';
import { capitalize } from '../string';

describe('capitalize', () => {
  it('should capitalize first letter', () => {
    expect(capitalize('hello')).toBe('Hello');
  });
});
```

```bash
yarn test                 # tous les tests
yarn test -- --watch      # mode watch
yarn test:coverage        # avec couverture
yarn test --filter=@repo/utils   # un package précis
```

## Ajouter un package partagé

La méthode recommandée utilise le CLI :

```bash
nexu-app add package --name my-package
```

Structure d'un package :

```
packages/my-package/
├── src/
│   └── index.ts       # point d'entrée (exports)
├── package.json       # name: "@repo/my-package"
├── tsconfig.json
└── tsup.config.ts     # build ESM + types
```

## Ajouter une application

```bash
yarn generate:app my-app next 3000
```

Le script génère l'app, son `Dockerfile` multi-stage, ses compose dev/prod et met à
jour le compose principal. Voir [scripts.md](scripts.md).

## Documentation

Toute fonctionnalité impactant le comportement du projet doit être documentée dans
`docs/` (et le README si pertinent). Conventions :

- Documents en **français** ;
- Mettre à jour les documents existants avant d'en créer de nouveaux ;
- Lien croisé entre documents quand c'est pertinent.

## En cas de doute

- Ouvrez une **issue** pour discuter d'un changement important avant de coder ;
- Précisez le **contexte métier** (acteurs, produits, tenants) dans la description —
  voir [product.md](product.md) ;
- Les questions d'architecture multi-tenant doivent être validées avec l'équipe avant
  implémentation.
