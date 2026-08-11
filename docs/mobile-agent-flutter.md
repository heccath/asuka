# Mobile agent — Implémentation Flutter

## 1. Objectif & périmètre

Ce document décrit **l'implémentation Flutter du mobile agent** : repository
hors-ligne, file d'attente, détection réseau et écran de synchronisation. Il
traduit en code la conception du [Cache hors-ligne & synchronisation](offline-sync.md)
et des wireframes mobiles `SC-MO-02` (tournées & prospects) et `SC-MO-03`
(encaissements hors-ligne) — [wireframes.md](wireframes.md) §9–10.

Périmètre couvert :

- **Structure du projet** dans le monorepo (`apps/mobile/`) ;
- **Repository hors-ligne** : accès aux données en SQLite chiffrée (Drift +
  SQLCipher), pattern repository avec lecture locale d'abord ;
- **File d'attente locale** : persistance, états, réessais, ordre ;
- **Détection réseau** : écoute de la connectivité, machine à états ;
- **Écran de synchronisation** : états UI, déclenchement, retour d'information ;
- **Résolution de conflits côté UI** et **sécurité** des données locales.

> ⚠️ Cible de conception v1. Le code est **indicatif** (pseudo-Dart) et sera
> raffiné au sprint 0. Les choix de packages sont ceux du catalogue de
> référence ([architecture.md](architecture.md) §3.3) ; les versions exactes
> seront figées dans `pubspec.yaml`.

## 2. Décisions actées (implémentation)

| #   | Décision                                | Application dans le code                                                                                                        |
| --- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **SQLite chiffrée (Drift + SQLCipher)** | Base locale via `drift` + `sqlcipher_flutter_libs` ; clé dérivée de la session, jamais en clair ([security.md](security.md) §4) |
| 2   | **Lecture locale d'abord**              | Tous les repository exposent des flux réactifs Drift (`Stream`) ; l'écran lit le cache, la synchro rafraîchit                   |
| 3   | **Écriture différée**                   | Toute écriture passe par la file d'attente locale ; jamais d'appel réseau direct depuis un écran                                |
| 4   | **Idempotence par `client_uuid`**       | Généré sur l'appareil (`Uuid().v4()`), stocké avec l'opération, envoyé au serveur (offline-sync.md §6)                          |
| 5   | **Reçu provisoire `P-`**                | Attribué localement, remplacé par le n° définitif à l'acquittement ([cash-management.md](cash-management.md) §8)                |
| 6   | **Détection réseau par événement**      | `connectivity_plus` + stratégie de confirmation (ping API) ; jamais de faux positif                                             |
| 7   | **UI réactive**                         | Riverpod (`StateNotifier`/`AsyncNotifier`) pour l'état ; la file et la connectivité exposent des streams                        |
| 8   | **Permissions en cache**                | Filtrées localement au démarrage, revalidées à la synchro ([actors.md](actors.md) §5.3)                                         |

## 3. Structure du projet (`apps/mobile/`)

```
apps/mobile/
├── pubspec.yaml                  # Dépendances : drift, drift_flutter, sqlcipher_flutter_libs,
│                                #   connectivity_plus, flutter_secure_storage, dio, riverpod,
│                                #   go_router, uuid, intl
├── lib/
│   ├── main.dart                 # Point d'entrée, injection des dépendances
│   ├── app.dart                  # MaterialApp, thème, routes (go_router)
│   ├── core/
│   │   ├── network/              # Détection réseau (connectivity_plus + ping)
│   │   ├── sync/                 # File d'attente, protocole, orchestrateur
│   │   ├── storage/              # DriftDatabase, SecureStorage, horloge logique
│   │   └── permissions/          # Permissions en cache, scopage
│   ├── data/
│   │   ├── local/                # Tables Drift (miroir du schéma serveur)
│   │   ├── remote/               # Client API (Dio), DTO, endpoints /sync/*
│   │   └── repositories/         # Implémentations des repository
│   ├── domain/
│   │   ├── models/               # Entités métier (Prospect, Payment, Tournée…)
│   │   ├── repositories/         # Interfaces (abstract)
│   │   └── services/             # Règles métier (imputation, reçu provisoire)
│   └── features/
│       ├── tournee/              # SC-MO-02 — tournée & prospects
│       ├── encaissement/         # SC-MO-03 — encaissement hors-ligne
│       └── synchronisation/      # Écran de synchronisation + conflits
└── test/                         # Unit, widget, intégration (voir §10)
```

