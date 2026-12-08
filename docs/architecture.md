# Architecture

Ce document décrit l'architecture réelle du monorepo **asuka**.

> ⚠️ **Document daté du sprint 0** — l'arborescence ci-dessous nommait encore
> `apps/mobile`/`apps/desktop` en 🚧 et ne listait pas `apps/mobile_client` ;
> l'API était décrite comme Express plutôt que NestJS. Corrigé le 29/11/2026
> (phase 9) sur l'arborescence ; le reste du document (sections suivantes,
> non revues ligne à ligne dans cette passe) peut encore dater du même
> sprint — se reporter à [etat-systeme.md](etat-systeme.md) et aux
> `decisions-phaseN.md` pour l'état courant réel.

## 1. Vue d'ensemble

**asuka** est un monorepo orchestré par **Turborepo** et géré avec **Yarn 4**
(workspaces + PnP). Il regroupe des **applications** (`apps/`) et des **packages partagés**
(`packages/`) dans un même dépôt Git, avec des outils communs : TypeScript strict,
ESLint, Prettier, Vitest, commitlint.

```
asuka/
├── apps/                        # Applications déployables
│   ├── api/                     # ✅ API NestJS 11 (Express sous-jacent), port 4004
│   ├── web/                     # ✅ Web (Next.js 16 / React 19) — back-office + portail client
│   ├── mobile_agent/            # ✅ Mobile agent (Flutter) — tournées, encaissement hors-ligne
│   ├── mobile_client/           # ✅ Mobile client (Flutter) — portefeuille, paiements
│   └── desktop_operator/        # ✅ Desktop opérateur (Flutter) — caisse, clôture, mode papier
├── packages/                    # Packages partagés (@repo/*)
│   ├── config/                  # ✅ Base TypeScript stricte (@repo/config)
│   ├── database/                # ✅ Migrations SQL, seeds, runners
│   ├── api-contracts/           # ✅ Spec OpenAPI du protocole de sync + mock serveur
│   ├── offline_sync/            # ✅ Socle hors-ligne partagé (Dart pur) — file, conflits, reçus
│   ├── logger/                  # 🚧 Logger structuré
│   ├── types/                   # 🚧 Types TypeScript partagés
│   └── ...                      # 🚧 utils, result, constants, ui…
├── scripts/                     # Scripts utilitaires (Node.js, pas de build)
│   ├── audit.mjs                # Audit sécurité + qualité
│   ├── deploy.mjs               # Déploiement Docker
│   ├── generate-app.mjs         # Génération de nouvelles apps
│   ├── setup.mjs                # Setup initial du monorepo
│   └── lib/
│       └── package-manager.mjs  # Détection pnpm/yarn/npm
├── docker/                      # Configuration Docker racine
│   ├── docker-compose.yml       # Compose principal (inclut les apps)
│   ├── docker-compose.dev.yml   # Environnement de développement
│   └── docker-compose.prod.yml  # Environnement de production
├── docs/                        # Documentation du projet
├── .github/
│   ├── dependabot.yml           # Mises à jour de dépendances automatiques
│   └── workflows/ci.yml         # ✅ CI sur PR (SP1-T2) : lint/typecheck/build + base jetable
├── package.json                 # Scripts + workspaces (yarn)
├── turbo.json                   # Tâches orchestrées
├── tsconfig.json                # TypeScript strict (base)
├── vitest.config.ts             # Config tests
└── commitlint.config.js         # Conventions de commits
```

> ✅ **État au sprint 0** : l'app `api` et les packages `config`, `database`,
> `api-contracts` sont livrés (SP0-T2/T3/T4). Les éléments marqués 🚧 se
> remplissent dans les phases suivantes via `yarn generate:app`.

## 2. Gestion des paquets : Yarn 4

- **Workspaces** : `apps/*` et `packages/*` (déclarés dans `package.json`).
- **PnP (Plug'n'Play)** : pas de `node_modules` classique — le cache se trouve dans
  `.yarn/cache/` et la résolution dans `.pnp.cjs` / `.pnp.loader.mjs`.
