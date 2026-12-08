# Récapitulatif des fonctions et des profils d'Asuka

Document d'inventaire de l'état actuel de la plateforme (branche `dev`, commit `f468321`). Il décrit ce que le système fait aujourd'hui, par module, et qui peut le faire, par profil. Il sert de base à l'analyse concurrentielle dans [analyse-erp-microfinance.md](analyse-erp-microfinance.md).

Les chiffres (nombre de permissions par rôle, nombre de contrôleurs) viennent de la matrice de rôles et du code à cette date. Ils sont à reconfirmer si le code évolue.

## 1. Architecture en bref

| Brique                                                             | Technologie                                  | Rôle                                                |
| ------------------------------------------------------------------ | -------------------------------------------- | --------------------------------------------------- |
| `apps/api`                                                         | NestJS 11 sur Express 5, port 4004           | API REST, 30 contrôleurs, modules par domaine       |
| `apps/web`                                                         | Next.js 16 (App Router), React 19, port 3004 | Back-office (`/bo/*`) et portail client             |
| Base                                                               | PostgreSQL 16, Drizzle, migrations SQL       | Multi-tenant avec RLS (`asuka_app`)                 |
| `apps/mobile_agent`, `apps/mobile_client`, `apps/desktop_operator` | Flutter                                      | Agent de terrain, client, caisse de bureau          |
| `packages/offline_sync`                                            | Dart pur                                     | Synchronisation hors ligne des applications Flutter |

Principes transverses :

- **Multi-tenant et multi-structure** : chaque donnée est rattachée à un tenant et à une structure (siège, agence, groupe). La visibilité suit les structures visibles de l'utilisateur.
- **RBAC** : `gatePermission(userId, module, action)` contrôle chaque route. Les permissions sont regroupées par module.
- **Audit** : chaque écriture passe par `auditWrite`. La suppression physique est bloquée (soft delete via `deleted_at`).
- **Double validation** : décision de crédit et décaissement exigent une OTP distincte (`decision_credit`, `decaissement`).
- **Comptabilité SYSCOHADA** : les opérations génèrent des écritures (`accounting/service.ts`, `postings-savings.ts`, `postings-tontines.ts`).
- **Tâches planifiées** : `scheduler/jobs.ts`.

## 2. Modules fonctionnels

Les 19 modules de permissions sont : `caisse`, `clients`, `comptabilite`, `credits`, `demandes`, `epargne`, `facturation`, `groupes`, `notifications`, `parametrage`, `prospects`, `recouvrement`, `remboursements`, `reporting`, `roles`, `structures`, `tableau_de_bord`, `tontines`, `utilisateurs`.

### 2.1 Tableau de bord (`tableau_de_bord`)

- Indicateurs du jour et du mois : décaissements, remboursements, épargne nette.
- Série mensuelle (`GET reporting/series`) : décaissements, remboursements, épargne nette, avec indicateur d'historique.
- Calendriers d'échéances consolidés.
- Pages : `/bo` (tableau de bord aligné sur la référence de design).

### 2.2 Clients et prospects (`clients`, `prospects`)

- Fiche client : identité, KYC, pièces d'identité, contacts, rattachement à un groupe, portefeuille.
- Prospects : création, suivi, conversion en client. Page `/bo/prospects`, dossier `/bo/clients/[id]`.
- Pièces d'identité : ajout à l'entrée et après KYC. **Limite connue** : pas d'écran d'upload des pièces (anomalie A1 de la recette).
- Import de masse : `/bo/imports`.

### 2.3 Groupes et tontines (`groupes`, `tontines`)

- Groupes solidaires : création, membres, responsable, agence.
- Tontines : tontines, membres, sessions (tours de levée), calendrier des sessions, fiche avec aperçu, membres, sessions et actions de gestion.
- Calendrier des tontines : `GET tontines/calendar`.
- Page `/bo/tontines` (calendrier et fiche de démonstration), `/bo/groupes`.

### 2.4 Produits (`parametrage`)

- Types de produits : épargne (`epargne`), crédit individuel (`credit_individuel`), crédit groupe (`credit_groupe`). Les tontines sont un module à part.
- Versions de produit : **le moteur de calcul n'utilise pas encore les versions** (point à traiter).
- Règles et paramètres : `rules.controller.ts`, `tenant-settings.controller.ts`.
- Page `/bo/parametrage`.

### 2.5 Demandes et crédits (`demandes`, `credits`)

