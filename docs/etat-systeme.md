# Point global du système — Asuka

**Document de passation.** Rédigé le 2026-02 pour permettre une reprise du travail par un
autre agent / une autre CLI, ou par un développeur reprenant le projet sans historique.

**Audience** : qui reprend le dépôt doit pouvoir, après avoir lu ce document **et**
`AGENTS.md`, relancer le système, comprendre sa topologie, et savoir exactement ce qui est
sain, ce qui est fragile, et ce qui est en cours.

> **Documents liés, à lire aussi** :
>
> - `AGENTS.md` — règles du dépôt, conventions, gotchas (le contrat de travail).
> - `docs/plan-conformite.md` — audit RGPD + LCB-FT/AML du parcours client et du RBAC,
>   avec le code des tests de non-régression proposés (Tests A, B, B2, C).
> - `docs/architecture.md`, `docs/security.md`, `docs/actors.md` — architecture, sécurité, RBAC.
> - `docs/adr/` — les décisions structurantes (ADR-003 multi-tenant, ADR-006 NestJS,
>   ADR-007 opérateur unique).

---

## 1. Identité du système

|                        |                                                                                                                                                                             |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Nom**                | Asuka                                                                                                                                                                       |
| **Nature**             | Plateforme de microfinance (IMF) : entrée en relation client, KYC/AML, crédits, caisse, comptabilité SYSCOHADA, espace client, back-office, applications terrain hors-ligne |
| **Version**            | `1.1.4` (`package.json` racine)                                                                                                                                             |
| **Mono-repo**          | Turborepo 2.10.9 + Yarn 4.13.0 (workspaces + PnP, **pas de `node_modules`**)                                                                                                |
| **Branche de travail** | `dev` (les PR ciblent `dev` ; `main` existe aussi)                                                                                                                          |
| **Base de données**    | PostgreSQL 16                                                                                                                                                               |
| **Head courant**       | `6a4824e feat(api): envoi d'emails SMTP (creation de compte et invitation)`                                                                                                 |

### Stack par couche

| Couche           | Technologies                                                                                                                                        |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| API              | NestJS 11, Express 5, TypeScript 5.4+, Drizzle ORM 0.45 (+ Prisma 5 résiduel), `jose` (JWT), bcryptjs, helmet, cors, express-rate-limit, nodemailer |
| Web              | Next.js 16.3.0 (App Router), React 19.2.8, Tailwind v4 (CSS-first), HeroUI 3, Storybook 10                                                          |
| Mobile / Desktop | Flutter (Dart SDK ^3.12.2) — `mobile_agent`, `mobile_client`, `desktop_operator`                                                                    |
| Tests            | Vitest 3.2.x (API + web), Playwright (E2E)                                                                                                          |
| Qualité          | ESLint 8 (API) / ESLint 9 flat config (web), Prettier 3, Husky + lint-staged, commitlint (Conventional Commits), dependency-cruiser, knip           |

---

## 2. Topologie d'exécution

```
                    ┌──────────────────────────────────────────┐
   Navigateur ──────▶  apps/web   Next.js 16      port 3004    │
   (back-office)     │  /bo/*  +  /client/*  +  /invite        │
                    └───────────────────┬──────────────────────┘
                                        │ HTTP (API_BASE)
   Applications Flutter ────────────────▶│
   (mobile_agent / mobile_client /      │
    desktop_operator, hors-ligne)       ▼
                    ┌──────────────────────────────────────────┐
                    │  apps/api   NestJS 11     port 4004      │
                    │  25 modules métier + middleware global  │
                    └───────────────────┬──────────────────────┘
                                        │ SQL (2 comptes distincts)
                                        ▼
                    ┌──────────────────────────────────────────┐
                    │  PostgreSQL 16   localhost:5432/asuka   │
                    │  roles : postgres (DDL/admin)           │
                    │          asuka_app (runtime, RLS)       │
                    └──────────────────────────────────────────┘

   SMTP externe (optionnel)  ────────▶ apps/api  (création de compte, invitation)
```

**Variables d'environnement utilisées par l'API** (extraites du code) :

| Variable                                                                 | Rôle                                                                                                                               |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                           | Compte `postgres` — DDL, migrations, seeds, administration                                                                         |
| `APP_DATABASE_URL`                                                       | Compte `asuka_app` — runtime applicatif (**RLS active**)                                                                           |
| `JWT_SECRET`                                                             | **Obligatoire en production** (`auth/tokens.ts:14-15` lève sinon)                                                                  |
| `CLIENT_JWT_SECRET`                                                      | **Obligatoire en production** — secret des jetons de l'espace client, **distinct** de `JWT_SECRET` (V-03/V-06, `client-tokens.ts`) |
| `SMS_PROVIDER_URL` / `SMS_API_KEY` / `SMS_AUTH_HEADER` / `SMS_SENDER_ID` | Passerelle SMS des codes OTP (`auth/sms-sender.ts`). Sans `SMS_PROVIDER_URL`, aucun code n'est livré en production                 |
| `SMS_TIMEOUT_MS` / `SMS_MAX_RETRIES`                                     | Délai par tentative (5000) et reprises (2) de l'envoi SMS                                                                          |
| `DEFAULT_PHONE_COUNTRY_CODE`                                             | Indicatif des numéros saisis en format national (défaut `221`) ; aligner avec `app_normalize_phone` (migration 0066)               |
| `MAINTENANCE_DISABLED` / `MAINTENANCE_INTERVAL_MS`                       | Désactive ou cadence l'entretien périodique (purge OTP > 24 h, sessions clientes > 90 j) ; défaut : toutes les heures              |
| `PORT`                                                                   | Défaut `4004`                                                                                                                      |
| `CORS_ORIGINS`                                                           | Origines autorisées                                                                                                                |
| `METRICS_TOKEN`                                                          | Protège `/metrics` s'il est exposé publiquement                                                                                    |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASSWORD` / `MAIL_FROM`  | Envoi d'emails ; sinon repli console                                                                                               |
| `INTEGRATION_SECRET_KEY`                                                 | Connecteurs d'intégration / synchronisation                                                                                        |
| `LOG_FORMAT`                                                             | Format des logs structurés                                                                                                         |
| `NODE_ENV`                                                               | `test` forcé par `apps/api/vitest.config.ts:36`                                                                                    |

