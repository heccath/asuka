/// File d'attente locale — `SyncQueueService` (offline-sync.md §5).
///
/// - FIFO par dépendance : un enfant (`parent_entity_uuid`) n'est poussé
///   qu'après son parent (prospect créé hors-ligne puis encaissement) ;
/// - Réessai avec backoff exponentiel plafonné (§5) — l'opération n'est
///   jamais perdue ;
/// - Contrainte d'idempotence : `client_uuid` UNIQUE dès l'appareil ;
/// - Verrou local anti double-envoi simultané.
library;

import 'dart:math' as math;

import 'package:uuid/uuid.dart';

import '../models/sync_models.dart';
import '../store/sync_store.dart';

class SyncQueueService {
  SyncQueueService(this._store, {Uuid? uuid}) : _uuid = uuid ?? const Uuid();

  final SyncStore _store;
  final Uuid _uuid;

  static const int _maxBackoffSeconds = 600; // plafond backoff : 10 min

  bool _sending = false;

  bool get isSending => _sending;

  /// Met une opération en file (idempotence `client_uuid` locale).
  ///
  /// Renvoie l'opération créée. Le `client_uuid` est généré ici si absent.
  Future<SyncOperation> enqueue({
    required SyncEntityType entityType,
    String? clientUuid,
    required Map<String, dynamic> payload,
    String? parentEntityUuid,
  }) async {
    final uuid = clientUuid ?? _uuid.v4();
    final existing = await _store.operationByClientUuid(uuid);
    if (existing != null) return existing; // idempotent dès l'appareil

    final clock = await _store.nextLogicalClock();
    final op = SyncOperation(
      id: _uuid.v4(),
      deviceId: await _store.deviceId() ?? 'device',
      entityType: entityType,
      clientUuid: uuid,
      payload: payload,
      parentEntityUuid: parentEntityUuid,
      status: SyncStatus.enAttente,
      createdAt: DateTime.now(),
    );
    // Horloge logique portée dans le payload (offline-sync.md §4.3).
    payload['logical_clock'] = clock;
    await _store.insertOperation(op);
    return op;
  }

  /// Prochain lot à pousser : FIFO par dépendance, parent avant enfant.
  ///
  /// Un enfant dont le parent est encore `en_attente` est retardé.
  Future<List<SyncOperation>> nextBatch({int limit = 100}) async {
    final pending = await _store.pendingOperations(limit: 1000);
    if (pending.isEmpty) return const [];

    // Retarde les ENFANTS dont le parent est encore en attente (FIFO par
    // dépendance : le parent part avant l'enfant).
    final childrenBlocked = pending
        .where((o) => o.parentEntityUuid != null)
        .where((o) => pending.any((p) => p.clientUuid == o.parentEntityUuid))
        .map((o) => o.clientUuid)
        .toSet();

    final ready =
        pending.where((o) => !childrenBlocked.contains(o.clientUuid)).toList();
    // Ordre FIFO : par horloge logique puis date de création.
    ready.sort((a, b) {
      final ca = (a.payload['logical_clock'] as num?)?.toInt() ?? 0;
      final cb = (b.payload['logical_clock'] as num?)?.toInt() ?? 0;
      final c = ca.compareTo(cb);
      if (c != 0) return c;
      return (a.createdAt ?? DateTime(0)).compareTo(b.createdAt ?? DateTime(0));
    });
    return ready.take(limit).toList();
  }

  /// Marque l'opération `en_cours` (verrou local). Échoue si un envoi est déjà
  /// en cours pour éviter le double envoi simultané.
  ///
  /// Le verrou est **purement en mémoire** : l'orchestrateur garantit le
  /// `releaseLock()` dans son `finally` (même en cas d'exception), donc la file
  /// ne peut jamais rester bloquée par un push interrompu.
  Future<bool> tryLock(SyncOperation op) async {
    if (_sending) return false;
    _sending = true;
    await _store.updateOperation(op.copyWith(status: SyncStatus.enCours));
    return true;
  }

  Future<void> releaseLock() async => _sending = false;

  /// Échec réseau/serveur : backoff exponentiel plafonné (§5).
  Future<void> markFailed(SyncOperation op) async {
    final n = op.attempts + 1;
    final backoffSeconds = math.min(math.pow(2, n).toInt(), _maxBackoffSeconds);
    await _store.updateOperation(op.copyWith(
      status: SyncStatus.enAttente,
      attempts: n,
      nextAttemptAt: DateTime.now().add(Duration(seconds: backoffSeconds)),
    ));
  }

  /// Acquittement reçu : statut `traitee`, `synced_at` posé (§5.1).
  Future<void> markTreated(SyncOperation op, {DateTime? at}) async {
    await _store.updateOperation(op.copyWith(
      status: SyncStatus.traitee,
      syncedAt: at ?? DateTime.now(),
    ));
  }

  /// Conflit détecté : statut `en_conflit` — jamais écrasé en silence (§7).
  Future<void> markConflict(SyncOperation op) async {
    await _store.updateOperation(op.copyWith(status: SyncStatus.enConflit));
  }

  /// Rejet métier : statut `rejetee` (sortie de la file, notification).
  Future<void> markRejected(SyncOperation op) async {
    await _store.updateOperation(op.copyWith(status: SyncStatus.rejetee));
  }

  /// Annulation (résolution conflit « annuler ») : retire de la file.
  Future<void> cancel(SyncOperation op) async =>
      _store.deleteOperation(op.id);

  /// Purge des opérations acquittées (offline-sync.md §4.2 : purge après
  /// acquittement). Renvoie le nombre de lignes purgées.
  Future<int> purgeTreated() async {
    var purged = 0;
    for (final o in await _store.allOperations()) {
      if (o.status == SyncStatus.traitee && o.syncedAt != null) {
        await _store.deleteOperation(o.id);
        purged++;
      }
    }
    return purged;
  }

  /// Nombre d'opérations en attente (compteur affiché par l'écran — §8.1).
  Future<int> pendingCount() async =>
      await _store.countByStatus(SyncStatus.enAttente) +
          await _store.countByStatus(SyncStatus.enCours);

  Future<bool> hasPending() async => await pendingCount() > 0;

  Future<bool> hasConflicts() async =>
      await _store.countByStatus(SyncStatus.enConflit) > 0;
}
