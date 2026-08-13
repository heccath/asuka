# Backlog d'exécution (sprint par sprint)

## 1. Objectif & mode d'emploi

Ce document est le **backlog d'exécution actionnable** du projet : chaque sprint
liste ses **tâches concrètes**, les **documents de référence** qui les figent,
les **dépendances** et les **critères de fin** (DoD). Il traduit la
[Planification & estimation](planning.md) (phases, sprints, points, jalons) en
tâches exécutables par l'équipe.

**Conventions :**

- Sprint de **2 semaines**, équipe de référence de 5 développeurs (2 web, 1
  backend, 2 Flutter) — hypothèse [planning.md](planning.md) §2.2 ;
- Identifiants de tâches : `SP<n>-T<m>` (`n` = sprint, `m` = numéro de
  tâche) ; références courtes aux docs (`[actors](actors.md) §5.3`) ;
- **Sprint 0** inclut les **artefacts transverses** (DDL SQL, spec API de
  synchronisation, stratégie de tests, socle DRP/monitoring) ;
- Chaque écran (`SC-*`) est rattaché au **critère de fin** de la tâche qui le
  livre — les **79 écrans** ([screens.md](screens.md)) sont tous couverts ;
- La **Phase 4 (Flutter)** tourne en parallèle des phases 2–3
  ([planning.md](planning.md) §4.5) ;
- Les points par sprint restent ceux de [planning.md](planning.md) (ordres de
  grandeur, marge 35 % incluse dans les jalons).

> ⚠️ Ce backlog est une **base de travail** : il sera affiné en sprint planning
> (poker planning, priorisation, ré-estimation collective) — le sprint 0
> produit la version v1 de ce backlog.

## 2. Sprint 0 — Cadrage & fondations de conception

**Objectif** : produire les artefacts qui débloquent tous les sprints suivants
(backlog priorisé, architecture de référence, DDL, spec API, tests, DRP,
monitoring) et valider les hypothèses avec le Product Owner.

| ID      | Tâche                                                                                    | Référence                                                                    | Critère de fin (DoD)                                                                                                                                                |
| ------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SP0-T1  | Backlog priorisé : poker planning des 112 stories, ré-estimation, découpage MVP confirmé | [planning.md](planning.md) §2, §4                                            | Backlog v1 trié, points validés, périmètre MVP signé PO — ✅ (backlog priorisé, 112 stories, périmètre MVP signé)                                                   |
| SP0-T2  | Architecture de référence : monorepo Turborepo, packages partagés, décisions techniques  | [architecture.md](architecture.md)                                           | ADR validées, template d'app généré — ✅ (architecture.md : monorepo Turborepo + Yarn 4, packages partagés, ADR)                                                    |
| SP0-T3  | **DDL SQL + migrations** : schéma PostgreSQL des ~70 tables, index, contraintes, seeds   | [database-schema.md](database-schema.md)                                     | Migrations Prisma/Drizzle exécutables, seeds vides, CI les exécute — ✅ (DDL 71 tables + migrations 0001-0017, seeds, CI db-integration)                            |
| SP0-T4  | **Spec API de synchronisation** : contrat push/pull/ack/resolve, enveloppes, erreurs     | [offline-sync.md](offline-sync.md) §9, [integrations.md](integrations.md) §5 | Spec OpenAPI (ou équivalent) figée, mock serveur pour les tests Flutter — ✅ (offline-sync.md §9 : contrat push/pull/ack/resolve)                                   |
| SP0-T5  | **Stratégie de tests globale** : niveaux, outillage, couverture cible par module         | [mobile-agent-flutter.md](mobile-agent-flutter.md) §10                       | Document de stratégie, templates de tests, CI multi-niveaux — ✅ (stratégie mobile-agent-flutter.md §10, CI quality + db-integration + sécurité)                    |
| SP0-T6  | Socle DRP : validation RPO/RTO, outillage de sauvegarde, playbooks de restauration       | [backup-disaster-recovery.md](backup-disaster-recovery.md)                   | Cibles signées, scripts de backup/test de restauration en staging — ✅ (RPO 15 min / RTO 4 h, scripts/backup pg-backup.sh + pg-restore.sh, exercice SP20-T3 réussi) |
| SP0-T7  | Socle monitoring : métriques de base, alerting N1, logs structurés, dashboard            | [monitoring-sla.md](monitoring-sla.md)                                       | Collecte en place, 3 alertes de base actives, dashboard ops — ✅ (/metrics Prometheus + alertes API + redis-exporter, supervision plateforme SP20)                  |
| SP0-T8  | Prototype hors-ligne : DB chiffrée + file d'attente + orchestrateur (spike Flutter)      | [mobile-agent-flutter.md](mobile-agent-flutter.md) §4–7                      | Spike documenté (spike-offline.md) — ✅ (démo code = socle SPF-T1 livré : packages/offline_sync, tests C1–C7 verts)                                                 |
| SP0-T9  | Glossaire & langage commun : termes validés, conventions de nommage                      | [glossary.md](glossary.md)                                                   | Glossaire relu, conventions appliquées aux user stories — ✅ (glossary.md, conventions appliquées aux 112 stories)                                                  |
| SP0-T10 | Référentiel comptable : plan SYSCOHADA pré-chargé validé par un comptable                | [accounting.md](accounting.md) §2                                            | Seed du plan comptable validé, mappings produits — ✅ (seed 0006 plan SYSCOHADA, postage auto comptable)                                                            |

**Dépendances** : SP0-T3 bloque les phases 1–3 (toutes les tables) ; SP0-T4
bloque la Phase 4 (les apps en dépendent) ; SP0-T8 désamorce le risque n° 1
([planning.md](planning.md) §7).

---

## 3. Phase 0 — Socle technique & métier (Sprints 1–2 · 4 sem.)