> ✅ **Résolu (migration 0065)** : l'espace client utilise `CLIENT_JWT_SECRET` (distinct, obligatoire en production) et ses jetons sont liés à une session serveur révocable (`client_sessions`).

---

## 3. Carte du dépôt

```
asuka/
├── apps/
│   ├── api/                   @repo/api    — NestJS 11, port 4004
│   ├── web/                   @repo/web    — Next.js 16, port 3004
│   ├── mobile_agent/          Flutter      — agent de terrain (hors-ligne)
│   ├── mobile_client/         Flutter      — client final
│   └── desktop_operator/      Flutter      — opérateur poste fixe
├── packages/
│   ├── database/              @repo/database — 63 migrations .sql + 11 seeds .sql
│   ├── api-contracts/         @repo/api-contracts — OpenAPI sync + mock serveur
│   ├── config/                @repo/config — base TypeScript stricte partagée
│   └── offline_sync/          package Dart pur, consommé par path (pub, pas Yarn)
├── e2e/                       @asuka/e2e   — Playwright (journey.spec.ts, web-shell.spec.ts)
├── docker/                    docker-compose.{yml,dev,prod}
├── scripts/                   audit.mjs, deploy.mjs, generate-app.mjs, setup.mjs,
│                              check-drizzle-drift.mjs, check-openapi.mjs, test-rls.mjs
└── docs/                      49 documents (français)
```

> Les apps Flutter **ne sont pas** des workspaces Yarn : elles se gèrent avec `pub` et ne
> sont donc **pas** couvertes par `yarn lint` / `yarn typecheck` / `yarn build`.

### 3.1 Module API (`apps/api/src/`)

25 domaines. Chaque domaine = un module NestJS + un controller + un service.

| Domaine                                                                                                                 | Fichiers | Rôle                                                                               |
| ----------------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------- |
| `db/`                                                                                                                   | 19       | Schéma Drizzle, repository générique, audit, contexte de requête, fixtures de test |
| `auth/`                                                                                                                 | 9        | JWT users, mot de passe, OTP interne, invitation (migration 0037)                  |
| `accounting/`                                                                                                           | 4        | Comptabilité SYSCOHADA, journal, balance, états financiers, export FEC             |
| `collections/`                                                                                                          | 6        | Recouvrement + litiges (le domaine le plus volumineux)                             |
| `integrations/`                                                                                                         | 5        | Connecteurs externes, synchronisation                                              |
| `notifications/`                                                                                                        | 5        | Notifications + envoi SMTP                                                         |
| `cash/`, `products/`, `structures/`, `imports/`                                                                         | 4        | Caisse, catalogue produits, agences/agences, imports                               |
| `roles/`                                                                                                                | 4        | Éditeur RBAC                                                                       |
| `portal/`                                                                                                               | 4        | Back-office utilisateurs (création, invitation, approbation, rôles)                |
| `kyc/`                                                                                                                  | 3        | Parcours client & KYC                                                              |
| `client-portal/`                                                                                                        | 3        | Espace client (OTP téléphone + jeton `cid`)                                        |
| `credits/`, `repayments/`, `groups/`, `reporting/`                                                                      | 3        | Crédits, remboursements, groupes solidaires, reporting                             |
| `me/`                                                                                                                   | 3        | Profil + menu dynamique piloté par permissions                                     |
| `audit/`, `delegations/`, `health/`, `metrics/`, `middleware/`, `savings/`, `scripts/`, `tontines/`, `tenant-settings/` | 2–3      | Support transverse                                                                 |

**Ordre de la chaîne middleware** (`apps/api/src/main.ts`, lignes 37-101) — l'ordre est
significatif, ne pas le réordonner sans lire les commentaires :

```
helmet → cors → express.json(1 Mo) → requestId → metricsMiddleware → httpLogger
→ /metrics (metricsAuth + handler) → authenticate() → globalLimiter (600/min/IP)
→ timeoutMiddleware(30 s)
→ authLimiter (10/min) sur /api/v1/auth/login, /api/v1/auth/otp et /api/v1/client/auth
→ tenantMiddleware (transaction + scopage STRUCTURE)
→ ValidationPipe → AllExceptionsFilter → nestApp.init()
```

> ✅ **Résolu (V-01)** : `authLimiter` est monté sur `/api/v1/client/auth/*`, les essais OTP sont comptés par client et par fenêtre de 15 min, les demandes de code plafonnées à 3 par fenêtre.

### 3.2 Web (`apps/web/src/app/`)

Next.js 16 App Router. 26 routes de premier niveau.