- **Fichiers importants** : `yarn.lock`, `.pnp.cjs` et `.yarn/install-state.gz`
  (committés — la CI utilise `yarn install --immutable`).

```bash
# Depuis la racine du projet
yarn install            # installe tout le monorepo
yarn workspace @repo/foo add lodash   # ajouter une dépendance à un workspace
```

> ℹ️ Les scripts et templates du projet savent détecter yarn via
> `scripts/lib/package-manager.mjs` (détection : `yarn.lock` → yarn).

> ⚙️ **PnP + Storybook (apps/web, sprint 2)** : la résolution stricte PnP exige des
> déclarations explicites — voir `.yarnrc.yml` (`packageExtensions` : `storybook`
> → react/react-dom/react-vite/vite, `eslint-config-next` → next) ; `storybook`
> est **unplugged** (fichiers réels requis par esbuild) et **vite est épinglé en
> `^7`** — vite 8 (Rolldown) panique sur les chemins Windows des archives zip PnP.

## 3. Applications (`apps/`)

Chaque application est un projet **indépendant et déployable** qui consomme les
packages partagés.

### 3.1 Conventions

| Élément         | Convention                                       |
| --------------- | ------------------------------------------------ |
| Nom du package  | `@repo/<nom-de-l-app>`                           |
| Structure       | `src/`, `package.json`, `tsconfig.json`          |
| Docker          | `docker/Dockerfile` (multi-stage)                |
| Compose         | `docker-compose.yml` + `docker-compose.prod.yml` |
| Port par défaut | web : `3004`, api : `4004`                       |

### 3.2 Créer une application

```bash
# Mode interactif (choix du framework)
yarn generate:app

# Avec arguments : <nom> <framework> <port>
yarn generate:app web next 3000        # Next.js
yarn generate:app api express 4004     # Express.js
yarn generate:app api fastify 4004     # Fastify
yarn generate:app api hono 4004        # Hono
```

Frameworks supportés par le script : `next`, `vite-react`, `vite-vue`, `vite-svelte`,
`nuxt`, `express`, `fastify`, `hono`, `nestjs`, `empty`.

### 3.3 Apps Flutter (mobile / desktop)

Les applications Flutter (desktop opérateur, mobile client) utilisent leur propre
écosystème (**pub** / `pubspec.yaml`), indépendant de Yarn. **Option retenue : dans le
monorepo** — Yarn ignore les dossiers sans `package.json`, Flutter (pub) les gère seuls.

Structure livrée (Phase 4 — ✅) :

- `packages/offline_sync/` — **socle partagé** pur Dart (file d'attente, orchestrateur
  6 phases, idempotence `client_uuid`, conflits, reçus P- → R-, détection réseau) ;
  consommé par path par les 3 apps (décision C7 du spike — [spike-offline.md](spike-offline.md) §7) ;
- `apps/mobile_agent/` — mobile agent (tournées & prospects, encaissements hors-ligne,
  recouvrement terrain — SC-MO-02/03) ;
- `apps/mobile_client/` — espace client mobile (consultation, paiements mobile money,
  consultation hors-ligne avec fraîcheur — SC-CL-03 → 11) ;
- `apps/desktop_operator/` — desktop opérateur (caisse & plafonds, clôture + PV,
  rapports hors-ligne, resaisie papier US-O-13 — SC-DK-01/03).

> Le socle n'est pas dans les workspaces Yarn (`apps/*`, `packages/*` globs) : sans
> `package.json`, Yarn l'ignore silencieusement ; le package ne committe pas
> `pubspec.lock` (convention Dart), les apps committent le leur.

### 3.4 Design system web (`apps/web`) — ✅ sprint 2 (SP2-T2) + refonte « CloudBoard » (plan-amelioration.md)

- **Stack** : Next.js 16 (App Router, Tailwind v4, build webpack), React 19,
  Storybook 10 (Vite 7 — voir §2 pour le pourquoi du pin).
- **Tokens** (`src/styles/tokens.css`) : accent violet (`#8B5CF6 → #A855F7`) par
  opérateur (`--color-primary`…), fond `#F8F9FB`, sidebar en dégradé sombre violet
  (`#1A1225 → #2D1B3D`), rayons `rounded-2xl/3xl`, ombres douces — variables CSS
  consommées par Tailwind et les composants.
