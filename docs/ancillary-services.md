# Micro-assurance & Services annexes

## 1. Vue d'ensemble

Au-delà du crédit et de l'épargne, de nombreuses IMF proposent des **services annexes** qui
fidélisent les clients, sécurisent le portefeuille et diversifient les revenus. Ce document
couvre la **micro-assurance** (prioritaire) puis les **transferts d'argent** et le
**paiement de factures**.

## 2. Micro-assurance

### 2.1 Produits typiques

| Produit                              | Couverture                                                | Prime                                     |
| ------------------------------------ | --------------------------------------------------------- | ----------------------------------------- |
| **Assurance crédit / décès**         | Solde du crédit remboursé en cas de décès ou d'invalidité | % du montant décaissé (souvent 0,5 à 1 %) |
| **Assurance épargne**                | Solde d'épargne majoré en cas de décès                    | % des dépôts                              |
| **Assurance maladie**                | Frais de santé (hospitalisation, consultations)           | Cotisation périodique                     |
| **Assurance vie / épargne retraite** | Capital ou rente                                          | Cotisation périodique                     |

### 2.2 Modèle de distribution

L'IMF est **distributeur** : elle souscrit auprès d'une **compagnie d'assurance partenaire**
(ou d'une institution mutualiste) et commercialise les produits à ses clients. La plateforme
gère la relation des trois côtés :

- **Côté client** : adhésion, attestation, déclaration de sinistre, suivi ;
- **Côté IMF** : collecte des primes, gestion du portefeuille assuré, commissions ;
- **Côté assureur** : envoi des **bordereaux de primes** (échanges manuels par défaut en
  v1) et réception des décisions de sinistres — une **API générique ouverte** est prévue
  pour connecter un assureur partenaire directement (décision actée — voir §6).

### 2.3 Cycle de vie d'un contrat d'assurance

```
Adhésion (lors du crédit ou à la demande) → Prime (collectée à la souscription ou périodique)
→ Attestation délivrée → Suivi (échéances de prime) → Sinistre (déclaration, dossier, décision)
→ Indemnisation (versée au client ou solde du crédit apuré) → Renouvellement / clôture
```

- **Assurance crédit liée** : automatique à l'octroi du crédit ; la **prime est
  configurable par produit** (prélèvement sur le décaissement par défaut, ou financée par
  l'IMF — décision actée, voir §6) ; le **sinistre décès** apure automatiquement le solde
  du crédit ;
- **Déclaration de sinistre** : pièces (certificat de décès, rapport médical), délais,
  suivi du dossier, décision (acceptée/refusée) ;
- **Comptabilité** : primes en produits (ou comptes de tiers selon le modèle), sinistres et
  commissions suivis séparément (voir [Comptabilité](accounting.md)) ;
- **Rapports** : portefeuille assuré, primes collectées, sinistres, ratios
  (voir [Reporting](reporting.md)).

### 2.4 Configuration par opérateur

- Produits d'assurance, compagnies partenaires, **taux de prime par produit de crédit**,
  seuils de couverture, canaux de déclaration.

## 3. Transferts d'argent

- **Transfert local** (dès la v1 — décision actée, voir §6) : entre clients de la même
  IMF (débit + crédit de comptes, avec commission) ;
- **Transfert national / international** : via partenaires (mobile money, opérateurs de
  transfert, correspondants bancaires) ;
- **Paiement** (commission) : supporté par l'expéditeur ou le destinataire, paramétrable ;
- **Sécurité** : vérification d'identité du bénéficiaire, seuils, **vigilance LCB-FT**
  (voir [Sécurité](security.md)) ;
- **Cash-in / cash-out** : l'IMF peut servir de point de distribution (encaissement/
  décaissement via caisse — voir [Trésorerie](cash-management.md)).

## 4. Paiement de factures (utilities)

- **Paiement de factures** (électricité, eau, téléphone, école) pour le compte des
  clients, avec **commission** ;
- **Partenaires** : conventions avec les fournisseurs, fichiers de factures, API de
  confirmation ;
- **Traçabilité** : reçus, rapprochement avec le fournisseur, comptabilité.

## 5. Priorisation v1 / v2

| Service                                 | Priorité | Commentaire                                           |
| --------------------------------------- | -------- | ----------------------------------------------------- |
| Assurance crédit/décès liée au crédit   | **v1**   | Protège le portefeuille, très répandu                 |
| Assurance épargne                       | v2       | Simple à ajouter une fois l'assurance crédit en place |
| Transferts internes (clients → clients) | **v1**   | Décision actée (voir §6)                              |
| Transferts externes                     | v2       | Dépend des partenariats                               |
| Paiement de factures                    | v2       | Dépend des conventions fournisseurs                   |

## 6. Décisions actées

| #   | Décision                                       | Détail d'implémentation                                                                                                                                                                  |
| --- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Partenaire assureur : manuel + API ouverte** | Échanges **manuels (bordereaux)** par défaut en v1 ; une **API générique** est prévue pour connecter directement une compagnie d'assurance partenaire (souscription, primes, sinistres). |
| 2   | **Prime d'assurance configurable par produit** | Règle de financement de la prime paramétrable par produit/opérateur ; **prélèvement sur le décaissement par défaut** (transparence client).                                              |
| 3   | **Transferts internes dès la v1**              | Transfert compte à compte entre clients de la même IMF (débit + crédit, commission configurable) livré en v1.                                                                            |
| 4   | **Commissions suivies globalement en v1**      | Les commissions des services annexes sont suivies au niveau global en v1 ; la **ventilation par agence** est prévue en v2.                                                               |
