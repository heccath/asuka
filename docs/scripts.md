# Documentation des Scripts

Ce document décrit les scripts disponibles dans le monorepo **asuka** (géré avec **Yarn 4**).

## 1. Scripts racine (`package.json`)

### Développement

| Script  | Commande                             | Description                              |
| ------- | ------------------------------------ | ---------------------------------------- |
| `dev`   | `turbo dev --filter='./apps/*'`      | Lance les apps en mode développement     |
| `build` | `turbo build`                        | Build tous les packages et apps          |
| `clean` | `turbo clean && rm -rf node_modules` | Nettoie les caches et artefacts de build |

### Qualité du code

| Script         | Commande           | Description                                |
| -------------- | ------------------ | ------------------------------------------ |
| `lint`         | `turbo lint`       | Vérifie le code avec ESLint                |
| `lint:fix`     | `turbo lint:fix`   | Corrige automatiquement les erreurs ESLint |
| `format`       | `prettier --write` | Formate le code avec Prettier              |
| `format:check` | `prettier --check` | Vérifie le formatage                       |
| `typecheck`    | `turbo typecheck`  | Vérifie les types TypeScript               |

### Tests

| Script          | Commande              | Description                     |
| --------------- | --------------------- | ------------------------------- |
| `test`          | `turbo test`          | Exécute tous les tests (Vitest) |
| `test:coverage` | `turbo test:coverage` | Tests avec couverture           |

### Docker

| Script         | Commande                                                 | Description                    |
| -------------- | -------------------------------------------------------- | ------------------------------ |
| `docker:dev`   | `docker-compose -f docker/docker-compose.dev.yml up`     | Environnement de dev Docker    |
| `docker:build` | `docker-compose -f docker/docker-compose.prod.yml build` | Build des images de production |
| `docker:prod`  | `docker-compose -f docker/docker-compose.prod.yml up -d` | Environnement de prod Docker   |

### Génération, audit et version

| Script           | Commande                                 | Description                     |
| ---------------- | ---------------------------------------- | ------------------------------- |
| `generate:app`   | `node scripts/generate-app.mjs`          | Génère une nouvelle application |
| `audit`          | `node scripts/audit.mjs`                 | Audit complet du code           |
| `audit:security` | `node scripts/audit.mjs --security`      | Audit de sécurité               |
| `audit:quality`  | `node scripts/audit.mjs --quality`       | Audit de qualité                |
| `audit:fix`      | `node scripts/audit.mjs --quality --fix` | Audit qualité + auto-correction |
| `nexu:version`   | `cat .nexu-version`                      | Affiche la version du template  |

---

## 2. `generate-app.mjs`

Crée une nouvelle application dans le monorepo avec support de multiples frameworks.

### Usage

```bash
# Mode interactif
yarn generate:app

# Avec arguments : <nom> [framework] [port]
yarn generate:app web next 3000
```

### Frameworks supportés

#### Frontend

| Framework     | Clé           | Port par défaut | Description                |
| ------------- | ------------- | --------------- | -------------------------- |
| Next.js       | `next`        | 3000            | Framework React full-stack |
| Vite + React  | `vite-react`  | 5173            | SPA React rapide           |
| Vite + Vue    | `vite-vue`    | 5173            | SPA Vue.js                 |
| Vite + Svelte | `vite-svelte` | 5173            | SPA Svelte                 |
| Nuxt          | `nuxt`        | 3000            | Framework Vue full-stack   |

#### Backend

| Framework  | Clé       | Port par défaut | Description                    |
| ---------- | --------- | --------------- | ------------------------------ |
| Express.js | `express` | 4004            | Framework Node.js classique    |
| Fastify    | `fastify` | 4004            | Framework Node.js performant   |
| Hono       | `hono`    | 4004            | Framework ultraléger           |
| NestJS     | `nestjs`  | 4004            | Framework TypeScript structuré |
| Empty      | `empty`   | 3000            | Projet Node.js vide            |

### Fichiers créés

```
apps/<nom>/
├── src/
│   └── index.ts              # Point d'entrée (backend) / app (frontend)
├── docker/
│   ├── Dockerfile            # Multi-stage (base → deps → dev → builder → prod)
│   └── nginx.conf            # Pour Vite uniquement
├── docker-compose.yml        # Configuration dev
├── docker-compose.prod.yml   # Configuration prod
├── package.json
└── tsconfig.json
```

### Actions automatiques

1. Création du projet via le CLI du framework (si disponible) ;
2. Renommage du package en `@repo/<nom>` ;
3. Génération d'un `Dockerfile` optimisé pour le framework (adapté à yarn) ;
4. Création des compose dev/prod ;
5. Mise à jour de `docker/docker-compose.yml` (inclusion de la nouvelle app) ;
6. Installation des dépendances (setup manuel uniquement).

---

## 3. `audit.mjs`

Script d'audit pour vérifier la sécurité et la qualité du codebase.

### Usage

```bash
yarn audit                 # Audit complet
yarn audit --security      # Sécurité uniquement
yarn audit --quality       # Qualité uniquement
yarn audit --deps          # Dépendances uniquement
yarn audit --secrets       # Détection de secrets
yarn audit --fix           # Auto-correction ESLint
yarn audit --verbose       # Sortie détaillée
yarn audit --app=<name>    # Auditer une app spécifique
```

### Options

| Option           | Description                         |
| ---------------- | ----------------------------------- |
| `-a, --all`      | Exécute tous les checks             |
| `-s, --security` | Vulnérabilités + secrets            |
| `-q, --quality`  | ESLint + TypeScript                 |
| `-d, --deps`     | Dépendances obsolètes / inutilisées |
| `--secrets`      | Détection de secrets uniquement     |
| `--fix`          | Auto-correction ESLint              |
| `-v, --verbose`  | Affichage détaillé                  |
| `--app=<name>`   | Auditer une app spécifique          |
| `-h, --help`     | Affiche l'aide                      |