- Saisie de demande de crédit, suivi, décision avec double validation (OTP `decision_credit`).
- Contrats de crédit : échéancier (`loan_schedules`, `installments`), paiement partiel, taux, TEG.
- Décaissement avec double validation (OTP `decaissement`).
- Calendrier des échéances : `GET credits/calendar`.
- Simulateur côté client (`/client/simulateur`).
- Pages : `/bo/demandes`, `/bo/credits`.
- **Limites connues** (recette) : TEG affiché à 13 % pour un taux de 24 % (A10) ; paiement partiel réparti au prorata au lieu d'intérêts d'abord (A13) ; mensualité affichée comme moyenne (A11).

### 2.6 Remboursements et recouvrement (`remboursements`, `recouvrement`)

- Encaissement des remboursements, affectation aux échéances.
- Retards : job quotidien `JOB_ARREARS_SCAN` (02:00).
- Provisions mensuelles : `JOB_PROVISIONS` (1er du mois, 03:00).
- Moratoires : `JOB_MORATORIA` (quotidien, 01:30).
- Campagnes de relance : `JOB_CAMPAIGNS` (toutes les 5 minutes).
- Contentieux et recouvrement : `collections.controller.ts`, `litigation.controller.ts`.
- Pages : `/bo/remboursements`, `/bo/recouvrement`, `/bo/campagnes`.

### 2.7 Épargne (`epargne`)

- Comptes d'épargne par produit, dépôts, retraits, calendrier des opérations (`GET savings/calendar`).
- Intérêts mensuels : `JOB_SAVINGS_INTEREST` (1er du mois, 04:00).
- Page `/bo/epargne`.
- **Limites connues** : pas d'épargne programmée (plan d'épargne à versements réguliers avec échéancier) ; libellé « Encaissement / Échéance » sur un retrait en banque (A12).

### 2.8 Caisse (`caisse`)

- Ouverture et clôture de caisse, encaissements, décaissements, mouvements.
- Fonds de caisse : solde de la journée.
- **Limites connues** : l'affichage « Fonds de caisse (jour) » montre le total encaissé au lieu du solde (A15) ; un caissier peut créer une caisse alors que le rôle devrait être restreint (A9, point de politique à trancher).
- Page `/bo/caisse`. Côté terrain : `apps/desktop_operator` (caisse, clôture, rapports, resaisie).

### 2.9 Comptabilité et facturation (`comptabilite`, `facturation`)

- Journal SYSCOHADA, écritures automatiques par opération (crédit, remboursement, épargne, tontine).
- Compte de dette `418000` pour les tontines.
- Facturation : frais et services annexes (`billing.controller.ts`, `docs/ancillary-services.md`).
- Pages : `/bo/comptabilite`, `/bo/facturation`.
- **À vérifier** : la couverture des états financiers réglementaires (bilan, compte de résultat, états BCEAO) n'a pas été contrôlée dans cet inventaire ; voir l'analyse.

### 2.10 Reporting (`reporting`)

- Tableaux de bord et rapports, export.
- Série mensuelle, indicateurs.
- Page `/bo/reporting`.

### 2.11 Structure et équipe (`structures`, `utilisateurs`, `roles`)

- Structures : siège, agences, groupes. Création et fermeture (`structures.controller.ts`, page `/bo/agences`).
- Utilisateurs : création avec invitation (token valable 7 jours), changement de structure de rattachement (`PATCH users/:id/structure`), désactivation.
- Rôles et délégations : matrice de permissions, délégations temporaires (`delegations.controller.ts`). Page `/bo/roles`, `/bo/utilisateurs`.
- **Limites** : pas de création de siège dans l'interface (A4) ; rôles `comité` et `risques` absents (A5).

### 2.12 Notifications et intégrations (`notifications`)

- Notifications internes et envoi (SMS, e-mail) via fournisseurs configurés.
- Fournisseurs référencés (`integration_providers`) : `AGGREGATOR` (mobile money), `BANK_WS` (banque), `EMAIL_SMTP`, `MTN_MOMO`, `ORANGE_MONEY`, `SMS_GW`, `WAVE`. Le module permet d'enregistrer une intégration par fournisseur ; **aucun flux métier ne l'appelle à ce jour** (les seules références trouvées dans le code sont les tests du module `integrations`).
- Pages : `/bo/notifications`, `/bo/integrations`.

### 2.13 Sauvegardes, audit, planification