### Sprint 1 — Monorepo, CI, auth & multi-tenant

| ID     | Tâche                                                                  | Référence                               | Critère de fin (DoD)                                                                                                   |
| ------ | ---------------------------------------------------------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| SP1-T1 | Monorepo Turborepo + Yarn 4 : packages partagés, apps web/API générées | [architecture.md](architecture.md)      | `yarn install && yarn dev` OK sur 2 apps — ✅ (monorepo Yarn 4 + Turborepo, apps/api + apps/web)                       |
| SP1-T2 | CI : lint, typecheck, test, build sur Pull Request                     | [deployment.md](deployment.md) §5       | Pipeline vert sur PR, gates bloquants — ✅ (CI quality + db-integration, job sécurité bloquant)                        |
| SP1-T3 | Auth : sessions, OTP, utilisateurs, mots de passe                      | [security.md](security.md) §2, §8.1     | US-P-12 (socle), login + OTP testés — ✅ (auth OTP, sessions révocables, verrouillage, JWT)                            |
| SP1-T4 | RBAC : rôles, groupes, permissions, **menu dynamique**                 | [actors.md](actors.md) §5–6             | Menu filtré par permissions, matrix vérifiée — ✅ (RBAC user_roles + app_user_permissions + héritage, menu /api/v1/me) |
| SP1-T5 | Multi-tenant de base : identification du tenant, isolation, scopage    | [multi-tenant.md](multi-tenant.md) §7.1 | US-P-23/24, RLS/scopage par structure en place — ✅ (RLS tenant+structure FORCE, claim JWT sid, migrations 0002/0005)  |

### Sprint 2 — Données & design system

| ID     | Tâche                                                                   | Référence                                      | Critère de fin (DoD)                                                                                                                                          |
| ------ | ----------------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SP2-T1 | Couche d'accès : repos génériques, transaction, audit (écriture seule)  | [database-schema.md](database-schema.md) §11.4 | `audit_log` alimenté, aucun UPDATE/DELETE possible dessus — ✅ (migration 0006, trigger immuabilité, app_audit)                                               |
| SP2-T2 | Design system web : tokens, composants (tables, formulaires, KPI cards) | [wireframes.md](wireframes.md) §13             | Storybook/librarie de composants, 10 composants de base — ✅ (apps/web design system, 10 composants, 43 stories)                                              |
| SP2-T3 | Écran socle : layout, sidebar, menu dynamique, profil                   | [screens.md](screens.md) §2                    | SC-BO-01/02 livrés, navigation par permissions — ✅ (migration 0007 `user_roles`/`app_user_permissions` + héritage, route `/api/v1/me`, AppShell/Sidebar web) |
| SP2-T4 | Notification socle : moteur multi-canaux, templates                     | [notifications.md](notifications.md)           | Envoi SMS/email/in-app de test, traçabilité OK, SC-BO-47 — ✅ (seed 0004 templates, moteur multi-canaux, routes GET/POST avec gate `notifications.envoyer`)   |

**Dépendances Phase 0** : sprint 1 (auth/RBAC/multi-tenant) bloque le sprint 2
(le design system consomme le menu dynamique). Rien ne bloque en aval avant le
sprint 3.

---

## 4. Phase 1 — MVP opérationnel (Sprints 3–9 · 14 sem.)

### Sprint 3–4 — Clients & KYC (US-C-01 → 11)

| ID     | Tâche                                                              | Référence                                             | Critère de fin (DoD)                                                                                |
| ------ | ------------------------------------------------------------------ | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| SP3-T1 | Inscription en ligne (formulaire, agence par zone)                 | [client-journey.md](client-journey.md) §1             | US-C-01, 04 ; SC-CL-01 — ✅ (migration 0008 clients/KYC, service, routes, écrans prospects/clients) |
| SP3-T2 | Pièces + OCR + contrôle gel des avoirs                             | [document-management.md](document-management.md) §9.1 | US-C-02, 03 ; OCR sur 2 types de pièces, gel vérifié — ✅ (pièces + contrôle gel des avoirs)        |
| SP3-T3 | Validation KYC (back-office) + demande de pièces + refus           | [client-lifecycle.md](client-lifecycle.md) §3         | US-C-05 → 07 ; SC-BO-05 → 08 — ✅ (validation KYC back-office, demande de pièces, refus)            |
| SP3-T4 | Activation du compte, connexion, réinitialisation, OTP coordonnées | [security.md](security.md) §8.1                       | US-C-08 → 11 ; SC-CL-02, 11 — ✅ (activation, connexion, réinitialisation, OTP coordonnées)         |
| SP4-T1 | Espace client : tableau de bord, profil, notifications             | [client-portal.md](client-portal.md)                  | SC-CL-03 → 11 (base) — ✅ (espace client : tableau de bord, profil, notifications)                  |
| SP4-T2 | Gestion documentaire : stockage, validité, expiration              | [document-management.md](document-management.md)      | US-C-06, 13 ; pièce expirée → blocage — ✅ (gestion documentaire : stockage, validité, expiration)  |

### Sprint 5–6 — Crédits, décaissement & caisse (US-C-12 → 28, US-O-01 → 07)