> L'app Flutter vit **dans le monorepo** mais est gérée par **pub** (pas de
> `package.json`) — Yarn l'ignore ([architecture.md](architecture.md) §3.3).
> L'API d'asuka est consommée via la couche `data/remote/`.

## 4. Repository hors-ligne (offline-first)

### 4.1 Principe

Tous les repository implémentent une interface `domain/repositories`, avec une
implémentation **locale d'abord** : lecture depuis Drift (streams réactifs),
écriture dans la file d'attente.

```dart
abstract class RepaymentRepository {
  Stream<List<Installment>> watchEcheancesDuJour(DateTime jour);
  Future<PaymentReceipt> enregistrerEncaissement(Encaissement input);
}

class RepaymentRepositoryImpl implements RepaymentRepository {
  final LocalDatabase _db;        // Drift chiffré
  final SyncQueueService _queue;  // file d'attente locale
  final Clock _clock;             // horloge logique locale

  @override
  Stream<List<Installment>> watchEcheancesDuJour(DateTime jour) =>
      _db.watchEcheancesDuJour(jour); // lecture locale, reactive

  @override
  Future<PaymentReceipt> enregistrerEncaissement(Encaissement input) async {
    final clientUuid = Uuid().v4();              // idempotence (offline-sync.md §6)
    final provisoire = ReceiptProvisoire(seq: _clock.nextSeq());
    await _queue.enqueue(
      entityType: 'repayment',
      entityUuid: clientUuid,
      payload: input.toJson()..['receipt_provisoire'] = provisoire.tag,
    );
    return PaymentReceipt.provisoire(provisoire, input);
  }
}
```

### 4.2 Tables locales (Drift)

Les tables locales sont le **miroir réduit** du schéma serveur
([database-schema.md](database-schema.md)) — uniquement ce dont l'agent a
besoin hors-ligne :

| Table Drift           | Source serveur        | Contenu                                                                                                   |
| --------------------- | --------------------- | --------------------------------------------------------------------------------------------------------- |
| `clients_locaux`      | `clients`             | Clients de la zone, statut, échéancier résumé                                                             |
| `installments_locaux` | `installments`        | Échéances du jour (imputation « tombe juste »)                                                            |
| `prospects_locaux`    | `prospects`           | Fiches prospect de la tournée, pièces en attente                                                          |
| `tontines_locaux`     | `tontines`            | Tontines du jour, cotisations                                                                             |
| `sync_queue_locale`   | `sync_queue` (miroir) | Opérations en attente, états, tentatives, **`parent_entity_uuid`** (dépendance FIFO — offline-sync.md §5) |
| `receipts_locaux`     | — (local)             | Reçus provisoires `P-` ↔ reçus définitifs (après acquittement)                                            |
| `catalogues`          | produits/paramètres   | Produits, taux, frais — TTL, versionnés                                                                   |

> **Contraintes locales** : `client_uuid` UNIQUE dans `sync_queue_locale`
> (idempotence dès l'appareil) ; montants en `INTEGER` (centimes) — jamais de
> float pour l'argent.

### 4.3 Imputation & reçu provisoire (service métier)

```dart
class ImputationService {
  // Règle actée (cash-management.md §4.2) : imputation exacte échéance,
  // intérêts de retard, trop-perçu -> échéances suivantes ou compte d'attente.
  Imputation calculer(Encaissement input, Installment echeance) { … }
}

class ReceiptService {
  // Numéro provisoire local : P-<device>-<seq> (offline-sync.md §10).
  // Le numéro définitif est attribué par le serveur à la synchronisation.
  String provisoire(String deviceId, int seq) => 'P-$deviceId-$seq';
}
```

## 5. File d'attente locale (SyncQueue)

### 5.1 États & transitions

```
en_attente ──► en_cours ──► traitée ──► (acquittée, purgée du cache)
   │              │
   ▼              ▼
 rejetée       en_conflit ──► résolution (UI) ──► re-tentée ou annulée
```

- **`en_attente`** : opération émise hors-ligne, non encore envoyée ;
- **`en_cours`** : lot en cours d'envoi (verrou local — pas de double envoi
  simultané) ;
- **`traitée`** : acquittée par le serveur (reçu définitif reçu) — conservée
  jusqu'à confirmation visuelle, puis purgée ;