- Journal d'audit (`audit.controller.ts`).
- Sauvegardes (`backups.controller.ts`), page `/bo/sauvegardes`.
- Tâches planifiées (`scheduler.controller.ts`), purge de maintenance : OTP de plus de 24 h, sessions de plus de 90 jours.

### 2.14 Portail client

- Connexion par OTP (`client_login`), `/client/login`.
- Portefeuille : contrats, échéances, épargne (`/client/portefeuille`).
- Simulateur de crédit (`/client/simulateur`).
- **Limite connue** : l'encours de crédit affiché après remboursement est incorrect (A14).
- Contrôleur : `client-portal.controller.ts`.

### 2.15 Applications Flutter

| Application                       | Fonctions principales                                           |
| --------------------------------- | --------------------------------------------------------------- |
| `mobile_agent` (agent de terrain) | Encaissement, recouvrement, synchronisation hors ligne, tournée |
| `mobile_client`                   | Tableau de bord, paiement, synchronisation                      |
| `desktop_operator` (caisse)       | Caisse, clôture, rapports, resaisie                             |

## 3. Profils et rôles

### 3.1 Rôles du système (matrice live)

Le nombre entre parenthèses est le nombre de permissions accordées dans la matrice seedée.

| Rôle               | Permissions | Périmètre visé                         |
| ------------------ | ----------- | -------------------------------------- |
| `super_admin`      | 77          | Administration technique, tous modules |
| `dg`               | 60          | Direction générale, tout le périmètre  |
| `chef_agence`      | 24          | Responsable d'une agence               |
| `comptable`        | 18          | Comptabilité et écritures              |
| `agent`            | 19          | Agent de crédit et d'épargne           |
| `agent_portail`    | 19          | Agent chargé du portail client         |
| `caissier`         | 13          | Caisse                                 |
| `recouvrement`     | 12          | Relance et recouvrement                |
| `dg_cash`          | 12          | Direction, trésorerie                  |
| `agent_groups`     | 14          | Gestion des groupes                    |
| `dg_groups`        | 14          | Direction des groupes                  |
| `dg_structures`    | 8           | Direction des structures               |
| `dg_roles`         | 9           | Administration des rôles               |
| `agent_d1`         | 7           | Agent, niveau 1                        |
| `epargne_d2`       | 3           | Épargne, niveau 2                      |
| `agent_tontines`   | 3           | Gestion des tontines                   |
| `chef`             | —           | Responsable (rôle générique)           |
| `limite_d1`        | 2           | Niveau 1, périmètre limité             |
| `rules_config`     | 2           | Paramétrage des règles                 |
| `versions_cfg`     | 2           | Gestion des versions de produit        |
| `rules_lecteur`    | 1           | Lecture des règles                     |
| `lecteur_tontines` | 1           | Lecture des tontines                   |
| `versions_lec`     | 1           | Lecture des versions                   |
| `system`           | 0           | Compte technique                       |
| Client portail     | aucun rôle  | Accès au portail client par OTP        |

Sources : `apps/api/src/me/me.controller.ts`, `packages/database` (seeds) et `apps/web/src/app/bo/roles/page.tsx` (DEMO_ROLES).

### 3.2 Profils métier attendus (cible produit)

Ces profils sont ceux qu'un établissement de microfinance attend. Certains n'ont pas de rôle dédié aujourd'hui.

| Profil métier             | Rôle actuel le plus proche | Écart                                    |
| ------------------------- | -------------------------- | ---------------------------------------- |
| Administrateur du système | `super_admin`              | —                                        |
| Direction générale        | `dg`                       | —                                        |
| Responsable d'agence      | `chef_agence`              | —                                        |
| Agent de crédit           | `agent`, `agent_d1`        | Pas de séparation instruction / décision |
| Comité de crédit          | —                          | **Absent** (A5)                          |
| Responsable des risques   | —                          | **Absent** (A5)                          |
| Caissier                  | `caissier`                 | Peut créer une caisse (A9)               |
| Comptable                 | `comptable`                | —                                        |
| Chargé de recouvrement    | `recouvrement`             | —                                        |
| Animateur de groupe       | `agent_groups`             | —                                        |
| Gestionnaire de tontine   | `agent_tontines`           | —                                        |
| Client (portail)          | client portail             | Pas de demande de crédit en ligne        |
| Agent de terrain          | application `mobile_agent` | Dépend de l'utilisateur de rôle `agent`  |

### 3.3 Menus du back-office

Les menus sont regroupés en neuf sections (source : `me.controller.ts`) :

