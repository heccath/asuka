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

# Audit « opérateur unique » : échoue tant qu'une trace du multi-tenant subsiste
yarn workspace @repo/database audit:single-operator
```

> ⚠️ **`NODE_ENV` pendant le build** : `next build` **échoue** avec
> `TypeError: Cannot read properties of null (reading 'useContext')` sur
> `/_global-error` si `NODE_ENV=development` est présent dans l'environnement.
> Bug connu de Next 16 [#94810](https://github.com/vercel/next.js/issues/94810),
> reproduit y compris sur une app vierge, lié au code router interne de Next
> (`navigation.js` / `layout-router.js`) — **aucun correctif applicatif**
> (`global-error.tsx`, `dynamic = 'force-dynamic'`, `--webpack` ne le
> contournent pas). Le build est vert avec `NODE_ENV=production`, ce qui est le
> cas de la CI. Les pages sont rendues dynamiquement (`ƒ`) : l'app étant un
> dashboard protégé par session, elles n'ont pas vocation à être prérendues.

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
- Précisez le **contexte métier** (acteurs, structures, produits) dans la description —
  voir [product.md](product.md) ;
- Les questions d'architecture (opérateur unique, périmètre structure) doivent être
  validées avec l'équipe avant implémentation — voir [ADR-007](adr/ADR-007.md).

---

## Démarrer en développement

```bash
yarn dev      # API 4004 + web 3004
```

> ⚠️ **`NODE_ENV` peut être hérité `production` de votre session.** Le `.env`
> racine l'impose (`next build` échoue au prerender avec `development`), et cette
> valeur se propage au process API. `apps/api/dev.mjs` charge `apps/api/.env`
> (qui déclare `NODE_ENV=development`) **sans écraser** une variable déjà
> présente dans le shell : si votre session exporte `NODE_ENV`, elle l'emporte
> et l'API refuse de démarrer (« `JWT_SECRET` est obligatoire en production »).
>
> Correctif au cas où :
>
> ```powershell
> $env:NODE_ENV='development'; yarn dev
> ```
>
> **L'API ne charge aucun `.env`** (ni dotenv ni `--env-file`) : hors `yarn dev`,
> `yarn workspace @repo/api start` lit uniquement l'environnement du shell.

> ⚠️ **Un `EADDRINUSE` sur 3004/4004 signifie qu'un serveur tourne déjà** — un
> `yarn dev` oublié, ou les serveurs d'un smoke test. Arrêtez-le plutôt que de
> forcer :
>
> ```powershell
> Get-NetTCPConnection -LocalPort 3004 -State Listen | ForEach-Object {
>   Stop-Process -Id $_.OwningProcess -Force
> }
> ```

## Envoi d'emails (SMTP)

L'API envoie des emails via `nodemailer`. Le canal est sélectionné au
démarrage (`buildNotificationSender()` dans `main.ts`) :

| Configuration                                                     | Comportement                                                                                  |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` renseignés | Envoi réel                                                                                    |
| Variables vides                                                   | Les messages sont **journalisés dans la console** et un avertissement le signale au démarrage |

L'application démarre dans les deux cas : en développement sans identifiants,
on préfère voir le contenu du message plutôt que voir l'envoi échouer.

### Gmail

Gmail refuse le mot de passe du compte et exige un **mot de passe
d'application** :

1. Compte Google → **Sécurité** → **Validation en 2 étapes** : activer.
2. Compte Google → **Sécurité** → **Mots de passe d'application** → Créer.
3. Renseigner les variables dans `apps/api/.env` (gitignoré) :

```bash
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465          # 465 = SSL/TLS, 587 = STARTTLS
SMTP_USER=vous@gmail.com
SMTP_PASSWORD=le-mot-de-passe-application-16-caracteres
MAIL_FROM="Asuka <vous@gmail.com>"
```

> ⚠️ Le mot de passe d'application **n'est jamais versionné**. En production,
> le fournir via le gestionnaire de secrets de la plateforme.