- **`rejetée`** : rejet métier (ex. solde insuffisant au traitement) —
  notifiée, proposée à l'utilisateur ;
- **`en_conflit`** : divergence détectée par le serveur (offline-sync.md §7) —
  l'écran de conflit guide la résolution.

### 5.2 Ordonnancement & réessai

```dart
class SyncQueueService {
  Future<void> enqueue({required String entityType, required String entityUuid,
                       required Map<String, dynamic> payload}) async {
    await _db.syncQueueLocale.insert(SyncQueueCompanion.insert(
      entityType: entityType,
      entityUuid: entityUuid,
      payload: Value(jsonEncode(payload)),
      status: Value(SyncStatus.en_attente),
      attempts: const Value(0),
    ));
    _syncTrigger.notify();   // signal à l'orchestrateur (réseau OK) ou attente
  }

  Future<List<SyncQueueEntry>> nextBatch({int limit = 100}) {
    // FIFO par dépendance : parent (prospect) avant enfant (encaissement).
    // L'enfant référence `parent_entity_uuid` ; il est retardé tant que le
    // parent est encore en_attente dans la file.
    final pendingParents = _db.syncQueueLocale
        .where((t) => t.status.equalsValue(SyncStatus.en_attente))
        .map((t) => t.entityUuid);
    return _db.syncQueueLocale.select()
      ..where((t) => t.status.equalsValue(SyncStatus.en_attente)
          & (t.parentEntityUuid.isNull() |
              t.parentEntityUuid.isNotIn(pendingParents)))
      ..orderBy([(t) => OrderingTerm.asc(t.createdAt)])
      ..limit(limit).get();
  }

  Future<void> markFailed(SyncQueueEntry e) async {
    // Backoff exponentiel : attempts++, prochain essai = now + min(2^n, cap).
    final n = e.attempts + 1;
    await _db.syncQueueLocale.updateEntry(e.id, attempts: n,
        nextAttemptAt: DateTime.now().add(
            Duration(seconds: min(pow(2, n).toInt(), 600))));
  }
}
```

- **Verrou local** : une seule exécution de batch à la fois (flag
  `en_cours` + exclusion mutuelle en mémoire) ;
- **Backoff** : exponentiel plafonné (`2^n` secondes, cap 10 min) — l'opération
  n'est **jamais perdue** (offline-sync.md §5) ;
- **Taille des lots** : 100 opérations max (réseaux mobiles) ;
- **Priorité** : encaissements d'échéance avant lectures ; opérations sensibles
  (décaissement, retrait) requièrent OTP + double validation **acquise avant**
  la mise en file ([security.md](security.md) §8.1).

## 6. Détection réseau

### 6.1 Principe

`connectivity_plus` signale les **types de connexion** (wifi/mobile/aucune).
Un simple changement de type ne garantit pas l'accès à l'API : l'app **confirme**
par un ping léger (`GET /health` avec timeout court) avant de déclarer le réseau
disponible.

### 6.2 Machine à états

```
   ┌─────────┐  type réseau change   ┌────────────┐  ping OK   ┌──────────┐
   │ HORS-   │ ───────────────────►  │ VÉRIF-     │ ─────────► │ EN       │
   │ LIGNE   │ ◄───────────────────  │ ATION      │ ◄────────  │ LIGNE    │
   └─────────┘    type perdu / ping  └────────────┘   ping KO  └────┬─────┘
        ▲                            KO                                │ reconnexion
        └──────────────────────────────────────────────────────────────┘
```

- **`hors_ligne`** : pas de réseau — l'app fonctionne en cache, la file
  accumule, l'en-tête affiche 📴 ;
- **`vérification`** : type réseau présent mais non confirmé — ping API ;
- **`en_ligne`** : ping OK — l'orchestrateur déclenche la synchro automatique.

```dart
class NetworkController extends StateNotifier<NetworkState> {
  NetworkController(this._connectivity, this._api)
      : super(NetworkState.horsLigne) {
    _sub = _connectivity.onConnectivityChanged.listen((results) async {
      final hasType = results.any((r) => r != ConnectivityResult.none);
      state = hasType ? NetworkState.verification : NetworkState.horsLigne;
      if (hasType && await _api.healthCheck()) {
        state = NetworkState.enLigne;      // -> déclenche SyncOrchestrator
      } else {
        state = NetworkState.horsLigne;
      }
    });
  }
}
```

