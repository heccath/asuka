# Cache hors-ligne & synchronisation

## 1. Objectif & périmètre

Ce document **conçoit le modèle de cache local et de synchronisation** des
applications de terrain : le **mobile agent** (Flutter) et le **desktop
opérateur** (Flutter). Il couvre la file de synchronisation, l'idempotence et
la résolution de conflits, et précise le rôle de **Redis** côté serveur.

Décisions actées (voir [Intégrations & API](integrations.md) §1 et §8) :

- **Hors-ligne essentiel** dès la v1 pour le terrain (synchronisation différée) ;
- Les paiements initiés sans réseau sont **enregistrés en attente** puis
  **confirmés à la synchronisation** (idempotence, pas de double débit) ;
- Le numéro de reçu **définitif** est attribué à la synchronisation
  ([Trésorerie & caisses](cash-management.md) §8) ;
- Les conflits sont gérés explicitement (jamais d'écrasement silencieux).

> ⚠️ Ce modèle est la **cible de conception v1**. La complexité du hors-ligne
> est un **risque majeur** à prototyper tôt ([planning.md](planning.md) §7) :
> le socle de synchronisation est bâti en phase 0/MVP et testé avec de vrais
> appareils hors connexion.

## 2. Décisions actées

| #   | Décision                                  | Détail d'implémentation                                                                                                                                                  |
| --- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | **Hors-ligne dès la v1**                  | Mobile agent et desktop opérateur fonctionnent **sans réseau** (saisie, consultation, reçus provisoires). La v1 couvre l'essentiel ; pas d'édition comptable hors-ligne. |
| 2   | **Enregistrement différé + confirmation** | Les opérations hors-ligne sont stockées en attente, **confirmées à la synchronisation** — jamais de double débit (idempotence).                                          |
| 3   | **Idempotence par `client_uuid`**         | Chaque opération émise porte un UUID unique généré sur l'appareil ; le serveur déduplique ([database-schema.md](database-schema.md) §2.10).                              |
| 4   | **Numéro de reçu définitif côté serveur** | Le reçu provisoire local (préfixe `P-`) est remplacé par le **n° définitif** attribué à la synchronisation (numérotation continue par caisse/jour).                      |
| 5   | **Conflits explicites**                   | Stratégie par type d'entité (voir §7) ; un conflit passe en **`en_conflit`** et est résolu humainement, jamais écrasé en silence.                                        |
| 6   | **Cache local SQLite**                    | Les appareils stockent leurs données dans une base **SQLite chiffrée** (pas Redis côté appareil).                                                                        |
| 7   | **Redis côté serveur**                    | File de traitement asynchrone, verrous d'idempotence, compteurs de numérotation, cache des catalogues et des sessions (voir §8).                                         |
| 8   | **Synchronisation delta**                 | À la reconnexion : **pull** des référentiels (delta) puis **push** de la file, en ordre, dans une transaction par lot.                                                   |

## 3. Architecture en 3 couches

```
┌──────────────────────────┐      ┌───────────────────────────┐      ┌──────────────────────────────┐
│  APPAREIL (terrain)      │      │  API DE SYNCHRONISATION   │      │  SERVEUR (central)           │
│                          │      │                           │      │                              │
│  App Flutter             │ HTTP │  POST /sync/push          │      │  PostgreSQL  ── SQLite local │
│  ├─ SQLite chiffré       │◄────►│  POST /sync/ack           │◄────►│   (source de vérité)         │
│  │   ├─ référentiels     │      │  GET  /sync/pull?since=…  │      │                              │
│  │   │   (delta, TTL)    │      │  GET  /sync/catalog/{id}  │      │  Redis                       │
│  │   ├─ file d'attente   │      │                           │      │  ├─ file de traitement      │
│  │   │   (opérations)    │      │  Auth : OAuth2 +          │      │  ├─ verrous idempotence     │
│  │   └─ cache de session │      │  certificat d'appareil    │      │  ├─ compteurs numérotation  │
│  └─ détection réseau     │      │                           │      │  ├─ cache catalogues        │
└──────────────────────────┘      └───────────────────────────┘      │  └─ pub/sub invalidations   │
                                                                    └──────────────────────────────┘
```

- **Couche appareil** : seule couche qui fonctionne hors connexion. Écrit dans
  la file d'attente locale, lit les référentiels mis en cache ;
- **API de synchronisation** : point d'entrée unique, idempotente, versionnée
  (`/api/v1/sync/…`) — voir [Intégrations & API](integrations.md) §5 ;
- **Serveur** : PostgreSQL reste la **source de vérité** ; Redis porte les
  mécanismes transverses (file, verrous, compteurs) sans jamais contenir de
  données métier durables.

> Chaque appareil est enregistré (`device_id` — certificat d'appareil) et
> rattaché à un utilisateur et à une structure (scopage — [Acteurs](actors.md) §2).

## 4. Cache local de l'appareil (SQLite chiffré)

### 4.1 Contenu

| Catégorie        | Données                                                                            | Volatilité / TTL            |
| ---------------- | ---------------------------------------------------------------------------------- | --------------------------- |
| **Référentiels** | Produits & paramètres, taux de change, plan comptable (lecture), frais par produit | Jusqu'à mise à jour serveur |

> **Hors périmètre hors-ligne (v1)** : l'**édition comptable** (écritures
> manuelles, contre-passations, clôtures) reste en ligne uniquement — décision
> n° 1 (§2). Le desktop affiche les écritures en lecture seule depuis le cache.
> | **Données de travail** | Clients/échéanciers du jour, tournées & prospects (zone, campagnes), tontines du jour | Fenêtre de travail (journée) |
> | **Transactions** | Opérations en attente (file locale), reçus provisoires | Jusqu'à acquittement |
> | **Session** | Jeton OAuth2, identité utilisateur, permissions en cache, horloge logique | TTL du jeton |
> | **Événements** | Journal local des événements (audit hors-ligne, relances) | Jusqu'à synchronisation |

### 4.2 Règles

- **Chiffrement au repos** : SQLite chiffrée (SQLCipher) ; clé dérivée du
  jeton/du mot de passe de session — jamais stockée en clair
  ([Sécurité](security.md) §4) ;
- **Permissions en cache** : le menu et les actions sont filtrés par les
  permissions locales (comportement identique hors-ligne) — l'application
  **bloque immédiatement** une action dont le privilège est absent ou expiré
  dans le cache, et le serveur **revalide systématiquement** à la
  synchronisation (jamais d'acceptation locale suivie d'un rejet) ;
- **Scopage strict** : l'appareil ne reçoit que les données de sa structure
  (agence/point de service) — jamais d'autres agences ([actors.md](actors.md) §2) ;
- **Purge** : les données de travail sont purgées après acquittement ou au-delà
  de leur TTL ; les reçus provisoires acquittés sont remplacés par le reçu
  définitif.

### 4.3 Horloge logique

Chaque appareil maintient un **compteur de version local** (LWW timestamp ou
horloge de Lamport) pour ordonner les événements émis hors-ligne. Il est
envoyé avec chaque lot (`since_token`) et sert à la détection de conflits (§7).

## 5. File d'attente locale (structure)

La file locale reflète la table `sync_queue` du serveur
([database-schema.md](database-schema.md) §8.6), en ajoutant l'état local :

| Colonne       | Type        | Notes                                                                  |
| ------------- | ----------- | ---------------------------------------------------------------------- |
| `id`          | UUID        | PK locale                                                              |
| `device_id`   | VARCHAR     | Appareil émetteur                                                      |
| `entity_type` | VARCHAR     | `repayment`, `savings_txn`, `prospect`, `collection_action`, `cash_op` |
| `entity_uuid` | UUID        | **`client_uuid`** — idempotence (§6)                                   |
| `payload`     | JSONB       | Données de l'opération (montant, devise, client, imputation…)          |
| `status`      | ENUM        | `en_attente` / `en_cours` / `traitée` / `en_conflit` / `rejetée`       |
| `attempts`    | SMALLINT    | Nombre de tentatives (réessai avec backoff)                            |
| `created_at`  | timestamptz | Horodatage local                                                       |
| `synced_at`   | timestamptz | Dernière synchronisation réussie                                       |

> La liste des `entity_type` est **extensible** : le serveur accepte les types
> définis dans la table `sync_queue` ([database-schema.md](database-schema.md)
> §8.6) plus `cash_op` (opération de caisse générique hors-ligne).

**Règles de file :**

- **FIFO par dépendance** : les opérations qui référencent une entité locale
  (prospect créé hors-ligne puis encaissement) sont ordonnées — le parent est
  poussé avant l'enfant, et l'enfant référence le `entity_uuid` du parent ;
- **Réessai avec backoff** : en cas d'échec réseau ou serveur, la file retente
  (exponentiel, plafonné) ; `attempts` est incrémenté, l'opération n'est jamais
  perdue ;
- **Rejet vs conflit** : un rejet métier (ex. solde insuffisant au moment du
  traitement) est notifié à l'utilisateur ; un **conflit** (§7) passe en
  `en_conflit` et attend une décision ;
- **Priorité** : les encaissements d'échéance passent avant les lectures ; les
  opérations sensibles (décaissement, retrait) exigent la **double validation
  et l'OTP déjà acquises sur l'appareil** avant d'entrer dans la file
  ([Sécurité](security.md) §8.1).

## 6. Idempotence

### 6.1 Principe

Toute opération émise hors-ligne porte un **`client_uuid` unique généré sur
l'appareil** (UUID v4). Le serveur garantit **au plus une** application :

1. À la réception du lot, l'API interroge le **verrou d'idempotence** (Redis
   `SETNX` sur `client_uuid`) ;
2. Si le verrou est déjà posé **et l'opération traitée**, le serveur renvoie le
   résultat déjà produit (réponse réentrante) — le client n'a pas à gérer de
   double application ;
3. La base applique une **contrainte UNIQUE partielle** sur `client_uuid`
   (index partiel `WHERE client_uuid IS NOT NULL`) comme filet de sécurité
   ([database-schema.md](database-schema.md) §13 point 4).

> **Scénario couvert** : l'appareil envoie le lot, la connexion est coupée
> avant la réponse. À la reconnexion, le même lot est renvoyé : le serveur
> reconnaît l'opération et renvoie le résultat déjà calculé — **pas de double
> débit, pas de double reçu**.

### 6.2 Implémentation côté serveur

- **Verrou** : Redis `SET client_uuid <état> NX EX <ttl>` — le verrou expire
  pour éviter les blocages, et porte l'état (`processing`, `done`) ;
- **Résultat mémorisé** : le résultat (reçu définitif, n° de transaction) est
  conservé le temps du TTL pour permettre la réponse réentrante ;
- **Écriture unique** : l'insertion en base se fait avec la contrainte UNIQUE ;
  en cas de doublon, l'API **lit** le résultat existant et le renvoie.

### 6.3 Cas particulier : `sync_queue` serveur

Le serveur reçoit le lot, **l'insère dans `sync_queue`** (statut `en_attente`)
et répond immédiatement. Un **worker asynchrone** (§8) traite la file dans
l'ordre, applique l'opération en base, attribue le reçu définitif et passe le
statut à `traitée`. L'appareil récupère les acquittements via `POST /sync/ack`
(pull des résultats).

## 7. Résolution de conflits

### 7.1 Principes

- **Jamais d'écrasement silencieux** : tout conflit est matérialisé
  (`en_conflit`), visible et résolu humainement ;
- **Stratégie par type d'entité** — le serveur applique la règle de fusion de
  l'entité (tableau ci-dessous) ;
- **Conflit = événement d'audit** : chaque résolution est tracée dans
  `audit_log` et `status_history` ([database-schema.md](database-schema.md) §11.4).

### 7.2 Stratégies par entité

| Type d'entité            | Stratégie                                                                                                 | Exemple                                                                       |
| ------------------------ | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `repayment` / `cash_op`  | **Push gagne** (dernier écrit) — idempotence par `client_uuid`                                            | Deux encaissements du même client : les deux sont conservés, imputés en ordre |
| `savings_txn`            | Push gagne ; solde recalculé côté serveur (jamais envoyé par l'appareil)                                  | Dépôt hors-ligne + retrait au guichet le même jour                            |
| `prospect`               | Fusion : champs édités localement vs serveur ; la fiche la plus complète gagne, les pièces s'additionnent | Prospect créé hors-ligne puis modifié au back-office                          |
| `collection_action`      | Push gagne (chronologie) — horodatée                                                                      | Relance terrain enregistrée hors-ligne                                        |
| `client` (coordonnées)   | **Dernier écrit horodaté** ; conflit si simultané → `en_conflit` pour décision                            | Téléphone modifié en ligne et au guichet le même jour                         |
| Référentiels (produits…) | **Serveur gagne** toujours (source de vérité) ; delta par version                                         | Taux modifié par l'opérateur pendant que l'agent était hors-ligne             |

### 7.3 Cycle de vie d'un conflit

```
opération hors-ligne ──► push ──► serveur détecte divergence
                                      │
                                      ├─ règle automatique ──► appliquée + tracée (audit)
                                      │
                                      └─ conflit manuel ──► statut en_conflit (serveur + appareil)
                                                            │
                                                            ├─ notification à l'utilisateur concerné
                                                            ├─ résolution (back-office ou agent)
                                                            └─ tracé dans audit_log → re-synchro appareil
```

- L'appareil est notifié dès que le conflit est résolu (pub/sub ou au prochain
  pull) et met à jour son cache.

## 8. Rôle de Redis côté serveur

Redis est un **accélérateur transverse** — jamais une source de vérité
métier. Ses usages :

| Usage                         | Structure Redis | Détail                                                                                                                  |
| ----------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **File de traitement**        | Streams / queue | `sync_queue` : le worker consomme les lots dans l'ordre ; AOF + persistance pour ne rien perdre                         |
| **Verrous d'idempotence**     | `SETNX` + TTL   | Un verrou par `client_uuid` — déduplication des lots renvoyés (§6)                                                      |
| **Compteurs de numérotation** | `INCR` par clé  | `receipt:{tenant}:{register}:{date}` — attribution **atomique** des n° de reçus définitifs (continuité par caisse/jour) |
| **Cache des catalogues**      | Hash / JSON     | Produits, taux, paramètres — servis aux appareils au pull, invalidés par pub/sub                                        |
| **Sessions & jetons**         | String + TTL    | Sessions OAuth2 des appareils, jetons d'appareil (révocation)                                                           |
| **Pub/Sub invalidations**     | Pub/Sub         | Notification des appareils (conflit résolu, catalogue changé, opération confirmée)                                      |

**Règles :**

- **Persistance** : la file et les compteurs sont persistés (AOF) ; la perte
  d'un compteur serait une brèche de la numérotation continue ;
- **Pas de données métier durables dans Redis** : montants, KYC et historique
  restent dans PostgreSQL ;
- **Réplication** : Redis utilisé en mode dégradé (file ralentie, jamais de
  perte) en cas d'indisponibilité du cache.

## 9. Protocole de synchronisation

### 9.1 Déclenchement

- **Manuel** (bouton « Synchroniser » avec compteur d'éléments en attente —
  wireframes `SC-MO-02`/`SC-MO-03`) ;
- **Automatique** à la reconnexion (détection réseau) — mobile et desktop ;
- **Forcé** avant une action sensible (décaissement, clôture de caisse) quand
  le réseau revient.

### 9.2 Phases

```
1. AUTH        → jeton OAuth2 + certificat d'appareil (device_id)
2. PULL        → GET /sync/pull?since=<since_token>
                 référentiels (delta) + résultats des opérations traitées
3. APPLY LOCAL → mise à jour du cache (produits, taux, reçus définitifs,
                 statuts des conflits résolus)
4. PUSH        → POST /sync/push : lot ordonné d'opérations (statut en_attente)
5. ACK         → POST /sync/ack : acquittements (reçu définitif ↔ reçu provisoire)
6. CONVERGE    → répéter 2–5 jusqu'à since_token stable (aucune donnée en attente)
```

- **Taille des lots** : limites configurables (ex. 100 opérations) pour éviter
  les timeouts sur les réseaux mobiles ;
- **Reprise** : si la connexion est coupée pendant le push, le lot est renvoyé
  en entier (idempotence §6) ;
- **Convergence** : la synchronisation n'est terminée que lorsque pull et push
  sont vides (token stable).

### 9.3 Intégrité

- Chaque lot est signé (HMAC avec la clé de l'appareil) et validé côté serveur
  ([Sécurité](security.md) §4) ;
- Les montants sont envoyés en **entier représentatif** (pas de float) ;
- Un horodatage d'émission (`emitted_at`) est conservé dans le payload pour
  l'audit et le calcul des retards (intérêts de retard à la confirmation).

## 10. Reçus provisoires → définitifs

- **Hors-ligne** : l'appareil émet un **reçu provisoire** `P-<device>-<seq>`
  (imprimable, visible client) ;
- **À la synchronisation** : le serveur attribue le **n° définitif** via le
  compteur Redis (`INCR` par tenant/caisse/jour — §8) et le renvoie dans
  l'acquittement ;
- **Cohérence** : la numérotation continue par caisse et par jour est
  strictement **serveur** (les appareils ne partagent pas de compteur)
  ([cash-management.md](cash-management.md) §8) ;
- **Impression** : le reçu imprimé hors-ligne mentionne « Reçu provisoire —
  sera remplacé par le reçu n° X à la synchronisation » ; après acquittement,
  le cache remplace le reçu provisoire par le définitif (téléchargeable).

## 11. Rapports hors-ligne (desktop opérateur)

Le desktop opérateur génère **hors-ligne** ses états du jour (PV de caisse,
encaissements, recouvrement — wireframe `SC-DK-03`) :

- Les données nécessaires sont rapatriées au pull (données de travail du jour) ;
- Les **exports** (PDF/Excel) sont générés localement et **journalisés** ;
- La génération est **horodatée et signée** ; à la reconnexion, l'appareil
  **téléverse le rapport (ou ses agrégats)** pour alimenter `report_runs` —
  chaque génération est **archivée** côté serveur
  ([database-schema.md](database-schema.md) §11.1, US-O-38). Les runs hors-ligne
  sont marqués « généré hors-ligne » et leur enregistrement serveur est créé à
  la synchronisation ;
- Les **KPI** (PAR 30, taux de recouvrement) sont calculés à partir du cache ;
  le cache affiche la **date de fraîcheur** (« données du 11/08, 08:12 ») pour
  éviter les lectures trompeuses.

## 12. Mode dégradé papier (back-office & desktop)

En cas d'indisponibilité prolongée du système, le **caissier** peut noter les
opérations sur le **cahier de caisse papier** puis les **resaisir** à la
reprise ([cash-management.md](cash-management.md) §9.4, story US-O-13) :

- Chaque opération resaisie est marquée `resaisie_flag = true` et passe par le
  **contrôle des doublons** (même client, même montant, même jour) avant
  confirmation ([database-schema.md](database-schema.md) §8.2) ;
- Le mode dégradé **mobile/desktop** (file d'attente) et le mode **papier**
  coexistent : la resaisie se fait dans l'outil desktop une fois le réseau
  revenu.

## 13. Sécurité & conformité

| Exigence                    | Application                                                                                                                                                                                                   |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Chiffrement du cache**    | SQLite chiffrée (SQLCipher) ; clé dérivée de la session, jamais en clair                                                                                                                                      |
| **Données sensibles**       | KYC et pièces d'identité : **pas** de conservation hors-ligne prolongée — téléversement différé puis purge locale (OCR + gel des avoirs à la synchro — [document-management.md](document-management.md) §9.1) |
| **Audit**                   | Événements locaux journalisés puis synchronisés dans `audit_log` (écriture seule)                                                                                                                             |
| **Révocation**              | Jeton/appareil révoqués → pull refusé, cache verrouillé à la prochaine ouverture de session                                                                                                                   |
| **OTP & double validation** | Requises **sur l'appareil avant** mise en file des opérations sensibles (décaissement, retrait)                                                                                                               |
| **Conformité RGPD/LCB-FT**  | Purge locale après traitement ; gel des avoirs vérifié **à la synchronisation** (source de vérité)                                                                                                            |

## 14. Matrice stories ↔ mécanismes

| Mécanisme                         | Stories                        | Wireframes / docs                                         |
| --------------------------------- | ------------------------------ | --------------------------------------------------------- |
| File d'attente locale + push/pull | US-O-02, US-O-13, US-C-30      | `SC-MO-03`, `SC-DK-03`                                    |
| Idempotence `client_uuid`         | US-C-30, US-O-13               | [integrations.md](integrations.md) §2.3                   |
| Reçu provisoire → définitif       | US-O-02, US-O-13               | [cash-management.md](cash-management.md) §8               |
| Prospects & pièces hors-ligne     | US-C-01, US-C-02               | `SC-MO-02`, [client-lifecycle.md](client-lifecycle.md) §2 |
| Relances terrain hors-ligne       | US-O-25, US-C-37 (visite J+14) | [collections.md](collections.md) §3                       |
| Rapports hors-ligne desktop       | US-O-11, US-O-32 → 34          | `SC-DK-03`, [reporting.md](reporting.md)                  |
| Conflits & résolution tracée      | US-O-13, US-C-30               | [database-schema.md](database-schema.md) §8.6             |
| Mode dégradé papier + resaisie    | US-O-13                        | [cash-management.md](cash-management.md) §9.4             |

## 15. Points de vigilance pour l'implémentation

1. **Prototyper tôt** : la synchro hors-ligne est le risque n° 1 — banc de
   test avec vraies coupures réseau (avion, timeouts, double envoi) dès la
   phase 0 ([planning.md](planning.md) §7) ;
2. **Horloge** : ne jamais se fier aux horloges des appareils pour l'ordre des
   opérations sensibles — horloge logique + attribution serveur ;
3. **Volumétrie** : limiter les pulls (delta) et les lots ; surveiller la
   taille de `sync_queue` (purge des `traitée` après acquittement) ;
4. **Compteurs de reçus** : tester la reprise après perte Redis (les compteurs
   persistés en AOF, valeur de secours = MAX + 1 en base) ;
5. **Conflits** : prévoir des **écrans de résolution** dans le back-office
   (liste des conflits, comparaison avant/après) dès la v1 — non négociable ;
6. **Tests d'idempotence** : scénarios de double envoi, envoi partiel, lot
   renvoyé après timeout — couverture Vitest côté API + tests d'intégration
   Flutter côté appareil.
