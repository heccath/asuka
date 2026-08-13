# Planification & estimation

## 1. Objectif

Ce document **estime la charge** des 112 user stories ([client](user-stories.md),
[back-office](user-stories-backoffice.md), [plateforme](user-stories-platform.md)) et des
79 écrans ([screens.md](screens.md)), puis propose un **découpage en sprints** :
fondations → MVP → incréments v1 → v2.

> ⚠️ Les chiffres sont des **ordres de grandeur** pour cadrer le projet et l'équipe. Ils
> seront affinés en _sprint planning_ (estimation collective, poker planning) une fois
> l'équipe constituée.

## 2. Méthodologie

### 2.1 Barème d'estimation

| Taille | Story Points (Fibonacci) | Jours-homme (dev pur) | Exemples                                                        |
| ------ | ------------------------ | --------------------- | --------------------------------------------------------------- |
| **S**  | 2                        | 1–2                   | CRUD simple, écran de consultation                              |
| **M**  | 3                        | 2–3                   | Écran avec règles métier (validation, calcul)                   |
| **L**  | 5                        | 4–5                   | Workflow multi-étapes, intégration, calculs financiers          |
| **XL** | 8                        | 7–10                  | Moteur de règles, synchronisation hors-ligne, calculs complexes |

**Règles** :

- valeurs en **jours-homme développement** (hors QA, intégration et aléas) ;
- une **marge globale de +35 %** est appliquée en fin de calcul (QA, recette, intégration,
  corrections, aléas) ;
- l'estimation par écran est **couverte par les épics** : un écran est livré avec les
  stories de son domaine (pas de double comptage).

### 2.2 Équipe de référence (hypothèse)

| Rôle                                                       | Effectif | Charge                        |
| ---------------------------------------------------------- | -------- | ----------------------------- |
| Développeur full-stack web (Next.js/TypeScript)            | 2        | 100 %                         |
| Développeur backend / API (Node, PostgreSQL, intégrations) | 1        | 100 %                         |
| Développeur Flutter (mobile client, mobile agent, desktop) | 2        | 100 %                         |
| QA / testeur                                               | 1        | 20–50 %                       |
| **Product Owner (toi)**                                    | 1        | Direction produit, arbitrages |
| Consultant métier microfinance (validation règles)         | 1        | partiel, ponctuel             |

Vélocité de référence : **25–30 points par sprint de 2 semaines** pour 5 développeurs.

---

## 3. Estimation par épic

### 3.1 Parcours client — US-C (45 stories, ~128 j-h)

| Épic                       | Stories      | Points  | Jours-homme |
| -------------------------- | ------------ | ------- | ----------- |
| Inscription en ligne       | US-C-01 → 04 | 10      | 9           |
| Validation KYC             | US-C-05 → 07 | 8       | 7           |
| Activation du compte       | US-C-08 → 11 | 10      | 8           |
| Demande de crédit en ligne | US-C-12 → 17 | 20      | 16          |
| Évaluation                 | US-C-18 → 19 | 10      | 9           |
| Comité & décision          | US-C-20 → 22 | 8       | 7           |
| Signature & octroi         | US-C-23 → 25 | 9       | 8           |
| Décaissement               | US-C-26 → 28 | 16      | 14          |
| Remboursements             | US-C-29 → 36 | 28      | 23          |
| Difficultés (impayés)      | US-C-37 → 42 | 24      | 20          |
| Clôture & historique       | US-C-43 → 45 | 8       | 7           |
| **Total**                  | **45**       | **151** | **128**     |

### 3.2 Back-office — US-O (40 stories, ~121 j-h)

| Épic                            | Stories      | Points  | Jours-homme |
| ------------------------------- | ------------ | ------- | ----------- |
| Caissier & opérations de caisse | US-O-01 → 07 | 25      | 21          |
| Clôture de caisse               | US-O-08 → 13 | 22      | 19          |
| Comptable                       | US-O-14 → 23 | 38      | 31          |
| Recouvrement                    | US-O-24 → 32 | 33      | 27          |
| Reporting & tableaux de bord    | US-O-33 → 40 | 28      | 23          |
| **Total**                       | **40**       | **146** | **121**     |

