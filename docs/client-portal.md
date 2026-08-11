# Espace client & Self-service

## 1. Vue d'ensemble

Le client n'est pas un utilisateur interne : il dispose d'un **espace personnel** sur le web
et l'app mobile (voir [Acteurs & Accès](actors.md)). Cet espace lui permet de consulter ses
informations, de faire des demandes et, selon les produits, de **souscrire en ligne**
(décision actée : souscription configurable par produit/opérateur — voir
[Produits](products.md), §9).

## 2. Accès & sécurité

- **Compte client** créé par l'IMF (au moment du KYC) ou via **inscription en ligne**
  (avec vérification d'identité renforcée — voir [Sécurité](security.md)) ;
- **Authentification** : mot de passe + possibilité d'OTP (SMS) pour les actions sensibles ;
- **Deux niveaux de compte** :
  - **Client individuel** : accès à ses propres contrats ;
  - **Client membre de groupe / tontine** : accès aux informations du groupe le concernant
    (échéancier du groupe, cotisations) ;
- **Délégation** : un membre de la famille ou un mandataire peut être autorisé (tracé).

## 3. Consultation

| Rubrique          | Contenu                                                                        |
| ----------------- | ------------------------------------------------------------------------------ |
| Solde & positions | Encours de crédit, solde d'épargne, cotisations tontine                        |
| Échéancier        | Prochaines échéances, montant total dû, historique des paiements               |
| Historique        | Opérations passées (remboursements, dépôts, retraits)                          |
| Documents         | Reçus, contrats, relevés (voir [Gestion documentaire](document-management.md)) |
| Profil            | Coordonnées, pièces d'identité (validité), demande de mise à jour              |

## 4. Demandes en ligne

Le client peut **créer et suivre des demandes** sans se déplacer :

- demande de **crédit** (si la souscription en ligne est activée pour le produit) ;
- demande de **retrait d'épargne** (avec préavis si le produit l'exige) ;
- demande de **rééchelonnement** ;
- **réclamations** (ticket — suivi, délais, statut) ;
- demande de **certificat / relevé** officiel.

Chaque demande suit un workflow, est affectée à un agent, et le client reçoit les
**notifications** d'avancement (voir [Notifications](notifications.md)).

## 5. Souscription en ligne (configurable)

Décision actée : la souscription en ligne est **activée par produit et par opérateur**
([Produits](products.md), §9). Pour les produits éligibles :

```
Inscription / connexion → Choix du produit → Simulation (montant, durée, taux, échéances)
→ Documents (upload KYC) → Engagement (e-signature) → Évaluation automatique (pré-qualification)
→ Dossier transmis à l'agence → Suivi du statut → Décision → Décaissement (au guichet ou mobile money)
```

- la **simulation** est transparente : taux, frais, TEG/TAEG affichés (protection du
  client) ;
- la **pré-qualification** est indicative (support à la décision — pas de scoring
  automatique, voir [Cycle de vie client](client-lifecycle.md), §12) ;
- la décision finale reste **humaine** (agent + comité selon les délégations).

## 6. Paiements & opérations

Selon l'opérateur et le produit, le client peut effectuer depuis son espace
(**remboursement + dépôt d'épargne dès la v1** — décision actée, voir §8) :

- **remboursement d'échéance** (mobile money, carte, virement — voir
  [Intégrations](integrations.md)) ;
- **dépôt d'épargne** en ligne (selon produit) ;
- **cotisation de tontine** (si la tontine est en autogestion supervisée — voir
  [Produits](products.md), §10).

Chaque paiement en ligne génère l'opération de caisse / écriture correspondante
(voir [Trésorerie](cash-management.md) et [Comptabilité](accounting.md)).

## 7. Règles & permissions

- Le client voit **uniquement ses propres données** (isolation stricte, multi-tenant —
  voir [Multi-tenant](multi-tenant.md)) ;
- les actions sensibles (retrait, modification de coordonnées bancaires) passent par
  **double vérification** (OTP) ;
- tout est **tracé** (audit trail — voir [Sécurité](security.md)) ;
- le **parcours mobile** est optimisé hors-ligne pour la consultation (voir
  [Intégrations](integrations.md)).

## 8. Décisions actées

| #   | Décision                                               | Détail d'implémentation                                                                                                                                                                  |
| --- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Inscription en ligne dès la v1**                     | Un prospect peut **s'inscrire en ligne** (identité + upload des pièces) ; le dossier est transmis à l'agence pour **validation KYC** avant activation du compte.                         |
| 2   | **Remboursement + dépôt d'épargne en ligne dès la v1** | Les deux actions de paiement en ligne sont disponibles selon les produits éligibles (mobile money, carte, virement — voir [Intégrations](integrations.md)).                              |
| 3   | **Justificatifs dématérialisés acceptés**              | Les **justificatifs de revenus uploadés** (scan/photo) sont acceptés dans les demandes en ligne, avec **vérification à l'agence** (voir [Gestion documentaire](document-management.md)). |
| 4   | **Agence imposée, modifiable**                         | L'agence de rattachement est **déterminée par la zone** du client à l'inscription ; un **transfert d'agence** reste possible avec validation (et respect du scopage des données).        |
