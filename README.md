# asuka 🏦

> Plateforme complète de gestion de microfinance — multi-opérateurs, multi-versions, entièrement configurable.

**asuka** est une plateforme de gestion de microfinance (crédits, épargne, groupes solidaires, tontines) conçue pour :

- **Recruter et qualifier les prospects en clients** (prospection, KYC, comité de crédit) ;
- **Gérer le back-office financier** : trésorerie & caisses, comptabilité (SYSCOHADA), recouvrement & provisions, reporting ;
- **Gérer tous les acteurs** : opérateurs / institutions de microfinance (IMF), équipes (siège, agences, points de service) et clients ;
- **Contrôler les accès finement** : utilisateurs, groupes, permissions (actions × modules) et menu dynamique ;
- **Supporter plusieurs versions par opérateur et par client** (multi-tenant, white-label) ;
- **Configurer entièrement les produits, les règles et le parcours** pour chaque opérateur.

Le projet est structuré en **monorepo** : un socle technique partagé (packages `@repo/*`) alimente plusieurs applications sur différents supports.

## 🖥️ Plateformes cibles

| Plateforme  | Technologie | Rôle prévu                                                                                                                       | Statut       |
| ----------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| **Web**     | Next.js     | Back-office opérateur + console plateforme (refonte « CloudBoard » : page de connexion, menu par permissions serveur, mode démo) | ✅ port 3004 |
| **Desktop** | Flutter     | Application opérateur (gestion quotidienne)                                                                                      | 🚧 à créer   |
| **Mobile**  | Flutter     | Agents (prospection, encaissements) + clients (suivi, paiements)                                                                 | 🚧 à créer   |

## 🧱 Stack technique

