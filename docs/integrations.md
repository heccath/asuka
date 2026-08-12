# Intégrations & API

> **✅ Sprint 17 livré** (US-P-07 → 10 — [backlog.md](backlog.md) SP17) :
> socle des connecteurs (migration 0015) — catalogue `integration_providers`
> (Wave, Orange Money, MTN MoMo, agrégateur, banque, SMS, SMTP), configurations
> par opérateur `integration_configs` avec **secrets chiffrés AES-256-GCM**,
> cycle **sandbox → tested → active** (la mise en production exige un test
> sandbox validé — §7), et imports de migration initiale `import_jobs` /
> `import_errors` avec **contrôle qualité ligne à ligne** (aucune ligne invalide
> importée, rapport fourni — §6). API : `/api/v1/integrations/*` et
> `/api/v1/imports/*`. Les vrais connecteurs s'injectent via l'interface
> `IntegrationClient` (même pattern que `NotificationSender`).

## 1. Vue d'ensemble

La plateforme s'intègre à l'écosystème financier de chaque opérateur. Décisions actées
(voir [Produit & Vision](product.md), §8) :

- **Mobile money + banque dès la v1** (configurable par opérateur) ;
- **Hors-ligne essentiel** pour le terrain (synchronisation différée).

Ce document couvre : les paiements électroniques, les connecteurs bancaires, les SMS,
les API publiques et les imports/exports de données.

## 2. Mobile money

### 2.1 Fournisseurs cibles (Afrique)

| Fournisseur                 | Zones typiques                         | Type d'API                |
| --------------------------- | -------------------------------------- | ------------------------- |
| Orange Money                | Afrique de l'Ouest/Centrale            | Collection + Disbursement |
| MTN Mobile Money (MoMo)     | Afrique de l'Ouest/Centrale, Est       | Collection + Disbursement |
| Wave                        | Sénégal, Côte d'Ivoire, Bénin, Burkina | Collection + Disbursement |
| M-Pesa                      | Afrique de l'Est                       | Collection + Disbursement |
| Moov Money, Celtiis, autres | Selon pays                             | Collection + Disbursement |

### 2.2 Cas d'usage

- **Encaissements** : remboursement d'échéance, dépôt d'épargne, cotisation tontine
  (initiés par l'agent, le caissier ou le client en ligne — voir
  [Espace client](client-portal.md)) ;
- **Décaissements** (actés dès la v1 — voir §8) : décaissement de crédit, retrait
  d'épargne, versement de tontine ;
- **Vérification de compte** : contrôle du numéro de téléphone avant paiement.

### 2.3 Architecture d'intégration

- **Agrégateur de paiements** en v1 (décision actée — voir §8) : une seule intégration
  et un seul contrat pour couvrir plusieurs opérateurs de télécom ; des **connexions
  directes** restent possibles pour les cas particuliers ;
- **Mode hors-ligne** : les paiements initiés sans réseau sont enregistrés en attente et
  **confirmés à la synchronisation** (idempotence, pas de double débit) ;
- **Webhooks** : confirmation de transaction en temps réel ;
- **Réconciliation** : les transactions reçues sont rapprochées des opérations internes
  (comptes de transit — voir [Trésorerie](cash-management.md)) ;
- **Sécurité** : signatures de requêtes, secrets par fournisseur, logs complets
  (voir [Sécurité](security.md)).

### 2.4 Configuration par opérateur

- Liste des **fournisseurs actifs**, des numéros marchands, des seuils par opération ;
- mapping **produit → fournisseur accepté** (ex. tel produit remboursable via Wave uniquement) ;
- **frais** de transaction (qui les supporte : client, IMF) et écritures associées.

## 3. Banque

- **Virements entrants** dès la v1 (décision actée — voir §8) : remboursement par
  virement bancaire accepté et **rapproché automatiquement** (selon les banques
  partenaires) ;
- **Virements** : SEPA, SWIFT, virements locaux (via API ou fichiers) ;
- **Rapprochement bancaire** : import des relevés (CSV, OFX, API bancaire) — voir
  [Trésorerie](cash-management.md) §7 ;
- **Dépôts / retraits** : édition des bordereaux, suivi ;
- **Prêts bancaires de l'IMF** : décaissements et remboursements de la ligne de crédit.

## 4. SMS & communications

- **Passerelles SMS** : multi-fournisseurs avec bascule automatique, rapports de
  livraison (voir [Notifications](notifications.md)) ;
- **Email** : service d'envoi transactionnel (reçus, relevés) ;
- **Push mobile** : notifications des applications web/mobile.

## 5. API de la plateforme (pour les opérateurs)

- **API REST documentée** (authentification OAuth2, clés API) exposant les modules
  (crédits, épargne, clients, caisse, reporting) — **API interne en v1** (décision
  actée, voir §8) : réservée aux intégrations validées, pas de portail développeur
  public ;
- **Webhooks sortants** : événements (nouvelle échéance, statut de demande, transaction
  confirmée) notifiés aux systèmes de l'opérateur ;
- **Cas d'usage** : portail de l'opérateur, intégration comptable externe, outils BI
  externes (voir [Reporting](reporting.md)), applications partenaires.

## 6. Imports / Exports de données

- **Migration initiale** : import des clients, contrats, historiques (modèles Excel/CSV,
  validation des données avant import) ;
- **Exports** : clients, échéanciers, opérations, états comptables (CSV, Excel, PDF) ;
- **Règles** : traçabilité des imports (qui, quand, fichier), contrôle qualité,
  limites de volume.

## 7. Règles transverses

- **Configuration par opérateur** : chaque intégration est activée/paramétrée au niveau de
  l'opérateur (voir [Multi-tenant](multi-tenant.md)) ;
- **Sandbox par défaut** : les environnements de test précèdent toute mise en production ;
- **Monitoring** : taux de réussite, latence, alertes en cas d'échec (voir
  [Reporting](reporting.md)) ;
- **Continuité** : en cas d'indisponibilité d'un fournisseur, bascule sur un autre canal
  ou file d'attente.

## 8. Décisions actées

| #   | Décision                                   | Détail d'implémentation                                                                                                                              |
| --- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Agrégateur de paiements**                | Une seule intégration/contrat couvre plusieurs opérateurs de télécom (mobile money) en v1 ; connexions directes possibles pour les cas particuliers. |
| 2   | **Décaissement mobile money dès la v1**    | Le décaissement de crédit (et retrait d'épargne) peut être versé par mobile money selon le produit/l'opérateur, en plus du guichet.                  |
| 3   | **API interne documentée**                 | API REST documentée (OAuth2, clés API) disponible dès la v1 mais **réservée aux intégrations validées** ; portail développeur public en v2.          |
| 4   | **Virements bancaires entrants dès la v1** | Remboursement par virement bancaire accepté et **rapproché automatiquement** (selon les banques partenaires de l'opérateur).                         |
