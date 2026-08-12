# Déploiement

Ce document décrit la stratégie de déploiement du projet **asuka**.

## 1. Stratégie globale

| Composant            | Cible de déploiement                  | Note                                |
| -------------------- | ------------------------------------- | ----------------------------------- |
| **Web (Next.js)**    | **Vercel**                            | Déploiement automatique par branche |
| **API (backend)**    | **Docker** (VPS, etc.)                | Image multi-stage + Compose prod    |
| **Base de données**  | PostgreSQL / Redis (Docker ou managé) | Compose prod prêt                   |
| **Mobile / Desktop** | Stores / distribution                 | Flutter (build `release`)           |

> Le frontend web étant sur Vercel, il faut renseigner l'URL publique de l'API dans
> les variables d'environnement de Vercel (ex : `NEXT_PUBLIC_API_URL`).

## 2. Déploiement du web sur Vercel

### Prérequis

- Un compte [Vercel](https://vercel.com) ;
- Le dépôt Git connecté à Vercel.

### Configuration du projet (dashboard Vercel)

| Paramètre        | Valeur                 |
| ---------------- | ---------------------- |
| Root Directory   | `apps/web`             |
| Framework Preset | Next.js                |
| Build Command    | `next build --webpack` |
| Install Command  | `yarn install`         |

> Vercel détecte `yarn.lock` et installe avec Yarn automatiquement. Le build de
> l'app doit être isolé : `yarn turbo build --filter=@repo/web` peut être nécessaire
> si d'autres workspaces doivent être buildés d'abord.

> ⚙️ **Build webpack obligatoire** : le monorepo est en Yarn **PnP** ; Turbopack ne
> résout pas les modules PnP (et vite 8/Rolldown panique sur les zip en local).
> Le script `build` d'`apps/web` est donc `next build --webpack` — sur Vercel,
> renseigner `next build --webpack` en Build Command (voir aussi
> [architecture.md](architecture.md) §2 pour les extensions PnP).

### Variables d'environnement (Vercel)

| Variable              | Exemple                    | Note                  |
| --------------------- | -------------------------- | --------------------- |
| `NEXT_PUBLIC_API_URL` | `https://api.example.com`  | URL publique de l'API |
| `NODE_ENV`            | `production` (automatique) | —                     |
| `DATABASE_URL`        | `postgresql://…`           | Si accès direct au DB |

### Branches et environnements

| Branche | Environnement Vercel | Usage               |
| ------- | -------------------- | ------------------- |
| `dev`   | Preview              | Déploiement de test |
| `main`  | Production           | Déploiement public  |

Chaque Pull Request reçoit automatiquement une **Preview** Vercel.

### CLI Vercel (optionnel)

```bash
# Depuis apps/web
npx vercel --prod
```

### Storybook (facultatif, hors Vercel)

```bash
yarn workspace @repo/web storybook      # dev sur http://localhost:6006
yarn workspace @repo/web build-storybook  # build statique dans apps/web/storybook-static/
```

> Le build de Storybook utilise Vite 7 (voir architecture.md §2) : pas d'action
> Vercel spécifique nécessaire.

## 3. Déploiement de l'API avec Docker

### Fichiers concernés

- `docker/docker-compose.prod.yml` — services `web`, `api`, `db`, `redis` ;
- `apps/<api>/docker/Dockerfile` — build multi-stage ;
- `scripts/deploy.mjs` — pipeline de déploiement Docker.

### Étapes manuelles

```bash
# 1. Build des images de production
yarn docker:build

# 2. Configurer les variables d'environnement (.env sur le serveur)
DATABASE_URL=postgresql://user:pass@db:5432/asuka
DB_USER=asuka
DB_PASSWORD=<mot-de-passe-fort>
DB_NAME=asuka

# 3. Lancer l'environnement de production
yarn docker:prod

# 4. Vérifier
curl http://localhost:4000/health
```

### Script `deploy.mjs`

```bash
node scripts/deploy.mjs            # staging (défaut) : build des images
node scripts/deploy.mjs production # + push vers le registre
```

Étapes : `yarn build` → `docker-compose -f docker/docker-compose.prod.yml build` →
`push` si l'environnement est `production`.

## 4. Variables d'environnement (synthèse)

| Variable                              | Composant    | Description                   |
| ------------------------------------- | ------------ | ----------------------------- |
| `DATABASE_URL`                        | API          | URL PostgreSQL                |
| `DB_USER` / `DB_PASSWORD` / `DB_NAME` | Compose prod | Crédentials DB (avec défauts) |
| `PORT`                                | API          | Port d'écoute (défaut 4000)   |
| `NODE_ENV`                            | tous         | `development` / `production`  |
| `NEXT_PUBLIC_API_URL`                 | Web          | URL publique de l'API         |
| `API_URL`                             | divers       | URL interne de l'API          |

> Les secrets ne doivent **jamais** être commités. Utiliser les variables d'env du
> dashboard Vercel et les fichiers `.env` non commités côté serveur.

## 5. Intégration continue

**✅ En place (sprint 1, SP1-T2)** : `.github/workflows/ci.yml` — deux jobs bloquants
sur chaque Pull Request (dev/main) :

| Job              | Actions                                                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `quality`        | `yarn install --immutable` → `lint` → `typecheck` → `build`                                                                          |
| `db-integration` | base **PostgreSQL 16 jetable** (service container) → `migrate` + `seed` → tests d'intégration (`@repo/api` : RLS + auth) → smoke API |

La base de test est **recréée à chaque exécution** (migrations + seeds idempotents) :
c'est aussi la validation du DDL en continu (voir [test-strategy.md](test-strategy.md) §4).

**À ajouter quand le déploiement sera prêt** : `deploy.yml` (push sur `dev`/`main`)
→ build + déploiement Vercel (web) et/ou Docker (API).

## 6. Checklist de mise en production — v1-pilote (✅ Sprint 9, SP9-T3)

- [ ] App web générée (`apps/web`) et buildée sur Vercel (Preview OK) ;
- [ ] API générée et accessible (`/health` répond) ;
- [ ] Base de données provisionnée (Docker ou managée) et `DATABASE_URL` configurée ;
- [ ] Variables d'environnement renseignées (Vercel + serveur) — dont
      `CORS_ORIGINS` et `METRICS_TOKEN` ;
- [ ] Workflows CI ajoutés et verts (qualité, intégration, **sécurité**) ;
- [ ] Migrations + seeds appliqués (`yarn workspace @repo/database migrate && seed` —
      seed 0005 = jeu de données pilote PILOT1) ;
- [ ] Compose prod : **healthchecks** actifs (`docker compose ps` → healthy) ;
- [ ] **Sauvegardes actives** : service `backup` (pg_basebackup quotidien + WAL
      archiving) — vérifier `BACKUP FAILED` absent des logs ;
- [ ] **Restauration testée en staging** : `scripts/backup/pg-restore.sh` sur un
      conteneur neuf (DoD SP9-T3) ;
- [ ] **Monitoring actif** : stack `docker/monitoring` (Prometheus + Grafana +
      postgres/node/redis exporters), `/metrics` scrapé par le job « api »,
      alertes `ApiDown`/`ApiErrorRateHigh`/`ApiLatencyHigh` actives ;
- [ ] Recette pilote signée ([recette-pilote.md](recette-pilote.md) §7) ;
- [ ] Documentation à jour (ce guide + README).