### 3.3 Plateforme — US-P (27 stories, ~74 j-h)

| Épic                     | Stories      | Points | Jours-homme |
| ------------------------ | ------------ | ------ | ----------- |
| Onboarding opérateur     | US-P-01 → 11 | 37     | 30          |
| Portail self-service     | US-P-12 → 18 | 20     | 16          |
| Facturation              | US-P-19 → 22 | 12     | 10          |
| Multi-tenant & isolation | US-P-23 → 27 | 22     | 18          |
| **Total**                | **27**       | **91** | **74**      |

### 3.4 Synthèse

| Lot                                            | Stories | Points  | Jours-homme (brut) |
| ---------------------------------------------- | ------- | ------- | ------------------ |
| Parcours client (US-C)                         | 45      | 151     | 128                |
| Back-office (US-O)                             | 40      | 146     | 121                |
| Plateforme (US-P)                              | 27      | 91      | 74                 |
| **Total**                                      | **112** | **388** | **323**            |
| + Marge 35 % (QA, intégration, recette, aléas) |         |         | **≈ 436**          |

> **Note** : les **436 j-h** couvrent la plateforme web/backend (les 112 stories comptées
> une fois). La **réimplémentation Flutter** (mobile client, mobile agent, desktop) ajoute
> **≈ 80 j-h** en parallèle (Phase 4) — effort total v1 ≈ **520 j-h**, calendrier piloté par
> le chemin critique web.

> **Estimation réaliste ≈ 440 jours-homme** pour la **plateforme web/backend** (hors
> réimplémentation Flutter). Avec une équipe de 5 développeurs et les phases
> **séquentielles** du chemin critique web : **v1 complète ≈ 9 mois calendaires**
> (≈ 40 semaines, sprints 1–20) ; **MVP (fondations + cœur opérationnel) ≈ 4 mois**
> (sprints 1–9). La **réimplémentation Flutter** (mobile/desktop, ~100 pts ≈ 80 j-h)
> s'ajoute **en parallèle** (2 développeurs) sans allonger le chemin critique.

---

## 4. Découpage en sprints

Sprints de **2 semaines**. La **Phase 4 (Flutter)** tourne **en parallèle** des phases 2–3
avec les 2 développeurs mobile/desktop.

> **Note de réconciliation** : la somme des points des phases web (≈ 40 + 160 + 110 + 90
> = **400 pts**) est légèrement supérieure aux **388 pts** du backlog — écart ~12 pts
> dû à la double appartenance de quelques stories socle (US-P-12, 23, 24 portées en
> Phase 0 puis ré-estimées en Phase 3, et une partie du travail transverse du sprint 9).
> Les phases restent des **ordres de grandeur** ; la marge 35 % se calcule sur les
> **323 j-h bruts**, pas sur les points.

### 4.1 Phase 0 — Fondations (Sprints 1–2 · 4 semaines · ~40 pts)

| Objectif                  | Contenu                                                                                               | Livrables                                                  |
| ------------------------- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Socle technique et métier | Monorepo Turborepo + Yarn 4, packages partagés, CI (lint, typecheck, test, build), déploiement Vercel | Architecture en place ([architecture.md](architecture.md)) |
| Authentification & RBAC   | Auth (sessions, OTP), utilisateurs, groupes, permissions, **menu dynamique**                          | US-P-12 (socle), [actors.md](actors.md)                    |
| Multi-tenant de base      | Identification du tenant à chaque requête, isolation stricte, scopage                                 | US-P-23, US-P-24                                           |
| Modèle de données         | Schéma PostgreSQL (clients, contrats, caisse, comptabilité), migrations                               | Glossaire + [architecture.md](architecture.md) §10         |
| Design system web         | Composants UI (tables, formulaires, KPI cards, notifications), tokens                                 | [wireframes.md](wireframes.md) §13                         |

