# Écrans des applications

## 1. Vue d'ensemble

Ce document liste les **écrans** nécessaires pour implémenter les 112 user stories
([client](user-stories.md), [back-office](user-stories-backoffice.md),
[plateforme](user-stories-platform.md)). Chaque écran est rattaché à ses **stories
principales** — c'est la base de la maquette et du découpage frontend.

| Application            | Technologie                    | Cible                          | Préfixe d'écrans |
| ---------------------- | ------------------------------ | ------------------------------ | ---------------- |
| **Back-office web**    | Next.js (web)                  | Opérateur (équipes IMF)        | `SC-BO-*`        |
| **Espace client**      | Next.js + Flutter (web/mobile) | Clients & prospects            | `SC-CL-*`        |
| **Mobile agent**       | Flutter                        | Agents de terrain              | `SC-MO-*`        |
| **Desktop opérateur**  | Flutter                        | Caissier / gestion quotidienne | `SC-DK-*`        |
| **Console plateforme** | Next.js (web)                  | Super admin / support asuka    | `SC-PF-*`        |

> Le **menu dynamique** (filtrage par permissions) est défini dans
> [Acteurs & Accès](actors.md) §6 — chaque rôle ne voit que les écrans de ses modules.

## 2. Menu dynamique par rôle (synthèse)

| Rôle                        | Menus visibles (extraits)                                                                                                            |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Super admin plateforme      | Opérateurs, Onboarding, Supervision, Facturation, Support                                                                            |
| Super admin opérateur       | Tableau de bord, Clients, Crédits, Caisse, Comptabilité, Reporting, Utilisateurs, Paramètres, Notifications, Conformité, Facturation |
| DG / Directeur              | Tableau de bord consolidé, Reporting, Recouvrement (vue), Conformité                                                                 |
| Chef d'agence               | Tableau de bord agence, Clients, Crédits, Caisse, Clôtures, Recouvrement, Reporting agence                                           |
| Responsable de crédit       | Pipeline demandes, Évaluation, Comité, Portefeuille                                                                                  |
| Chargé de crédit            | Ses clients, Demandes, Échéanciers, Relances                                                                                         |
| Caissier                    | Caisse (opérations, clôture), Transferts, Dépôts banque                                                                              |
| Comptable                   | Journal, Balance, Rapprochement, Clôtures, États financiers, Provisions, Immobilisations                                             |
| Responsable de recouvrement | File des impayés, Relances, Contentieux, Garanties, Radiation                                                                        |
| Agent de terrain (mobile)   | Tournées, Prospects, Encaissements, Recouvrement                                                                                     |
| Client                      | Tableau de bord, Échéancier, Documents, Demandes, Paiements, Profil                                                                  |

---

## 3. Back-office web (opérateur) — `SC-BO-*`

### 3.1 Connexion & accès

| ID       | Écran                   | Contenu clé & actions                                                   | Stories principales |
| -------- | ----------------------- | ----------------------------------------------------------------------- | ------------------- |
| SC-BO-01 | Connexion               | Identifiant + mot de passe, OTP SMS sur actions sensibles               | toutes (connexion)  |
| SC-BO-02 | Verrouillage & sessions | Verrouillage après échecs, historique de connexion, déconnexion globale | US-P-12, security   |

### 3.2 Pilotage