- **`/bo/*` — back-office (24 écrans)** : `agences`, `caisse`, `clients`, `comptabilite`,
  `credits`, `demandes`, `epargne`, `facturation`, `groupes`, `notifications`,
  `parametrage`, `portail`, `profil`, `profils`, `prospects`, `recouvrement`,
  `remboursements`, `reporting`, `roles`, `tontines`, `utilisateurs`.
- **`/client/*` — espace client** : `login`, `portefeuille`, `simulateur`.
- **`/login`**, **`/invite`** (page publique de définition du mot de passe, migration 0037).
- **`/cloudboard`**, **`/design-system`** (Storybook / catalogue de composants).

Le menu `/bo` est **filtré par permissions** côté API : `MENU_DEFINITION`
(`apps/api/src/me/me.controller.ts:33-59`) + `can(module, action)` (`:106-108`). Une entrée
absente de la matrice RBAC **masque** la page.

### 3.3 Base de données (`packages/database/`)

- **63 migrations** `NNNN_*.sql` en SQL **plat**, appliquées par `scripts/migrate.mjs`.
- **11 seeds** `NNNN_*.sql` appliqués par `scripts/seed.mjs`. Seeds **idempotents**
  (`ON CONFLICT DO NOTHING`).
- ⚠️ **Il n'y a pas de génération automatique** : pas de `drizzle-kit generate`. Ajouter une
  colonne dans `apps/api/src/db/schema.ts` **sans** écrire la migration correspondante fait
  échouer les tests API avec `column ... does not exist`.
- **Garde SQL** : les fonctions `SECURITY DEFINER` (`app_user_permissions`, `app_me_get`,
  `app_client_find_by_phone`, `app_client_portfolio`) sont le canal d'accès privilégié.

---

## 4. Les quatre décisions structurantes à connaître avant de toucher au code

### ADR-003 → ADR-007 : l'opérateur unique (le changement le plus disruptif)

Le multi-tenant a été **supprimé**. C'est le point qui casse le plus de code si on l'ignore.

- La table `tenants` est devenue **`operator`** (ligne unique garantie par un index sur
  `(true)`) — migration `0052_single_operator.sql:174-188`.
- **38 tables** ont perdu leur colonne `tenant_id` via `DROP COLUMN tenant_id CASCADE`
  (`:89-115`).
- **31 policies RLS** `tenant_isolation` ont été supprimées ; le RLS **`structure`**
  (périmètre d'agence) a été **conservé**, car c'est un besoin métier indépendant.
- Les **26 fonctions** `app_platform_*` (console plateforme multi-opérateur) ont été
  **supprimées** (`:206-220`). L'administrateur est désormais le rôle `super_admin`.
- `app_set_current_tenant()` a disparu ; `app_set_current_structure/user/impersonator`
  subsistent.

**Conséquence pratique** : le scoping se fait par `structure_id`, posé par
`apps/api/src/middleware/tenant.ts` depuis le claim `sid` du JWT ou l'en-tête `x-structure`
(validé contre `app_visible_structures()`). Plus aucun filtre tenant manuel ne doit être écrit.

> 🔴 **Conséquence non rattrapée, confirmée sur la base vivante** : le `CASCADE` de 0052 a
> également emporté les contraintes `UNIQUE (tenant_id, phone)` de `clients` et
> `UNIQUE (tenant_id, email)` / `(tenant_id, phone)` de `users`. Vérifié par introspection
> de `pg_indexes` sur `asuka` : **aucun index unique ne subsiste sur ces colonnes**, alors
> que `apps/api/src/kyc/kyc.controller.ts:72` commente encore « contrainte UNIQUE(phone) ».
> Impact sécurité détaillé dans `docs/plan-conformite.md` (V-02, V-10).

### ADR-006 : NestJS, migration « strangler » terminée

`apps/api/src/main.ts` ne contient **aucun routeur** — uniquement les middlewares
transverses. Toutes les routes sont des controllers Nest déclarés dans `AppModule`
(25 modules + `ClientPortalController` monté directement, car ses routes sont publiques).

### Le modèle RLS à deux comptes

| Compte      | Usage                                          | RLS                         |
| ----------- | ---------------------------------------------- | --------------------------- |
| `postgres`  | DDL, migrations, seeds, tests d'administration | bypassée (superutilisateur) |
| `asuka_app` | **runtime applicatif**                         | **active**                  |

C'est pourquoi les tests d'intégration sont **injustement impossibles sans PostgreSQL
vivant** : ils se connectent en `postgres` (créer/purger) _et_ en `asuka_app` (vérifier le
RLS). Un échec sur ce point n'est pas du flake.

### Audit en écriture seule

`apps/api/src/db/audit.ts:3` : le journal d'audit est en insertion uniquement (REVOKE
UPDATE/DELETE). Il est donc **conservé indéfiniment** — à Garder en tête pour toute question
RGPD de conservation.

---

## 5. Authentification, autorisation et RBAC

### 5.1 Deux populations distinctes

