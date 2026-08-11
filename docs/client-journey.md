# Parcours client de bout en bout

## 1. Vue d'ensemble

Ce document raconte le **parcours complet d'un client** sur la plateforme asuka, de
l'inscription en ligne jusqu'à la clôture de sa relation — en intégrant **toutes les
décisions actées** des documents métier. C'est la « lecture unique » du voyage client,
chaque étape renvoyant aux documents de référence.

```
Inscription en ligne → Validation KYC → Activation du compte → Demande de crédit
→ Évaluation → Comité & décision → Signature & octroi → Décaissement
→ Remboursements (échéances) → Gestion des difficultés (si impayé) → Clôture & historique
```

Les documents de référence :

| Document                                       | Rôle dans le parcours                             |
| ---------------------------------------------- | ------------------------------------------------- |
| [Espace client](client-portal.md)              | Parcours en ligne, self-service, paiements        |
| [Cycle de vie client](client-lifecycle.md)     | Pipeline interne (prospect → client), KYC, comité |
| [Sécurité & conformité](security.md)           | OTP, consentement, LCB-FT, conservation           |
| [Gestion documentaire](document-management.md) | Pièces, OCR, validité, archivage                  |
| [Produits](products.md)                        | Catalogue, souscription, produits composés        |
| [Recouvrement](collections.md)                 | Escalade, provisions, rééchelonnement             |
| [Intégrations](integrations.md)                | Mobile money, banque, agrégateur                  |
| [Notifications](notifications.md)              | SMS/WhatsApp/email, relances                      |
| [Services annexes](ancillary-services.md)      | Assurance crédit, transferts                      |

## 2. Étape 1 — Inscription en ligne (prospect)

> **Décisions actées** : inscription en ligne dès la v1 ([client-portal.md](client-portal.md) §8.1) ;
> agence imposée par la zone, modifiable ([client-portal.md](client-portal.md) §8.4).

**Actions du prospect (web ou mobile) :**

1. Création d'un compte prospect : nom, téléphone, pays, **agence déterminée par sa zone**
   (modifiable ensuite avec validation) ;
2. **Upload des pièces d'identité** (CNI, passeport, photo) — un **contrôle de gel des
   avoirs** est effectué à l'envoi (listes sanctionnées, mises à jour automatiques +
   manuelles — [security.md](security.md) §8.4) ;
3. **OCR dès la v1** : la pièce est lue automatiquement pour pré-remplir les données
   d'identité ([document-management.md](document-management.md) §9.1) ;
4. Soumission : le dossier est transmis à l'agence pour **validation KYC**.

**Notifications** : accusé de réception du dossier (SMS + email, voir
[notifications.md](notifications.md)).

## 3. Étape 2 — Validation KYC par l'agence

> **Décisions actées** : OCR avec contrôle humain ([document-management.md](document-management.md) §9.1) ;
> vigilance LCB-FT et gel des avoirs ([security.md](security.md) §8.4).

**Actions de l'agent :**

1. Contrôle de la **complétude du dossier** (pièces obligatoires présentes, lisibles) ;
2. **Vérification humaine de l'OCR** : les données pré-remplies sont validées/corrigées ;
3. **Vigilance LCB-FT** : vérification du prospect (gel des avoirs, seuils de vigilance,
   personne politiquement exposée si applicable) — voir [security.md](security.md) §5 ;
4. Si pièce expirée ou illisible : **demande de renouvellement** au prospect
   (alerte + blocage des opérations sensibles — [document-management.md](document-management.md) §9.2) ;
5. **Validation KYC** : le prospect devient **client qualifié**.

**Déclencheurs de refus** : pièce frauduleuse, présence sur liste de gel, données
incohérentes → dossier refusé, tracé et opposable.

## 4. Étape 3 — Activation du compte & espace client

**Actions de la plateforme :**

1. Création du **compte client** (espace personnel web + mobile) ;
2. Envoi des identifiants sécurisés (premier mot de passe + activation) ;
3. Le client accède à son espace : solde & positions, échéancier, historique, documents,
   profil (voir [client-portal.md](client-portal.md) §3).

> **Décision actée** : **OTP SMS sur toutes les actions sensibles** — la modification des
> coordonnées bancaires, le retrait en ligne et toute action sensible du client passent par
> un code à usage unique ([security.md](security.md) §8.1).

