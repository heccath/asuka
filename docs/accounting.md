# Comptabilité

> **✅ Sprint 10–11 livré** (US-O-14 → 18, 21 — [backlog.md](backlog.md) SP10-11) :
> postage automatique depuis les opérations (caisse, crédit, épargne, transferts),
> journal + contre-passation + saisie manuelle + balance, rapprochement bancaire
> (import CSV + lettrage), états financiers (bilan, résultat) et export FEC.
> Implémentation : `apps/api/src/accounting/service.ts`, routes
> `/api/v1/accounting/*`, écran `/bo/comptabilite`, migration 0011 + seed 0006
> (plan comptable provisionné pour tous les tenants).
>
> **✅ Sprint 12–13 livré** (US-O-19/20/22/23 — [backlog.md](backlog.md) SP12-13) :
> clôture mensuelle souple + réouverture contrôlée, clôture annuelle avec
> à-nouveaux (journal `a_nouveaux`, exercice verrouillé), immobilisations avec
> amortissement automatique (linéaire / dégressif UEMOA) et cessions, provisions
> mensuelles (1 % sain + catégories de risque) avec dotation/reprise
> comptabilisée et ajustements justifiés. Implémentation :
> `apps/api/src/accounting/closing.ts`, routes `/api/v1/accounting/periods`,
> `/assets`, `/provisions`, migration 0012, onglets Clôtures / Immobilisations /
> Provisions de l'écran `/bo/comptabilite`.
>
> **Socle vs cible** : les comptes par défaut par produit (analytique §8.2)
> seront paramétrés avec le plan comptable analytique ; le rapprochement
> automatique des relevés mobile money / banque en temps réel reste à brancher
> avec les intégrations de paiement (US-C-31).

## 1. Vue d'ensemble

