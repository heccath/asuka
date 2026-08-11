# Glossaire métier

## 1. Vue d'ensemble

Ce glossaire définit les **termes métier** utilisés dans la documentation et l'application.
C'est le **langage commun** entre l'équipe produit, le développement et le métier
(les IMF). Le modèle de données de la plateforme s'appuie sur ces définitions.

## 2. Termes généraux

| Terme                         | Définition                                                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| **IMF**                       | Institution de Microfinance — opérateur hébergé sur la plateforme (ex. IMF, mutuelle, coopérative d'épargne et de crédit) |
| **Opérateur / tenant**        | Une IMF hébergée, avec ses données et sa configuration isolées (voir [Multi-tenant](multi-tenant.md))                     |
| **Agence / point de service** | Structure locale de l'IMF (voir [Acteurs & Accès](actors.md))                                                             |
| **Client**                    | Personne physique ou morale ayant un contrat actif ou passé avec l'IMF                                                    |
| **Prospect**                  | Personne en cours d'acquisition, non encore qualifiée client (voir [Cycle de vie client](client-lifecycle.md))            |
| **Multi-tenant**              | Architecture hébergeant plusieurs opérateurs isolés                                                                       |

## 3. Crédit

| Terme                                   | Définition                                                                                                   |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **Crédit / Prêt**                       | Contrat de financement remboursable (produit, montant, durée, taux, échéancier)                              |
| **Encours**                             | Capital restant dû d'un crédit à une date donnée                                                             |
| **Échéance**                            | Paiement périodique dû (capital + intérêts + éventuels frais)                                                |
| **Échéancier**                          | Tableau des échéances d'un crédit (dates, montants, amortissement)                                           |
| **Taux nominal**                        | Taux d'intérêt contractuel du produit                                                                        |
| **TEG / TAEG**                          | Taux effectif global (coût total du crédit : intérêts + frais)                                               |
| **Amortissement**                       | Remboursement du capital ; peut être constant, dégressif, in fine                                            |
| **Crédit individuel**                   | Crédit à une personne, avec sa propre évaluation (voir [Produits](products.md))                              |
| **Crédit de groupe / groupe solidaire** | Crédit à un groupe de clients liés par une **caution solidaire** (voir [Produits](products.md))              |
| **Crédit micro-entreprise**             | Crédit à une activité génératrice de revenus (AGR)                                                           |
| **Caution solidaire**                   | Engagement de chaque membre du groupe à payer pour les autres en cas de défaut                               |
| **Garant**                              | Tiers qui s'engage à rembourser en cas de défaut du client                                                   |
| **Garantie**                            | Sûreté (nantissement, hypothèque, gage) constituée en couverture du crédit                                   |
| **Arriéré / Impayé**                    | Échéance non réglée à sa date d'échéance                                                                     |
| **PAR (Portefeuille à risque)**         | Encours des crédits avec arriéré (ex. PAR 30 = arriéré > 30 j) ÷ encours total                               |
| **Rééchelonnement**                     | Renégociation de l'échéancier d'un crédit en difficulté                                                      |
| **Radiation (write-off)**               | Sortie comptable d'une créance irrécouvrable, suivie hors bilan                                              |
| **Décaissement**                        | Versement du montant du crédit au client                                                                     |
| **RND**                                 | Revenu Net Disponible — capacité de remboursement calculée (voir [Cycle de vie client](client-lifecycle.md)) |
| **5 C du crédit**                       | Critères d'évaluation : Caractère, Capacité, Capital, Caution, Conditions                                    |
| **Comité de crédit**                    | Instance de validation des demandes selon les délégations                                                    |

## 4. Épargne & tontines

| Terme                      | Définition                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------- |
| **Épargne**                | Dépôts des clients (volontaire, préalable, garantie — voir [Produits](products.md))               |
| **Épargne préalable**      | Épargne obligatoire constituée avant l'octroi d'un crédit                                         |
| **Épargne garantie**       | Épargne bloquée en couverture d'un crédit                                                         |
| **Intérêts créditeurs**    | Intérêts servis par l'IMF sur l'épargne des clients                                               |
| **Tontine**                | Groupe d'épargne tournante : cotisations périodiques redistribuées (voir [Produits](products.md)) |
| **Cotisation**             | Versement périodique d'un membre de tontine                                                       |
| **Tontine rotative**       | Le fonds collecté est versé à tour de rôle à un membre à chaque séance                            |
| **Tontine à accumulation** | Les cotisations sont épargnées puis redistribuées (souvent en fin de cycle)                       |
| **Cycle de tontine**       | Période complète (ex. 12 séances) au terme de laquelle le système se reconstitue                  |

## 5. Caisse, comptabilité & reporting

| Terme                             | Définition                                                                                                           |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| **Caisse**                        | Entité physique de trésorerie (principale, agence, point de service, mobile — voir [Trésorerie](cash-management.md)) |
| **Fonds de caisse**               | Montant minimum/théorique de la caisse en début de journée                                                           |
| **Plafond de caisse**             | Montant maximum autorisé en caisse (excédent → dépôt banque)                                                         |
| **Écart de caisse**               | Différence entre solde théorique et comptage réel à la clôture                                                       |
| **Compte de transit**             | Compte provisoire soldé à la clôture (opérations en attente d'affectation)                                           |
| **Clôture de journée**            | Processus quotidien de contrôle et d'arrêté d'une caisse                                                             |
| **Rapprochement bancaire**        | Mise en correspondance des opérations de caisse et du relevé bancaire                                                |
| **Écriture comptable**            | Mouvement en partie double (débit/crédit) généré par une opération (voir [Comptabilité](accounting.md))              |
| **Plan comptable**                | Nomenclature des comptes (référentiel SYSCOHADA par défaut)                                                          |
| **Balance**                       | État listant tous les comptes avec leurs soldes (doit être équilibrée)                                               |
| **Provision**                     | Dotation constituée sur les créances douteuses (voir [Recouvrement](collections.md))                                 |
| **Autosuffisance opérationnelle** | Produits d'exploitation ÷ charges d'exploitation (≥ 100 % = l'IMF couvre ses coûts)                                  |
| **ROA**                           | Retour sur actifs : résultat net ÷ actif moyen                                                                       |
| **KPI**                           | Indicateur clé de performance (voir [Reporting](reporting.md))                                                       |

## 6. Conformité & sécurité

| Terme              | Définition                                                                                                      |
| ------------------ | --------------------------------------------------------------------------------------------------------------- |
| **KYC**            | Know Your Customer — identification et vérification du client (voir [Cycle de vie client](client-lifecycle.md)) |
| **LCB-FT**         | Lutte contre le Blanchiment et le Financement du Terrorisme (voir [Sécurité](security.md))                      |
| **DOS**            | Déclaration d'Opération Suspecte transmise à l'autorité                                                         |
| **PPE**            | Personne Politiquement Exposée (vigilance renforcée)                                                            |
| **Gel des avoirs** | Blocage des comptes des personnes/entités sanctionnées                                                          |
| **Audit trail**    | Journal inmodifiable des actions (voir [Sécurité](security.md))                                                 |
| **RBAC**           | Role-Based Access Control — contrôle d'accès par rôles (voir [Acteurs & Accès](actors.md))                      |
| **OTP**            | One-Time Password — code à usage unique (authentification renforcée)                                            |
| **RGPD**           | Règlement général sur la protection des données (applicable selon la juridiction)                               |
| **DPO**            | Délégué à la Protection des Données                                                                             |

## 7. Hors-ligne & synchronisation

| Terme                                      | Définition                                                                                                                                       |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Hors-ligne / mode hors-ligne**           | Fonctionnement sans réseau : saisie locale, enregistrement différé, confirmation à la synchronisation (voir [Cache hors-ligne](offline-sync.md)) |
| **File de synchronisation (`sync_queue`)** | File locale et serveur des opérations en attente (états, réessais — voir [Cache hors-ligne](offline-sync.md) §5)                                 |
| **`client_uuid`**                          | Identifiant unique d'opération généré sur l'appareil — garantit l'**idempotence** (pas de double débit à la synchro)                             |
| **Idempotence**                            | Propriété garantissant qu'une opération envoyée plusieurs fois n'est appliquée qu'une seule fois                                                 |
| **Reçu provisoire (`P-`)**                 | Reçu émis hors-ligne avec un numéro local ; remplacé par le numéro **définitif** attribué à la synchronisation                                   |
| **Synchronisation**                        | Échange de données appareil ↔ serveur (pull des référentiels, push de la file, acquittements)                                                    |
| **Conflit de synchronisation**             | Divergence détectée entre l'appareil et le serveur ; résolution **explicite** (jamais d'écrasement silencieux)                                   |
| **Réessai / backoff**                      | Nouvelle tentative d'envoi après échec, avec délai croissant plafonné — l'opération n'est jamais perdue                                          |
| **Acquittement (ack)**                     | Confirmation serveur d'une opération traitée (reçu définitif, résultat)                                                                          |
| **Reconnexion**                            | Retour du réseau déclenchant la synchronisation automatique                                                                                      |
| **Mode dégradé papier**                    | Fonctionnement papier (cahier de caisse) lors d'une indisponibilité, puis **resaisie** contrôlée à la reprise (US-O-13)                          |
| **Resaisie**                               | Saisie des opérations papier après coupure, marquée `resaisi` avec contrôle des doublons                                                         |
| **RPO / RTO**                              | Perte de données maximale acceptable / délai maximal de reprise (voir [Sauvegarde & DRP](backup-disaster-recovery.md))                           |

> Implémentation : [mobile-agent-flutter.md](mobile-agent-flutter.md) (mobile)
> et [desktop-operator-flutter.md](desktop-operator-flutter.md) (desktop).

## 8. Modèle de données (entités principales)

```
Opérateur (tenant)
├── Structure (siège / agence / point de service)
│   ├── Caisse
│   ├── Utilisateur (rôle, groupe, permissions)
│   └── Campagne de prospection
├── Utilisateur
├── Prospect → Client (KYC, documents)
│   ├── Compte (épargne)
│   └── Contrat de crédit (échéancier, remboursements, garanties, provisions)
├── Produit (crédit, épargne, tontine, assurance) + configuration par opérateur
├── Groupe solidaire / Tontine (membres, séances, cotisations)
├── Opération de caisse (encaissement / décaissement / transfert)
├── Écriture comptable (pièce, débit, crédit) ← générée par les opérations
├── Réclamation / Demande en ligne
├── Notification (canal, modèle, statut de livraison)
├── Alerte conformité (LCB-FT, gel des avoirs)
└── Document (pièce KYC, contrat, reçu) — voir [Gestion documentaire](document-management.md)
```

> Le détail des entités, relations et clés est figé dans le
> [**schéma de base de données**](database-schema.md) (PostgreSQL — voir aussi
> [Architecture](architecture.md)).