- **Faux positifs évités** : le ping API est le seul critère fiable
  (wifi captif, VPN cassé…) ;
- **Dégradé** : si le ping échoue sur wifi, l'app reste en `hors_ligne`
  (pas de bascule automatique vers la data mobile sans consentement).

## 7. Orchestrateur de synchronisation

Reprend le protocole en 6 phases (offline-sync.md §9) :

```dart
class SyncOrchestrator {
  Future<SyncReport> synchroniser() async {
    final auth = await _session.ensureValid();     // 1. AUTH (OAuth2 + device)
    await _pull.references(auth);                  // 2. PULL référentiels (delta)
    await _applyLocal();                           // 3. APPLY : applique le delta au
                                                   //    cache + reçus définitifs reçus
    final batch = await _queue.nextBatch();        // 4. PUSH lot (idempotent)
    final acks = await _api.pushBatch(auth, batch);
    await _handleAcks(acks);                       // 5. ACK : reçu définitif, conflits
    if (await _queue.hasPending()) await synchroniser(); // 6. CONVERGE (récursif)
    return SyncReport(ok: true, synced: acks.length);
  }
}
```

- **Reprise** : si la connexion est coupée pendant le push, le lot est renvoyé
  en entier (idempotence `client_uuid` — offline-sync.md §6) ;
- **Convergence** : la synchro ne s'arrête que lorsque la file est vide et le
  `since_token` stable ;
- **Exécution unique** : l'orchestrateur est protégé contre les déclenchements
  simultanés (manuel + reconnexion auto).

## 8. Écran de synchronisation

### 8.1 Maquette textuelle

```text
┌────────────────────────────────┐
│ 10:12   [Opérateur IMF]   📶 👤 │   ← état réseau + profil agent
│                                │
│  Synchronisation               │
│  ┌──────────────────────────┐  │
│  │  ◎ En attente (3)        │  │
│  │  ⏳ P-042 · Diallo · 92 5…│  │
│  │  ⏳ P-041 · Sarr · épargne│  │
│  │  ⏳ P-040 · Fall · tontine│  │
│  │                          │  │
│  │  Dernière synchro : 08:12│  │
│  │  [ Synchroniser ]        │  │
│  └──────────────────────────┘  │
│                                │
│  ⚠ 1 conflit à résoudre        │
│  [ Voir les conflits ]         │
│                                │
├────────────────────────────────┤
│  🏠    👥    💳    ⚙️           │
└────────────────────────────────┘
```

### 8.2 États de l'écran

| État        | Affichage                                                                           | Déclenchement                             |
| ----------- | ----------------------------------------------------------------------------------- | ----------------------------------------- |
| **Idle**    | Compteur d'attente, bouton Synchroniser, « Dernière synchro »                       | Ouverture de l'écran, retour de tournée   |
| **Synchro** | Progression par phase (Pull → Push → Acquittements), lot en cours animé             | Bouton, reconnexion auto, action sensible |
| **Succès**  | Toast « X opérations synchronisées », reçus définitifs affichés, file vidée         | Fin de convergence                        |
| **Erreur**  | Bannière (réseau, serveur), opérations **conservées** dans la file, réessai proposé | Échec réseau / rejet d'API                |
| **Conflit** | Badge ⚠ + liste des conflits, écran de résolution (avant/après, choix)              | Statut `en_conflit` reçu à l'acquittement |
| **Rejet**   | Notification avec motif (ex. solde insuffisant), opération sortie de la file        | Rejet métier du serveur                   |

### 8.3 Résolution de conflits (UI)

```dart
class ConflictScreen extends ConsumerWidget {
  // Deux colonnes : « Appareil (hors-ligne) » vs « Serveur (vérité) ».
  // Boutons : [ Garder appareil ] [ Garder serveur ] [ Fusionner ] [ Annuler ]
  // Toute décision est envoyée au serveur (POST /sync/resolve) puis tracée
  // dans audit_log (offline-sync.md §7.3) et le cache local est actualisé.
}
```

- **Jamais d'écrasement silencieux** : chaque conflit est visible et résolu
  par l'utilisateur (offline-sync.md §7) ;
- **Comparaison avant/après** : les valeurs locales et serveur sont affichées
  côte à côte ;
- **Annulation** : retire l'opération de la file sans l'appliquer (jamais de
  suppression de données serveur).

## 9. Sécurité côté appareil