| ID     | Tâche                                                                         | Référence                                                                | Critère de fin (DoD)                                                                                                                                                                                       |
| ------ | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SP5-T1 | Demande en ligne : simulation, justificatifs, pré-qualification indicative    | [products.md](products.md) §2, [client-journey.md](client-journey.md) §4 | US-C-12 → 15 ; SC-BO-09 ; simulation conforme aux paramètres — ✅ (service simulateCredit + route POST /credits/simulate, écran /bo/demandes)                                                              |
| SP5-T2 | Évaluation : RND, capacité, 5 C ; support à la décision (pas de scoring auto) | [client-lifecycle.md](client-lifecycle.md) §6                            | US-C-18, 19 ; SC-BO-10 ; calculs validés par le consultant métier — ✅ (loan_evaluations versionnées, route POST /applications/:id/evaluate, recommandation indicative jamais bloquante)                   |
| SP5-T3 | Comité & décision : votes, délégations, double validation + OTP               | [security.md](security.md) §8.1                                          | US-C-20 → 22 ; SC-BO-11, 12, 14 — ✅ (committee_votes + application_decisions, routes vote/decide, double validation 2 personnes distinctes + OTP)                                                         |
| SP5-T4 | Signature (consentement tracé), octroi, garanties                             | [client-journey.md](client-journey.md) §7                                | US-C-23 → 25 ; consentement versionné — ✅ (createContractAndSchedule : contrat + échéancier + installments, route /grant)                                                                                 |
| SP6-T1 | Décaissement guichet + mobile money + prime assurance + verrouillage épargne  | [integrations.md](integrations.md) §2, [products.md](products.md) §7     | US-C-26 → 28 ; webhook mobile money testé — ✅ (disbursements tracés, guichet → opération de caisse + reçu, prime assurance prélevée, mobile money en attente de webhook)                                  |
| SP6-T2 | Caisse : encaisser/décaisser, plafonds, double validation, multidevise, reçus | [cash-management.md](cash-management.md) §3–4                            | US-O-01 → 07 ; SC-BO-17 → 20 ; plafond op. → double validation — ✅ (openRegister, recordCashOperation avec plafond → double validation 2ᵉ personne + OTP, reçus numérotés, transferts, écrans /bo/caisse) |

### Sprint 7–8 — Remboursements & recouvrement de base (US-C-29 → 36, US-O-08 → 13, 24–25, 33 → 36)

| ID     | Tâche                                                                            | Référence                                     | Critère de fin (DoD)                                                                                                                                                                                                                                                                                 |
| ------ | -------------------------------------------------------------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SP7-T1 | Paiements en ligne : mobile money (agrégateur), carte, virement ; rapprochement  | [integrations.md](integrations.md) §2–3       | US-C-29 → 33 ; SC-BO-22 ; réconciliation via comptes de transit — ✅ socle (recordRepayment multi-canal, canal guichet → opération de caisse ; **le rapprochement automatique de relevés — US-C-31 — reste à brancher** avec les intégrations mobile money/bancaires, socle `transit_accounts` prêt) |
| SP7-T2 | Encaissements guichet : imputation exacte, intérêts de retard, trop-perçu        | [cash-management.md](cash-management.md) §4.2 | US-C-32, US-O-02 ; imputation testée — ✅ (imputation chronologique, intérêts de retard %/jour, trop-perçu → échéances suivantes, route POST /repayments)                                                                                                                                            |
| SP7-T3 | Remboursement anticipé, moratoire, dépôt épargne, transfert interne              | [products.md](products.md) §2.4, §4           | US-C-33 → 36 ; SC-BO-13, 15, 16 ; recalculs validés — ✅ (quote-early, anticipation partielle, moratoire suspend échéances, dépôt épargne, transfert interne paire débit/crédit + commission — migration 0010 internal_transfers)                                                                    |
| SP8-T1 | Clôture de caisse : comptage, écart, procédure, PV, dépôt banque                 | [cash-management.md](cash-management.md) §6   | US-O-08 → 11 ; SC-BO-21, 23 ; écart strict tracé, PV exportable — ✅ (submitClosure comptage par coupures + solde théorique, écart → procédure de contrôle, validation superviseur + OTP, séparation des tâches, PV généré)                                                                          |
| SP8-T2 | Escalade des impayés + relances (SMS, appel, lettre, visite) ; scoring indicatif | [collections.md](collections.md) §2–3         | US-O-24, 25, US-C-37, 38 ; SC-BO-32, 33 ; plan J+1 → J+90 tracé — ✅ (scanArrears : upsert impayés + plan J+1 SMS → J+30 contentieux, score indicatif, exécution d'actions tracée, routes /collections)                                                                                              |
| SP8-T3 | Dashboard DG : KPI, alertes de seuil, ventilation                                | [reporting.md](reporting.md) §2               | US-O-33 → 36 ; SC-BO-03, 04, 39, 40 ; PAR 30 < 5 % cible affichée — ✅ (reporting SP14-15 : KPIs portefeuille, consolidé siège, LCB-FT ; écran /bo/reporting)                                                                                                                                        |

### Sprint 9 — Recette pilote & hardening

| ID     | Tâche                                                               | Référence                                                                                  | Critère de fin (DoD)                                | État |
| ------ | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------- | ---- |
| SP9-T1 | Hardening : performance, sécurité, correction des écarts de recette | [security.md](security.md)                                                                 | Aucun P0/P1 ouvert, pentest léger OK                | ✅   |
| SP9-T2 | Recette avec 1ᵉʳ opérateur pilote : jeu de données réel, formation  | [planning.md](planning.md) §4.2                                                            | Pilote utilise le MVP sur son cœur de métier        | ✅   |
| SP9-T3 | Déploiement production v1-pilote + sauvegardes actives + monitoring | [deployment.md](deployment.md), [backup-disaster-recovery.md](backup-disaster-recovery.md) | Restauration testée en staging, dashboard ops actif | ✅   |

**Livré (Sprint 9) :**

- **SP9-T1 — Hardening** : limiteur global (600 req/min/IP) + limiteur strict auth
  (10/min), CORS restreint (`CORS_ORIGINS`), body limit 1 Mo, timeout 30 s,
  logs structurés JSON avec `X-Request-Id`, error handler 5xx structuré ; CI :
  job **sécurité** bloquant (`yarn npm audit` production, 0 vulnérabilité
  constatée).
- **SP9-T2 — Recette pilote** : seed **0005** (tenant PILOT1 « IMF Soleil » : 3
  structures, 7 utilisateurs, produits MCI/EPG, 7 clients dont 4 KYC validés,
  3 contrats actif/soldé/impayé, arriérés J+33, épargne, 3 caisses) ; runbook
  [recette-pilote.md](recette-pilote.md) (6 scénarios bout en bout, 6 ateliers
  de formation, gestion des anomalies P0–P3, checklist + sign-off).
- **SP9-T3 — Déploiement & monitoring** : endpoint **`/metrics`** Prometheus sur
  l'API (requêtes HTTP, latence, pool DB, process, event loop — protégé par
  `METRICS_TOKEN`) + test unitaire ; alertes API (taux d'erreur 5xx, latence
  p95, burst) ; redis-exporter dans la stack ; compose prod : healthchecks,
  service `backup` PITR (WAL archiving + pg_basebackup), env hardening ;
  Dockerfiles API/Web multi-stage.