|                | Utilisateurs internes          | Client final                                                                                                                                              |
| -------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stockage       | `users`                        | `clients` (n'est **pas** un `users`)                                                                                                                      |
| Mot de passe   | oui (bcrypt 12 rounds)         | **non**                                                                                                                                                   |
| Facteur        | email/téléphone + OTP          | téléphone + OTP (6 chiffres, 5 min)                                                                                                                       |
| Table de codes | `otp_codes`                    | `client_otps` (migration 0023)                                                                                                                            |
| Jeton          | JWT, claim `sub`               | JWT, claim **`cid`**, TTL **8 h** (`client-tokens.ts:6`)                                                                                                  |
| TTL session    | géré par `auth/tokens.ts`      | jeton d'accès 30 min, renouvelable (`POST /client/auth/refresh`), session absolue 8 h ; **révocable** (`client_sessions`, logout, « tous mes appareils ») |
| Routes         | `/api/v1/*` (auth obligatoire) | `/api/v1/client/*` (**publiques**, hors middleware tenant)                                                                                                |

> 🔴 **Conséquence de conception à connaître** : l'espace client contourne volontairement
> le `tenantMiddleware`. Son accès aux données passe **exclusivement** par les fonctions
> `SECURITY DEFINER` (`app_client_find_by_phone`, `app_client_portfolio`). Toute nouvelle
> route client doit respecter ce canal, sinon elle n'est pas scopée.

### 5.2 Le RBAC en une phrase

`app_user_permissions(user_id)` (migration 0007:50-60) agrège récursivement, vers le haut
via `roles.parent_id`, les permissions de **tous** les rôles d'un utilisateur. Chaque route
métier appelle `gatePermission(userId, module, action)`
(`apps/api/src/common/auth/permissions.ts:36-43`), qui lève un `HttpError` 403 au contrat
exact `{ error: 'forbidden', message: 'Permission <module>.<action> requise.' }`.

**Inventaire mesuré le 2026-02** : **43 gates** distincts extraits des 25 controllers,
**77 permissions** dans la matrice `super_admin`.

> 🔴 **Deux défauts ouverts, détaillés dans `docs/plan-conformite.md` §5** :
> (1) les rôles métier héritent de la matrice racine complète par `parent_id`
> (`packages/database/seeds/0010_rbac_roles_metier.sql:39-44`) ;
> (2) **33 permissions sont accordées sans qu'aucun gate ne les contrôle** — dont
> `roles.supprimer`, `utilisateurs.supprimer`, `clients.supprimer`.
> `DELETE /api/v1/roles/:id` est gardé par `roles.modifier`, pas par `roles.supprimer`
> (`apps/api/src/roles/roles.controller.ts:72`).

> ✅ **Correction (28/11/2026)** — cette section date de février 2026 et décrit un
> état corrigé depuis par les chantiers CH-1 et CH-2 (`docs/plan-chantiers.md`),
> vérifié ligne à ligne dans le cadre de la phase 1 du
> [plan ERP global](plan-erp-global.md) (voir [decisions-phase1.md](decisions-phase1.md)) :
>
> - **Héritage coupé** : le seed `0012_rbac_matrice_metier.sql` détache les 12 rôles
>   métier de `super_admin` (`parent_id = NULL`) et leur applique une matrice
>   différenciée, avec des invariants vérifiés au chargement (aucun héritage, le
>   caissier n'a ni comptabilité ni reporting, `comptabilite.lire` limité à
>   `{comptable, dg}`, aucun rôle métier sans permission). Le seed `0010` reste en
>   base pour les installations déjà migrées mais est **supplanté** par le `0012`,
>   qui s'exécute après lui (ordre alphabétique) et purge sa matrice.
> - **`roles.supprimer` existe et garde `DELETE /api/v1/roles/:id`** séparément de
>   `roles.modifier` (`apps/api/src/roles/roles.controller.ts:10,86`) — le chantier
>   CH-1 a séparé les quatre opérations d'écriture (`creer`/`modifier`/`configurer`/
>   `supprimer`).
> - **Le rôle `comptable` existe** (seed `0011_roles_metier.sql`) et porte une
>   matrice propre à la comptabilité (seed `0012`), il n'a plus zéro permission
>   effective.
> - **L'AML bloque réellement** : `decideKyc` et `convertToClient`
>   (`apps/api/src/kyc/service.ts`) refusent la validation et la conversion sur un
>   dossier gelé (`aml_status = 'gel'`), avec une relecture de la liste de
>   sanctions au moment de la décision — ce n'est pas un codage en dur « ok ».
> - **L'OTP client** est généré par `crypto.randomInt` (`auth/otp.ts`), jamais
>   journalisé en clair hors développement, et un numéro ambigu lève une erreur
>   plutôt que d'être résolu au hasard (migration 0065).
>
> Reste réellement ouvert, et resitué dans le [plan ERP global](plan-erp-global.md) :
> le test automatisé de la matrice (`rbac-matrix.test.ts`, phase 4) n'existe pas
> encore, et le nombre exact de gates/permissions n'a pas été réinventorié (à
> refaire en phase 4 plutôt que de corriger ce chiffre à la main ici).

---

## 6. Tests et intégration continue

### 6.1 Mesures réelles (exécutées le 2026-02 sur ce poste)

| Gate             | Commande                        | Résultat                                 |
| ---------------- | ------------------------------- | ---------------------------------------- |
| Build            | `yarn build`                    | ✅ 2/2 tâches                            |
| Lint + typecheck | `yarn lint` && `yarn typecheck` | ✅ 4/4 tâches — **0 erreur**, 9 warnings |
| Tests API        | `yarn workspace @repo/api test` | ✅ **23 fichiers / 172 tests**           |
| Tests web        | `yarn workspace @repo/web test` | ✅ **13 fichiers / 53 tests**            |