- **10 composants de base** (`src/components/ui/`) : `Button`, `Input`, `Select`,
  `Badge`/`StatusBadge`, `Card`, `StatCard`, `DataTable`, `Modal`, `Tabs`,
  `Avatar` + `DetailGrid`/`ViewAction`/`IconAction`, `DossierModal` — exports
  groupés dans `index.ts`.
- **Console plateforme** (`/pf`, super admin) : dashboard avec sidebar CloudBoard
  (Tableau de bord, Opérateurs, Supervision, Facturation, Utilisateurs plateforme)
  — onboarding/wizard, supervision/support branchés sur `/api/v1/platform/*`,
  utilisateurs sur `/api/v1/platform/users` (migration 0019).
- **Configuration** (`/bo/parametrage`, DG + super admin) : produits CRUD +
  versionnage branchés sur `/api/v1/products/*`, préférences sur
  `/api/v1/tenant/settings` (tenants.config), structures/règles métier.
- **Storybook** : `yarn workspace @repo/web storybook` (dev) / `build-storybook`
  (statique dans `storybook-static/`) — **39 stories** documentent les 10 composants.
- **Page démo** : `/design-system` (galerie du design system) et `/cloudboard`
  (référence du design).

```bash
yarn workspace @repo/web dev|build|lint|typecheck|storybook|build-storybook
```

### 3.5 Couche d'accès & audit (`apps/api`) — ✅ sprint 2 (SP2-T1)

- **Repository générique** (`src/db/repository.ts`) : `createRepository(table,
{ entityType })` → `findById` / `list` / `insert` / `update` / `softDelete`.
  Les requêtes passent par `getDb()` → transaction + RLS tenant/structure de la
  requête courante (**aucun filtre manuel**, ADR-003 + migration 0005).
  - soft delete uniquement : `deleted_at` posé, jamais de DELETE physique
    (throw si la table n'a pas la colonne) ;
  - audit **automatique et atomique** (`<entité>.create|update|soft_delete`,
    before/after JSONB) quand `entityType` est fourni.
- **Service audit** (`src/db/audit.ts`) : `auditWrite({ action, entityType,
entityId, before, after, terminal })` — acteur/tenant/structure **dérivés du
  contexte** (`app_current_user()`, `app_current_tenant()`, `app_current_structure()`,
  posés par le middleware tenant). L'écriture passe par `app_audit` (SECURITY
  DEFINER — l'INSERT reste permis ; le trigger 0006 interdit UPDATE/DELETE).
- **Migration 0006** : `audit_log.structure_id` + index, `app_set_current_user` /
  `app_current_user`, `app_audit` étendu (structure + before/after), RLS
  tenant+structure sur `audit_log`, trigger d'immutabilité (mode maintenance
  `app.audit_maintenance` pour les recettes).
- **Tests** : `src/db/access.test.ts` — immutabilité, dérivation du contexte,
  scopage structure du repo, audit alimenté (10 tests).

### 3.6 Écran socle back-office & notifications — ✅ sprint 2 (SP2-T3/T4)

- **Menu dynamique** : migration **0007** `user_roles` (liaison user↔rôle,
  RLS via `users`) + fonction `app_user_permissions(user_id)` (rôles directs +
  héritage via `roles.parent_id`, garde anti-cycle sur la CTE récursive).
  Route `GET /api/v1/me` enrichie : profil (user + structure + tenant),
  **permissions** et **menu filtré** (reflet serveur — actors.md §6.1,
  `src/routes/me.ts`).
- **Back-office web** (`apps/web` — SP2-T3) : `AppShell` + `Sidebar` filtrée par
  permissions (`src/components/layout/`, `src/lib/menu.ts`), pages `/bo`
  (tableau de bord), `/bo/profil` (SC-BO-02), `/bo/notifications` (SC-BO-47).
- **Moteur de notifications** (`apps/api/src/notifications/service.ts` — SP2-T4) :
  multi-canaux (sms/email/in_app/whatsapp), templates par opérateur (seed
  **0004** : relances échéance J−3/J−1, impayé J+1, reçus, statut de demande),
  rendu de variables `{nom}`, `{montant}`…, providers injectables (console en
  socle), traçabilité `notifications` + `notification_deliveries` + audit.