| Exigence                    | Implémentation Flutter                                                                                                |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| **Chiffrement de la base**  | `drift` + `sqlcipher_flutter_libs` ; clé dérivée de la session (dérivation PBKDF2)                                    |
| **Secrets & jetons**        | `flutter_secure_storage` (Keychain/Keystore/DPAPI) — jeton OAuth2, clé HMAC, device_id                                |
| **Permissions**             | Filtrées au démarrage depuis le cache ; revalidées à chaque synchro ([actors.md](actors.md) §5.3)                     |
| **OTP & double validation** | Saisie OTP + 2ᵉ personne **avant** mise en file des opérations sensibles (retrait, décaissement)                      |
| **Purge**                   | Pièces KYC téléversées à la synchro puis **purgées localement** (conservation courte — [security.md](security.md) §4) |
| **Révocation**              | Appareil révoqué → pull refusé, verrouillage à la prochaine ouverture de session                                      |

## 10. Tests

| Niveau           | Cible                                                                                | Exemples                                                              |
| ---------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| **Unit (Dart)**  | Services métier purs (imputation, reçu provisoire, backoff)                          | `calculImputation`, `provisoire()`, `nextBatch()` ordre/dépendances   |
| **Unit (Drift)** | Repository avec base en mémoire (`NativeDatabase.memory()`)                          | `enregistrerEncaissement` → ligne `sync_queue_locale` + `client_uuid` |
| **Widget**       | Écran de synchronisation dans chaque état (idle, synchro, succès, erreur, conflit)   | Riverpod avec overrides de contrôleurs factices                       |
| **Intégration**  | Orchestrateur avec API simulée (MockClient Dio) : coupure pendant push, double envoi | Idempotence : le lot renvoyé ne crée qu'**une** opération             |
| **E2E (manuel)** | Vraies coupures réseau (mode avion) sur appareil physique                            | Tournée complète hors-ligne puis synchro en zone couverte             |

> La complexité du hors-ligne est un **risque majeur à prototyper tôt**
> ([planning.md](planning.md) §7) : le socle (DB chiffrée + file + orchestrateur)
> est bâti en phase 0/MVP avec les tests d'intégration ci-dessus.

## 11. Matrice stories ↔ composants

| Composant Flutter             | Stories                   | Références                                           |
| ----------------------------- | ------------------------- | ---------------------------------------------------- |
| Repository hors-ligne (Drift) | US-C-01, US-C-02, US-O-02 | [offline-sync.md](offline-sync.md) §4                |
| File d'attente (`SyncQueue`)  | US-O-02, US-C-30, US-O-13 | [offline-sync.md](offline-sync.md) §5                |
| Détection réseau              | — (transverse)            | [integrations.md](integrations.md) §2.3              |
| Orchestrateur de synchro      | US-O-13, US-C-30          | [offline-sync.md](offline-sync.md) §9                |
| Écran de synchronisation      | US-O-13, US-C-30          | `SC-MO-02/03` ([wireframes.md](wireframes.md) §9–10) |
| Résolution de conflits        | US-O-13, US-C-30          | [offline-sync.md](offline-sync.md) §7                |
| Tournée & prospects           | US-C-01, US-C-02          | `SC-MO-02` ([wireframes.md](wireframes.md) §9)       |
| Encaissement hors-ligne       | US-O-02, US-C-30          | `SC-MO-03` ([wireframes.md](wireframes.md) §10)      |

## 12. Points de vigilance pour l'implémentation

1. **Ne jamais lire le réseau depuis un écran** : tout passe par les repository
   et la file — la synchro est la seule couche qui parle à l'API ;
2. **Horloges** : ne jamais comparer les horodatages des appareils pour des
   décisions sensibles — horloge logique locale + attribution serveur
   ([offline-sync.md](offline-sync.md) §4.3) ;
3. **Base en mémoire pour les tests** : `NativeDatabase.memory()` permet des
   tests unitaires rapides sans SQLCipher (qui reste actif en prod) ;
4. **Migrations Drift** : versionner le schéma local ; une migration ratée ne
   doit **jamais** supprimer la file d'attente (perte de données) ;
5. **Consentement réseau** : ne pas basculer automatiquement wifi → data
   mobile sans consentement (coût) ;
6. **Mesure** : télémétrie du taux de synchro réussie au 1er essai et du
   nombre de conflits — indicateurs de santé du terrain
   ([reporting.md](reporting.md) §3).
