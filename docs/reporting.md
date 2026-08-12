# Tableaux de bord & Reporting

> **✅ Sprint 14–15 livré** (US-O-33 → 36 — [backlog.md](backlog.md) SP15-T2) :
> KPIs portefeuille (encours, crédits actifs, décaissements, épargne, clients),
> rapport consolidé siège avec ventilation par structure et détection des
> écarts inter-agences, rapport réglementaire LCB-FT (alertes, déclarations,
> gel des avoirs), performance sociale (portée, KYC, canaux) et rapports
> programmés (définitions + runs archivés + export CSV). Implémentation :
> `apps/api/src/reporting/service.ts`, routes `/api/v1/reporting/*` (gates
> `reporting.lire` / `exporter` / `configurer`), écran `/bo/reporting`,
> migration 0013 (colonnes `periodicity`, `next_run_at`, `enabled`, `format`
> sur `report_definitions`). Les alertes de seuil (décision §9-3) restent à
> brancher sur le moteur de notifications.
>
## 1. Vue d'ensemble

Le reporting est la « tour de contrôle » de chaque acteur : il transforme les données
opérationnelles (crédits, épargne, tontines, caisse, recouvrement, prospects) en
indicateurs décisionnels. Décision actée : **Reporting avancé (BI)** dès la v1
(voir [Produit & Vision](product.md), §8) — requêtes ad hoc, tableaux croisés,
KPI opérationnels et financiers (les ratios réglementaires sont prévus en v2 — voir §9).

Les données proviennent de tous les modules : [Trésorerie](cash-management.md),
[Comptabilité](accounting.md), [Recouvrement](collections.md),
[Cycle de vie client](client-lifecycle.md), [Produits](products.md).

## 2. Tableaux de bord par rôle

Chaque profil voit un tableau de bord adapté à ses objectifs (menu dynamique — voir
[Acteurs & Accès](actors.md)) :

| Rôle                  | Priorités affichées                                                 |
| --------------------- | ------------------------------------------------------------------- |
| DG / Directeur        | Vue consolidée groupe : portefeuille, PAR, rentabilité, agences     |
| Chef d'agence         | Objectifs de l'agence : production, recouvrement, caisse, équipe    |
| Responsable de crédit | Pipeline des demandes, décisions en attente, portefeuille à risque  |
| Chargé de crédit      | Son portefeuille : échéances du jour, impayés, prospects à relancer |
| Caissier              | Caisse : opérations du jour, clôture, écarts, dépôts à faire        |
| Comptable             | Balance, comptes de transit, provisions, rapprochements             |
| Client                | Son espace personnel (voir [Espace client](client-portal.md))       |

## 3. Indicateurs financiers (KPI)

| Famille      | Indicateur                    | Définition                                                  |
| ------------ | ----------------------------- | ----------------------------------------------------------- |
| Portefeuille | Encours                       | Capital restant dû total                                    |
|              | Nombre de crédits actifs      | Contrats en cours                                           |
|              | Décaissements (mois)          | Montants décaissés sur la période                           |
| Qualité      | PAR 30 / PAR 90               | Portefeuille à risque (voir [Recouvrement](collections.md)) |
|              | Taux de recouvrement          | Recouvré ÷ exigible                                         |
| Rentabilité  | Rendement du portefeuille     | Produits d'intérêts ÷ encours moyen                         |
|              | Marge nette                   | Produits − charges (par produit, par agence)                |
|              | ROA                           | Résultat net ÷ actif moyen                                  |
| Efficience   | Autosuffisance opérationnelle | Produits d'exploitation ÷ charges d'exploitation            |
|              | Coût par client               | Charges ÷ nombre de clients actifs                          |
| Épargne      | Encours d'épargne             | Dépôts des clients (par produit)                            |
|              | Taux de mobilisation          | Épargne ÷ actif total                                       |

## 4. Indicateurs opérationnels & sociaux

**Pipeline & production** : prospects créés (par source, par agent), taux de conversion
prospect → client, délais du pipeline (KYC, comité, décaissement), campagnes en cours
(voir [Cycle de vie client](client-lifecycle.md)).

**Activité** : opérations de caisse par jour/agence, écarts de caisse, transferts en
attente, demandes en file d'approbation.