- **Routes API** : `GET /api/v1/notifications` (centre SC-BO-47), `POST
/api/v1/notifications/send` (envoi unitaire, gate de permission
  `notifications.envoyer` — seed 0003 enrichi).
- **Tests** : `src/db/access2.test.ts` — user_roles/permissions (dont héritage),
  moteur de notifications (template, envoi tracé, template inconnu) — 7 tests.

### 3.8 Crédits, décaissement & caisse (`apps/api/src/credits`, `apps/api/src/cash`, Sprint 5–6)

- **Migration 0009** : table **`loan_evaluations`** (évaluation versionnée :
  compte d'exploitation, RND, endettement, capacité, grille 5 C, recommandation
  **indicative** jamais bloquante — US-C-19) et table **`disbursements`**
  (décaissement tracé : canal guichet/mobile money, montant brut, frais + prime
  assurance prélevés, net versé, statut, idempotence client_uuid). RLS :
  loan_evaluations → enfant de `loan_applications` (niveau 2), disbursements →
  tenant + EXISTS sur `contracts` (hérite du scopage structure).
- **Service crédits** (`src/credits/service.ts`) : `simulateCredit` (échéancier
  amortissement constant / in fine depuis `product_parameters`, frais
  `product_fees`, TEG indicatif — US-C-12), `submitApplication` (KYC validé +
  pièce à jour obligatoires — US-C-13), `evaluateApplication` (RND, capacité,
  5 C, recommandation indicative — US-C-19), `voteInCommittee` (votes tracés —
  US-C-21), `decideApplication` (double validation : 2 personnes distinctes +
  OTP `decision_credit` — US-C-20), `createContractAndSchedule` (contrat +
  échéancier + installments — US-C-25), `disburseCredit` (guichet → opération
  de caisse + reçu, mobile money → en_attente webhook, prime assurance prélevée
  — US-C-26 → 28).
- **Service caisse** (`src/cash/service.ts`) : `openRegister` (fonds initial
  tracé — US-O-01), `recordCashOperation` (encaissement/décaissement, reçus
  numérotés par caisse/jour, **plafond d'opération → double validation : 2ᵉ
  personne distincte + OTP `operation_caisse`** — US-O-02/03), dépôt/retrait
  banque (US-O-04/05), `transferBetweenRegisters` (US-O-06).
- **Routes API** : `/api/v1/credits/*` (simulate, applications, evaluate, vote,
  decide, grant, disburse) et `/api/v1/cash/*` (registers, open, operations,
  transfer, ops) — gates de permission `credits.*` / `caisse.*` (seed 0003
  enrichi : évaluer/décider/octroyer/ouvrir/encaisser/transferer).
- **Écrans web** : `/bo/demandes` (file SC-BO-09), `/bo/credits` (contrats
  SC-BO-10/13), `/bo/caisse` (SC-BO-17 → 20).
- **Tests** : `src/db/credits.test.ts` — simulation conforme, blocage KYC,
  parcours complet (demande → évaluation → vote → décision OTP → octroi →
  décaissement), caisse (ouverture, plafond → double validation) — 5 tests.

### 3.9 Remboursements, recouvrement & clôture (`apps/api/src/repayments`,

`apps/api/src/collections`, `apps/api/src/cash`, Sprint 7–8)