La plateforme intègre une **comptabilité en partie double** : chaque opération métier
(échéance encaissée, décaissement de crédit, dépôt d'épargne, frais, transfert de caisse…)
génère **automatiquement** les écritures comptables correspondantes. Le comptable ne saisit
pas les opérations : il **contrôle**, **corrige** et **valide** les écritures.

Objectifs :

- un **état financier fiable en temps réel** (bilan, compte de résultat) ;
- la **traçabilité** de chaque flux (de l'opération à l'écriture) ;
- la conformité au **SYSCOHADA** (référentiel comptable OHADA, largement utilisé par les IMF
  de la zone) — configurable pour les autres référentiels.

## 2. Plan comptable

### 2.1 Classes SYSCOHADA

| Classe | Intitulé                               | Utilisation typique en microfinance                                                          |
| ------ | -------------------------------------- | -------------------------------------------------------------------------------------------- |
| 1      | Comptes de ressources durables         | Capital, réserves, emprunts, fonds de dotation                                               |
| 2      | Comptes d'actif immobilisé             | Immobilisations, logiciel, agencements                                                       |
| 3      | Comptes de stocks                      | Fournitures, valeurs à recevoir                                                              |
| 4      | Comptes de tiers                       | **Clients débiteurs (crédits)**, clients créditeurs (épargne), personnel, État, fournisseurs |
| 5      | Comptes de trésorerie                  | Caisses (par agence/point de service), banques, comptes de transit                           |
| 6      | Comptes de charges                     | Intérêts servis sur épargne, frais, provisions (dotation)                                    |
| 7      | Comptes de produits                    | **Intérêts sur crédits**, commissions, frais de dossier, pénalités                           |
| 8      | Comptes de résultats hors exploitation | Subventions, dons, résultats exceptionnels                                                   |

Le plan comptable est **pré-chargé** (plan SYSCOHADA complet) et **configurable par
opérateur** : ajout de comptes, masquage, paramétrage des comptes par défaut par produit.

### 2.2 Règles de codification

- Codification à 6 chiffres (SYSCOHADA), extensible par sous-comptes analytiques ;
- **Sous-comptes par agence et par produit** (comptabilité analytique) pour le reporting
  par structure.

## 3. Écritures automatiques

Chaque opération déclenche une **pièce comptable** (journal) avec au moins deux mouvements.
Exemples (simplifiés) :

| Opération                   | Débit                      | Crédit                                                   |
| --------------------------- | -------------------------- | -------------------------------------------------------- |
| Encaissement d'échéance     | Caisse (5xx)               | Client débiteur (4xx) + Intérêts (7xx) + Pénalités (7xx) |
| Décaissement de crédit      | Client débiteur (4xx)      | Caisse (5xx)                                             |
| Dépôt d'épargne             | Caisse (5xx)               | Client créditeur — épargne (4xx)                         |
| Intérêts servis sur épargne | Charges — intérêts (6xx)   | Client créditeur (4xx)                                   |
| Frais de dossier            | Caisse (5xx)               | Produits — frais (7xx)                                   |
| Dotation aux provisions     | Charges — provisions (6xx) | Dépréciation des créances (49xx)                         |
| Transfert entre caisses     | Caisse B                   | Caisse A                                                 |
| Dépôt banque                | Banque                     | Caisse                                                   |

Règles :

- **une opération = une pièce** ; le lien opération ↔ écriture est conservé (audit) ;
- les écritures sont **irréversibles** : toute correction passe par une **contre-passation**
  (nouvelle pièce) validée par un superviseur ;
- la **monnaie** : les écritures sont tenues dans la devise de l'opérateur, avec gestion des
  écarts de change le cas échéant (voir [Multi-tenant](multi-tenant.md)).

## 4. Journaux, grand livre, balance

- **Journaux** : caisse (par caisse), banque, opérations diverses, à-nouveaux ;
- **Grand livre** : toutes les écritures par compte, avec solde ;
- **Balance** : balance générale et balance auxiliaire (clients débiteurs/créditeurs) —
  la balance **doit toujours être équilibrée** (contrôle permanent) ;
- **Écritures de régularisation** : le comptable peut saisir des écritures manuelles
  (amortissements, cessions…) avec contrôle et validation.

## 5. États financiers

- **Bilan** (actif / passif) : généré automatiquement, avec ventilation par agence ;
- **Compte de résultat** : produits (intérêts, commissions, frais) et charges
  (intérêts servis, provisions, frais généraux) ;
- **Tableau des flux de trésorerie** (selon référentiel) ;
- **Annexes** : tableau des immobilisations, des créances par catégorie de risque, des
  engagements hors bilan (voir [Recouvrement & Provisions](collections.md)).

Les états sont **extractibles par période, par agence, par produit** et exportables
(PDF, Excel — voir [Reporting](reporting.md)) ainsi qu'au **format comptable normalisé**
(CSV structuré type FEC) accepté par les cabinets comptables et les outils externes
(décision actée — voir §8).

## 6. Exercice & clôture comptable

- **Exercice** : configurable par opérateur (souvent aligné sur l'année civile ou l'exercice
  social de l'IMF) ;
- **Clôture mensuelle** (obligatoire) : rapprochements, relevés, contrôle des comptes de
  transit, **provisions du mois** (voir [Recouvrement & Provisions](collections.md)),
  arrêté des journaux. **Régime souple** (décision actée — voir §8) : la période clôturée
  est verrouillée par défaut, mais une **réouverture contrôlée** est possible par le chef
  comptable (validation + traçabilité de la réouverture et de la re-clôture) ;
- **Clôture annuelle** : inventaires, amortissements, **à-nouveaux**, affectation du
  résultat ; une clôture annuelle **verrouille** l'exercice (lecture seule).

## 7. Rôles & permissions

- **Comptable** : contrôle, régularisation, clôtures, saisie manuelle ;
- **Chef comptable / directeur financier** : validation des clôtures, supervision ;
- **Caissier / agents** : aucun accès aux écritures (lecture seule de leurs opérations) ;
- Module **Comptabilité** dans la matrice des permissions (voir [Acteurs & Accès](actors.md)).

## 8. Décisions actées

| #   | Décision                                          | Détail d'implémentation                                                                                                                                                                                                    |
| --- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Référentiel générique (plan libre)**            | Plan comptable **libre et configurable** dès la v1 (création/modification de comptes, masquage), avec le plan **SYSCOHADA pré-chargé par défaut**. Les autres référentiels (PCGC, PCEC…) s'appuient sur le même mécanisme. |
| 2   | **Comptabilité analytique par produit dès la v1** | Sous-comptes par **agence et par produit** (crédit, épargne, tontine…) : rentabilité et coûts ventilables par produit dans le reporting (voir [Reporting](reporting.md)).                                                  |
| 3   | **Immobilisations gérées dans la plateforme**     | Module **immobilisations** : registre des immobilisations, **calcul d'amortissement automatique** (linéaire, dégressif), dotations mensuelles, cessions et sorties.                                                        |
| 4   | **Export comptable normalisé dès la v1**          | Export des journaux et balances au **format standard** (CSV structuré type FEC) pour les cabinets comptables et outils externes, en plus des exports Excel/PDF.                                                            |
| 5   | **Clôture mensuelle souple**                      | La période clôturée est verrouillée par défaut ; une **réouverture contrôlée** par le chef comptable est possible (validation, traçabilité, re-clôture obligatoire).                                                       |