| ID       | Écran                    | Contenu clé & actions                                                                                    | Stories principales |
| -------- | ------------------------ | -------------------------------------------------------------------------------------------------------- | ------------------- |
| SC-BO-03 | Tableau de bord par rôle | KPI selon le rôle (DG : consolidé ; chef d'agence : son agence ; caissier : sa caisse), alertes de seuil | US-O-32 → 36        |
| SC-BO-04 | Alertes de seuil         | PAR > seuil, caisse bloquée, transfert en retard, clôture manquante                                      | US-O-35             |

### 3.3 Clients & prospection

| ID       | Écran                           | Contenu clé & actions                                                                   | Stories principales |
| -------- | ------------------------------- | --------------------------------------------------------------------------------------- | ------------------- |
| SC-BO-05 | Liste des clients               | Recherche, filtres (agence, statut), scopage par structure                              | US-C-05             |
| SC-BO-06 | Fiche client                    | Profil, pièces (validité), contrats, échéancier, historique, garanties                  | US-C-10, US-O-18    |
| SC-BO-07 | Validation KYC                  | Complétude du dossier, contrôle OCR, vigilance LCB-FT, refus motivé, demandes de pièces | US-C-05 → 07        |
| SC-BO-08 | Liste des prospects & campagnes | Pipeline d'acquisition, campagnes (zones, objectifs par agent)                          | client-lifecycle    |

### 3.4 Crédits

| ID       | Écran                                 | Contenu clé & actions                                                                                     | Stories principales |
| -------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------- |
| SC-BO-09 | Pipeline des demandes                 | Liste par statut, priorisation, affectation aux agents                                                    | US-C-13             |
| SC-BO-10 | Évaluation d'une demande              | Compte d'exploitation, RND, taux d'endettement (cible 40–50 %), 5 C, recommandation indicative, garanties | US-C-18, US-C-19    |
| SC-BO-11 | Comité de crédit                      | Votes, décisions, **double validation + OTP**, délégations                                                | US-C-20, US-C-21    |
| SC-BO-12 | Contrat de crédit                     | Détail du contrat, échéancier, statut, pièces, signature (consentement tracé)                             | US-C-23 → 25        |
| SC-BO-13 | Remboursements & opérations spéciales | Encaissements, anticipés, moratoires, intérêts de retard                                                  | US-C-32 → 34        |
| SC-BO-14 | Catalogue de produits                 | Création/configuration (taux, frais, assurance liée, produits composés), activation                       | US-P-06, US-P-15    |

### 3.5 Épargne & tontines

| ID       | Écran                         | Contenu clé & actions                                                                   | Stories principales  |
| -------- | ----------------------------- | --------------------------------------------------------------------------------------- | -------------------- |
| SC-BO-15 | Comptes d'épargne             | Soldes, retraits (préavis), intérêts créditeurs                                         | US-C-35              |
| SC-BO-16 | Groupes solidaires & tontines | Groupes (2 parcours), membres, séances, cotisations, versements, autogestion supervisée | client-lifecycle §14 |

### 3.6 Caisse & trésorerie

| ID       | Écran                    | Contenu clé & actions                                                                                                | Stories principales       |
| -------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| SC-BO-17 | Ouverture de caisse      | Fonds de caisse initial, blocage si clôture manquante                                                                | US-O-01                   |
| SC-BO-18 | Opérations de caisse     | Encaisser / décaisser (2ᵉ personne + OTP, plafonds, reçu numéroté), multidevise                                      | US-O-02, US-O-03, US-O-07 |
| SC-BO-19 | Dépôts & retraits banque | Bordereaux, référence, excédent au-delà du plafond                                                                   | US-O-04, US-O-05          |
| SC-BO-20 | Transferts entre caisses | Émission, réception, contrôle, alertes                                                                               | US-O-06                   |
| SC-BO-21 | Clôture de journée       | Comptage par coupures, comparaison au théorique, **écart → procédure de contrôle (OTP)**, PV, validation superviseur | US-O-08 → 11              |
| SC-BO-22 | Comptes de transit       | Affectation des opérations en attente, alertes                                                                       | US-O-12                   |
| SC-BO-23 | Resaisie mode dégradé    | Opérations « resaisi », contrôle des doublons                                                                        | US-O-13                   |

### 3.7 Comptabilité

| ID       | Écran                   | Contenu clé & actions                                                                   | Stories principales |
| -------- | ----------------------- | --------------------------------------------------------------------------------------- | ------------------- |
| SC-BO-24 | Journal des écritures   | Pièces automatiques, lien opération ↔ écriture, contre-passation                        | US-O-14, US-O-15    |
| SC-BO-25 | Saisie manuelle         | Écritures libres (amortissements, régularisations), équilibre contrôlé                  | US-O-16             |
| SC-BO-26 | Balance & grands livres | Balance générale/auxiliaire, contrôle d'équilibre permanent                             | US-O-17             |
| SC-BO-27 | Rapprochement bancaire  | Import relevés (CSV/OFX/API), rapprochement auto, écarts justifiés                      | US-O-18             |
| SC-BO-28 | Clôtures comptables     | Clôture mensuelle (réouverture contrôlée), clôture annuelle (verrouillante), à-nouveaux | US-O-19, US-O-20    |
| SC-BO-29 | États financiers        | Bilan, compte de résultat, export Excel/PDF + **format normalisé type FEC**             | US-O-21             |
| SC-BO-30 | Immobilisations         | Registre, amortissement automatique, cessions                                           | US-O-22             |
| SC-BO-31 | Provisions              | Calcul mensuel (1 % sain + catégories), validation, ajustements justifiés               | US-O-23             |

### 3.8 Recouvrement

| ID       | Écran                      | Contenu clé & actions                                                              | Stories principales |
| -------- | -------------------------- | ---------------------------------------------------------------------------------- | ------------------- |
| SC-BO-32 | File des impayés           | Escalade en cours, ancienneté, **scoring indicatif**, prochaines actions           | US-O-24             |
| SC-BO-33 | Actions de relance         | Appels scriptés, lettres, visites — tracées                                        | US-O-25             |
| SC-BO-34 | Contentieux                | Dossier (chronologie, huissier, frais par produit), passage J+30                   | US-O-26, US-O-29    |
| SC-BO-35 | Rééchelonnement            | Proposition, comité, apport obligatoire, compteur (1 max)                          | US-O-27             |
| SC-BO-36 | Caution & groupe solidaire | Mobilisation J+21, notifications garants                                           | US-O-28             |
| SC-BO-37 | Garanties & réalisation    | Cycle mise en demeure → évaluation → vente, répartition solde/surplus              | US-O-30             |
| SC-BO-38 | Radiation                  | Proposition, comité (double validation), hors bilan, recouvrements après radiation | US-O-31             |

### 3.9 Reporting

| ID       | Écran                         | Contenu clé & actions                                                                        | Stories principales |
| -------- | ----------------------------- | -------------------------------------------------------------------------------------------- | ------------------- |
| SC-BO-39 | KPI portefeuille              | PAR 30/90, recouvrement, encours, rentabilité — ventilable (période, agence, produit, agent) | US-O-34             |
| SC-BO-40 | Rapport consolidé siège       | Consolidation multi-agences, écarts inter-agences                                            | US-O-36             |
| SC-BO-41 | États réglementaires (LCB-FT) | DOS, exports conformes, vigilance (ratios BCEAO en v2)                                       | US-O-37             |
| SC-BO-42 | Rapports programmés           | Planification, diffusion, archive                                                            | US-O-38             |
| SC-BO-43 | Exports & BI                  | Excel/CSV/PDF, API de données pour BI externe                                                | US-O-39             |
| SC-BO-44 | Performance sociale           | Portée, % femmes, réclamations, transparence                                                 | US-O-40             |

### 3.10 Administration opérateur

> Ces écrans constituent le **portail self-service opérateur** (décision actée — voir
> [multi-tenant.md](multi-tenant.md) §7.3) : l'opérateur gère lui-même utilisateurs,
> branding, paramètres et facturation.

| ID       | Écran                               | Contenu clé & actions                                                             | Stories principales       |
| -------- | ----------------------------------- | --------------------------------------------------------------------------------- | ------------------------- |
| SC-BO-45 | Utilisateurs, groupes & permissions | Comptes, rôles, groupes, permissions (actions × modules), validation hiérarchique | US-P-12                   |
| SC-BO-46 | Paramètres du tenant                | Devises, langues, plafonds, taux, feature flags, branding                         | US-P-13, US-P-14, US-P-17 |
| SC-BO-47 | Notifications                       | Modèles, canaux (SMS/WhatsApp), campagnes, journal d'envoi, coûts par agence      | notifications             |
| SC-BO-48 | Conformité & sécurité               | Gel des avoirs, alertes LCB-FT, DOS, audit trail                                  | security                  |
| SC-BO-49 | Facturation opérateur               | Facture, consommation (SMS/transactions), paiement, statuts                       | US-P-19 → 21              |

---

## 4. Espace client (web + mobile) — `SC-CL-*`

| ID       | Écran                              | Contenu clé & actions                                                                                                       | Stories principales                |
| -------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| SC-CL-01 | Inscription en ligne               | Compte prospect, agence par zone (modifiable), upload pièces + OCR, contrôle gel des avoirs                                 | US-C-01 → 04                       |
| SC-CL-02 | Connexion / réinitialisation       | Mot de passe, lien/code à usage unique, OTP actions sensibles                                                               | US-C-09                            |
| SC-CL-03 | Tableau de bord client             | Solde, encours, prochaines échéances, alertes, notifications                                                                | US-C-10                            |
| SC-CL-04 | Échéancier & historique            | Échéancier complet, historique des paiements, reçus                                                                         | US-C-10                            |
| SC-CL-05 | Documents                          | Contrats, reçus, relevés, validité des pièces                                                                               | US-C-10, document-management       |
| SC-CL-06 | Simulation de crédit               | Montant, durée, taux, frais, TEG/TAEG, échéancier prévisionnel                                                              | US-C-12                            |
| SC-CL-07 | Demande de crédit en ligne         | Choix produit, justificatifs uploadés, **pré-qualification indicative**, assurance, **consentement tracé**, suivi du statut | US-C-13 → 17, US-C-22              |
| SC-CL-08 | Paiements                          | Remboursement d'échéance, dépôt d'épargne, virement, transfert interne (mobile money/carte)                                 | US-C-30, US-C-31, US-C-35, US-C-36 |
| SC-CL-09 | Remboursement anticipé & moratoire | Recalcul des intérêts, demande de suspension                                                                                | US-C-33, US-C-34                   |
| SC-CL-10 | Réclamations & demandes            | Tickets, suivi, délais, statut                                                                                              | client-portal §4                   |
| SC-CL-11 | Profil                             | Coordonnées (OTP), pièces d'identité, agence, préférences de notification                                                   | US-C-11                            |

---

## 5. Mobile agent (Flutter) — `SC-MO-*`

| ID       | Écran                      | Contenu clé & actions                                                         | Stories principales |
| -------- | -------------------------- | ----------------------------------------------------------------------------- | ------------------- |
| SC-MO-01 | Connexion                  | Identifiant + OTP, verrouillage                                               | US-P-12             |
| SC-MO-02 | Tournées & prospects       | Liste des prospects de la zone, création, upload pièces (hors-ligne)          | US-C-01, US-C-02    |
| SC-MO-03 | Encaissements (hors-ligne) | Échéance, épargne, cotisation tontine — file d'attente, synchronisation, reçu | US-O-02, US-C-30    |
| SC-MO-04 | Recouvrement terrain       | Plan d'action, relances, visites, résultats — tracés                          | US-O-25, US-C-37    |
| SC-MO-05 | Consultation client        | Fiche client, échéancier, historique (hors-ligne)                             | US-C-10             |
| SC-MO-06 | Synchronisation            | État de la file, conflits, confirmation des reçus                             | integrations §2.3   |
| SC-MO-07 | Notifications              | Relances, statuts, alertes                                                    | notifications       |

---

## 6. Desktop opérateur (Flutter) — `SC-DK-*`

| ID       | Écran               | Contenu clé & actions                                     | Stories principales       |
| -------- | ------------------- | --------------------------------------------------------- | ------------------------- |
| SC-DK-01 | Caisse & opérations | Saisie rapide d'opérations, multidevise, plafonds         | US-O-02, US-O-03, US-O-07 |
| SC-DK-02 | Clôture de journée  | Comptage par coupures, écarts (procédure de contrôle), PV | US-O-08 → 11              |
| SC-DK-03 | Rapports hors-ligne | États du jour, PV de caisse, recouvrement                 | US-O-32 → 34              |
| SC-DK-04 | Synchronisation     | File d'attente, état, reprise                             | integrations §2.3         |

---

## 7. Console plateforme — `SC-PF-*`

| ID       | Écran                  | Contenu clé & actions                                                                                                                        | Stories principales   |
| -------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| SC-PF-01 | Connexion super admin  | Accès sécurisé (OTP)                                                                                                                         | US-P-25               |
| SC-PF-02 | Liste des opérateurs   | États (essai, actif, suspendu), KPI d'usage, recherche                                                                                       | US-P-25               |
| SC-PF-03 | Création d'un tenant   | Demande, validation (onboarding hybride), provisionnement                                                                                    | US-P-01               |
| SC-PF-04 | Wizard d'onboarding    | 10 étapes (identité, devises/langues, structure, profils, produits, financier, intégrations, branding, utilisateurs, import) — sauvegardable | US-P-02 → 10          |
| SC-PF-05 | Mise en production     | Recette → actif, démarrage facturation                                                                                                       | US-P-11               |
| SC-PF-06 | Supervision            | KPI par opérateur, alertes, mises à jour plateforme, **bascule vers base dédiée** (opération technique v2)                                   | US-P-25, US-P-27 (v2) |
| SC-PF-07 | Facturation plateforme | Factures émises, statuts, suspension/réactivation                                                                                            | US-P-22               |
| SC-PF-08 | Support                | Tickets, accès limité et tracé aux tenants                                                                                                   | US-P-26               |

---

## 8. Récapitulatif

| Application                  | Nb écrans     | Stories couvertes                                      |
| ---------------------------- | ------------- | ------------------------------------------------------ |
| Back-office web (SC-BO-*)    | 49            | US-C (validation), US-O (quasi totalité), US-P-12 → 21 |
| Espace client (SC-CL-*)      | 11            | US-C-01 → 17, US-C-22, US-C-30 → 36                    |
| Mobile agent (SC-MO-*)       | 7             | US-C-01/02/10/30/37, US-O-02/25                        |
| Desktop opérateur (SC-DK-*)  | 4             | US-O-02/03/07/08 → 11/32 → 34                          |
| Console plateforme (SC-PF-*) | 8             | US-P-01 → 11, US-P-22, US-P-25, US-P-26                |
| **Total**                    | **79 écrans** | 112 stories                                            |

> 💡 Ces 79 écrans sont le point de départ de la **maquette** (web + mobile) et du découpage
> frontend (Next.js pour le web et la console, Flutter pour mobile/desktop). Le menu
> dynamique ([actors.md](actors.md) §6) filtre l'affichage par rôle : un même écran sert
> plusieurs rôles avec des données scopées.