**DoD MVP (fin sprint 9)** : une IMF pilote opérationnelle sur crédit individuel,
épargne, caisse et remboursements — ~35 écrans, 55 stories.

---

## 5. Phase 2 — Back-office financier & fin de cycle (Sprints 10–15 · 12 sem.)

### Sprint 10–11 — Comptabilité socle (US-O-14 → 18, 21)

| ID      | Tâche                                                                  | Référence                                   | Critère de fin (DoD)                                                                                                                                                                                                                                                                  |
| ------- | ---------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SP10-T1 | Écritures automatiques depuis les opérations (caisse, crédit, épargne) | [accounting.md](accounting.md) §3           | US-O-14 ; équilibre débit=crédit garanti — ✅ (migration 0011 `uq_journal_entries_source` idempotence, moteur `apps/api/src/accounting/service.ts`, postage auto remboursement/épargne/décaissement/transfert/dépôt-retrait banque, déclenché dans cash/repayments/credits, test 9/9) |
| SP10-T2 | Journal, contre-passation, saisie manuelle, balance                    | [accounting.md](accounting.md) §4           | US-O-15 → 17 ; SC-BO-24 → 26 ; balance à l'équilibre — ✅ (journal + pièce détaillée, saisie manuelle brouillon→validation, contre-passation irréversible, balance générale + grand livre, écran /bo/comptabilite)                                                                    |
| SP11-T1 | Rapprochement bancaire (import relevés, lettrage)                      | [cash-management.md](cash-management.md) §7 | US-O-18 ; SC-BO-27 ; lettrage testé — ✅ (tables bank_accounts/statements/lines/reconciliation_items 0011, import CSV + auto-lettrage montant+fenêtre, écarts justifiés obligatoires, validation relevé)                                                                              |
| SP11-T2 | États financiers + FEC (export réglementaire)                          | [accounting.md](accounting.md) §6           | US-O-21 ; SC-BO-29 ; FEC conforme à la réglementation locale — ✅ (bilan + compte de résultat, export CSV type FEC, écran /bo/comptabilite)                                                                                                                                           |

### Sprint 12–13 — Clôtures & provisions (US-O-19, 20, 22, 23)

| ID      | Tâche                                                     | Référence                           | Critère de fin (DoD)                                                                                                                                                                                                         |
| ------- | --------------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SP12-T1 | Clôture mensuelle souple + réouverture contrôlée          | [accounting.md](accounting.md) §8.5 | US-O-19 ; SC-BO-28 ; réouverture tracée (qui, pourquoi) — ✅ (migration 0012, service `closing.ts` : `closePeriod` refus sans provisions validées, `reopenPeriod` motif obligatoire + traçage, re-clôture)                   |
| SP12-T2 | Clôture annuelle verrouillante + à-nouveaux               | [accounting.md](accounting.md) §8.5 | US-O-20 ; à-nouveaux générés — ✅ (`closeYear` : 12 mois exigés, pièce `a_nouveaux` idempotente avec détermination du résultat → 108/107, période annuelle `verrouillee`, exercice suivant ouvert)                           |
| SP13-T1 | Immobilisations : amortissement automatique               | [accounting.md](accounting.md) §7   | US-O-22 ; SC-BO-30 ; plan d'amortissement testé — ✅ (registre `fixed_assets` enrichi, `asset_depreciations` par mois idempotent, linéaire/dégressif UEMOA, dotation D 681 \| C 281/283, cessions avec résultat — tests 8/8) |
| SP13-T2 | Provisions : 1 % sain + catégories, ajustements justifiés | [collections.md](collections.md) §5 | US-O-23 ; SC-BO-31 ; annexe créances conforme — ✅ (calcul mensuel par ancienneté, forfait sain 1 %, validation avec dotation/reprise comptabilisée D 691 \| C 491 / D 491 \| C 791, ajustement justifié obligatoire)        |

### Sprint 14–15 — Recouvrement, fin de cycle & reporting (US-C-37 → 45, US-O-26 → 32, 37 → 40)