### 4.2 Phase 1 — MVP opérationnel (Sprints 3–9 · 14 semaines · ~160 pts)

| Sprints | Objectif                              | Contenu                                                                                                                                                    | Stories                                                | Écrans                                      |
| ------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------- |
| 3–4     | Clients & KYC                         | Inscription en ligne, pièces + OCR, validation KYC, gel des avoirs, espace client (connexion, profil)                                                      | US-C-01 → 11                                           | SC-BO-05 → 08, SC-CL-01, 02, 11             |
| 5–6     | Crédits, décaissement & caisse        | Demande en ligne (simulation, consentement), évaluation, comité, octroi, **décaissement** (guichet + mobile money, prime assurance) ; opérations de caisse | US-C-12 → 28, US-O-01 → 07                             | SC-BO-09 → 18                               |
| 7–8     | Remboursements & recouvrement de base | Paiements en ligne (mobile money), encaissements guichet, clôture de caisse, **escalade des impayés + relances** (base), dashboard DG                      | US-C-29 → 36, US-O-08 → 13, US-O-24 → 25, US-O-33 → 36 | SC-CL-03 → 10, SC-BO-21, 22, 03, 04, 32, 33 |
| 9       | Recette pilote                        | Hardening, corrections, **recette avec 1ᵉʳ opérateur pilote**, déploiement                                                                                 | transverses                                            | —                                           |

**MVP = ~35 écrans** (socle + inscription/KYC + crédit + caisse + remboursements + dashboard

- espace client de base). Objectif : **une IMF pilote opérationnelle sur son cœur de métier**
  (crédit individuel, épargne, caisse, remboursements).

### 4.3 Phase 2 — Back-office financier & fin de cycle (Sprints 10–15 · 12 semaines · ~110 pts)

| Sprints | Objectif                          | Contenu                                                                                                                                                                                                                          | Stories                                  | Écrans                               |
| ------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------ |
| 10–11   | Comptabilité socle                | Journal, contre-passation, saisie manuelle, balance, rapprochement bancaire, états financiers + FEC                                                                                                                              | US-O-14 → 18, US-O-21                    | SC-BO-24 → 27, 29                    |
| 12–13   | Clôtures & provisions             | Clôture mensuelle (souple), clôture annuelle, immobilisations, provisions (1 % sain + catégories)                                                                                                                                | US-O-19, 20, 22, 23                      | SC-BO-28, 30, 31                     |
| 14–15   | Recouvrement, clôture & reporting | Contentieux, rééchelonnement, garanties, radiation ; **impayés côté client** (escalade, demande de rééchelonnement) et **clôture** (contrat, relation) ; alertes, consolidé siège, réglementaire LCB-FT, rapports programmés, BI | US-C-37 → 45, US-O-26 → 32, US-O-37 → 40 | SC-BO-32 → 38, 40 → 44, SC-CL-09, 10 |

### 4.4 Phase 3 — Plateforme & multi-tenant (Sprints 16–20 · 10 semaines · ~90 pts)

| Sprints | Objectif                | Contenu                                                                                                                                         | Stories          | Écrans                  |
| ------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ----------------------- |
| 16–17   | Onboarding opérateur    | Création de tenant, wizard 10 étapes, import de migration, mise en production                                                                   | US-P-01 → 11     | SC-PF-01 → 05           |
| 18–19   | Portail & facturation   | Portail self-service (utilisateurs, branding, paramètres, produits, intégrations, feature flags), facturation (facture, consommation, paiement) | US-P-12 → 22     | SC-BO-45 → 49, SC-PF-07 |
| 20      | Supervision & hardening | Console (supervision, support tracé), isolation complète, recette multi-opérateurs                                                              | US-P-25, US-P-26 | SC-PF-06, 08            |

> **✅ SP20-T2 livré — recette multi-opérateurs** : `apps/api/src/scripts/recette-multi-operateurs.ts`
> (`yarn recette:multi` depuis apps/api). Simule un **2ᵉ opérateur complet**
> (createTenant → wizard 10/10 → activation), injecte de l'activité (caisse
> ouverte, transactions, SMS livrés sur le mois courant) puis **facture les deux
> opérateurs** (RECIT2 avec consommation, DEMO en abonnement seul) et règle la
> facture (partiel → solde → payee). Rejouable : purge + recréation à chaque
> run ; option `--cleanup` pour supprimer le tenant en fin de run.