### Ce qui est envoyé aujourd'hui

| Événement                            | Template                    | Contenu                                                   |
| ------------------------------------ | --------------------------- | --------------------------------------------------------- |
| Création de compte avec mot de passe | `compte_cree`               | identifiant + mot de passe provisoire + lien de connexion |
| Création de compte sans mot de passe | `invitation`                | lien `/invite?token=…` (valable 7 jours)                  |
| Mot de passe modifié                 | `mot_de_passe_reinitialise` | alerte sécurité                                           |

`WEB_URL` détermine le destinataire des liens : il doit pointer vers le **front**
Next, pas vers l'API.

L'envoi n'annule jamais l'opération métier : si le SMTP est injoignable,
l'erreur est journalisée et le compte reste créé.

---

## Tests E2E (`yarn e2e`)

Le projet Playwright `web-shell` (22 tests) exige **trois** conditions, facile à
oublier :

```bash
# 1. l'API et le web doivent tourner
yarn workspace @repo/api dev      # 4004
yarn workspace @repo/web dev      # 3004  (drapeau --webpack obligatoire)

# 2. la base doit être migrée ET seedée
yarn workspace @repo/database migrate
yarn workspace @repo/database seed      # comptes @e2e.test + matrice RBAC

# 3. E2E_WEB=1 est obligatoire
E2E_WEB=1 yarn e2e
```

> ⚠️ **Pièges observés en pratique :**
>
> - **`E2E_WEB=1` manquant** → les 22 tests sont `skipped`, sans la moindre
>   erreur : un run « vert » ne prouve rien. Vérifiez le nombre de tests exécutés.
> - **`NODE_ENV=production` désactive le mode démo.** Le `.env` racine impose
>   `production` (requis pour `next build`), et cette valeur est héritée par le
>   runner : les tests qui naviguent en mode démo échouent alors avec « 0 lien ».
>   Lancez le dev dans un shell qui surcharge `NODE_ENV=development`.
> - **Le limiteur d'auth est à 10 requêtes/minute par IP.** Deux runs E2E
>   rapprochés produisent des `429` et des timeouts en cascade. Attendez ~1 min.
> - **Les données créées par l'UI** (produit `E2E-NEW`, agencies, caisses) sont
>   purgées par `cleanupOperator` (`e2e/tests/support.ts`) : ne les créez pas à la
>   main en base, le run suivant échouerait sur un doublon.
> - **Le fixture E2E purge par marqueurs**, pas par tenant (il n'y en a plus) :
>   domaine `@e2e.test`, structure « Agence E2E », codes produits `E2E-*`. Tout
>   objet créé en dehors de ces marqueurs survit aux runs.
> - **⛔ Ne lancez JAMAIS `yarn test` (Vitest API) et `yarn e2e` en parallèle.** Les
>   deux partagent la base `asuka`. Les fixtures Vitest suppriment et recréent les
>   rôles RBAC (`chef_agence`, `caissier`, `agent`) : si un E2E lit `/api/v1/me`
>   pendant ce rechargement, il obtient un menu vide et une dizaine de tests
>   échouent sans raison apparente. C'est aussi pour cela que
>   `apps/api/vitest.config.ts` impose `fileParallelism: false`.
> - **Le compte `admin@asuka.test` survit désormais à `yarn test`**
>   (`resetBusinessData` le recrée via `ensureDevAdmin`). Avant ce correctif, toute
>   suite de tests vidait `users` et la page /login proposait des identifiants
>   morts (« Identifiants invalides ») alors que le seed venait d'être rejoué.
> - **Le limiteur d'auth est à 10 tentatives/minute par IP.** Cliquer plusieurs fois
>   sur « Administrateur » échoue ensuite sur un `429` affiché comme « Identifiants
>   invalides » si l'UI n'expose pas le message 429. C'est une protection
>   volontaire, pas un bug : attendre une minute.