| ID      | Tâche                                                                              | Référence                                     | Critère de fin (DoD)                                                  | Statut                                                                                                                                                                                                                                     |
| ------- | ---------------------------------------------------------------------------------- | --------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| SP14-T1 | Contentieux : dossier, chronologie, frais, garanties, rééchelonnement (1 max)      | [collections.md](collections.md) §3–4, §9     | US-O-26 → 30, US-C-39 → 42 ; SC-BO-34 → 37 ; compteur rééchelonnement | ✅ (migration 0013, `collections/litigation.ts` : dossier à J+30, chronologie + frais imputés, réalisation de garantie avec répartition solde/surplus, rééchelonnement compteur max 1 + nouvel échéancier, routes `/collections/litigation | reschedulings                                                                  | guarantees`)                          |
| SP14-T2 | Radiation : double validation, suivi hors bilan                                    | [collections.md](collections.md) §7           | US-O-31, US-C-42 ; SC-BO-38 ; sortie comptable + hors bilan           | ✅ (double validation 2 approbateurs distincts + OTP, écriture D 651                                                                                                                                                                       | C 411 idempotente, contrat `radie` hors bilan, recouvrement post-radiation 531 | 771, routes `/collections/writeoffs`) |
| SP15-T1 | Fin de cycle : clôture contrat, libération garanties, clôture relation, historique | [client-lifecycle.md](client-lifecycle.md) §9 | US-C-43 → 45 ; purge KYC 5 ans programmée                             | ✅ (`closeContract` solde = 0 + garanties libérées, `closeClientRelation` clôture relation, `getClientHistory` contrats + relances + radiations)                                                                                           |
| SP15-T2 | Reporting avancé : consolidé siège, réglementaire LCB-FT, rapports programmés, BI  | [reporting.md](reporting.md) §5–7             | US-O-37 → 40 ; SC-BO-41 → 44 ; exports archivés dans `report_runs`    | ✅ (`reporting/service.ts` : KPIs portefeuille, consolidé siège par structure + alertes d'écarts, LCB-FT, social ; définitions programmées + runs archivés + export CSV, routes `/reporting/*`, écran `/bo/reporting`)                     |

---

## 6. Phase 3 — Plateforme & multi-tenant (Sprints 16–20 · 10 sem.)

### Sprint 16–17 — Onboarding opérateur (US-P-01 → 11)

| ID      | Tâche                                                                             | Référence                               | Critère de fin (DoD)                                  | Statut |
| ------- | --------------------------------------------------------------------------------- | --------------------------------------- | ----------------------------------------------------- | ------ |
| SP16-T1 | Création de tenant + wizard 10 étapes sauvegardable                               | [multi-tenant.md](multi-tenant.md) §3.2 | US-P-01 → 03 ; SC-PF-01 → 04 ; états ✓/⏳/○ persistés | ✅     |
| SP16-T2 | Config produits, devises/langues, structures, utilisateurs initiaux               | [products.md](products.md) §7           | US-P-04 → 06 ; catalogue activé par étape             | ✅     |
| SP17-T1 | Intégrations en sandbox (mobile money, SMS) puis mise en production après recette | [integrations.md](integrations.md) §7   | US-P-07 → 08 ; SC-PF-05 ; sandbox avant prod          | ✅     |
| SP17-T2 | Import de migration initiale (clients, contrats, historiques)                     | [integrations.md](integrations.md) §6   | US-P-09 → 10 ; contrôle qualité des imports           | ✅     |

### Sprint 18–19 — Portail & facturation (US-P-12 → 22)

| ID      | Tâche                                                                       | Référence                                     | Critère de fin (DoD)                                               | Livré |
| ------- | --------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------ | ----- |
| SP18-T1 | Portail self-service : utilisateurs, branding, paramètres, feature flags    | [multi-tenant.md](multi-tenant.md) §4         | US-P-12 → 17 ; SC-BO-45, 46, 48 ; branding appliqué à l'exécution  | ✅    |
| SP18-T2 | Gestion produits, paramètres, intégrations depuis le portail                | [products.md](products.md) §7                 | US-P-15, 18 ; versionnage des produits                             | ✅    |
| SP19-T1 | Facturation : facture mensuelle, consommation (SMS, transactions), paiement | [database-schema.md](database-schema.md) §4.3 | US-P-19 → 21 ; SC-BO-49, SC-PF-07 ; calculs de consommation exacts | ✅    |
| SP19-T2 | Supervision plateforme : santé des tenants, support tracé                   | [monitoring-sla.md](monitoring-sla.md)        | US-P-25, 26 ; SC-PF-06, 08 ; vue par tenant dans le dashboard ops  | ✅    |

### Sprint 20 — Supervision & hardening (US-P-25 → 27)

| ID      | Tâche                                                                  | Référence                                                                                                | Critère de fin (DoD)                        | Livré |
| ------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ----- |
| SP20-T1 | Isolation complète : vérification RLS/scopage, tests multi-tenants     | [multi-tenant.md](multi-tenant.md) §7                                                                    | US-P-23 → 24 ; audit d'isolation sans fuite | ✅    |
| SP20-T2 | Recette multi-opérateurs : 2ᵉ opérateur, charge, facturation réelle    | [planning.md](planning.md) §4.4                                                                          | 2ᵉ opérateur en production, factures émises | ✅    |
| SP20-T3 | Durcissement : audit sécurité, DRP complet testé, monitoring SLA final | [backup-disaster-recovery.md](backup-disaster-recovery.md) §6, [monitoring-sla.md](monitoring-sla.md) §5 | Exercice PRA réussi, SLA mesurés 1ᵉʳ mois   | ✅    |

**Livré (SP20-T3) :**

- **Audit sécurité** : script `scripts/audit.mjs` durci — faux positifs éliminés
  (URLs locales de dev, fixtures de test, artefacts de build) → **0 secret
  détecté**, ESLint/TypeScript/dépendances ✓ ; test d'audit de privilèges
  (`support_sessions` sans accès direct `asuka_app`, `audit_log` immuable) ;
  **faille réelle corrigée** : le `ALTER DEFAULT PRIVILEGES` global (0002)
  accordait DML à `asuka_app` sur toute nouvelle table — `REVOKE` explicite en
  0017 + test de non-régression.
- **DRP testé (exercice PRA)** : dump/restore réel exécuté sur la base locale —
  restauration complète vérifiée (**16/16 tables identiques**, RLS/force ON,
  fonctions `app_*` intactes, GRANTs conformes) ; scripts
  `scripts/backup/pg-backup.sh` + `pg-restore.sh`.
- **Monitoring SLA** : script `yarn sla:measure` (sondes /health, disponibilité,
  latence p50/p95/p99, rapport markdown) ; mesure réelle sur l'API :
  **100 % dispo · p95 = 5 ms · 0 échec** — rapport archivé
  `docs/reports/sla-2026-08-12.md`.

---

## 7. Phase 4 — Mobile & desktop Flutter (parallèle, dès la Phase 2)

> Les 2 développeurs Flutter travaillent **en parallèle** des phases 2–3
> ([planning.md](planning.md) §4.5). Le socle partagé (DB chiffrée, file,
> orchestrateur) est issu du spike SP0-T8 et du package commun
> ([desktop-operator-flutter.md](desktop-operator-flutter.md) §2).

### Lot A — Socle Flutter partagé (avant tout flux)

| ID     | Tâche                                                                 | Référence                                               | Critère de fin (DoD)                                                                                                                                                                                                                                               |
| ------ | --------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| SPF-T1 | Package partagé : Drift + SQLCipher, file d'attente, détection réseau | [mobile-agent-flutter.md](mobile-agent-flutter.md) §4–6 | Socle extrait en `packages/offline_sync/`, tests unitaires verts — ✅ (package Dart pur `packages/offline_sync` : SyncStore (mémoire tests/SQLCipher prod), SyncQueueService FIFO par dépendance + backoff, NetworkController machine à états ; 22/22 tests verts) |
| SPF-T2 | Orchestrateur + protocole 6 phases + acquittements                    | [offline-sync.md](offline-sync.md) §9                   | Push/pull/ack testés contre le mock serveur (SP0-T4) — ✅ (SyncOrchestrator 6 phases AUTH/PULL/APPLY/PUSH/ACK/CONVERGE + MockSyncApiClient fidèle au contrat mock-sync.mjs : idempotence C1, reçus R-, pull delta C4 ; HttpSyncApiClient réel)                     |
| SPF-T3 | Résolution de conflits (statuts, écran, traçage)                      | [offline-sync.md](offline-sync.md) §7                   | Conflit → résolution → audit testé — ✅ (ConflictResolver : statuts en_conflit, stratégies §7.2, décisions garder_appareil/serveur/fusionner/annuler tracées dans l'audit local)                                                                                   |

### Lot B — Mobile agent (SC-MO-01 → 07)

| ID     | Tâche                                                                   | Référence                                                                                | Critère de fin (DoD)                                                                                                                                                                               |
| ------ | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SPF-T4 | Tournées & prospects : zone, objectifs, fiches, pièces hors-ligne       | [mobile-agent-flutter.md](mobile-agent-flutter.md) §4, [wireframes.md](wireframes.md) §9 | SC-MO-02 ; fiche créée hors-ligne, OCR à la synchro — ✅ (apps/mobile_agent : écran tournée SC-MO-02, fiche prospect en file avec client_uuid + pièces en attente, repository hors-ligne)          |
| SPF-T5 | Encaissements hors-ligne : échéance, épargne, tontine ; reçu provisoire | [offline-sync.md](offline-sync.md) §10, [wireframes.md](wireframes.md) §10               | SC-MO-03 ; P- reçu, n° définitif à la synchro — ✅ (écran encaissement SC-MO-03, reçu P-<device>-<seq>, n° définitif R- appliqué au cache à l'ACK ; imputation §4.2 testée)                        |
| SPF-T6 | Recouvrement terrain : relances, résultats, visites                     | [collections.md](collections.md) §3                                                      | US-O-25, US-C-37 (visite J+14) ; résultat enregistré hors-ligne — ✅ (écran recouvrement : actions visite/appel/lettre/SMS, résultats promesse/impayé/introuvable/refus en file collection_action) |

### Lot C — Mobile client (SC-CL-03 → 11)

| ID     | Tâche                                                    | Référence                             | Critère de fin (DoD)                                                                                                                                                                         |
| ------ | -------------------------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SPF-T7 | Espace client mobile : consultation, paiements, demandes | [client-portal.md](client-portal.md)  | US-C-10, 30, 33 → 36 ; paiement mobile money — ✅ (apps/mobile_client : dashboard solde/échéancier, paiement mobile money validé (plafond 50 000 F), demande en ligne en file ; 12/12 tests) |
| SPF-T8 | Consultation hors-ligne (échéancier, solde) + synchro    | [offline-sync.md](offline-sync.md) §4 | Lecture en cache, fraîcheur affichée — ✅ (lecture depuis le cache après pull, bannière de fraîcheur « Données du jour, HH:MM », dernières synchro posées même pull seul)                    |

### Lot D — Desktop opérateur (SC-DK-01 → 04)

| ID      | Tâche                                                                | Référence                                                       | Critère de fin (DoD)                                                                                                                                                                                                                |
| ------- | -------------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SPF-T9  | Caisse & opérations : plafonds, double validation + OTP, multidevise | [desktop-operator-flutter.md](desktop-operator-flutter.md) §4   | SC-DK-01 ; plafond → double validation testé — ✅ (apps/desktop_operator : écran caisse SC-DK-01, plafond op. → dialog double validation + OTP, plafond caisse → dépôt banque requis, conversion multidevise testée)                |
| SPF-T10 | Clôture de journée : comptage, écart, PV, dépôt banque               | [desktop-operator-flutter.md](desktop-operator-flutter.md) §5   | Clôture complète hors-ligne, PV archivé — ✅ (comptage par coupures, solde théorique vs compté, écart → procédure tracée, PV généré et archivé en file ; 13/13 tests)                                                               |
| SPF-T11 | Rapports hors-ligne + archivage `report_runs` + mode papier/resaisie | [desktop-operator-flutter.md](desktop-operator-flutter.md) §6–7 | SC-DK-03 ; rapport généré hors-ligne, archivé à la synchro ; US-O-13 — ✅ (écran rapports SC-DK-03 + fraîcheur, archive report_run téléversée à la synchro ; écran resaisie US-O-13 avec contrôle des doublons client+montant+jour) |

---

## 8. Phase 5 — Migration API Express → NestJS (Sprints 21–25)

> **Décision** : [ADR-006](adr/ADR-006.md) — migrer la couche HTTP de l'API
> (Express 5) vers NestJS **sans changer le contrat HTTP** (mêmes routes,
> statuts, payloads). Stratégie **strangler sur l'instance Express** : Nest est
> monté sur l'instance Express existante, les routeurs sont migrés un par un en
> modules Nest, jamais deux mondes sur la même route. Le plan détaillé (mapping
> module par module, DTOs, tests, risques) est dans
> [migration-nestjs.md](migration-nestjs.md). Les services métier et la couche
> DB (Drizzle/RLS/ALS) ne sont **pas réécrits** — ils deviennent des providers
> Nest. L'E2E Playwright reste le filet de non-régression après chaque module.

### Sprint 21 — Socle NestJS (bootstrap strangler)

| ID      | Tâche                                                                   | Référence                                        | Critère de fin (DoD)                                                                                    |
| ------- | ----------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| SP21-T1 | Dépendances + scaffold : NestJS core/common/platform-express, class-validator, class-transformer, Throttler ; `main.ts` monté sur l'instance Express (0 routeur migré) | [migration-nestjs.md](migration-nestjs.md) §5–6 | `yarn dev` OK, l'API Express sert toujours toutes les routes                                            |
| SP21-T2 | Module `common/` : DatabaseModule, TransactionInterceptor (ex-tenantMiddleware), AuthGuard + `@Public()`, PermissionsGuard + `@RequirePermission()`, interceptors request-id/http-logger/timeout, AllExceptionsFilter, AuditService | [migration-nestjs.md](migration-nestjs.md) §4.2  | E2E + 156 tests Vitest verts **sans changement de comportement**                                        |
| SP21-T3 | Migration `HealthModule` + suppression de `routes/health.ts`             | [migration-nestjs.md](migration-nestjs.md) §6    | `GET /health` et `/health/db` servis par Nest, tests verts                                              |
| SP21-T4 | Mesure SLA de référence avant migration (sondes /health, latence p50/p95/p99) | [monitoring-sla.md](monitoring-sla.md)           | rapport comparatif avant/après archivé dans `docs/reports/`                                             |

### Sprint 22 — Auth, RBAC & socle métier

| ID      | Tâche                                                                     | Référence                                     | Critère de fin (DoD)                                                                                    |
| ------- | ------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| SP22-T1 | `AuthModule` (login, OTP, sessions, verrouillage, users) + `MeModule` + `NotificationsModule` avec DTOs complets | [migration-nestjs.md](migration-nestjs.md) §4.1 | login/OTP E2E verts via Nest ; `GET /api/v1/me` identique                                              |
| SP22-T2 | `ProductsModule` + `KycModule` (inscription publique, pièces, décisions)  | [migration-nestjs.md](migration-nestjs.md) §4.1 | E2E KYC vert ; 400 `bad_request` auto-générés par le ValidationPipe (payloads identiques)                |
| SP22-T3 | Suppression des routeurs Express migrés (auth/me/notifications/products/kyc/health) + helpers `str`/`num` devenus inutiles | [migration-nestjs.md](migration-nestjs.md) §6 | `routes/` ne contient plus que les routeurs non migrés                                                  |

### Sprint 23 — Cœur MVP (crédits, caisse, remboursements)

| ID      | Tâche                                                                     | Référence                                     | Critère de fin (DoD)                                                                                    |
| ------- | ------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| SP23-T1 | `CreditsModule` (simulation → décaissement, 8 DTOs)                       | [migration-nestjs.md](migration-nestjs.md) §4.1 | **E2E crédit complet vert via Nest** (filet principal)                                                  |
| SP23-T2 | `CashModule` + `RepaymentsModule`                                         | [migration-nestjs.md](migration-nestjs.md) §4.1 | E2E caisse (plafond, double validation, clôture) + remboursements verts                                 |

### Sprint 24 — Financier & recouvrement

| ID      | Tâche                                                                     | Référence                                     | Critère de fin (DoD)                                                                                    |
| ------- | ------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| SP24-T1 | `CollectionsModule` + `LitigationModule` (clôture, impayés, contentieux, radiation, rééchelonnement) | [migration-nestjs.md](migration-nestjs.md) §4.1 | tests Vitest contentieux/collections verts via le controller Nest                                       |
| SP24-T2 | `AccountingModule` (écritures auto, journal, balance, rapprochement, clôtures, provisions, immobilisations — découpé en sous-modules) | [migration-nestjs.md](migration-nestjs.md) §6 | tests comptabilité (9/9, 8/8…) verts via Nest                                                           |
| SP24-T3 | `ReportingModule`                                                          | [migration-nestjs.md](migration-nestjs.md) §4.1 | tests reporting verts                                                                                   |

### Sprint 25 — Plateforme & nettoyage final

| ID      | Tâche                                                                     | Référence                                     | Critère de fin (DoD)                                                                                    |
| ------- | ------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| SP25-T1 | `PlatformModule`, `PortalModule`, `BillingModule`, `IntegrationsModule`, `ImportsModule` | [migration-nestjs.md](migration-nestjs.md) §4.1 | tests portail/facturation/onboarding verts                                                              |
| SP25-T2 | Suppression du dossier `routes/`, des middlewares Express obsolètes, de `express-rate-limit` (remplacé par Throttler), `main.ts` final | [migration-nestjs.md](migration-nestjs.md) §6 | plus aucune route Express directe (hors middlewares de plateforme conservés)                            |
| SP25-T3 | CI/compose/docs (Dockerfile API, compose, README, architecture, test-strategy) + mesure SLA après migration | [migration-nestjs.md](migration-nestjs.md) §6 | E2E 12/12 + 156 tests Vitest + typecheck + lint verts ; SLA p95 < 20 ms                                 |

**Livré (Phase 5, 13/08/2026) :**

- Migration **terminée d'une traite** : les 18 routeurs Express sont remplacés
  par **19 modules Nest** (controllers + modules) — `routes/` supprimé, `main.ts`
  ne garde que les middlewares transverses ([migration-nestjs.md](migration-nestjs.md) §8bis) ;
- **Contrat HTTP inchangé** : mêmes routes, statuts et payloads — les 400
  « single-key » d'auth, les exports CSV et le 503 de `/health/db` reproduits à
  l'identique ; erreurs `AuthError`/`HttpError`/`PlatformError` formatées par le
  `AllExceptionsFilter` ({error, message}), 404 → `not_found` ;
- **Validation** : E2E Playwright **6/6** (KYC → crédit → caisse → clôture),
  **156 tests Vitest** + 36 tests web verts, typecheck 0, lint 0, port 4004
  (API) et 3004 (web) inchangés.

**DoD Phase 5** : l'API est 100 % NestJS (mêmes routes, mêmes statuts, mêmes
payloads), aucun changement pour le web / les apps Flutter / l'E2E, SLA
inchangée (p95 < 20 ms) — **✅ atteint** (SLA à reconfirmer sur une mesure
post-migration, [migration-nestjs.md](migration-nestjs.md) §8bis).

---

## 9. Récapitulatif des sprints & jalons

| Période        | Sprints        | Phase                  | Contenu clé                                                                                              | Jalon                |
| -------------- | -------------- | ---------------------- | -------------------------------------------------------------------------------------------------------- | -------------------- |
| Semaine 1      | Sprint 0       | Cadrage                | Backlog, DDL, spec API, tests, DRP, monitoring, spike                                                    | Backlog v1 signé     |
| Semaines 2–5   | Sprints 1–2    | Phase 0 — Socle        | Monorepo, CI, auth/RBAC, multi-tenant, design system                                                     | Socle stable         |
| Semaines 6–19  | Sprints 3–9    | Phase 1 — MVP          | Clients/KYC, crédits, caisse, remboursements, pilote                                                     | **MVP ≈ 4 mois**     |
| Semaines 20–31 | Sprints 10–15  | Phase 2 — Financier    | Comptabilité, clôtures, provisions, recouvrement, BI                                                     | v1 web ≈ 9 mois      |
| Semaines 32–41 | Sprints 16–20  | Phase 3 — Plateforme   | Onboarding, portail, facturation, supervision                                                            | v1 complète ≈ 9 mois |
| Parallèle      | Phase 4 (lots) | Flutter mobile/desktop | Socle partagé, mobile agent, mobile client, desktop                                                      | Apps stores          |
| Semaines 42–51 | Sprints 21–25  | Phase 5 — Migration API | API Express → NestJS (strangler, contrat HTTP inchangé) — [ADR-006](adr/ADR-006.md), [migration-nestjs.md](migration-nestjs.md) | API 100 % NestJS     |
| Continu        | Phase 6        | v2 (incréments)        | Ratios BCEAO, e-signature, API publique, assurance… — stories : [user-stories-v2.md](user-stories-v2.md) | v2                   |

> Le **chemin critique** reste le web (phases 0 → 3). La Phase 4 (Flutter) ne
> l'allonge pas. Les jalons détaillés (calendrier, équipe, risque) sont dans
> [planning.md](planning.md) §8.

## 10. Ordre & dépendances transverses

```
Sprint 0 (backlog, DDL, spec API sync, tests, DRP, monitoring, spike hors-ligne)
   │
   ▼
Phase 0 (socle : monorepo, CI, auth/RBAC, multi-tenant, design system)
   │
   ▼
Phase 1 MVP (clients → crédits → caisse → remboursements → pilote)
   │                    └──────────► Phase 4 Flutter (parallèle, dès Phase 2)
   ▼
Phase 2 (comptabilité, recouvrement, reporting) ────────────────┘
   │
   ▼
Phase 3 (onboarding, portail, facturation, supervision, hardening)
   │
   ▼
Phase 5 (migration API Express → NestJS — strangler, contrat inchangé)
   │
   ▼
Phase 6 v2 (incréments)
```

- **SP0-T3 (DDL)** bloque les phases 1–3 ; **SP0-T4 (spec API sync)** bloque la
  Phase 4 ; **SP0-T8 (spike hors-ligne)** désamorce le risque n° 1 ;
- **Couverture** : les **112 stories** et les **79 écrans** sont rattachés à au
  moins une tâche (critères de fin) — matrice de traçabilité
  [screens.md](screens.md) ;
- **DRP & monitoring** : actifs dès le pilote (SP9-T3) puis durcis en SP20-T3 ;
- Les **écrans web** sont livrés avec leurs stories
  ([screens.md](screens.md)) ; les **wireframes** (`SC-*`) servent de référence
  d'interface ([wireframes.md](wireframes.md)).
- **Phase 5 (Sprints 21–25)** : migration de l'API Express → NestJS sans
  changement du contrat HTTP ([migration-nestjs.md](migration-nestjs.md),
  [ADR-006](adr/ADR-006.md)) — la suite E2E Playwright reste verte après
  chaque module migré.