> ⚠️ **Dérive documentaire** : `AGENTS.md` annonce « 211 tests API ». Le nombre réel est
> **172**. Corriger `AGENTS.md` (ou accepter que le chiffre soit indicatif).

Les 9 warnings de lint (non bloquants) sont concentrés sur le web :
`react-hooks/exhaustive-deps` (`bo/profils/page.tsx:204`, `bo/roles/page.tsx:204`),
`@next/next/no-location-assign-relative-destination` (`bo/utilisateurs/page.tsx:470`,
`components/auth/AuthGate.tsx:260`), `no-img-element` (`components/ui/Avatar.tsx:47`).

### 6.2 Configuration des tests API

`apps/api/vitest.config.ts` contient trois décisions non évidentes :

1. **Chargement du `.env` local** via `config({ path: join(here, '.env'), override: false })`
   (`:19`) — le chemin est résolu depuis le fichier de config, pas depuis le CWD.
2. **`NODE_ENV: 'test'` forcé** (`:36`) — le `.env` racine porte `production` (requis par
   Next 16) et ferait échouer `auth/tokens.ts` au chargement.
3. **`fileParallelism: false`** (`:52`) — **obligatoire** depuis ADR-007 : il n'y a plus
   qu'un opérateur, donc toutes les suites partagent les mêmes lignes, et un `TRUNCATE`
   parallèle détruirait les fixtures d'un autre fichier. C'est la protection anti-flake
   principale ; ne pas la retirer.

### 6.3 Fixtures

`apps/api/src/db/operator-fixtures.ts` fournit :
`operatorId`, `ensureRootRoles`, `createTestRole`, `assignRole`, `createUser`,
`createStructureRow`, `purgeTestRoles`, `resetBusinessData`, `asOperator`,
`ensureDevAdmin`.

`resetBusinessData` **préserve** `roles`, `role_permissions`, `role_delegations`,
`permission_groups`, `chart_accounts`, `products`, `integration_providers`
(`:29-40`) : ce sont des **référentiels**, pas des données de test. Un test RBAC doit donc
lire les rôles du seed, pas les recréer.

### 6.4 CI (`.github/workflows/ci.yml`)

5 jobs, déclenchés sur PR vers `dev` / `main` :

| Job              | Contenu                                                                                 | Bloquant      |
| ---------------- | --------------------------------------------------------------------------------------- | ------------- |
| `quality`        | lint → typecheck → build, puis format/knip/dep-cruise/drift (informatifs)               | ✅            |
| `security`       | `yarn npm audit --recursive --environment production --severity high` + scan de secrets | ✅            |
| `db-integration` | PostgreSQL 16 jetable → migrate → seed → tests API → smoke API                          | ✅            |
| `perf`           | build web + budget First Load JS                                                        | ⚠️ informatif |

> 🔴 **La CI est périmée par rapport à ADR-007.** Le job `db-integration` vérifie encore le
> jeu de données pilote avec `JOIN tenants t ON t.id = u.tenant_id` et compte
> `SELECT count(*) FROM tenants`. **La table `tenants` n'existe plus** (renommée en
> `operator`, migration 0052). Ces étapes échoueront ou seront silencieusement inopérantes.
> À corriger avant que la CI ne soit réactivée sur `dev`.

---

## 7. Commandes — aide-mémoire

```bash
# Installation (PnP : jamais de node_modules)
yarn install --immutable

# Base locale
yarn docker:dev                                # démarre PostgreSQL
yarn workspace @repo/database migrate           # applique les 63 migrations
yarn workspace @repo/database seed              # applique les 11 seeds
yarn workspace @repo/database db:reset          # migrate --reset + seed

# Développement
yarn workspace @repo/api dev                    # port 4004 (tsc --watch + node --watch)
yarn workspace @repo/web dev                    # port 3004 (OBLIGATOIRE : --webpack)

# Quality gates
yarn lint && yarn typecheck && yarn build       # ce que la CI exécute
yarn workspace @repo/api test
yarn workspace @repo/web test
yarn format                                     # Prettier write
yarn quality                                    # lint+typecheck+build+format+knip+dep-cruise+drift

# E2E (API + web-shell)
yarn e2e:install                                # télécharge Chromium
yarn e2e                                        # API journey + web smoke
yarn e2e:ui

# Base / dérive
yarn drift:db                                   # Drizzle ↔ SQL
yarn drift:api                                  # OpenAPI

# Sécurité
yarn audit:security                             # secrets
yarn audit:quality
```

### Les 5 pièges qui coûtent le plus de temps

1. **Jamais `tsx` pour lancer l'API.** esbuild n'émet pas `design:paramtypes` → la DI Nest
   casse silencieusement. `yarn workspace @repo/api dev` utilise `dev.mjs`
   (tsc synchrone → `tsc --watch` + `node --watch`). Build = `tsc`, start = `node dist/main.js`.
2. **Le flag `--webpack` est obligatoire côté web** (`next dev --webpack`, port 3004).
3. **Écrire la migration `.sql` à la main.** Pas de `drizzle-kit generate`. Ajouter une colonne
   au schéma sans migration → tests API en échec `column ... does not exist`.
4. **`fileParallelism: false` est une nécessité, pas une fantaisie.** ADR-007 a supprimé
   l'isolation par tenant qui rendait le parallélisme sûr.
5. **`apps/web/AGENTS.md` est régénéré par `next dev`.** Ne pas le retirer d'un diff : il se
   régénère, et il contient les nuances Next.js 16 qui diffèrent de l'entraînement.