| Section       | Entrées                                                         |
| ------------- | --------------------------------------------------------------- |
| Pilotage      | Tableau de bord                                                 |
| Configuration | Agences, Paramètres, Portail, Intégrations, Sauvegardes         |
| Clients       | Imports, Prospects, Clients                                     |
| Équipe        | Utilisateurs, Rôles & permissions                               |
| Crédits       | Demandes de crédit, Crédits, Remboursements, Groupes solidaires |
| Épargne       | Tontines, Épargne                                               |
| Caisse        | Caisse, Recouvrement                                            |
| Finances      | Comptabilité, Reporting, Facturation                            |
| Suivi         | Notifications, Campagnes                                        |

Le menu est servi par l'API (`me.controller.ts`) et filtré selon les permissions. L'entrée « Profils » a été retirée (fusionnée dans « Rôles »).

## 4. Pages du back-office

`agences`, `caisse`, `campagnes`, `clients`, `comptabilite`, `credits`, `demandes`, `epargne`, `facturation`, `groupes`, `imports`, `integrations`, `notifications`, `parametrage`, `portail`, `profil`, `prospects`, `recouvrement`, `remboursements`, `reporting`, `roles`, `sauvegardes`, `tontines`, `utilisateurs`.

Pages de présentation sans lien avec les données : `/cloudboard` (maquette autonome) et `/design-system`.

**Absent** : la console plateforme (`/pf`). Le code de redirection existe dans `AuthGate` mais aucune page n'est livrée.

## 5. Tâches planifiées

| Tâche                  | Fréquence               | Effet                                                                |
| ---------------------- | ----------------------- | -------------------------------------------------------------------- |
| `JOB_MORATORIA`        | Quotidien 01:30         | Applique les moratoires échus                                        |
| `JOB_ARREARS_SCAN`     | Quotidien 02:00         | Calcule les retards                                                  |
| `JOB_REPORTS`          | Quotidien 05:00         | Génère les rapports                                                  |
| `JOB_PROVISIONS`       | Mensuel, le 1er à 03:00 | Calcule les provisions                                               |
| `JOB_SAVINGS_INTEREST` | Mensuel, le 1er à 04:00 | Crédite les intérêts d'épargne                                       |
| `JOB_CAMPAIGNS`        | Toutes les 5 minutes    | Envoie les campagnes de relance                                      |
| Purge de maintenance   | —                       | Supprime les OTP de plus de 24 h et les sessions de plus de 90 jours |

## 6. Limites connues à la date de l'inventaire

Liste issue de la campagne de recette ([plan-tests-parcours.md](plan-tests-parcours.md)). Les correctifs ne sont pas encore appliqués.

| Réf.   | Sujet                                                                                                | Gravité             |
| ------ | ---------------------------------------------------------------------------------------------------- | ------------------- |
| A1     | Pièces d'identité : pas d'upload, pièce ajoutée après KYC restée « à vérifier »                      | Élevée              |
| A14    | Portail client : encours de crédit affiché 500 000 au lieu du capital restant dû 462 030             | Élevée              |
| A15    | Caisse : « Fonds de caisse (jour) » affiche le total encaissé (1 187 083) au lieu du solde (617 083) | Élevée              |
| A10    | TEG affiché 13 % pour un taux de 24 %                                                                | Élevée              |
| A13    | Paiement partiel réparti au prorata au lieu d'intérêts d'abord                                       | Moyenne             |
| A9     | Caissier peut créer une caisse                                                                       | Moyenne (politique) |
| A11    | Mensualité affichée comme moyenne                                                                    | Moyenne             |
| A12    | Retrait en banque libellé « Encaissement / Échéance »                                                | Faible              |
| A4     | Pas de création de siège dans l'interface                                                            | Moyenne             |
| A5     | Rôles comité et risques absents                                                                      | Moyenne             |
| A7, A8 | Défauts d'affichage mineurs                                                                          | Faible              |

## 7. Ce que le système ne fait pas encore

Ces éléments sont traités dans [analyse-erp-microfinance.md](analyse-erp-microfinance.md) :

- Portail client en self-service complet (demande de crédit, paiement en ligne).
- Mobile money branché (aucun fournisseur actif).
- Épargne programmée, versements automatiques.
- Gestion de tontine en autonomie par les membres.
- Assurance, garanties (suivi des garants).
- Virements et transferts entre comptes.
- Reporting réglementaire (BCEAO) et exports standards.
- Rôles comité de crédit et risques.
- Usage des versions de produit dans le calcul.
- Console plateforme multi-établissements.
