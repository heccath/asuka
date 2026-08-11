# Produit & Vision métier

> **asuka** est une plateforme complète de gestion de microfinance, multi-opérateurs,
> multi-versions et entièrement configurable.
>
> Ce document est la **vision globale** du produit. Les modèles détaillés (acteurs,
> cycle de vie client, produits) sont décrits dans des documents dédiés — voir
> [Documents détaillés](#7-documents-détaillés).

## 1. Positionnement

**asuka** permet à des **opérateurs** (institutions de microfinance / IMF, ONG,
coopératives) de gérer l'intégralité de leur activité :

- recruter et qualifier leurs **prospects** en **clients** ;
- gérer leurs **produits de microfinance** : crédit individuel, crédit de groupe
  (groupes solidaires), crédit aux micro-entreprises, épargne, **tontines** ;
- contrôler les **accès** de leurs équipes (utilisateurs, groupes, permissions fines) ;
- **configurer** produits, règles, parcours, devises et langues par opérateur ;
- offrir des **versions dédiées** (web, desktop, mobile) adaptées à chaque acteur.

Le mot d'ordre : **une plateforme, plusieurs opérateurs, plusieurs versions**.

## 2. Principes clés

| Principe             | Description                                                                            |
| -------------------- | -------------------------------------------------------------------------------------- |
| **Multi-opérateurs** | Plusieurs IMF hébergées, données isolées par opérateur (tenant)                        |
| **Multi-versions**   | Versions par acteur (opérateur / agent / client) et par support (web, desktop, mobile) |
| **Multi-niveaux**    | Organisation interne de l'IMF : siège, agences, points de service                      |
| **Configurable**     | Produits, taux, règles, devises, langues, branding paramétrables par opérateur         |
| **Accès granulaire** | Permissions par action × module, attribuées aux utilisateurs et aux groupes            |
| **Traçabilité**      | Toute opération financière et toute décision est journalisée                           |

## 3. Panorama du domaine

```
                    ┌────────────────────────────────────────────┐
                    │              PLATEFORME asuka              │
                    │      (héberge plusieurs opérateurs/IMF)    │
                    └──────────────────┬─────────────────────────┘
                                       │
        ┌──────────────────────────────┼──────────────────────────────┐
        ▼                              ▼                              ▼
┌────────────────────────────┐  ┌────────────────────────────┐  ┌────────────────────────────┐
│  ACTEURS & ACCÈS           │  │  CYCLE DE VIE CLIENT       │  │  PRODUITS MICROFINANCE     │
│  docs/actors.md            │  │  docs/client-lifecycle.md  │  │  docs/products.md          │
│                            │  │                            │  │                            │
│ · Gouvernance              │  │ Prospect → Qualifié        │  │ · Crédit individuel        │
│ · Encadrement              │  │ → Client → Crédit          │  │ · Crédit de groupe         │
│ · Terrain                  │  │ → Suivi → Clôture          │  │ · Micro-entreprises        │
│ · Clients                  │  │ (KYC, comité, ...)         │  │ · Épargne                  │
│ · Utilisateurs             │  │                            │  │ · Tontines                 │
│ · Permissions              │  │                            │  │                            │
└────────────────────────────┘  └────────────────────────────┘  └────────────────────────────┘
```

Les trois piliers du produit sont traités en détail dans leurs documents respectifs.

## 4. Applications & parcours

| Application           | Cible              | Parcours principaux                                                                                                                        |
| --------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **Web (Next.js)**     | Opérateur + client | Back-office complet (prospects, clients, crédits, groupes, tontines, caisse, reporting). Espace client (suivi de ses contrats, échéances). |
| **Desktop (Flutter)** | Opérateur          | Gestion quotidienne : caisse, saisie rapide d'opérations, rapports hors-ligne.                                                             |
| **Mobile (Flutter)**  | Agent + client     | Agent : prospection, demandes, encaissements/décaissements. Client : suivi, échéances, paiements.                                          |

## 5. Exigences transverses

- **Sécurité & accès** : authentification, RBAC granulaire (voir [actors.md](actors.md)),
  secrets en variables d'environnement, audits réguliers (`yarn audit`) — voir
  aussi [security.md](security.md) ;
- **Traçabilité** : journalisation de toutes les opérations financières et décisions
  (qui, quoi, quand, pourquoi) ;
- **Isolation des données** : séparation stricte entre opérateurs (multi-tenant — voir
  [multi-tenant.md](multi-tenant.md)) et entre agences au sein d'un opérateur ;
- **Back-office financier** : trésorerie & caisses ([cash-management.md](cash-management.md)),
  comptabilité en partie double ([accounting.md](accounting.md)), recouvrement &
  provisions ([collections.md](collections.md)) ;
- **Fiabilité** : transactions garanties, sauvegardes PostgreSQL, health checks ;
- **Reporting** : tableaux de bord, exports, indicateurs (portefeuille à risque,
  encours, performance des agents) — voir [reporting.md](reporting.md) ;
- **Mobilité** : mode **hors-ligne** sur mobile/desktop avec **synchronisation
  différée** (agents terrain) ;
- **Paiements** : intégration **mobile money et banque** (configurable par opérateur) ;
- **Configurabilité** : tout ce qui est métier (produits, règles, libellés) est paramétrable.

## 6. Applications & acteurs — résumé

| Acteur (niveau) | Exemples de sous-acteurs                                                     | Application principale       |
| --------------- | ---------------------------------------------------------------------------- | ---------------------------- |
| Plateforme      | Super admin plateforme                                                       | Web (back-office)            |
| Gouvernance IMF | Conseil d'administration, Directeur général, Risques & conformité            | Web (back-office)            |
| Encadrement IMF | Chef d'agence, Responsable de crédit, Comptable, Trésorier, Comité de crédit | Web + Desktop                |
| Terrain         | Chargé de crédit, Agent de terrain, Agent de recouvrement, Caissier          | Web + Mobile + Desktop       |
| Clients         | Prospect, Client individuel, Membre de groupe, Participant tontine           | Mobile + Web (espace client) |

> Le modèle complet (définitions, rattachements, permissions) est dans
> [docs/actors.md](actors.md).

## 7. Documents détaillés

### Domaine métier

| Document                                               | Contenu                                                                                                                                     |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| [Acteurs & accès](actors.md)                           | Acteurs, sous-acteurs, organisation de l'IMF (siège/agences), utilisateurs, groupes, permissions (actions × modules), menu dynamique        |
| [Cycle de vie client](client-lifecycle.md)             | Parcours prospect → client : prospection, demande, KYC, évaluation, comité de crédit, octroi, suivi, clôture                                |
| [Parcours client complet](client-journey.md)           | Voyage de bout en bout (inscription en ligne → KYC → crédit → remboursement) intégrant toutes les décisions actées                          |
| [User stories client](user-stories.md)                 | 45 stories Gherkin découpant le parcours par épic (rôles, priorités, décisions actées)                                                      |
| [User stories back-office](user-stories-backoffice.md) | 40 stories Gherkin back-office : caissier, clôture de caisse, comptable, recouvrement, reporting                                            |
| [User stories plateforme](user-stories-platform.md)    | 27 stories Gherkin plateforme : onboarding opérateur, portail self-service, facturation, multi-tenant                                       |
| [User stories v2](user-stories-v2.md)                  | 24 stories Gherkin v2 : ratios BCEAO, e-signature, API publique, assurance partenaire (incréments post-v1)                                  |
| [Écrans des applications](screens.md)                  | 79 écrans (back-office, espace client, mobile agent, desktop, console plateforme) rattachés aux stories                                     |
| [Maquettes des écrans clés](wireframes.md)             | 11 wireframes : DG, KYC, caisse (clôture, opérations, desktop), contentieux, onboarding, mobile agent (tournées, hors-ligne), espace client |
| [Planification & estimation](planning.md)              | Estimation des 112 stories (≈ 440 j-h v1), découpage en sprints, MVP, phases, risques                                                       |
| [Schéma de base de données](database-schema.md)        | Modèle PostgreSQL : ~70 tables (tenancy, clients, contrats, caisse, comptabilité, recouvrement) reliées aux 112 stories                     |
| [Produits microfinance](products.md)                   | Crédit individuel, crédit de groupe (solidaires), crédit micro-entreprises, épargne, tontines — paramètres et règles                        |
| [Trésorerie & caisses](cash-management.md)             | Hiérarchie des caisses, opérations, clôture de journée, rapprochement bancaire                                                              |
| [Comptabilité](accounting.md)                          | Plan comptable (SYSCOHADA), écritures automatiques, états financiers                                                                        |
| [Recouvrement & provisions](collections.md)            | Escalade des impayés, contentieux, provisions, PAR, radiation                                                                               |
| [Reporting & BI](reporting.md)                         | Tableaux de bord par rôle, KPI, reporting réglementaire, BI                                                                                 |
| [Espace client](client-portal.md)                      | Self-service, consultation, demandes, souscription en ligne                                                                                 |
| [Notifications](notifications.md)                      | Moteur multi-canaux (SMS/email/push), relances, campagnes                                                                                   |
| [Gestion documentaire](document-management.md)         | Pièces KYC, contrats, e-signature, archivage et validité                                                                                    |
| [Micro-assurance & annexes](ancillary-services.md)     | Assurance crédit/vie, transferts d'argent, paiement de factures                                                                             |
| [Glossaire métier](glossary.md)                        | Définitions communes, modèle de données des entités principales                                                                             |

### Plateforme & technique

| Document                                                 | Contenu                                                                                            |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| [Multi-tenant & onboarding](multi-tenant.md)             | Onboarding des opérateurs, isolation, branding, versions par opérateur                             |
| [Sécurité & conformité](security.md)                     | Accès, audit trail, RGPD, LCB-FT                                                                   |
| [Intégrations & API](integrations.md)                    | Mobile money, banque, SMS, API publiques, imports/exports                                          |
| [Cache hors-ligne & synchro](offline-sync.md)            | Cache local SQLite (mobile agent, desktop), file de synchronisation, idempotence, conflits, Redis  |
| [Mobile agent Flutter](mobile-agent-flutter.md)          | Implémentation Flutter : repository hors-ligne, file d'attente, détection réseau, écran de synchro |
| [Desktop opérateur Flutter](desktop-operator-flutter.md) | Implémentation Flutter desktop : caisse, clôture, rapports hors-ligne, mode dégradé papier         |
| [Sauvegarde & DRP](backup-disaster-recovery.md)          | Sauvegardes PostgreSQL/Redis, PRA/PCA, RPO/RTO, tests de restauration                              |
| [Monitoring & SLA](monitoring-sla.md)                    | Métriques, alerting, logs, disponibilité, niveaux de service                                       |
| [Backlog d'exécution](backlog.md)                        | Backlog sprint par sprint : tâches concrètes reliées aux docs, dépendances, critères de fin        |
| [Architecture](architecture.md)                          | Structure du monorepo, configs, contraintes techniques                                             |
| [Premiers pas](getting-started.md)                       | Installation, création d'apps, développement                                                       |
| [Scripts](scripts.md)                                    | Tous les scripts du monorepo                                                                       |
| [CLI nexu-app](cli.md)                                   | Outil de maintenance du projet                                                                     |
| [Déploiement](deployment.md)                             | Vercel + Docker Compose                                                                            |
| [Contribuer](contributing.md)                            | Branches, commits, guidelines                                                                      |

## 8. Décisions plateforme (actées)

| #   | Décision                          | Détail                                                                                                                                    |
| --- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Multi-devises + multi-langues** | Configurables par opérateur dès le lancement (devises : FCFA, NGN, USD… ; langues : FR, EN…)                                              |
| 2   | **Hors-ligne essentiel**          | Mode hors-ligne sur mobile/desktop avec synchronisation différée pour les agents terrain                                                  |
| 3   | **Mobile money + banque**         | Intégration de paiement électronique dès la v1 (MTN MoMo, Orange Money, Wave… + virements bancaires), configurable par opérateur          |
| 4   | **Reporting avancé (BI)**         | Requêtes ad hoc, tableaux croisés, exports, KPI opérationnels et financiers (PAR, provisions, recouvrement) — ratios réglementaires en v2 |
| 5   | **Échelle : quelques opérateurs** | 2 à 10 IMF au lancement, des milliers de clients — architecture multi-tenant dimensionnée en conséquence                                  |

Toutes les questions des documents détaillés ont également été tranchées
(voir les sections « Décisions actées » de chaque document).