- **Migration 0010** : table **`internal_transfers`** (transfert interne
  US-C-36 : paire débit/crédit tracée via `savings_transactions`, commission
  configurable, idempotence client_uuid, RLS tenant) + `arrears.next_action_due`
  (plan d'escalade daté US-C-37).
- **Service remboursements** (`src/repayments/service.ts`) :
  `recordRepayment` (**imputation exacte** : échéances impayées par ordre
  chronologique avec intérêts de retard %/jour, puis échéances à venir, puis
  trop-perçu → échéances suivantes ou compte d'attente ; guichet → opération de
  caisse — US-C-30 → 32), `quoteEarlyRepayment`/`partialEarlyRepayment`
  (anticipation US-C-33), `requestMoratorium` (suspend les échéances +
  `grace_until` — US-C-34), `depositSavings` (US-C-35), `internalTransfer`
  (US-C-36), `requestRescheduling` (max 1 par défaut — US-C-39).
- **Service recouvrement** (`src/collections/service.ts`) : `scanArrears`
  (upsert des échéances impayées + **plan d'escalade J+1 SMS, J+3 appel,
  J+7 lettre, J+14 visite, J+21 caution, J+30 contentieux** — US-C-37),
  `listArrears` (file avec **score indicatif** 100 − 3×jours — US-O-24,
  US-C-38, jamais bloquant), `executeCollectionAction` (relance tracée +
  avance du plan — US-O-25).
- **Clôture de caisse** (`src/cash/service.ts`) : `submitClosure` (comptage
  par coupures vs solde théorique, **écart strict → procédure de contrôle**
  US-O-09), `validateClosure` (**séparation des tâches** : jamais l'auteur,
  OTP `cloture_caisse` si écart, PV généré — US-O-10/11).
- **Routes API** : `/api/v1/repayments` (+ quote-early, early, moratorium,
  rescheduling), `/api/v1/savings/deposit` et `/transfer`,
  `/api/v1/collections/*` (scan, arrears, actions),
  `/api/v1/cash/closures` (+ validate) — gates `caisse.encaisser/cloturer`,
  `credits.octroyer/decider`, `epargne.creer/executer`, `recouvrement.lire/executer`
  (seed 0003 enrichi).
- **Écrans web** : `/bo/remboursements` (SC-BO-22), `/bo/recouvrement`
  (SC-BO-32/33 : file + score), clôture dans `/bo/caisse` (comptage US-O-08).
- **Tests** : `src/db/repayments.test.ts` — imputation exacte, trop-perçu,
  solde d'anticipation, clôture écart + OTP superviseur, scan + relance —
  6 tests.

### 3.10 Hardening, observabilité & recette pilote (Sprint 9)

- **Durcissement HTTP** (`apps/api/src/middleware/hardening.ts` — SP9-T1) :
  `X-Request-Id` (corrélation logs ↔ support), **logs structurés JSON** une
  ligne par requête (ts, requestId, method, path, status, durationMs, tenant,
  user, ip), **CORS restreint** (`CORS_ORIGINS`), **body limit 1 Mo**, **limiteur
  global 600 req/min/IP** (les routes d'auth gardent leur limiteur strict
  10/min), **timeout 30 s** (503 propre), error handler 5xx structuré.
- **Métriques Prometheus** (`apps/api/src/metrics/metrics.ts` — SP9-T3) :
  registre minimal **sans dépendance** exposé sur `GET /metrics` (protégé par
  `METRICS_TOKEN` si défini) : `http_requests_total{method,route,status}`,
  `http_request_duration_seconds` (histogramme), `http_requests_inflight`,
  `process_*` (CPU, mémoire, uptime, node), `db_pool_total/idle/waiting`,
  `event_loop_lag_seconds`. Scrape par le job « api » de `prometheus.yml`.
- **Recette pilote** (SP9-T2) : seed **0005** — tenant `PILOT1` « IMF Soleil »
  (structures, rôles copiés des templates DEMO, 7 utilisateurs, produits MCI +
  EPG, 7 clients KYC, 3 contrats actif/soldé/impayé + échéanciers, arriérés,
  épargne, caisse) ; runbook [recette-pilote.md](recette-pilote.md).
- **Déploiement v1-pilote** (SP9-T3) : Dockerfiles API/Web multi-stage,
  compose prod avec healthchecks + service `backup` PITR (WAL archiving
  continu + pg_basebackup quotidien), redis-exporter, alertes API (5xx,
  latence p95, burst) — [deployment.md](deployment.md) §6.

### 3.11 Comptabilité socle (`apps/api/src/accounting`, Sprint 10–11)

- **Moteur de postage** (`apps/api/src/accounting/service.ts` — SP10-T1) :
  partie double, **une opération = une pièce** (idempotence par
  `(source_type, source_id)` — index unique partiel 0011), équilibre
  débit = crédit garanti (contrôle applicatif + trigger différé
  `check_journal_balance` ADR-005). Les comptes SYSCOHADA sont résolus par
  code dans le plan du tenant (`chart_accounts`, seed 0006 provisionné pour
  tous les tenants).
- **Écritures automatiques** : remboursement (D Caisse | C 411 principal + C
  761 intérêts + C 763 pénalités + C 471 trop-perçu, split proportionnel par
  échéance avec ajustement d'arrondi), dépôt épargne (D Caisse | C 416),
  décaissement crédit (D 411 gross | C Caisse net + C 763 frais + C 416
  épargne bloquée + C 471 assurance), transfert interne (D 416 | C 416 +
  commission C 762), transfert entre caisses (D Caisse B | C Caisse A),
  dépôt/retrait banque (521 ↔ caisse). Hooks dans `cash`, `repayments` et
  `credits` (les services métier postent leur écriture détaillée et passent
  `postAccounting: false` pour éviter le double comptage).
- **Journal, contre-passation, saisie manuelle, balance** (SP10-T2) :
  `listJournal`, `getEntry`, `reverseEntry` (nouvelle pièce miroir,
  l'originale passe `contre_passee` — irréversible), `createManualEntry`
  (brouillon contrôlé, US-O-16) + `validateManualEntry`, `generalBalance`
  (contrôle permanent), `generalLedger`.
- **Rapprochement bancaire** (SP11-T1 — US-O-18) : `bank_accounts`,
  `bank_statements`, `bank_statement_lines`, `reconciliation_items`
  (migration 0011, RLS tenant + enfant scopé par le parent) ; import CSV
  `date;libellé;montant;réf`, auto-lettrage (montant + fenêtre J±7),
  écarts justifiés obligatoires, validation du relevé.
- **États financiers & FEC** (SP11-T2 — US-O-21) : `financialStatements`
  (bilan cumul + compte de résultat période), export CSV type FEC
  (JournalCode, CompteNum, DatePiece, PieceNum, Debit, Credit, Devise).
- **Routes** `/api/v1/accounting/*` (journal, entries, balance, ledger,
  statements, fec.csv, bank-accounts, bank-statements, reconcile, justify,
  validate) — gates `comptabilite.lire/creer/modifier/exporter`.
- **Écran** `/bo/comptabilite` (onglets Journal, Balance, Saisie manuelle,
  Rapprochement, États financiers — SC-BO-24 → 27, 29).
- **Tests** `apps/api/src/db/accounting.test.ts` (9 tests : postage +
  idempotence, remboursement détaillé, épargne, saisie manuelle,
  contre-passation, balance, FEC, rapprochement).

### 3.7 Parcours Clients & KYC (`apps/api/src/kyc`, Sprint 3–4)

- **Migration 0008** : `kyc_status 'refuse'` (US-C-07), `clients.aml_status`
  (gel des avoirs US-C-03), `kyc_refusal_motif`, `onboarding_channel`,
  `kyc_decided_by/at`, table **`kyc_refusals`** (refus motivé opposable, RLS
  tenant+structure), index `valid_until` sur `client_documents` (pièce expirée
  → blocage US-C-06).
- **Service KYC** (`src/kyc/service.ts`) : `registerProspect` (contrôle de gel
  sur `sanctioned_persons`, agence par zone US-C-04, téléphone unique),
  `addClientDocument` (OCR pré-rempli validé par un humain US-C-02),
  `decideKyc` (valide → `prospect_qualifie` ; pieces_demandees ; refuse avec
  motif obligatoire — `kyc_checks` + `kyc_refusals` + audit tracés).
- **Routes** (`src/routes/kyc.ts`) : `POST /api/v1/prospects` (publique),
  `POST /api/v1/clients/:id/docs` (gate `clients.creer`),
  `POST /api/v1/clients/:id/kyc` (gate `clients.approuver` — seed 0003 enrichi).
- **Écrans web** : file KYC `/bo/prospects` (SC-BO-05) et dossier `/bo/clients/[id]`
  (SC-BO-06/07 — validation, demande de pièces, refus motivé) — démo en socle.
- **Tests** : `src/db/kyc.test.ts` — inscription, gel, pièces OCR, décision
  valide/refus, pièce expirée bloquante — 6 tests.

## 4. Packages partagés (`packages/`)

Bibliothèques réutilisables exposées sous le scope `@repo/*`. À créer selon les besoins
via `nexu-app add package` :

| Package     | Rôle prévu                                    |
| ----------- | --------------------------------------------- |
| `config`    | Configs ESLint / TypeScript partagées         |
| `logger`    | Logger structuré (JSON, niveaux)              |
| `types`     | Types TypeScript partagés (acteurs, produits) |
| `utils`     | Fonctions utilitaires                         |
| `constants` | Constantes partagées                          |
| `result`    | Pattern Result (try/catch fonctionnel)        |
| `ui`        | Composants React réutilisables (web)          |
| `cache`     | Cache in-memory avec TTL                      |

**Conventions :**

- Nom : `@repo/<package>`, point d'entrée dans `src/index.ts` ;
- Buildé avec `tsup` (si configuré) ou `tsc` ;
- Les apps peuvent dépendre de n'importe quel package ;
- Les packages ne dépendent **pas** des apps.

## 5. Règles de dépendances

```
                    ┌─────────────────────────────────┐
                    │             APPS                │
                    │  web · mobile · desktop · api   │
                    └───────────────┬─────────────────┘
                                    │
                                    ▼
                    ┌─────────────────────────────────┐
                    │        PACKAGES (@repo/*)       │
                    │  config · types · utils · ...   │
                    └─────────────────────────────────┘
```

1. Apps → packages : ✅ autorisé ;
2. Packages → apps : ❌ interdit ;
3. Packages → packages : ✅ autorisé ;
4. `config` (eslint/ts) : en `devDependencies`.

## 6. Configuration

### 6.1 Turborepo (`turbo.json`)

| Tâche                     | `dependsOn` | Particularités                   |
| ------------------------- | ----------- | -------------------------------- |
| `build`                   | `^build`    | outputs : `dist/**`, `.next/**`  |
| `dev`                     | —           | `persistent: true`, pas de cache |
| `lint`                    | `^build`    | —                                |
| `lint:fix`                | —           | —                                |
| `test`                    | `build`     | outputs : `coverage/**`          |
| `test:coverage`           | `build`     | outputs : `coverage/**`          |
| `typecheck`               | `^build`    | —                                |
| `format` / `format:check` | —           | —                                |
| `clean`                   | —           | pas de cache                     |

- `^build` : build d'abord les dépendances du workspace ;
- `globalEnv: [NODE_ENV]`, `globalDependencies: **/.env.*local` : toute variable d'env
  ou fichier local modifié invalide le cache.

### 6.2 TypeScript (`tsconfig.json`)

Base racine **stricte**, héritée par les apps et packages :

```jsonc
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "noImplicitAny": true,
    "strictNullChecks": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noFallthroughCasesInSwitch": true,
    "isolatedModules": true,
    // ...
  },
}
```

### 6.3 ESLint (`.eslintrc.js`)

- Base : `eslint:recommended` + `@typescript-eslint/recommended` +
  `@typescript-eslint/recommended-requiring-type-checking` + `prettier` ;
- Règles notables : `no-floating-promises` (error), `import/order` (error),
  `unused-imports/no-unused-imports` (error), `no-console` (warn) ;
- Ordre des imports : builtin → external → internal → parent → sibling → index.

### 6.4 Vitest (`vitest.config.ts`)

- Tests : `**/*.{test,spec}.{ts,tsx}` ;
- Coverage : provider `v8`, formats `text`, `json`, `html`.

### 6.5 Commitlint (`commitlint.config.js`)

Types autorisés : `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`,
`build`, `ci`, `chore`, `revert` — sujet ≤ 100 caractères.

## 7. Docker

### 7.1 Fichiers

| Fichier                          | Rôle                                                   |
| -------------------------------- | ------------------------------------------------------ |
| `docker/docker-compose.yml`      | Compose principal — inclut les apps                    |
| `docker/docker-compose.dev.yml`  | Dev : `web` (3004), `api` (4004), `db` (PostgreSQL 16) |
| `docker/docker-compose.prod.yml` | Prod : `web`, `api`, `db`, `redis`                     |

### 7.2 Dockerfile multi-stage (généré par app)

Chaque app générée possède un `Dockerfile` multi-stage :

1. **base** : `node:20-alpine` + activation de Yarn (corepack) ;
2. **deps** : installation des dépendances (lockfile frozen) ;
3. **development** : source montée en volume, serveur de dev ;
4. **builder** : build via `yarn turbo build --filter=@repo/<app>` ;
5. **production** : image légère (standalone Next.js, `dist/`, ou nginx pour Vite).

### 7.3 Commandes

```bash
yarn docker:dev     # docker-compose -f docker/docker-compose.dev.yml up
yarn docker:build   # docker-compose -f docker/docker-compose.prod.yml build
yarn docker:prod    # docker-compose -f docker/docker-compose.prod.yml up -d
```

> ℹ️ Les apps `web` et `api` sont générées et incluses (`apps/*/docker-compose.yml`)
> ; le `docker-compose.dev.yml` garde le socle local (base PostgreSQL 16, Yarn).

## 8. CI / Automatisation

- **`.github/dependabot.yml`** : mises à jour hebdomadaires (npm + GitHub Actions),
  groupées par domaine (typescript, eslint, testing, build), avec préfixe `chore(deps)`.
- **`.github/workflows/ci.yml`** (✅ sprint 1 — SP1-T2) : sur chaque Pull Request
  (dev/main), deux jobs bloquants :
  - `quality` : `yarn lint` → `yarn typecheck` → `yarn build` ;
  - `db-integration` : base **PostgreSQL 16 jetable** (service container) →
    `migrate` + `seed` → tests d'intégration (`@repo/api` : RLS multi-tenant + auth)
    — c'est la validation DDL en continu ([test-strategy.md](test-strategy.md) §4).
- **`deploy.yml`** (push dev/main) : à ajouter quand le déploiement (Vercel web / Docker
  API) sera prêt — voir [deployment.md](deployment.md) §5.

## 9. Patterns de code

### 9.1 Imports (ordre imposé par ESLint)

```typescript
import { readFile } from 'node:fs'; // 1. Node natifs

import { useState } from 'react'; // 2. Externes

import { formatDate } from '@repo/utils'; // 3. Monorepo (@repo/*)
import type { User } from '@repo/types';

import { UserCard } from './components/UserCard'; // 4. Relatifs
```

### 9.2 Error handling (pattern recommandé)

```typescript
import { tryCatchAsync, match } from '@repo/result';

const result = await tryCatchAsync(() => fetchUser(id));
return match(result, {
  ok: user => ({ status: 200, body: user }),
  err: error => ({ status: 500, body: { error: error.message } }),
});
```

### 9.3 Health check

Chaque API expose `/health` :

```typescript
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), uptime: process.uptime() });
});
```

## 10. Multi-tenant (perspective)

Le domaine métier (multi-opérateurs, multi-versions) impose, au niveau architecture :

- **Isolation par tenant** : champ `tenantId` / `operatorId` sur les entités métier ;
- **RBAC** : rôles (super admin, opérateur, agent, client) et permissions par tenant ;
- **Configuration par opérateur** : moteur de config (produits, taux, règles, branding) ;
- **API** : identification du tenant à chaque requête (header ou token).

Voir [product.md](product.md) (vision globale), [actors.md](actors.md) (modèle
d'acteurs et RBAC), [client-lifecycle.md](client-lifecycle.md) (parcours client),
[products.md](products.md) (produits de microfinance) et
[multi-tenant.md](multi-tenant.md) (onboarding des opérateurs, isolation, branding).

Les exigences transverses de la plateforme sont documentées dans
[security.md](security.md) (sécurité, audit trail, RGPD, LCB-FT),
[integrations.md](integrations.md) (mobile money, banque, SMS, API),
[reporting.md](reporting.md) (tableaux de bord & BI) et
[glossary.md](glossary.md) (glossaire métier et modèle de données).