---

## 8. État de santé par sous-système

| Sous-système                 | État            | Commentaire                                                                                             |
| ---------------------------- | --------------- | ------------------------------------------------------------------------------------------------------- |
| **Ingestion KYC**            | 🟢 Solide       | Motif de refus obligatoire,Expiration des pièces vérifiée, décideur + horodatage, audit systématique    |
| **Vigilance / listes**       | 🟡 Partiel      | `sanctioned_persons` est interrogé, mais aucun garde ne bloque une opération sur `aml_status='gel'`     |
| **Conservation 5 ans**       | 🔴 Absent       | Champ `relationship_end` présent, alimenté **uniquement** à la clôture d'un litige ; aucun job de purge |
| **RBAC — matrice**           | 🔴 Critique     | Tous les rôles métier héritent des 77 permissions de `super_admin`                                      |
| **RBAC — application**       | 🔴 Critique     | 33 permissions accordées sans gate ; actions destructrices gardées par `modifier`                       |
| **RBAC — rôle `comptable`**  | 🔴 Inutilisable | Zéro permission effective, bloqué sur 100 % des 43 gates                                                |
| **Espace client — OTP**      | 🔴 Critique     | Rate-limiting absent, compteur contournable, `Math.random()`, code en logs                              |
| **Espace client — identité** | 🔴 Critique     | `clients.phone` sans unicité + résolution `LIMIT 1` non déterministe                                    |
| **Espace client — session**  | 🟠 Insuffisant  | TTL 8 h, non révocable, pas de logout                                                                   |
| **RGPD — consentement**      | 🔴 Absent       | Route publique qui collecte sans aucune trace                                                           |
| **RGPD — effacement**        | 🟠 Insuffisant  | `softDelete` seulement ; pas d'export, pas d'anonymisation                                              |
| **Comptabilité**             | 🟢 Solide       | 87 comptes SYSCOHADA seedés, journal, balance, états financiers, export FEC                             |
| **Caisse**                   | 🟢 Solide       | Ouverture / encaissement / clôture / transfert, 4 gates distincts                                       |
| **Crédits**                  | 🟢 Solide       | 3 gates séparés `evaluer` / `decider` / `octroyer`                                                      |
| **E2E**                      | 🟡 À vérifier   | Nécessite API démarrée + base migrée ; non exécuté lors de cette passe                                  |
| **CI `db-integration`**      | 🔴 Périmé       | Référence encore `tenants`/`tenant_id` (ADR-007)                                                        |
| **Apps Flutter**             | 🟢 Intégrées    | Hors périmètre Yarn ; partagées via `packages/offline_sync`                                             |