| Domaine          | Technologie                                                |
| ---------------- | ---------------------------------------------------------- |
| Monorepo         | [Turborepo](https://turbo.build) + **Yarn 4** (workspaces) |
| Langage          | TypeScript (strict)                                        |
| Frontend web     | Next.js (App Router)                                       |
| Desktop / Mobile | Flutter                                                    |
| Backend          | Node.js (Express, Fastify ou Hono — au choix par app)      |
| Base de données  | PostgreSQL (via Docker), Redis                             |
| Tests            | Vitest                                                     |
| Qualité          | ESLint, Prettier, commitlint, Dependabot                   |
| Déploiement      | Vercel (web) + Docker Compose                              |

## 📁 Structure du monorepo

```
asuka/
├── apps/                        # Applications (web, mobile, desktop…)
│   └── .gitkeep
├── packages/                    # Packages partagés (@repo/*)
│   └── .gitkeep
├── scripts/                     # Scripts utilitaires (audit, generate-app…)
│   ├── audit.mjs
│   ├── deploy.mjs
│   ├── generate-app.mjs
│   ├── setup.mjs
│   └── lib/
├── docker/                      # Configuration Docker (compose dev/prod)
├── docs/                        # 📚 Documentation du projet
├── .github/                     # Dependabot (CI à venir)
├── package.json                 # Workspaces + scripts racine
├── turbo.json                   # Orchestration des tâches
├── tsconfig.json                # TypeScript strict
├── vitest.config.ts
├── commitlint.config.js
└── .eslintrc.js / .prettierrc
```

## 🚀 Démarrage rapide

### Prérequis

- **Node.js** 20+ et **Yarn 4** (`corepack enable`)
- **Flutter SDK** (uniquement pour les apps desktop/mobile)
- **Docker** (optionnel, pour les services et la prod)

### Installation

```bash
# 1. Installer les dépendances
yarn install

# 2. Vérifier que tout est sain
yarn typecheck
yarn lint
yarn test
```

### Créer sa première app

```bash
# App web Next.js sur le port 3004
yarn generate:app web next 3004

# API Express sur le port 4004
yarn generate:app api express 4004
```

Puis lancer le développement :

```bash
yarn dev
```

> ℹ️ Le détail complet est dans [docs/getting-started.md](docs/getting-started.md).

## 📋 Commandes principales

| Commande            | Description                                                          |
| ------------------- | -------------------------------------------------------------------- |
| `yarn dev`          | Lance toutes les apps en mode développement                          |
| `yarn build`        | Build de tous les packages et apps                                   |
| `yarn lint`         | Vérifie le code avec ESLint                                          |
| `yarn typecheck`    | Vérifie les types TypeScript                                         |
| `yarn test`         | Exécute les tests (Vitest)                                           |
| `yarn e2e`          | E2E Playwright — parcours KYC → crédit → caisse → clôture (API 4004) |
| `yarn e2e:ui`       | E2E complet + smoke UI du back-office (Chromium, `E2E_WEB=1`)        |
| `yarn e2e:install`  | Télécharge les browsers Playwright                                   |
| `yarn format`       | Formate le code avec Prettier                                        |
| `yarn generate:app` | Génère une nouvelle application                                      |
| `yarn audit`        | Audit sécurité + qualité du code                                     |
| `yarn docker:dev`   | Lance l'environnement de dev Docker                                  |
| `nexu-app update`   | Met à jour le projet avec le template Nexu                           |

## 📚 Documentation

### Produit & métier

| Document                                                    | Contenu                                                                                                                                     |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| [Vision produit](docs/product.md)                           | Positionnement, principes, décisions plateforme                                                                                             |
| [Acteurs & accès](docs/actors.md)                           | Acteurs/sous-acteurs, org IMF, permissions, menu dynamique                                                                                  |
| [Cycle de vie client](docs/client-lifecycle.md)             | Prospect → client : prospection, KYC, comité, suivi                                                                                         |
| [Parcours client complet](docs/client-journey.md)           | Inscription en ligne → KYC → crédit → remboursement, décisions intégrées                                                                    |
| [User stories client](docs/user-stories.md)                 | 45 stories Gherkin par étape du parcours (rôles, priorités)                                                                                 |
| [User stories back-office](docs/user-stories-backoffice.md) | 40 stories Gherkin : caissier, clôture de caisse, comptable, recouvrement, reporting                                                        |
| [User stories plateforme](docs/user-stories-platform.md)    | 27 stories Gherkin : onboarding opérateur, portail self-service, facturation, multi-tenant                                                  |
| [User stories v2](docs/user-stories-v2.md)                  | 24 stories Gherkin v2 : ratios BCEAO, e-signature, API publique, assurance partenaire                                                       |
| [Écrans des applications](docs/screens.md)                  | 79 écrans (back-office, espace client, mobile agent, desktop, console) rattachés aux stories                                                |
| [Maquettes des écrans clés](docs/wireframes.md)             | 11 wireframes : DG, KYC, caisse (clôture, opérations, desktop), contentieux, onboarding, mobile agent (tournées, hors-ligne), espace client |
| [Schéma de base de données](docs/database-schema.md)        | Modèle PostgreSQL : ~70 tables (tenancy, clients, contrats, caisse, comptabilité, recouvrement) reliées aux 112 stories                     |
| [Stratégie de tests](docs/test-strategy.md)                 | Niveaux, outillage, couverture cible, CI multi-niveaux (livrable SP0-T5)                                                                    |     | [Recette par profil](docs/test-profiles.md) | Guide de test manuel des 10 profils : identifiants, menus attendus, permissions accordées/refusées (403) |
| [Suivi des tests](docs/test-tracking.md)                    | Tracker d'exécution détaillé : 100+ cas numérotés (PREP/AUTH/PF/DG/RQ/CP/CA/CO/AG/RC/SUP/CL), statuts, registre d'anomalies, synthèse       |
| [Spike hors-ligne](docs/spike-offline.md)                   | Plan du prototype Flutter hors-ligne : critères, étapes, livrables (SP0-T8)                                                                 |
| [Fiche de décisions sprint 0](docs/sprint0-decisions.md)    | Points à signer PO : périmètre MVP, cibles DRP, pénalités SLA, choix techniques                                                             |
| [Socle DRP & monitoring](docs/drp-monitoring-foundation.md) | Livrables SP0-T6/T7 : scripts backup/restore, Prometheus/Grafana, alertes N1                                                                |
| [ADR (décisions techniques)](docs/adr/)                     | 6 ADR : ORM & migrations, protocole sync, multi-tenant RLS, numérotation reçus, comptabilité partie double, migration API NestJS            |
| [Plan migration API NestJS](docs/migration-nestjs.md)       | Migration Express → NestJS (strangler) : mapping modules, DTOs, étapes SP21–25, tests, risques                                              |
| [Produits microfinance](docs/products.md)                   | Crédit, groupes solidaires, épargne, tontines                                                                                               |
| [Trésorerie & caisses](docs/cash-management.md)             | Caisses, opérations, clôture de journée, rapprochement                                                                                      |
| [Comptabilité](docs/accounting.md)                          | SYSCOHADA, écritures auto, bilan, compte de résultat                                                                                        |
| [Recouvrement & provisions](docs/collections.md)            | Escalade, contentieux, provisions, PAR, radiation                                                                                           |
| [Reporting & BI](docs/reporting.md)                         | KPI, tableaux de bord par rôle, reporting réglementaire                                                                                     |
| [Espace client](docs/client-portal.md)                      | Self-service, souscription en ligne, demandes                                                                                               |
| [Notifications](docs/notifications.md)                      | SMS/email/push, relances, campagnes                                                                                                         |
| [Gestion documentaire](docs/document-management.md)         | Pièces KYC, contrats, archivage, validité                                                                                                   |
| [Micro-assurance & annexes](docs/ancillary-services.md)     | Assurance crédit/vie, transferts, paiement de factures                                                                                      |
| [Glossaire métier](docs/glossary.md)                        | Définitions, termes, modèle de données                                                                                                      |

### Plateforme & technique

| Document                                                      | Contenu                                                                                            |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| [Multi-tenant & onboarding](docs/multi-tenant.md)             | Onboarding opérateur, isolation, branding                                                          |
| [Sécurité & conformité](docs/security.md)                     | Accès, audit trail, RGPD, LCB-FT                                                                   |
| [Intégrations & API](docs/integrations.md)                    | Mobile money, banque, SMS, API, imports                                                            |
| [Cache hors-ligne & synchro](docs/offline-sync.md)            | Cache local SQLite, file de synchronisation, idempotence, conflits, Redis                          |
| [Mobile agent Flutter](docs/mobile-agent-flutter.md)          | Implémentation Flutter : repository hors-ligne, file d'attente, détection réseau, écran de synchro |
| [Desktop opérateur Flutter](docs/desktop-operator-flutter.md) | Implémentation Flutter desktop : caisse, clôture, rapports hors-ligne, mode dégradé papier         |
| [Sauvegarde & DRP](docs/backup-disaster-recovery.md)          | Sauvegardes PostgreSQL/Redis, PRA/PCA, RPO/RTO, tests de restauration                              |
| [Monitoring & SLA](docs/monitoring-sla.md)                    | Métriques, alerting, logs, disponibilité, niveaux de service                                       |
| [Backlog d'exécution](docs/backlog.md)                        | Backlog sprint par sprint : tâches concrètes reliées aux docs, dépendances, critères de fin        |
| [Architecture](docs/architecture.md)                          | Structure du monorepo, configs, règles                                                             |
| [Premiers pas](docs/getting-started.md)                       | Installation, création d'apps, dev                                                                 |
| [Scripts](docs/scripts.md)                                    | Tous les scripts du monorepo                                                                       |
| [CLI nexu-app](docs/cli.md)                                   | Outil de maintenance du projet                                                                     |
| [Déploiement](docs/deployment.md)                             | Vercel + Docker Compose                                                                            |
| [Contribuer](docs/contributing.md)                            | Branches, commits, guidelines                                                                      |

## 🗺️ Feuille de route

Le découpage détaillé (estimation des 112 stories, sprints, dépendances, risques) est dans
[**docs/planning.md**](docs/planning.md). Synthèse :

| Phase                              | Durée      | Contenu                                                                         |
| ---------------------------------- | ---------- | ------------------------------------------------------------------------------- |
| **0 — Fondations**                 | 4 sem.     | Socle monorepo, CI, auth + RBAC, multi-tenant, modèle de données, design system |
| **1 — MVP**                        | 14 sem.    | Clients/KYC, crédits, caisse, remboursements, dashboard — IMF pilote            |
| **2 — Back-office financier**      | 12 sem.    | Comptabilité, clôtures, provisions, recouvrement, reporting                     |
| **3 — Plateforme**                 | 10 sem.    | Onboarding opérateur, portail self-service, facturation, supervision            |
| **4 — Mobile/Desktop (parallèle)** | 12–16 sem. | Espace client, mobile agent (hors-ligne), desktop caisse                        |
| **v2**                             | continu    | Ratios réglementaires, e-signature avancée, API publique, assurance…            |

> Estimation : **≈ 440 jours-homme** pour la plateforme web/backend (112 stories,
> 79 écrans) + **≈ 80 j-h Flutter** en parallèle. Avec 5 développeurs : **MVP ≈ 4 mois**
> (sprints 1–9), **v1 complète ≈ 9 mois** (sprints 1–20, chemin critique web).
