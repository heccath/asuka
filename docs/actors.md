# Acteurs & Accès

Ce document définit le **modèle d'acteurs complet** de la plateforme asuka, la
**gestion des utilisateurs** (comptes, groupes, rattachements), le système de
**permissions granulaire** (actions × modules) et la **réorganisation dynamique du
menu** selon les droits.

> ⚠️ **Opérateur unique depuis la migration `0052`** ([ADR-007](adr/ADR-007.md)) :
> le **niveau « Plateforme » a disparu** (super admin plateforme, console `/pf`,
> provisionnement d'opérateurs). La section 3.1 et les passages sur le rôle
> « plateforme » sont caduques.

## 1. Vue d'ensemble

L'opérateur distingue **trois niveaux** d'acteurs (le niveau Plateforme ayant
été supprimé) :

```
┌──────────────────────────────────────────────────────────────┐
│  NIVEAU 1 — OPÉRATEUR (IMF)                                  │
│  Gouvernance et administration : super_admin, DG, Risques     │
├──────────────────────────────────────────────────────────────┤
│  NIVEAU 2 — ORGANISATION INTERNE DE L'IMF                    │
│  Siège → Agences → Points de service (rattachements)         │
│  Encadrement : chefs, comptables, comité de crédit           │
│  Terrain : chargés de crédit, agents, caissiers              │
├──────────────────────────────────────────────────────────────┤
│  NIVEAU 3 — CLIENTS & PROSPECTS                               │
│  Prospect, client individuel, membre de groupe, tontinier    │
└──────────────────────────────────────────────────────────────┘
```

Chaque **utilisateur** est rattaché à une entité
organisationnelle (siège / agence / point de service) et reçoit des **rôles** et des
**permissions** — directement ou via des **groupes d'utilisateurs**.

> Un utilisateur **sans rattachement structure** (`structure_id IS NULL`) a un
> périmètre global : c'est le cas du `super_admin`. Le RLS ne le restreint donc
> pas — voir [multi-tenant.md](multi-tenant.md) §3.

## 2. Organisation interne de l'IMF (multi-niveaux)

Chaque opérateur (IMF) possède sa propre structure organisationnelle à trois niveaux :

| Niveau               | Définition                                  | Exemples                                            |
| -------------------- | ------------------------------------------- | --------------------------------------------------- |
| **Siège**            | Direction générale et fonctions transverses | DG, comptabilité, risques, comité de crédit central |
| **Agence**           | Unité opérationnelle locale                 | Chef d'agence, caissier, chargés de crédit, agents  |
| **Point de service** | Relais de terrain rattaché à une agence     | Guichet mobile, bureau de quartier, kiosque         |

Règles :

- Un utilisateur est rattaché à **une seule entité** (agence ou point de service ou siège) ;
- La hiérarchie est **transitive** : les droits d'une agence s'appliquent à ses points
  de service (sauf restriction explicite) ;
- Les **données sont scopées** par entité : un chargé de crédit d'une agence ne voit
  que les clients de **son agence** ;
- Le siège peut consulter **toutes les agences** de son opérateur.

## 3. Catalogue des acteurs & sous-acteurs

### 3.1 Niveau plateforme

| Acteur                     | Rôle                   | Responsabilités                                                                                                                                                                                       |
| -------------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Super admin plateforme** | Administration globale | Créer/gérer les opérateurs (IMF), gérer leurs abonnements, paramètres globaux, supervision, **gérer tous les utilisateurs de la plateforme (créer, désactiver — y compris un DG, motif obligatoire)** |

> **Matrice de configuration (plan-amelioration.md §3)** : la configuration
> (produits, paramètres financiers, structures, règles métier) est accessible au
> **DG** (son tenant) ET au **super admin plateforme**. La différence : la gestion
> des utilisateurs est réservée au super admin (le DG a une vue en lecture seule).

### 3.2 Gouvernance de l'IMF (opérateur)

| Acteur                               | Rôle                    | Responsabilités                                                                                    |
| ------------------------------------ | ----------------------- | -------------------------------------------------------------------------------------------------- |
| **Conseil d'administration**         | Instance de gouvernance | Valide les politiques de crédit, la stratégie et les grands paramétrages (consultation/validation) |
| **Directeur général (DG)**           | Direction               | Pilote la stratégie, gère les équipes, valide les gros dossiers, vue consolidée                    |
| **Responsable risques & conformité** | Contrôle                | Seuils d'exposition, LCB-FT (lutte contre le blanchiment), supervision des impayés, alertes        |

### 3.3 Encadrement de l'IMF

| Acteur                    | Rôle                                | Responsabilités                                                                               |
| ------------------------- | ----------------------------------- | --------------------------------------------------------------------------------------------- |
| **Chef d'agence**         | Direction d'une agence              | Encadre l'équipe, supervise le portefeuille de l'agence, valide les dossiers selon délégation |
| **Responsable de crédit** | Supervision du crédit               | Valide les dossiers dans la limite de sa délégation, suit la qualité du portefeuille          |
| **Comité de crédit**      | Instance collégiale (2-3 personnes) | Statue sur les demandes au-delà des délégations individuelles : approbation, rejet, réduction |
| **Comptable**             | Comptabilité                        | Comptabilité générale et analytique, rapprochements, états financiers                         |
| **Trésorier**             | Trésorerie                          | Flux de liquidités, refinancement, contrôle de caisse                                         |

### 3.4 Opérationnels de terrain

| Acteur                    | Rôle                           | Responsabilités                                                                     |
| ------------------------- | ------------------------------ | ----------------------------------------------------------------------------------- |
| **Chargé de crédit**      | Gestion des dossiers de crédit | Monte les dossiers, analyse, présente en comité, suit les clients                   |
| **Agent de terrain**      | Prospection & suivi            | Recrute les prospects, évalue sur place (descente terrain), suit les remboursements |
| **Agent de recouvrement** | Recouvrement                   | Relances, gestion des impayés, contentieux amiable                                  |
| **Caissier**              | Caisse                         | Encaissements (épargne, remboursements), décaissements (prêts), tenue de caisse     |

### 3.5 Clients & prospects

| Acteur                  | Rôle                                 | Responsabilités / droits                                                     |
| ----------------------- | ------------------------------------ | ---------------------------------------------------------------------------- |
| **Prospect**            | Contact non qualifié                 | Renseigne ses informations, est suivi par un agent                           |
| **Client individuel**   | Bénéficiaire final                   | Consulte ses contrats, ses échéances, effectue des opérations sur son espace |
| **Membre de groupe**    | Client au sein d'un groupe solidaire | Voit ses informations + celles du groupe, est tenu par la caution solidaire  |
| **Participant tontine** | Membre d'une tontine                 | Suit ses cotisations, la rotation, son fonds                                 |

> Le client n'est **pas** un utilisateur interne : il dispose d'un **espace client**
> (web/mobile) aux accès limités, gérés par l'IMF.

## 4. Gestion des utilisateurs

### 4.1 Compte utilisateur

Un compte utilisateur (employé de l'IMF ou super admin) est défini par :

| Champ                  | Description                                                     |
| ---------------------- | --------------------------------------------------------------- |
| Identité               | Nom, prénom, email, téléphone                                   |
| Niveau                 | Plateforme / Opérateur / Organisation / Client                  |
| Entité de rattachement | Siège, agence ou point de service                               |
| Rôles                  | Un ou plusieurs rôles métier (ex : caissier + agent de terrain) |
| Groupes                | Zéro, un ou plusieurs groupes d'utilisateurs                    |
| Permissions            | Héritées des rôles, des groupes + permissions directes          |
| Statut                 | Actif / désactivé / suspendu                                    |

### 4.2 Groupes d'utilisateurs

Les groupes permettent de donner **les mêmes accès à une équipe** d'un coup :

| Groupe                 | Exemple de composition                           | Usage type                     |
| ---------------------- | ------------------------------------------------ | ------------------------------ |
| Équipe crédit agence X | Chargés de crédit + agents de l'agence X         | Accès aux dossiers de l'agence |
| Guichet                | Caissiers du point de service Y                  | Caisse, encaissements          |
| Comité de crédit       | Chef d'agence + responsable de crédit + analyste | Validation des dossiers        |
| Direction              | DG, responsables                                 | Reporting consolidé            |

Règles :

- Un utilisateur cumule les permissions de ses **rôles + groupes + permissions directes** ;
- Une permission **explicite** (directe) prévaut sur une permission **refusée** héritée d'un groupe ;
- La révocation d'un utilisateur d'un groupe retire immédiatement ses permissions.

## 5. Permissions granulaire (actions × modules)

### 5.1 Modules

| Module               | Contenu                                            |
| -------------------- | -------------------------------------------------- |
| Tableau de bord      | Indicateurs, alertes, portefeuille                 |
| Prospects            | Pipeline de prospection, fiches prospects          |
| Clients              | Fiches clients, KYC, documents                     |
| Demandes             | Demandes de crédit/épargne, dossiers               |
| Crédits              | Contrats, échéanciers, remboursements, impayés     |
| Groupes              | Groupes solidaires, membres, cycles                |
| Tontines             | Tontines, cotisations, rotations, fonds            |
| Épargne              | Comptes d'épargne, dépôts/retraits                 |
| Caisse               | Opérations de caisse, encaissements, décaissements |
| Comptabilité         | Écritures, rapprochements, états financiers        |
| Reporting            | Tableaux de bord, exports, indicateurs             |
| Paramétrage          | Produits, règles, taux, organisation, branding     |
| Utilisateurs & accès | Utilisateurs, groupes, rôles, permissions          |

### 5.2 Actions

Pour chaque module, les actions sont typées :

| Action       | Sens                                                 |
| ------------ | ---------------------------------------------------- |
| `lire`       | Consulter les données du module                      |
| `créer`      | Créer de nouvelles entités                           |
| `modifier`   | Modifier des entités existantes                      |
| `supprimer`  | Supprimer (avec garde-fous)                          |
| `approuver`  | Valider une demande / un dossier                     |
| `exécuter`   | Réaliser une opération (encaissement, décaissement…) |
| `exporter`   | Exporter des données                                 |
| `configurer` | Modifier les paramètres métier                       |

Une permission est donc une paire **`<module>.<action>`** : ex. `crédits.approuver`,
`caisse.exécuter`, `utilisateurs.configurer`.

### 5.3 Mécanique d'évaluation

1. On détermine le **périmètre** de l'utilisateur (plateforme / opérateur / entité) ;
2. On collecte ses permissions : rôles + groupes + directes ;
3. Une demande d'accès est autorisée si **au moins une permission** `lire` (ou l'action
   requise) existe sur le module **et** que l'entité visée est **dans le périmètre** ;
4. Les décisions sensibles (`approuver`, `exécuter`) exigent en plus la permission
   correspondante — la séparation des tâches est respectée (voir §7).

## 6. Menu dynamique filtré

### 6.1 Principe

Le menu de l'application est **construit dynamiquement** à partir des permissions de
l'utilisateur connecté :

- une entrée de menu est affichée si l'utilisateur a au moins l'action `lire` sur le
  module correspondant ;
- les actions proposées dans l'écran ne montrent que les boutons autorisés
  (`créer`, `approuver`, `exporter`…) ;
- la même règle s'applique **côté serveur/API** : le menu n'est qu'un reflet, les
  permissions sont re-vérifiées à chaque requête.

### 6.2 Exemples de menus par profil

**Super admin plateforme**

```
🏠 Tableau de bord plateforme
🏢 Opérateurs (créer, configurer, suspendre)
📊 Supervision globale
⚙️ Paramètres plateforme
```

**Directeur général**

```
🏠 Tableau de bord consolidé (toutes agences)
👥 Prospects & Clients (lecture)
📄 Demandes (validation des gros dossiers)
📊 Reporting & exports
⚙️ Paramétrage produits
👤 Utilisateurs & accès (validation)
```

**Chargé de crédit**

```
🏠 Tableau de bord agence
👥 Prospects (créer, suivre)
📄 Demandes (monter les dossiers)
💰 Crédits (suivi de son portefeuille)
👥 Groupes (suivi des groupes)
```

**Caissier**

```
🏠 Caisse (encaissements, décaissements)
💰 Crédits (lecture des échéanciers)
🪙 Épargne (dépôts, retraits)
```

**Client (espace client)**

```
🏠 Mes contrats
📅 Mes échéances
💳 Mes opérations
🤝 Mon groupe / ma tontine
```

## 7. Matrice indicative (modules × rôles clés)

Légende : ✅ accès complet · 🔶 partiel (selon périmètre/délégation) · ❌ aucun.

| Module               | Super admin | DG  | Risques | Chef d'agence        | Chargé de crédit | Agent terrain | Caissier | Comptable | Client           |
| -------------------- | ----------- | --- | ------- | -------------------- | ---------------- | ------------- | -------- | --------- | ---------------- |
| Tableau de bord      | ✅          | ✅  | 🔶      | 🔶                   | 🔶               | 🔶            | ❌       | 🔶        | 🔶               |
| Prospects            | ✅          | 🔶  | ❌      | 🔶                   | ✅               | ✅            | ❌       | ❌        | ❌               |
| Clients              | ✅          | 🔶  | 🔶      | ✅                   | ✅               | 🔶            | 🔶       | 🔶        | 🔶 (lui-même)    |
| Demandes             | ✅          | 🔶  | 🔶      | ✅                   | ✅               | 🔶            | ❌       | ❌        | 🔶 (les siennes) |
| Crédits              | ✅          | 🔶  | 🔶      | ✅                   | ✅               | 🔶            | 🔶       | 🔶        | 🔶 (les siens)   |
| Groupes              | ✅          | 🔶  | 🔶      | ✅                   | ✅               | 🔶            | ❌       | ❌        | 🔶 (son groupe)  |
| Tontines             | ✅          | 🔶  | ❌      | ✅                   | 🔶               | 🔶            | ❌       | ❌        | 🔶 (sa tontine)  |
| Épargne              | ✅          | 🔶  | ❌      | 🔶                   | 🔶               | ❌            | ✅       | 🔶        | 🔶 (ses comptes) |
| Caisse               | ✅          | 🔶  | 🔶      | 🔶                   | ❌               | ❌            | ✅       | 🔶        | ❌               |
| Comptabilité         | ✅          | 🔶  | 🔶      | ❌                   | ❌               | ❌            | ❌       | ✅        | ❌               |
| Reporting            | ✅          | ✅  | 🔶      | 🔶                   | 🔶               | ❌            | ❌       | 🔶        | ❌               |
| Paramétrage          | ✅          | 🔶  | ❌      | 🔶 (produits agence) | ❌               | ❌            | ❌       | ❌        | ❌               |
| Utilisateurs & accès | ✅          | 🔶  | ❌      | 🔶 (son équipe)      | ❌               | ❌            | ❌       | ❌        | ❌               |

> Cette matrice est **indicative** : la configuration réelle se fait par opérateur
> (rôles, groupes et permissions ajustables).

## 8. Règles & bonnes pratiques

1. **Moindre privilège** : donner par défaut le minimum de permissions nécessaires ;
2. **Séparation des tâches** : une même personne ne peut pas, à elle seule, monter,
   approuver et décaisser un crédit (nécessité de personnes différentes) ;
3. **Double contrôle** : les opérations sensibles (décaissement, annulation, gros
   montants) exigent une validation par un second utilisateur ;
4. **Délégation temporaire** : un utilisateur peut déléguer ses permissions à un
   collègue pour une période définie (congés, remplacements) — délégation tracée et
   révocable ;
5. **Traçabilité** : chaque connexion, décision et opération est journalisée avec
   l'utilisateur, l'horodatage et l'entité ;
6. **Révocation** : la désactivation d'un compte est immédiate (tokens invalidés).

## 9. Décisions actées

Les choix suivants ont été validés (en attente d'implémentation) :

| #   | Décision                                  | Détail                                                                                                                                                                                                                                                          |
| --- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Double validation + OTP SMS**           | Les opérations sensibles (approbation, décaissement, annulation) exigent la validation d'une seconde personne **+ un OTP SMS** (décision actée en sécurité — voir [security.md](security.md), §8) : l'OTP s'ajoute à la double validation, il n'en dispense pas |
| 2   | **Délégation temporaire simple**          | Un utilisateur délègue ses permissions à un collègue pour une période définie, sans validation supplémentaire — tracée et révocable                                                                                                                             |
| 3   | **Validation hiérarchique selon le rôle** | Les comptes créés pour des **rôles sensibles** (caissier, comptable, responsable…) sont validés par le siège ; les autres sont validés au niveau local                                                                                                          |
| 4   | **Profils pré-configurés modifiables**    | La plateforme livre des templates de rôles (DG, chef d'agence, chargé de crédit, caissier, agent, client…) que chaque opérateur peut dupliquer et ajuster                                                                                                       |

## 10. Mise à jour phase 4 (28/11/2026) — état réellement implémenté

Les §1 à §9 ci-dessus décrivent une cible multi-niveaux (plateforme/opérateur) et des
« groupes d'utilisateurs » : ni l'un ni l'autre n'existe dans le code depuis ADR-007
(opérateur unique) — à lire comme une ambition produit, pas l'état livré. Voici l'état
réel après la phase 4 ([plan-erp-global.md](plan-erp-global.md)) :

- **Huit rôles métier** (`agent`, `agent_portail`, `agent_groups`, `caissier`,
  `chef_agence`, `dg`, `comptable`, `recouvrement`), sans héritage (`parent_id`), chacun
  avec une matrice `module x action` propre — voir
  `packages/database/seeds/0012_rbac_matrice_metier.sql`. Pas de « groupes
  d'utilisateurs » : un compte porte un ou plusieurs de ces huit rôles directement.
- **Socle `super_admin`** : 77 permissions (compte direct du seed
  `0007_rbac_operateur.sql`, fait foi — corrige la divergence 76/77 des documents
  antérieurs, `ES-RBAC-77-76`).
- **Séparation des tâches, deux gardes serveur distincts** (`RG-Q5-CUMUL`, fin-D1b) :
  1. à la création ou à la modification des rôles d'un compte
     (`apps/api/src/roles/service.ts:assertNoCreditCycleCumulation`, appelé par
     `portal/service.ts`), un compte ne peut pas cumuler `credits.creer`/`evaluer`
     (instruction) avec `credits.decider`/`octroyer`, `caisse.encaisser` ou
     `comptabilite.executer` (décision/exécution) — sauf `dg` (opérateur entier, par
     construction) ;
  2. dans le circuit de décision crédit lui-même
     (`apps/api/src/credits/service.ts:decideApplication`), l'évaluateur d'un dossier ne
     peut pas en être aussi l'approbateur indépendant, quelles que soient ses
     permissions — un garde-fou sur le CIRCUIT, pas seulement sur la matrice.
- **Élévation RBAC** (fin-C2) : un compte qui ne porte pas `roles.configurer` ne peut
  pas créer ou faire créer un compte qui le reçoit (sinon un `chef_agence`, qui porte
  `utilisateurs.configurer`, pourrait créer un `dg` et s'octroyer l'autorité RBAC par ce
  détour).
- **Sous-utilisateurs** (fin-C1 à C4) : `users.manager_id` (auto-référence, anti-cycle et
  profondeur maximale imposés en base par un trigger — `packages/database/migrations
/0104_users_manager.sql`), équipe directe/indirecte (`app_user_team`), réaffectation en
  lot, désactivation d'un responsable refusée tant que des sous-utilisateurs actifs lui
  sont rattachés — voir `apps/api/src/portal/service.ts`
  (`setUserManager`/`listTeam`/`reassignTeam`).
- **§7 (matrice indicative)** et **§6.2 (menus par profil)** restent illustratifs : la
  matrice réelle est dans le seed cité plus haut, pas dans ce document — un futur
  changement de la matrice ne doit être fait QUE dans le seed, jamais recopié ici
  (risque exact que la phase 1 a corrigé pour `etat-systeme.md`).