> ✅ **Correction (28/11/2026)**, vérifiée dans le cadre de la phase 1 du
> [plan ERP global](plan-erp-global.md) — ce tableau date de février 2026 et
> mesurait une base **non re-seedée** avec les fichiers de seed alors non commités
> (voir le point 8.1.2 ci-dessous, qui l'explique). Depuis :
>
> - **Vigilance / listes** : `decideKyc` et `convertToClient` refusent la validation
>   et la conversion sur `aml_status = 'gel'` (`apps/api/src/kyc/service.ts:260-272,359-366`),
>   avec une relecture de la liste au moment de la décision — plus seulement une
>   interrogation sans garde.
> - **RBAC — matrice / application / rôle `comptable`** : corrigés par les seeds
>   `0009` à `0013` (héritage coupé, 4 opérations d'écriture séparées sur
>   `/api/v1/roles`, matrice propre du comptable) — détail dans la correction de
>   la section 5.2 plus haut.
> - **Espace client — OTP / identité** : corrigés par la migration 0065
>   (`crypto.randomInt`, pas de code en logs, `clients_phone_key` unique,
>   résolution par téléphone qui refuse l'ambiguïté plutôt que `LIMIT 1`).
>
> Restent non vérifiés dans cette passe : conservation 5 ans (purge KYC), espace
> client — session (révocation testée mais pas auditée ici), RGPD, CI
> `db-integration`. Voir [plan-erp-global.md](plan-erp-global.md) §5 pour leur
> suivi.

> ✅ **Correction (29/11/2026)**, phases 6 à 9 du [plan ERP global](plan-erp-global.md) —
> plusieurs lignes du tableau ci-dessus et de la section précédente sont maintenant
> stales :
>
> - **RGPD — consentement** : plus « absent ». Table `client_consents` (migration
>   0105, phase 6) alimentée au point de collecte directe (inscription en ligne) et
>   à la soumission d'une demande de crédit — voir [decisions-phase6.md](decisions-phase6.md).
> - **Conservation 5 ans** : plus « absent ». `relationship_end` est désormais posé
>   pour tout client sans produit actif (pas seulement à la clôture d'un litige), et
>   une anonymisation automatique à 5 ans tourne dans la tâche d'entretien périodique
>   (`maintenance/maintenance.service.ts`) — voir decisions-phase6.md.
> - **Vigilance / listes** : la ligne 429 ci-dessus reste correcte pour `gel`
>   (gardé depuis la phase 1), mais `vigilance_renforcee`/`ppe` n'avaient aucune
>   diligence supplémentaire ni aucun moyen applicatif de classer un client —
>   corrigé en phase 6 (`decideKyc` exige une confirmation explicite,
>   `POST /clients/:id/aml` pour classer).
> - **Portail client et mobile money (phase 7)** : le portail s'est étendu
>   (catalogue, dépôt de demande et de pièce en self-service, préférence de
>   notification, modification de profil) et un module `mobile-money/` reçoit
>   désormais des paiements réels (webhook idempotent, rapprochement via
>   `transit_accounts`) — voir [decisions-phase7.md](decisions-phase7.md).
> - **Synchronisation hors-ligne (phase 8)** : le protocole `/api/v1/sync/*`
>   (push/pull/ack/catalog) était entièrement spécifié et testé côté client Dart
>   mais sans AUCUNE implémentation serveur — un module `apps/api/src/sync/`
>   l'implémente désormais pour les opérations à mapping sûr (prospect, relance
>   terrain, encaissement hors-ligne d'échéance) — voir [decisions-phase8.md](decisions-phase8.md).
> - **Tests web** : le tableau « E2E : à vérifier » ci-dessus concernait les
>   tests Playwright ; les tests Vitest du web (`apps/web`) avaient 25 échecs sur
>   5 fichiers (`window.localStorage` undefined sous Node ≥ 22 — un store
>   expérimental de Node masque celui de jsdom) depuis au moins la phase 1,
>   jamais corrigés jusqu'à la phase 9 — voir [decisions-phase9.md](decisions-phase9.md).
> - **E2E** : jamais exécuté en CI avant la phase 9, ni même relancé manuellement
>   depuis la migration 0103 (matrice RBAC à 8 rôles) — l'avoir enfin exécuté a
>   révélé deux régressions silencieuses (permissions du fixture e2e désalignées,
>   ordre de purge en échec sur une contrainte de clé étrangère), corrigées en
>   phase 9. Désormais dans le job `e2e` de `.github/workflows/ci.yml`.

### 8.1 Points ouverts identifiés mais non documentés ailleurs

Ces trois points sont apparus pendant la rédaction de ce document ; ils ne figurent pas
encore dans un plan dédié.

1. **Dérive du catalogue RBAC en base.** La matrice `super_admin` contient **77** permissions
   en base alors que le seed `0007_rbac_operateur.sql` en déclare **76**. Une permission a été
   ajoutée hors seed (probablement par une migration). Identifier laquelle, et la faire
   porter par le seed plutôt que par une migration ad hoc, sinon la base n'est pas
   reproductible depuis `migrate + seed`.
2. **Les rôles `caissier`, `comptable` et `agent` n'existent pas dans la base vivante
   `asuka`.** Seuls `super_admin`, `system`, `dg`, `chef_agence`, `agent_portail`,
   `agent_groups`, `dg_cash`, `dg_groups`, `dg_roles`, `dg_structures` sont présents. La base
   locale **n'a pas été re-seedée** avec les fichiers de seed actuels (non commités). Un test
   RBAC qui suppose `comptable` échouera sur « rôle absent » avant même d'atteindre
   l'assertion de permissions — ce n'est pas le même défaut que V-08.
3. **Prisma est encore utilisé par endroits** (`credits/service.ts:351` le montre dans les
   logs de test). Rappel de `apps/api/src/db/context.ts:6-8` : `getDb()` (Drizzle) =
   RLS active ; `getPrisma()` = **pas de RLS**, filtre manuel. Tout nouveau code doit
   utiliser `getDb()`.

---

## 9. Conventions à respecter

- **Commits** : Conventional Commits via commitlint. Types : `feat`, `fix`, `docs`, `style`,
  `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`. Sujet ≤ 100 caractères.
  Branche depuis `dev`, PR vers `dev`.
- **Ordre des imports** (imposé par ESLint) : node builtins → externes → `@repo/*` → relatifs.
- **`no-floating-promises` est une erreur** (pas un warning).
- **Aucun `console.*` dans le code applicatif** — c'est pourquoi le `console.log` du code OTP
  (`client-portal.controller.ts:34`) signale du code non revu.
- **Documentation en français** dans `docs/`, code et commentaires techniques en français.
- **Toute migration qui supprime une colonne** doit être suivie d'un inventaire des index et
  contraintes qui en dépendaient : le cas `DROP COLUMN tenant_id CASCADE` de la migration 0052
  a perdu silencieusement des contraintes d'unicité critiques (cf. V-02).

---

## 10. État du working tree au moment de la passation

⚠️ **Il y a du travail non commité. Ne pas perdre cette information.**

```
 M .yarn/install-state.gz
 D packages/database/seeds/0009_rbac_roles_metier.sql      ← supprimé
 D packages/database/seeds/0010_templates_email.sql        ← supprimé
?? packages/database/seeds/0009_roles_metier.sql           ← nouveau
?? packages/database/seeds/0010_rbac_roles_metier.sql      ← nouveau
?? packages/database/seeds/0011_templates_email.sql        ← nouveau
?? docs/plan-chantiers.md
?? docs/plan-rg-decisions.md
?? docs/plan-conformite.md
```

Il s'agit d'un **renommage + réécriture des seeds RBAC** (début de la remédiation de
V-07/V-08) **non terminé**. Les en-têtes internes des nouveaux fichiers ne correspondent pas
à leur numérotation :

| Fichier                      | En-tête interne annoncé |
| ---------------------------- | ----------------------- |
| `0009_roles_metier.sql`      | « Seed 0011 »           |
| `0010_rbac_roles_metier.sql` | « Seed 0009 »           |
| `0011_templates_email.sql`   | « Seed 0010 »           |

**Deux conséquences concrètes :**

1. **Traçabilité d'audit cassée.** L'AMF exige de pouvoir identifier la version de chaque
   traitement appliqué. À corriger avant toute revue.
2. **La base vivante n'a pas été re-seedée** (voir §8.1 point 2). Avant d'écrire le moindre
   test RBAC, relancer :
   ```bash
   yarn workspace @repo/database db:reset
   ```

> Ce travail n'a **pas** été commité par la passe de conformité : il est hors du périmètre du
> commit `docs: rapport de conformité…` qui ne contient que de la documentation.

---

## 11. Feuille de route proposée après la passation

Les trois premiers chantiers sont les plus rentables. Ils sont détaillés dans
`docs/plan-conformite.md` §8 (séquencement par lots).

### Lot 0 — sécurité, sans arbitrage produit (~2 j)

| Priorité | Action                                                                                                                             | Fichiers                                                    |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| 1        | Monter `authLimiter` sur `/api/v1/client/auth` **et** compter les tentatives OTP par fenêtre + client                              | `apps/api/src/main.ts:73-84`, `client-portal.controller.ts` |
| 2        | Migration `CREATE UNIQUE INDEX clients_phone_key ON clients (phone) WHERE deleted_at IS NULL` + résolution **sans** `LIMIT 1` muet | nouvelle migration, `app_client_find_by_phone`              |
| 3        | Garde `aml_status NOT IN ('gel','ppe')` dans `convertToClient` **et** `decideKyc`                                                  | `apps/api/src/kyc/service.ts:232, 316`                      |
| 4        | Remplacer `Math.random()` par `generateOtp` (`crypto.randomInt`)                                                                   | `client-portal.controller.ts:27`                            |
| 5        | Supprimer le `console.log` du code OTP                                                                                             | `client-portal.controller.ts:34`                            |
| 6        | Prendre `aml_status` réel dans l'insertion `kyc_checks` (aujourd'hui codé en dur `'ok'`)                                           | `apps/api/src/kyc/service.ts:291-293`                       |
| 7        | `CREATE UNIQUE INDEX users_email_key ON users (lower(email))` + refus à la création                                                | nouvelle migration                                          |
| 8        | Corriger le job `db-integration` de la CI (`tenants` → `operator`)                                                                 | `.github/workflows/ci.yml`                                  |

> ⚠️ Sur le point 7 : vérifier d'abord les doublons d'email existants, sinon la migration
> échoue. Interroger `SELECT email, count(*) FROM users GROUP BY email HAVING count(*) > 1`.

### Lot 1 — séparation des tâches RBAC (~5 j, exige une décision de gouvernance)

1. **Décider** qui peut supprimer un rôle, un utilisateur, un dossier client, et configurer la
   comptabilité. C'est une décision de gouvernance, pas de développement.
2. Supprimer le rattachement `parent_id` vers `super_admin`
   (`packages/database/seeds/0010_rbac_roles_metier.sql:39-44`) et livrer la matrice métier
   explicite par rôle.
3. Ajouter `comptable` au seed (il est aujourd'hui absent des deux listes).
4. Poser les gates `supprimer` manquants (`roles.controller.ts:72` → `gate(req, 'supprimer')`).
5. Intégrer `apps/api/src/db/rbac-matrix.test.ts` (code fourni dans
   `docs/plan-conformite.md` §6) et le faire passer au vert.

### Lot 2 — conformité LCB-FT / RGPD (~15 j)

`client_sessions` + logout + secret client distinct (V-03) ; `client_consents` + mention
d'information (C-01) ; `relationship_end` à la clôture réelle + job de purge (C-02) ;
registre des sous-traitants (C-05) ; procédure d'anonymisation à 5 ans ; classification des
risques client.

### Lot 3 — dette documentaire

- `AGENTS.md` : « 211 tests » → 172 réels.
- Corriger la numérotation interne des seeds.
- Documenter la divergence de 77 vs 76 permissions de `super_admin`.
- `docs/architecture.md` décrit encore `apps/mobile/` et `apps/desktop/` (dossier réels :
  `mobile_agent`, `mobile_client`, `desktop_operator`) et mentionne des packages
  `logger`/`types` qui n'existent pas.

---

## 12. Checklist de reprise

Pour une nouvelle CLI ou un nouveau développeur, dans cet ordre :

- [ ] Lire `AGENTS.md` (règles, conventions, gotchas) — **non négociable**.
- [ ] Lire `docs/adr/ADR-007.md` (opérateur unique) — la décision qui casse le plus de code.
- [ ] Lire `docs/plan-conformite.md` (risques ouverts + tests proposés).
- [ ] Vérifier l'environnement : PostgreSQL up (`Test-NetConnection localhost -Port 5432`),
      `yarn --version` → 4.13.0.
- [ ] `yarn install --immutable`
- [ ] `yarn workspace @repo/database db:reset` — **obligatoire**, la base locale est en retard
      sur les seeds actuels.
- [ ] Lancer les gates : `yarn lint && yarn typecheck && yarn build`, puis
      `yarn workspace @repo/api test` et `yarn workspace @repo/web test`.
- [ ] Ne **jamais** committer ni pousser sans demande explicite de l'utilisateur.
- [ ] Si tu touches au RBAC : lire `docs/actors.md` et `apps/web/src/app/bo/profils/page.tsx`
      (l'éditeur de matrice) avant de modifier quoi que ce soit.

---

_Fin du point global. Document généré le 2026-02 sur le commit `6a4824e`._