### Checks effectués

1. **Vulnérabilités** des dépendances (utilise yarn audit selon le gestionnaire détecté) ;
2. **Secrets** : recherche de patterns sensibles (clés AWS, tokens GitHub, JWT, URLs de
   base de données, mots de passe…) — avec exclusions (node_modules, lockfiles, docs…) ;
3. **ESLint** sur tout le projet via Turborepo ;
4. **TypeScript** : `tsc --noEmit` ;
5. **Dépendances obsolètes**, **inutilisées** (depcheck) et **licences** (license-checker).

À la fin, un résumé est affiché (`📊 Audit Summary`) avec un code de sortie
(`0` succès, `1` échec).

---

## 4. `setup.mjs`

Préparation initiale du monorepo :

1. Détecte le gestionnaire de paquets (yarn ici) et l'installe si absent ;
2. Installe les dépendances (`yarn install`) ;
3. Exécute `yarn prepare` (setup Husky / hooks, si configuré) ;
4. Crée les fichiers d'environnement (`.env` racine, `apps/web/.env.local`,
   `apps/api/.env`) s'ils n'existent pas ;
5. Build tous les packages.

> ⚠️ En configuration **minimal** (cas actuel d'asuka), aucun script `prepare`
> n'est défini : l'étape 3 échoue. Préférer `yarn install` — voir
> [getting-started.md](getting-started.md).

```bash
node scripts/setup.mjs
```

---

## 5. `deploy.mjs`

Déploiement Docker simple :

```bash
node scripts/deploy.mjs            # staging (défaut)
node scripts/deploy.mjs production # build + push des images
```

Étapes : build des packages → build des images Docker (`docker-compose.prod.yml`) →
push des images si l'environnement est `production`.

---

## 6. `lib/package-manager.mjs`

Module partagé pour la détection et l'utilisation du gestionnaire de paquets.

```javascript
import {
  detectPackageManager, // 'pnpm' | 'yarn' | 'npm'
  getRunCommand, // 'yarn' (exécution de scripts)
  getExecCommand, // 'yarn' (exécution de binaires)
  getInstallCommand, // 'yarn install'
  getAddCommand, // 'yarn add <pkg>' / 'yarn add -D <pkg>'
  getWorkspaceFilter, // 'workspace <nom>'
} from './lib/package-manager.mjs';
```

**Détection** (par ordre) :

1. Présence de `pnpm-lock.yaml` → pnpm ;
2. Présence de `yarn.lock` → yarn ;
3. Présence de `package-lock.json` → npm ;
4. Champ `packageManager` dans `package.json` ;
5. Variable `npm_config_user_agent` ;
6. Défaut → npm.

## 7. Recette multi-opérateurs (SP20-T2)

> **✅ Sprint 20 livré** — [planning.md](planning.md) §4.4.

`apps/api/src/scripts/recette-multi-operateurs.ts` — script de recette qui
simule un **2ᵉ opérateur de bout en bout** sur la base locale puis facture les
deux opérateurs :

| Étape | Contenu                                                                                                                       |
| ----- | ----------------------------------------------------------------------------------------------------------------------------- |
| 1     | Crée un super admin plateforme de recette (idempotent)                                                                        |
| 2     | `createTenant` → tenant `RECIT2` (structure siège, 8 profils, produits MCI/EPN/TON, 10 étapes wizard)                         |
| 3     | Wizard **10/10 fait** puis activation `essai → actif` (garde US-P-11 respectée)                                               |
| 4     | Activité simulée sur le mois courant : caisse ouverte, 120 transactions, 60 SMS livrés                                        |
| 5     | Facturation réelle : `generateInvoice` RECIT2 (abonnement + SMS + transactions) et DEMO (abonnement seul), règlement partiel → solde → `payee` |
| 6     | Rapport : supervision (KPI), santé du tenant, factures et règlements                                                           |

**Usage** (depuis `apps/api`) :

```bash
yarn recette:multi            # exécution complète
# ou
yarn recette:multi --cleanup  # supprime le tenant RECIT2 en fin de run
```

- **Rejouable** : le tenant `RECIT2` est purgé puis recréé à chaque run (code unique) ;
- **Vérification des calculs** : facture RECIT2 = abonnement + `SMS × 25 F` +
  `transactions × 15 F` (défauts socle, configurables via `tenants.config.billing`) ;
- la facture du 1ᵉʳ opérateur (tenant `DEMO` existant) est émise en abonnement seul.

---

## 8. Mesure SLA (SP20-T3)

Script CLI : sonde `/health`, calcule disponibilité + latence p50/p95/p99 +
écart-type, compare aux cibles (dispo ≥ 99,5 %, p95 ≤ 1 s) et génère un rapport
markdown archivé dans `docs/reports/`.

**Usage** (depuis `apps/api`) :

```bash
yarn sla:measure                                      # 60 sondes / 2 s (≈ 2 min)
yarn sla:measure --probes 300 --interval 1000          # fenêtre plus longue
API_BASE=http://localhost:4004 yarn sla:measure --report ../../docs/reports/sla-YYYY-MM-DD.md
```

- **Code de sortie** : 0 si SLA respecté, 1 sinon (prêt pour la CI/cron) ;
- **Première mesure (12/08/2026)** : 100 % dispo · p95 = 5,3 ms · 0 échec —
  [reports/sla-2026-08-12.md](reports/sla-2026-08-12.md).