### 4.5 Phase 4 — Mobile & desktop Flutter (parallèle, 12–16 semaines · ~100 pts)

Démarrée dès la Phase 2 (les 2 développeurs Flutter ne bloquent pas le web) :

| Flux              | Contenu                                                                                  | Stories                           | Écrans        |
| ----------------- | ---------------------------------------------------------------------------------------- | --------------------------------- | ------------- |
| Mobile client     | Espace client complet (consultation, paiements, demandes, hors-ligne consultation)       | US-C-10, 30, 33 → 36              | SC-CL-03 → 11 |
| Mobile agent      | Tournées, prospects, **encaissements hors-ligne**, recouvrement terrain, synchronisation | US-C-01, 02, 30, 37 ; US-O-02, 25 | SC-MO-01 → 07 |
| Desktop opérateur | Caisse, clôture de journée, rapports hors-ligne                                          | US-O-02, 03, 07 → 11, 32 → 34     | SC-DK-01 → 04 |

> La réimplémentation Flutter **réutilise les mêmes stories** (capacité estimée une fois
> dans les 388 pts) mais représente un **effort additionnel** de ~100 pts (~80 j-h) sur la
> base de code Flutter, mené **en parallèle** du web par les 2 développeurs mobile/desktop.
> Le **hors-ligne** (synchronisation, files d'attente, gestion de conflits) est la
> complexité majeure du mobile : à prototyper tôt avec l'équipe Flutter.

### 4.6 Phase 6 — v2 (incréments post-v1)

> ℹ️ La **Phase 5** du backlog ([backlog.md](backlog.md) §8) est la migration de
> l'API Express → NestJS ([ADR-006](adr/ADR-006.md)) — indépendante de la v2.

| Priorité | Contenu                                                                                                                    | Stories / docs                                                                                                                                                 |
| -------- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Haute    | Ratios prudentiels (BCEAO), notifications vocales, bascule vers base dédiée, API publique documentée + portail développeur | [reporting.md](reporting.md) §9.2, [notifications.md](notifications.md) §7.4, [multi-tenant.md](multi-tenant.md) §7.1, [integrations.md](integrations.md) §8.3 |
| Moyenne  | E-signature avancée (certificats), performance sociale poussée, OCR avancé, transferts externes, paiement de factures      | [security.md](security.md) §8.2, [ancillary-services.md](ancillary-services.md)                                                                                |
| Basse    | API assureur (échanges automatisés), plugins par opérateur, tontines avancées                                              | [ancillary-services.md](ancillary-services.md) §6.1, [multi-tenant.md](multi-tenant.md) §7.4                                                                   |

> 📋 Les **épics et stories v2** (ratios BCEAO, e-signature, API publique, assurance)
> sont rédigés dans [user-stories-v2.md](user-stories-v2.md) — 24 stories Gherkin,
> préfixe `US-V2-*`. Elles ne sont **pas comptées** dans les 112 stories v1.

---

## 5. Ordre & dépendances

```
Phase 0 (socle, RBAC, multi-tenant, données)
   │
   ▼
Phase 1 MVP (clients → crédits → caisse → remboursements → pilote)
   │                    └──────────► Phase 4 Flutter (parallèle, dès Phase 2)
   ▼
Phase 2 (comptabilité, recouvrement, reporting) ────────────┘
   │
   ▼
Phase 3 (onboarding, portail, facturation, supervision)
   │
   ▼
Phase 5 (migration API Express → NestJS)
   │
   ▼
Phase 6 v2 (incréments)
```

- **Le socle (Phase 0) est bloquant** pour tout le reste (auth, RBAC, multi-tenant) ;
- **La comptabilité (Phase 2) dépend des opérations** (Phase 1) : les écritures naissent
  des opérations de caisse et de crédit ;
- **Le mobile agent (hors-ligne) peut être développé en parallèle** du web, mais sa
  **recette terrain** suppose la Phase 1 en place ;
- **L'onboarding opérateur (Phase 3)** peut être simplifié au départ (tenant créé
  manuellement) pour ne pas bloquer le MVP.

