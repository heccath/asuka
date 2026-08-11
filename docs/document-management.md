# Gestion documentaire

## 1. Vue d'ensemble

La plateforme centralise les **documents métier** : pièces d'identité (KYC), contrats de
crédit, justificatifs, reçus, garanties, dossiers de recouvrement. Objectifs :

- **conformité** (KYC/LCB-FT, conservation réglementaire — voir [Sécurité](security.md)) ;
- **dématérialisation** des dossiers (plus de classeurs papier) ;
- **efficacité** : les pièces sont rattachées aux entités (client, contrat, groupe) et
  retrouvables instantanément.

## 2. Typologie des documents

| Famille            | Exemples                                                      | Entité rattachée       |
| ------------------ | ------------------------------------------------------------- | ---------------------- |
| **Identité (KYC)** | CNI, passeport, permis, attestation, photo                    | Client / prospect      |
| **Contrats**       | Contrat de crédit, convention d'épargne, règlement de tontine | Contrat, tontine       |
| **Garanties**      | Titre de propriété, acte de nantissement, attestation         | Garantie, crédit       |
| **Financiers**     | Reçus, bordereaux de dépôt, relevés, états de rapprochement   | Opération, compte      |
| **Prospection**    | Fiche de prospection, étude de marché                         | Prospect, campagne     |
| **Recouvrement**   | Mises en demeure, procès-verbaux, jugements                   | Dossier contentieux    |
| **Assurance**      | Attestation, déclaration de sinistre, rapport médical         | Contrat d'assurance    |
| **Administratifs** | Contrats de travail, factures, conventions                    | Utilisateur, opérateur |

## 3. Fonctionnalités

- **Capture multi-canaux** : scan (agence), photo mobile (agent de terrain, hors-ligne),
  upload client (espace client — voir [Espace client](client-portal.md)) ;
- **OCR dès la v1** (décision actée — voir §9) : lecture automatique des pièces d'identité
  (CNI, passeport) pour **pré-remplir le KYC**, avec **contrôle humain** de la saisie ;
- **Types de documents paramétrés par opérateur** : liste des pièces obligatoires par
  produit et par type de client (KYC minimum) ;
- **Contrôles** : taille, format (PDF, images), lisibilité (minimum de résolution),
  complétude du dossier (toutes pièces requises présentes avant octroi) ;
- **Validité** : **date d'expiration** des pièces (CNI, passeport) → **alerte automatique**
  avant échéance et blocage des opérations sensibles si expiré (voir
  [Notifications](notifications.md)) ;
- **Classification & indexation** : recherche par client, contrat, type, période, n° de
  pièce ;
- **Versionnement** : chaque version d'un document est conservée (traçabilité).

## 4. Signature

- **Signature manuscrite numérisée** : les contrats signés au guichet sont scannés et
  rattachés au contrat ;
- **E-signature** (décision actée — voir [Sécurité](security.md), §8) : **consentement
  tracé** en v1 (horodatage + journal), e-signature avancée en v2.

## 5. Archivage & rétention

- **Durées de conservation** par type de document (ex. pièces KYC : **5 ans après fin de
  relation** — décision actée, voir [Sécurité](security.md), §8) ;
- **Stockage objet type S3 sur le serveur interne** (décision actée — voir §9) : service
  de stockage **compatible S3 hébergé en interne** (type MinIO), avec **durées
  d'archivage configurables par famille** de documents ;
- **Archivage à froid** : les documents les plus anciens sont déplacés vers un stockage
  d'archivage (moins coûteux, lecture seule) selon la politique de l'opérateur ;
- **Purge** : suppression sécurisée après expiration de la durée légale (avec journal de
  purge) ;
- **Export d'un dossier complet** (client, contrat, contentieux) pour les auditeurs,
  avocats, autorités.

## 6. Sécurité & permissions

- **Accès par rôle** : seuls les rôles autorisés consultent les pièces sensibles (pièce
  d'identité, données de santé éventuelles) — module **Documents** dans la matrice des
  permissions (voir [Acteurs & Accès](actors.md)) ;
- **Masquage** : les documents sensibles ne sont pas affichés par défaut aux rôles
  opérationnels (consultation tracée) ;
- **Chiffrement au repos** des documents ; transfert en TLS
  (voir [Sécurité](security.md)) ;
- **Téléchargement contrôlé** : les exports de documents sont journalisés (audit trail).

## 7. Intégrations

- Les documents sont liés aux modules concernés : KYC
  (voir [Cycle de vie client](client-lifecycle.md)), garanties, recouvrement,
  assurance (voir [Services annexes](ancillary-services.md)) ;
- Upload client via l'espace client (voir [Espace client](client-portal.md)) ;
- **OCR** pour pré-remplir les données d'identité à partir d'une pièce (décision actée :
  en v1, voir §9).

## 8. Règles transverses

- Un **dossier client** ne peut être « complet » sans les pièces obligatoires ;
- les documents sont **horodatés** (date de dépôt, utilisateur, canal) ;
- **Hors-ligne** : les photos des agents sont stockées localement (chiffrées) puis
  synchronisées (voir [Intégrations](integrations.md)).

## 9. Décisions actées

| #   | Décision                                                        | Détail d'implémentation                                                                                                                                                                                             |
| --- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **OCR dès la v1**                                               | Lecture automatique des pièces d'identité (CNI, passeport) pour **pré-remplir le KYC** ; la saisie reste **validée par un humain** (agent).                                                                         |
| 2   | **Pièces expirées : alerte + blocage des opérations sensibles** | **Alerte automatique** avant expiration (renouvellement) ; à expiration, **blocage des nouvelles opérations sensibles** (octroi de crédit, retrait, modification) jusqu'à mise à jour de la pièce.                  |
| 3   | **Stockage objet type S3 en interne**                           | Service de stockage **compatible S3 hébergé sur le serveur interne** (type MinIO) dès la v1, avec **durées de conservation configurables par famille** de documents (KYC : 5 ans après fin de relation par défaut). |
| 4   | **Signature : consentement tracé (v1)**                         | Voir [Sécurité](security.md), §8 — e-signature avancée en v2.                                                                                                                                                       |
