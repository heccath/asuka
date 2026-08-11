# Notifications & Communications

## 1. Vue d'ensemble

Les communications automatiques sont **stratégiques en microfinance** : elles réduisent les
impayés (relances), améliorent l'expérience client et servent le recouvrement. La
plateforme centralise un **moteur de notifications** multi-canaux :

| Canal                          | Usage typique                                                 | Priorité                 |
| ------------------------------ | ------------------------------------------------------------- | ------------------------ |
| **SMS**                        | Relances d'échéance, impayés, alertes de compte               | Haute (taux d'ouverture) |
| **Email**                      | Reçus, relevés, documents, communications longues             | Moyenne                  |
| **Push in-app / mobile**       | Notifications immédiates (statut de demande, échéance)        | Haute                    |
| **Notifications internes**     | Alertes aux agents (dossier à traiter, validation en attente) | Haute                    |
| **WhatsApp (API Business)**    | Relances et notifications client (décision actée — voir §7)   | Haute                    |
| **Vocal (appels automatisés)** | Clients analphabètes                                          | Basse (v2)               |

## 2. Cas d'usage

### 2.1 Relances & recouvrement (voir [Recouvrement](collections.md))

| Déclencheur        | Destinataire               | Message type                                 |
| ------------------ | -------------------------- | -------------------------------------------- |
| Échéance J−3 / J−1 | Client                     | « Votre échéance de X FCFA est due le … »    |
| Impayé J+1         | Client                     | « Paiement en retard, veuillez régulariser » |
| Impayé J+7         | Client + garant            | Relance avec montant total dû                |
| Impayé J+21        | Membre du groupe solidaire | Rappel de la caution solidaire               |
| Tontine            | Membre                     | Rappel de cotisation / annonce de séance     |

### 2.2 Cycle de vie & opérations

- **Statut de demande** : réception, dossier complet, décision, décaissement
  (voir [Cycle de vie client](client-lifecycle.md)) ;
- **Confirmation d'opération** : reçu d'échéance, dépôt, retrait (avec numéro de reçu) ;
- **Épargne** : alerte de retrait, échéance de dépôt programmé ;
- **Comptes** : changement de mot de passe, connexion inhabituelle (sécurité — voir
  [Sécurité](security.md)) ;
- **Documents** : disponibilité d'un relevé, expiration d'une pièce d'identité
  (voir [Gestion documentaire](document-management.md)).

### 2.3 Campagnes

- **Campagnes de recouvrement** ciblées (liste de clients, message, canal, programmation) ;
- **Campagnes d'information** (nouveaux produits, promotions, éducation financière) ;
- **Objectifs de prospection** : suivi des campagnes dans le pipeline
  (voir [Cycle de vie client](client-lifecycle.md), §8).

## 3. Modèles de messages

- **Modèles paramétrables par opérateur et par langue** (multi-langues — voir
  [Multi-tenant](multi-tenant.md)) ;
- Variables dynamiques : `{nom}`, `{montant}`, `{date}`, `{solde}`, `{agence}`… ;
- **Approbation** : les modèles sont soumis à validation avant activation (conformité,
  ton) ;
- Versionnement des modèles (historique des changements).

## 4. Moteur & livraison

- **Files d'envoi** par canal avec priorisation (SMS de relance > notifications
  informationnelles) ;
- **Politique d'envoi** : fenêtres horaires **souples** par opérateur (ex. 8 h–20 h par
  défaut, avec **dérogation possible** pour les campagnes de recouvrement urgentes),
  quota par client pour éviter le harcèlement ;
- **Multi-fournisseurs SMS** (voir [Intégrations](integrations.md)) : bascule automatique,
  suivi de coût, rapport de livraison ;
- **Statuts de livraison** : envoyé / délivré / échoué, avec ré-essais limités ;
- **Traçabilité complète** : qui a reçu quoi, quand (audit — voir [Sécurité](security.md)).

## 5. Préférences & consentement

- **Consentement** : chaque client choisit ses canaux (SMS, email, push) et ses catégories ;
- **Opt-out** respecté par canal (obligation légale — voir [Sécurité](security.md)) ;
- les **messages transactionnels** (reçus, alertes de sécurité) ne sont pas soumis à
  l'opt-out marketing.

## 6. Règles & permissions

- Module **Notifications** dans la matrice des permissions
  (voir [Acteurs & Accès](actors.md)) : `notifications.lire`, `notifications.envoyer`,
  `notifications.configurer` ;
- seuls les rôles autorisés lancent des **campagnes** (validation d'un superviseur) ;
- le **coût SMS** est suivi par opérateur et par agence (reporting — voir
  [Reporting](reporting.md)).

## 7. Décisions actées

| #   | Décision                            | Détail d'implémentation                                                                                                                                       |
| --- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **WhatsApp API Business dès la v1** | Intégration du canal WhatsApp (API Business) pour les relances et notifications, avec **modèles approuvés** (voir [Intégrations](integrations.md)).           |
| 2   | **Fenêtres horaires souples**       | Fenêtres d'envoi par défaut par opérateur (ex. 8 h–20 h), avec **dérogation** pour les campagnes de recouvrement urgentes ; respect des quotas par client.    |
| 3   | **Coût SMS imputé par agence**      | Suivi du coût SMS **par agence émettrice et par campagne**, ventilé en comptabilité analytique et visible dans le reporting (voir [Reporting](reporting.md)). |
| 4   | **Notifications vocales en v2**     | Les appels vocaux automatisés pour les clients analphabètes sont prévus en **v2** (SMS + WhatsApp couvrent la v1).                                            |
