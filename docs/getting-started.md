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