**Performance sociale** (référentiels type CERISE SPI / Mix Market) — **livrée dès la v1**
(décision actée — voir §9) :

| Indicateur           | Exemple                                                        |
| -------------------- | -------------------------------------------------------------- |
| Portée               | Nombre de clients actifs, % de femmes, clients ruraux          |
| Pauvreté             | % de clients sous le seuil de pauvreté (si mesuré)             |
| Protection du client | Taux de réclamations, délai de traitement                      |
| Transparence         | Tarification affichée, % de contrats avec information complète |

## 5. Reporting réglementaire

La plateforme fournit des **états réglementaires paramétrables** (préparés par opérateur) :

- **États de synthèse** : bilan et compte de résultat normalisés ;
- **Déclarations LCB-FT** : tableau des opérations suspectes déclarées, seuils de
  vigilance, gel des avoirs (voir [Sécurité](security.md)) ;
- **Exports conformes** aux formats demandés par l'autorité de tutelle (CSV, Excel, PDF).

> Les **ratios prudentiels** (ex. exigences BCEAO : capital minimum, couverture du risque,
> liquidité) sont prévus en **v2** (décision actée — voir §9) : le moteur de ratios
> configurable viendra après le reporting opérationnel.

## 6. Rapports programmés & diffusion

- **Planification** : rapports quotidiens, hebdomadaires, mensuels (envoi automatique) ;
- **Canaux** : email, partage sécurisé, impression ;
- **Destinataires** : par rôle ou par utilisateur (voir [Acteurs & Accès](actors.md)) ;
- **Historique** : chaque rapport généré est archivé (horodaté, avec les paramètres) ;
- **Alertes de seuil dès la v1** (décision actée — voir §9) : dépassement de PAR (ex. > 5 %),
  caisse bloquée, transfert non réceptionné, clôture non faite… notifiées automatiquement
  aux rôles concernés via le moteur de [Notifications](notifications.md).

## 7. BI & requêtes ad hoc

- **Tableaux croisés dynamiques** (dimensions : période, agence, produit, agent, statut) ;
- **Requêtes ad hoc** sur un périmètre de données autorisé (scopage par structure et par
  rôle — voir [Acteurs & Accès](actors.md)) ;
- **Filtres & indicateurs personnalisés** par utilisateur ;
- **Exports** : Excel, CSV, PDF, et **API de données** (voir [Intégrations](integrations.md))
  permettant à l'opérateur de brancher son propre BI externe (Power BI, Metabase…) —
  décision actée : reporting intégré + API d'export (voir §9).

## 8. Règles & permissions

- Chaque rapport respecte le **scopage des données** (un chef d'agence ne voit que son
  agence) et les **permissions par module** (`reporting.lire`, `reporting.exporter`,
  `reporting.configurer`) ;
- Les **données sensibles** (salaires, données personnelles) sont masquées selon le rôle
  (voir [Sécurité](security.md)) ;
- **Rétention** : les rapports archivés suivent la politique de conservation des données.

## 9. Décisions actées

| #   | Décision                                      | Détail d'implémentation                                                                                                                                                             |
| --- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Reporting intégré + API d'export**          | Tableaux de bord, requêtes ad hoc et exports intégrés en v1 ; une **API de données** (voir [Intégrations](integrations.md)) permet à l'opérateur de brancher son propre BI externe. |
| 2   | **Ratios prudentiels en v2**                  | Le reporting opérationnel est prioritaire en v1 ; le **moteur de ratios réglementaires configurable** (type BCEAO) est prévu en v2.                                                 |
| 3   | **Alertes de seuil dès la v1**                | PAR > seuil, caisse bloquée, transfert en retard, clôture manquante… notifiés automatiquement aux rôles concernés via le moteur de [Notifications](notifications.md).               |
| 4   | **Performance sociale en v1**                 | Indicateurs sociaux (portée, % de femmes, réclamations, transparence) livrés dès la v1, en complément des indicateurs financiers.                                                   |
| 5   | **Rapport consolidé multi-agences dès la v1** | Vue consolidée automatique au **niveau siège** (portefeuille, caisse, comptes) avec **ventilation par agence** et détection des écarts inter-agences.                               |
