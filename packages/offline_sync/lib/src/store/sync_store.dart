/// Persistance du socle hors-ligne — interface `SyncStore` (offline-sync.md §4–5).
///
/// Le socle est volontairement agnostique du moteur : les tests et la démo
/// utilisent [MemorySyncStore] (déterministe, sans DLL native) ; la production
/// branche une implémentation chiffrée (Drift + SQLCipher) fournie par les apps
/// Flutter — voir `docs/mobile-agent-flutter.md §9` et la décision du spike
/// (`docs/spike-offline.md` C7 : socle partagé unique).
library;

import '../models/sync_models.dart';

/// Erreur de persistance locale.
class SyncStoreException implements Exception {
  const SyncStoreException(this.message);
  final String message;
  @override
  String toString() => 'SyncStoreException: $message';
}

/// Contrat minimal de persistance locale du socle.
abstract interface class SyncStore {
  // --- File d'attente -----------------------------------------------------
  Future<void> insertOperation(SyncOperation op);
  Future<SyncOperation?> operationById(String id);
  Future<SyncOperation?> operationByClientUuid(String clientUuid);
  Future<List<SyncOperation>> pendingOperations({int limit = 100});

  /// Toutes les opérations de la file (tous statuts) — purge, inventaire.
  Future<List<SyncOperation>> allOperations();
  Future<void> updateOperation(SyncOperation op);
  Future<void> deleteOperation(String id);
  Future<int> countByStatus(SyncStatus status);

  // --- Référentiels (delta, TTL — §4.1) ------------------------------------
  Future<void> upsertCatalogEntity(CatalogEntity entity);
  Future<List<CatalogEntity>> catalogEntities(String type);
  Future<String?> catalogSinceToken();
  Future<void> setCatalogSinceToken(String token);

  // --- Méta / horloge logique (§4.3) ---------------------------------------
  Future<String?> deviceId();
  Future<void> setDeviceId(String id);
  Future<int> logicalClock();
  Future<int> nextLogicalClock();
  Future<DateTime?> lastSyncAt();
  Future<void> setLastSyncAt(DateTime at);
}

/// Implémentation en mémoire — tests unitaires, démo et spike (SP0-T8).
/// FIFO strict : l'ordre d'insertion détermine l'ordre de sortie (les
/// dépendances parent→enfant sont gérées par [SyncQueueService.nextBatch]).
class MemorySyncStore implements SyncStore {
  final List<SyncOperation> _ops = [];
  final Map<String, List<CatalogEntity>> _catalogs = {};
  String? _sinceToken;
  String? _deviceId;
  int _clock = 0;
  DateTime? _lastSyncAt;

  // File d'attente
  @override
  Future<void> insertOperation(SyncOperation op) async {
    if (_ops.any((o) => o.clientUuid == op.clientUuid)) {
      throw SyncStoreException('client_uuid déjà en file (idempotence locale)');
    }
    _ops.add(op);
  }

  @override
  Future<SyncOperation?> operationById(String id) async =>
      _ops.where((o) => o.id == id).firstOrNull;

  @override
  Future<SyncOperation?> operationByClientUuid(String clientUuid) async =>
      _ops.where((o) => o.clientUuid == clientUuid).firstOrNull;

  @override
  Future<List<SyncOperation>> pendingOperations({int limit = 100}) async =>
      _ops.where((o) => o.status == SyncStatus.enAttente).take(limit).toList();

  @override
  Future<List<SyncOperation>> allOperations() async => List.unmodifiable(_ops);

  @override
  Future<void> updateOperation(SyncOperation op) async {
    final i = _ops.indexWhere((o) => o.id == op.id);
    if (i < 0) throw SyncStoreException('opération inconnue: ${op.id}');
    _ops[i] = op;
  }

  @override
  Future<void> deleteOperation(String id) async =>
      _ops.removeWhere((o) => o.id == id);

  @override
  Future<int> countByStatus(SyncStatus status) async =>
      _ops.where((o) => o.status == status).length;

  // Référentiels
  @override
  Future<void> upsertCatalogEntity(CatalogEntity entity) async {
    final list = _catalogs.putIfAbsent(entity.type, () => []);
    list.removeWhere((e) => e.id == entity.id);
    list.add(entity);
  }

  @override
  Future<List<CatalogEntity>> catalogEntities(String type) async =>
      List.unmodifiable(_catalogs[type] ?? const []);

  @override
  Future<String?> catalogSinceToken() async => _sinceToken;

  @override
  Future<void> setCatalogSinceToken(String token) async => _sinceToken = token;

  // Méta
  @override
  Future<String?> deviceId() async => _deviceId;

  @override
  Future<void> setDeviceId(String id) async => _deviceId = id;

  @override
  Future<int> logicalClock() async => _clock;

  @override
  Future<int> nextLogicalClock() async => ++_clock;

  @override
  Future<DateTime?> lastSyncAt() async => _lastSyncAt;

  @override
  Future<void> setLastSyncAt(DateTime at) async => _lastSyncAt = at;

}
