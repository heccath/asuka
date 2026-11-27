# Premiers pas

Guide de démarrage pour installer et utiliser le monorepo **asuka** sur ta machine.

## 1. Prérequis

| Outil       | Version minimale | Notes                                     |
| ----------- | ---------------- | ----------------------------------------- |
| **Node.js** | 20+              | Nécessaire pour Yarn, Turborepo, les apps |
| **Yarn**    | 4.x              | Activer via `corepack enable`             |
| **Flutter** | dernière stable  | Uniquement pour les apps desktop / mobile |
| **Docker**  | —                | Optionnel (services, prod)                |

### Activer Yarn 4

```bash
corepack enable
yarn --version   # doit afficher 4.x
```

Si Corepack est indisponible :

```bash
npm install -g yarn@4
```

## 2. Installer le projet

```bash
# Depuis la racine du dépôt
yarn install
```

Yarn 4 installe en mode **PnP** : pas de gros `node_modules`, le cache est géré dans
`.yarn/cache/`. Les fichiers `yarn.lock` et `.pnp.cjs` doivent être commités.

## 3. Vérifier l'installation

```bash
yarn typecheck    # Types TypeScript (tout le monorepo)
yarn lint         # ESLint
yarn test         # Vitest
```

Tout doit passer sans erreur (en mode minimal, aucun package n'est en scope, c'est normal).

## 4. Créer sa première application

### Web (Next.js)

```bash
yarn generate:app web next 3000
```

Génère `apps/web/` (App Router, TypeScript, Tailwind, ESLint) + `docker/Dockerfile`

- compose + mise à jour de `docker/docker-compose.yml`.

### API (backend)

```bash
# Express
yarn generate:app api express 4004

# ou Fastify / Hono
yarn generate:app api fastify 4004
yarn generate:app api hono 4004
```

### Mode interactif

```bash
yarn generate:app
# > App name: web
# > Select framework: Next.js (frontend)
# > Port: 3000
```

## 5. Lancer le développement

```bash
# Toutes les apps en mode dev (Turborepo)
yarn dev

# Une app en particulier
yarn dev --filter=@repo/web
```

Puis ouvre `http://localhost:3004` (web) ou `http://localhost:4004` (api).

## 6. Ajouter des packages partagés

```bash
# Liste des packages disponibles
nexu-app add package

# Ajouter un package précis (ex : logger)
nexu-app add package --name logger
```

Les packages partagés vivent dans `packages/` et sont importables depuis n'importe
quelle app via `@repo/<package>`.

## 7. Services Docker (base de données, etc.)

Les compose racines (`docker/`) prévoient PostgreSQL et Redis :

```bash
# Environnement de dev complet (web + api + db)
yarn docker:dev
```

Pour ne lancer que la base de données :

```bash
docker compose -f docker/docker-compose.dev.yml up db -d
```

## 8. Variables d'environnement

Les fichiers `.env` ne sont **jamais commités** (`.gitignore`).

```bash
# Racine (.env) — modèle
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/asuka
DB_USER=postgres
DB_PASSWORD=postgres
DB_NAME=asuka
API_URL=http://localhost:4004
NODE_ENV=development
```

Chaque app peut avoir ses propres variables (`apps/web/.env.local`, `apps/api/.env`).
Un modèle committé `.env.example` est recommandé pour documenter les variables requises.

### Base de test dédiée (API)

Les tests d'intégration de l'API **purgent les données métier** de la base avant chaque
suite. Ils ne doivent donc **jamais** viser la base de recette (`asuka`) ni la base d'un
autre projet (port 5432 sur certaines machines).

- `apps/api/vitest.config.ts` charge `apps/api/.env.test` en priorité (il écrase les
  variables du shell) puis `apps/api/.env`.
- Une garde refuse de lancer les tests si `DATABASE_URL` ou `APP_DATABASE_URL` pointe
  sur le port 5432 ou sur une base dont le nom ne finit pas par `_test`. En CI
  (`CI` définie), la base est celle du service éphémère du job, la garde ne s'applique pas.
- `apps/api/.env.test` n'est pas versionné ; son modèle est `apps/api/.env.test.example`.
- La garde est partagée (`scripts/assert-test-database.mjs`) : elle encadre les suites API,
  l'E2E (`e2e/`, qui exige `DATABASE_URL` et `APP_DATABASE_URL` exportées) et la config
  racine, qui n'exécute plus les suites API ni E2E.
- Les scripts de base (`migrate`, `seed`, `seed-otp`) n'ont plus de repli : `DATABASE_URL`
  doit être définie, avec un port explicite différent de 5432 hors CI, sans paramètre
  `host`/`port`/`dbname` dans l'URL.
- La réinitialisation du schéma (`db:reset`, `migrate --reset`) est destructive : elle exige
  la confirmation du nom de la base, par exemple pour la recette :

```powershell
$env:RESET_CONFIRM = "asuka"
yarn workspace @repo/database db:reset
```

- Le bypass de la garde n'existe que sous GitHub Actions (`CI=true` ET `GITHUB_ACTIONS=true`).
  Une variable `CI` exportée dans un shell ne suffit pas.
- L'E2E ne réutilise jamais une API déjà lancée (`reuseExistingServer: false`) : elle lance
  la sienne, avec les variables validées par la garde.

Mise en place locale (une fois) :

```powershell
# 1. Créer la base de test sur le conteneur local (port 5433)
docker exec asuka-postgres psql -U postgres -d postgres -c "CREATE DATABASE asuka_test"

# 2. Migrer et seeder la base de test (sans toucher à asuka)
Set-Location D:\workspace\naxxao.corp\asuka\packages\database
$env:DATABASE_URL = "postgres://postgres:<MOT_DE_PASSE_POSTGRES>@localhost:5433/asuka_test"
node scripts/migrate.mjs
node scripts/seed.mjs

# 3. Créer apps/api/.env.test à partir de apps/api/.env.test.example
```

Lancer les tests API ensuite :

```powershell
Set-Location D:\workspace\naxxao.corp\asuka\apps\api
yarn vitest run
```

Pour la recette manuelle, garder `asuka` (port 5433) comme base de travail : les suites
API ne la touchent plus.

## 9. Committer

Les commits sont validés par **commitlint** (conventions conventionnelles) :

```bash
git add .
git commit -m "feat: add web app"
```

Types autorisés : `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`,
`build`, `ci`, `chore`, `revert` — sujet ≤ 100 caractères.

## 10. Récapitulatif des commandes utiles

| Commande                    | Rôle                         |
| --------------------------- | ---------------------------- |
| `yarn install`              | Installe les dépendances     |
| `yarn dev`                  | Dev toutes les apps          |
| `yarn build`                | Build tout                   |
| `yarn typecheck`            | Vérifie les types            |
| `yarn lint` / `yarn format` | Qualité du code              |
| `yarn test`                 | Tests Vitest                 |
| `yarn generate:app`         | Nouvelle app                 |
| `yarn audit`                | Audit sécurité + qualité     |
| `nexu-app update`           | Mise à jour du template Nexu |

## Prochaines étapes

1. Créer les apps : `yarn generate:app web next 3000` + une API ;
2. Ajouter les packages partagés utiles au métier (types, logger, utils) ;
3. Formaliser le domaine métier (voir [product.md](product.md)) ;
4. Mettre en place la CI et le déploiement (voir [deployment.md](deployment.md)).