**Documents** : chaque pièce est horodatée, conservée **5 ans après la fin de relation**
([security.md](security.md) §8.3), stockée sur le **stockage objet S3 interne**
([document-management.md](document-management.md) §9.3).

## 5. Étape 4 — Demande de crédit en ligne

> **Décisions actées** : souscription **configurable par produit/opérateur** — guichet ou
> en ligne ([products.md](products.md) §9.1) ; justificatifs dématérialisés acceptés
> ([client-portal.md](client-portal.md) §8.3) ; produits composés natifs
> ([products.md](products.md) §9.3) ; assurance crédit liée, prime configurable
> ([ancillary-services.md](ancillary-services.md) §6.2).

**Pour les produits éligibles à la souscription en ligne :**

1. Choix du **produit** (crédit individuel, groupe, micro-entreprise — éventuellement
   **produit composé** crédit + épargne obligatoire) ;
2. **Simulation transparente** : montant, durée, taux, frais, **TEG/TAEG** affichés,
   échéancier prévisionnel ;
3. **Upload des justificatifs** (revenus, activité — scan/photo acceptés, vérifiés ensuite
   à l'agence) ;
4. **Pré-qualification indicative** (calculs automatiques : capacité, RND, taux
   d'endettement) — **support à la décision, jamais automatique**
   ([client-lifecycle.md](client-lifecycle.md) §12.1) ;
5. **Engagement : consentement tracé** (horodaté + journalisé — [security.md](security.md) §8.2) ;
6. **Souscription à l'assurance crédit** (selon produit) : prime **prélevée sur le
   décaissement par défaut**, configurable ([ancillary-services.md](ancillary-services.md) §6.2) ;
7. Soumission : la demande rejoint le pipeline de l'agence.

**Variante guichet** : pour les produits non éligibles en ligne, la demande est montée par
l'agent dans la même logique (voir [client-lifecycle.md](client-lifecycle.md)).

## 6. Étape 5 — Évaluation (support à la décision)

> **Décisions actées** : support à la décision, décision humaine
> ([client-lifecycle.md](client-lifecycle.md) §12.1) ; garanties : gestion complète
> ([client-lifecycle.md](client-lifecycle.md) §12.2).

1. L'agent complète le dossier : **entretien**, vérification des justificatifs
   (physique ou en ligne) ;
2. Calculs automatiques : **compte d'exploitation**, **RND**, **taux d'endettement**
   (40–50 % cible), synthèse des **5 C du crédit** (caractère, capacité, capital, caution,
   conditions) ;
3. **Garanties** : constitution, valorisation et enregistrement (nantissement, hypothèque,
   caution) gérés dans la plateforme ;
4. Le système émet une **recommandation indicative** ; la décision finale reste **humaine**.

## 7. Étape 6 — Comité de crédit & décision

> **Décisions actées** : délégations de signature + comité
> ([client-lifecycle.md](client-lifecycle.md) §6) ; **double validation + OTP** sur
> l'approbation ([actors.md](actors.md) §9, [security.md](security.md) §8.1).

1. Selon les **délégations** (montant, risque), la demande passe en approbation simple,
   double validation ou **comité de crédit** ;
2. **Approbation** : chaque validation sensible exige une **seconde personne + OTP** ;
3. Décision notifiée au client (SMS/WhatsApp) : acceptée, refusée, ou demande de
   compléments.

## 8. Étape 7 — Signature & octroi

> **Décisions actées** : consentement tracé en v1 ([security.md](security.md) §8.2) — la
> signature est le dernier verrou avant l'octroi ; les modalités de décaissement
> (guichet ou mobile money) sont décidées à l'étape suivante.

1. **Signature du contrat** : consentement cliquable **horodaté et journalisé** (version du
   contrat, terminal) — les contrats signés au guichet sont scannés et rattachés ;
2. **Vérification finale** : pièces à jour (aucune pièce expirée — blocage sinon,
   [document-management.md](document-management.md) §9.2), gel des avoirs, fonds
   disponibles ;
3. **Octroi** : le crédit est actif, l'échéancier est généré.

## 9. Étape 8 — Décaissement

> **Décisions actées** : décaissement **au guichet ou mobile money**
> ([integrations.md](integrations.md) §8.2) ; opérations de caisse et clôture
> ([cash-management.md](cash-management.md)) ; assurance crédit liée
> ([ancillary-services.md](ancillary-services.md) §6.2).

**Deux canaux** (selon produit/opérateur) :

- **Guichet** : opération de caisse (encaissement du contrat, contrôle 2 personnes),
  comptage, reçu numéroté — voir [cash-management.md](cash-management.md) ;
- **Mobile money** : virement via l'**agrégateur de paiements** ([integrations.md](integrations.md) §8.1),
  avec confirmation webhook et rapprochement.

La **prime d'assurance crédit** est prélevée sur le montant (ou financée selon la règle du
produit) ; l'éventuelle **épargne préalable/garantie** (produits composés) est verrouillée.
Chaque flux génère ses **écritures comptables** automatiques
([accounting.md](accounting.md)).

## 10. Étape 9 — Vie du contrat : échéances & remboursements

> **Décisions actées** : remboursement + dépôt d'épargne en ligne dès la v1
> ([client-portal.md](client-portal.md) §8.2) ; agrégateur de paiements
> ([integrations.md](integrations.md) §8.1) ; virements bancaires entrants
> ([integrations.md](integrations.md) §8.4) ; WhatsApp dès la v1
> ([notifications.md](notifications.md) §7.1) ; remboursements anticipés & moratoires
> ([products.md](products.md) §9.4) ; transferts internes dès la v1
> ([ancillary-services.md](ancillary-services.md) §6.3).

**Notifications préventives** (fenêtres horaires souples, quotas) :

| Moment                   | Canal          | Message                              |
| ------------------------ | -------------- | ------------------------------------ |
| J−3 / J−1 avant échéance | SMS + WhatsApp | Montant dû, date, canaux de paiement |
| Échéance impayée J+1     | SMS            | Relance automatique (voir §11)       |

**Canaux de paiement du client :**

1. **En ligne (espace client)** : remboursement d'échéance et **dépôt d'épargne** via
   mobile money (agrégateur), carte ou virement — confirmation instantanée + reçu ;
2. **Mobile money direct** (agent ou client) : collection via agrégateur, rapprochement
   automatique ;
3. **Virement bancaire entrant** : accepté et rapproché automatiquement (selon les banques
   partenaires) ;
4. **Guichet** : opération de caisse (encaissement d'échéance, intérêts de retard
   calculés automatiquement).

**Opérations spéciales** : **remboursement anticipé** (recalcul des intérêts, tracé),
**moratoire** (suspension temporaire, décision tracée), **transfert interne** compte à
compte (débit + crédit, commission configurable).

Chaque paiement génère l'opération de caisse + les **écritures** associées
([trésorerie](cash-management.md), [comptabilité](accounting.md)) et une **notification de
confirmation** au client (SMS/WhatsApp avec n° de reçu).

## 11. Étape 10 — Gestion des difficultés (impayés)

> **Décisions actées** : scoring indicatif de recouvrabilité ([collections.md](collections.md) §9.1) ;
> frais contentieux configurables ([collections.md](collections.md) §9.2) ; garanties
> intégrées au contentieux ([collections.md](collections.md) §9.3) ; rééchelonnements
> configurables, 1 par défaut ([collections.md](collections.md) §9.4) ; provisions dès la
> v1 ([collections.md](collections.md) §9.5) ; OTP sur les opérations sensibles
> ([security.md](security.md) §8.1) ; WhatsApp pour les relances
> ([notifications.md](notifications.md) §7.1).

**Escalade automatique** (chaque action tracée) :

| J     | Action               | Détail                                                                 |
| ----- | -------------------- | ---------------------------------------------------------------------- |
| J+1   | SMS de rappel        | Notification automatique (fenêtres souples)                            |
| J+3   | Appel de l'agent     | Relance scriptée                                                       |
| J+7   | Lettre de relance    | Édition + suivi                                                        |
| J+14  | Visite terrain       | Agent de terrain (mode hors-ligne)                                     |
| J+21  | Caution / groupe     | Implication du garant ou du groupe solidaire                           |
| J+30  | Gestion contentieuse | Dossier transmis au responsable de recouvrement                        |
| J+90+ | Recouvrement forcé   | Huissier, garanties, radiation (voir [collections.md](collections.md)) |

Le **scoring indicatif de recouvrabilité** aide à prioriser les dossiers (décision
humaine). En cas de négociation :

- **Rééchelonnement** (max configurable, **1 par défaut**) : apport obligatoire,
  approbation du comité de crédit ;
- **Moratoire** : suspension temporaire des échéances, tracée ;
- Frais contentieux : imputés selon la **règle par produit** (client par défaut) ;
- **Garanties** : mise en demeure → évaluation → **réalisation/vente** dans la plateforme,
  répartition du produit (solde dû / surplus rendu au client) ;
- **Provisions** : calcul mensuel automatique (1 % sain + catégories de risque) — impact
  comptable immédiat ([comptabilité](accounting.md)).

## 12. Étape 11 — Clôture & historique

1. **Solde intégral** du crédit : le contrat passe à « soldé », les garanties sont
   **libérées** (gestion complète — [client-lifecycle.md](client-lifecycle.md) §12.2) ;
2. **Clôture de la relation** (à la demande du client ou de l'IMF) : solde des comptes,
   remise des documents ;
3. **Conservation** : pièces KYC conservées **5 ans après la fin de relation** puis
   archivées et purgées ([security.md](security.md) §8.3) ;
4. **Historique** : l'intégralité du parcours reste consultable (audit trail) et alimente
   le **scoring futur** (rééchelonnement, fidélité).

## 13. Tableau récapitulatif : étapes × décisions actées

| Étape                   | Décisions actées mobilisées                                                                                  | Références                                                                                                                                                                  |
| ----------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Inscription en ligne | Inscription en ligne v1 ; agence par zone ; OCR ; gel des avoirs                                             | [client-portal](client-portal.md), [document-management](document-management.md), [security](security.md)                                                                   |
| 2. Validation KYC       | OCR + contrôle humain ; vigilance LCB-FT ; pièces expirées → alerte + blocage                                | [document-management](document-management.md), [security](security.md)                                                                                                      |
| 3. Activation compte    | OTP actions sensibles ; conservation 5 ans ; stockage S3 interne                                             | [security](security.md), [document-management](document-management.md)                                                                                                      |
| 4. Demande en ligne     | Souscription configurable ; justificatifs uploadés ; produits composés ; assurance liée                      | [products](products.md), [client-portal](client-portal.md), [ancillary-services](ancillary-services.md)                                                                     |
| 5. Évaluation           | Support à la décision (pas de scoring auto) ; garanties gestion complète                                     | [client-lifecycle](client-lifecycle.md)                                                                                                                                     |
| 6. Comité & décision    | Délégations + comité ; double validation + OTP                                                               | [client-lifecycle](client-lifecycle.md), [actors](actors.md), [security](security.md)                                                                                       |
| 7. Signature & octroi   | Consentement tracé ; remboursements anticipés & moratoires                                                   | [security](security.md), [products](products.md)                                                                                                                            |
| 8. Décaissement         | Guichet ou mobile money ; caisse ; assurance liée                                                            | [integrations](integrations.md), [cash-management](cash-management.md), [ancillary-services](ancillary-services.md)                                                         |
| 9. Remboursements       | Paiements en ligne ; agrégateur ; virements entrants ; WhatsApp ; anticipés/moratoires ; transferts internes | [client-portal](client-portal.md), [integrations](integrations.md), [notifications](notifications.md), [products](products.md), [ancillary-services](ancillary-services.md) |
| 10. Difficultés         | Scoring indicatif ; frais configurables ; garanties contentieux ; rééchelonnement (1) ; provisions           | [collections](collections.md)                                                                                                                                               |
| 11. Clôture             | Libération des garanties ; conservation 5 ans ; audit trail                                                  | [client-lifecycle](client-lifecycle.md), [security](security.md)                                                                                                            |

## 14. Variantes du parcours

- **Groupe solidaire** : deux parcours actés — **dédié** (formation d'un nouveau groupe) ou
  **regroupement de clients existants** ([client-lifecycle.md](client-lifecycle.md) §12.3) ;
  les échéances du groupe sont suivies collectivement et la **caution solidaire** mobilisée
  dès J+21 en cas d'impayé ([collections.md](collections.md)) ;
- **Tontine** : deux modes actés — gestion par l'IMF ou **autogestion supervisée**
  ([products.md](products.md) §9.2) : cotisations, séances, versements — avec rappels
  automatiques par notification ;
- **Client opérateur / IMF** (représentant de l'opérateur) : parcours back-office complet
  (voir [Acteurs & Accès](actors.md)) — le présent document couvre le **parcours client
  final**.