## 6. Des écrans aux sprints

| Phase           | Écrans livrés (approx.) | Exemples                                         |
| --------------- | ----------------------- | ------------------------------------------------ |
| 0               | 6                       | SC-PF-01, SC-BO-01/02, design system             |
| 1 (MVP)         | ~35                     | SC-BO-03 → 22, SC-CL-01 → 11 (base), SC-MO-01/02 |
| 2               | ~25                     | SC-BO-24 → 31, SC-BO-32 → 44                     |
| 3               | ~13                     | SC-PF-01 → 08, SC-BO-45 → 49                     |
| 4 (Flutter)     | ~15                     | SC-CL-03 → 11, SC-MO-03 → 07, SC-DK-01 → 04      |
| **v1 complète** | **79**                  | [screens.md](screens.md)                         |

> Les écrans web sont livrés avec leurs stories ; les écrans Flutter se développent en
> parallèle dans la Phase 4.

## 7. Risques & hypothèses

| Risque                                                               | Impact | Mitigation                                                                                                                                  |
| -------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **Intégrations tiers** (mobile money, banque, SMS, assureur)         | Élevé  | Sandbox + contrats partenaires validés avant les sprints concernés ; couche d'abstraction intégrations ([integrations.md](integrations.md)) |
| **Calculs financiers** (intérêts, provisions, clôtures, multidevise) | Élevé  | Tests unitaires dédiés, jeux de données de référence, validation par consultant métier                                                      |
| **Hors-ligne mobile** (synchronisation, conflits)                    | Élevé  | Prototype technique tôt ; idempotence des paiements ; scénarios de conflit testés                                                           |
| **Référentiel comptable** (SYSCOHADA)                                | Moyen  | Plan SYSCOHADA pré-chargé validé par un comptable avant la Phase 2                                                                          |
| **Réglementaire** (LCB-FT, gel des avoirs, ratios)                   | Moyen  | Revue par un expert conformité ; listes de gel automatisées ([security.md](security.md) §8.4)                                               |
| **Estimation** (ordres de grandeur)                                  | Moyen  | Poker planning en sprint 0 ; rétrospectives ; marge 35 % intégrée                                                                           |
| **Recette terrain**                                                  | Moyen  | 1 IMF pilote en Phase 1, généralisation après retour                                                                                        |
| **Équipe** (recrutement Flutter/backend)                             | Moyen  | Démarrage web (Phase 0–1) compatible avec 3 personnes si besoin                                                                             |

## 8. Synthèse de planification

| Jalons          | Échéance indicative (équipe 5)                         | Contenu                                                                                             |
| --------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| **Sprint 0**    | Semaine 1                                              | Cadrage, backlog, estimation, architecture de référence                                             |
| **MVP prêt**    | ≈ 4 mois (sprints 1–9)                                 | IMF pilote : clients, crédit, décaissement, caisse, remboursements, recouvrement de base, dashboard |
| **v1 complète** | ≈ 9 mois (sprints 1–20 ; Phase 4 Flutter en parallèle) | Back-office financier, fin de cycle, plateforme multi-opérateurs, mobile/desktop                    |
| **v2**          | continu                                                | Incréments (ratios, e-signature, API publique, assurance…)                                          |

> 💡 **Prochaines actions** : valider les hypothèses d'équipe et de périmètre MVP, lancer
> le **sprint 0** (backlog priorisé, estimations collectives, architecture de référence),
> et commencer la **Phase 0** (socle technique) en parallèle de la constitution de l'équipe.
>
> 📋 Le détail **sprint par sprint** (tâches concrètes, références aux docs,
> dépendances, critères de fin) est dans le [Backlog d'exécution](backlog.md).
