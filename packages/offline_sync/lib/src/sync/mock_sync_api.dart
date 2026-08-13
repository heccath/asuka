/// Client mock de synchronisation — reproduit fidèlement le comportement du
/// mock serveur `packages/api-contracts/mock/mock-sync.mjs` (SP0-T4) en pur
/// Dart, pour les tests d'intégration de l'orchestrateur sans réseau :
///
/// - **Idempotence** : résultat mémorisé par `client_uuid` → réponse réentrante
///   (pas de double application quand le lot est renvoyé) ;
/// - **Reçus définitifs** `R-YYYYMMDD-NNNN` attribués séquentiellement ;
/// - **Conflits** : `prospect` avec `payload.duplicate == true` → `en_conflit` ;
/// - **Pull delta** : référentiels versionnés, filtrés par `since_token`.
library;

import '../models/sync_models.dart';
import 'sync_api.dart';

class MockSyncApiClient implements SyncApiClient {
  MockSyncApiClient({this.dropRate = 0, this.timeoutBeforeResponse})
      : _results = <String, Ack>{},
        _conflicts = <String, ConflictResult>{},
        _catalogs = <String, List<CatalogEntity>>{},
        _receiptSeq = <String, int>{};

  /// Probabilité 0..1 de « couper » la connexion (simulateur de coupure).
  /// Mutable pour simuler une panne puis la résolution en cours de test.
  double dropRate;

  /// Si non nul, le serveur « ne répond pas » (timeout simulé).
  final Duration? timeoutBeforeResponse;

  final Map<String, Ack> _results;
  final Map<String, ConflictResult> _conflicts;
  final Map<String, List<CatalogEntity>> _catalogs;
  final Map<String, int> _receiptSeq;
  int _sinceCounter = 0;

  int pushCalls = 0;
  int healthCalls = 0;

  // --- Configuration du mock ----------------------------------------------
  void seedCatalog(String type, CatalogEntity entity) {
    _catalogs.putIfAbsent(type, () => []).add(entity);
  }

  String _nextReceipt(String deviceId) {
    final key = '$deviceId:${DateTime.now().toIso8601String().substring(0, 10)}';
    final seq = (_receiptSeq[key] ?? 0) + 1;
    _receiptSeq[key] = seq;
    return 'R-${DateTime.now().toIso8601String().substring(0, 10).replaceAll('-', '')}-${seq.toString().padLeft(4, '0')}';
  }

  String _sinceToken() => 'tok-${++_sinceCounter}';

  int _sinceVersion(String? since) {
    final m = RegExp(r'^tok-(\d+)$').firstMatch(since ?? '');
    return m == null ? 0 : int.parse(m.group(1)!);
  }

  // --- Implémentation ------------------------------------------------------
  @override
  Future<PushResponse> push({
    required String deviceId,
    required List<SyncOperation> operations,
  }) async {
    pushCalls++;
    if (timeoutBeforeResponse != null) {
      await Future<void>.delayed(timeoutBeforeResponse!);
      throw const SyncApiException('timeout simulé (mock)');
    }
    if (dropRate > 0 && (DateTime.now().millisecondsSinceEpoch % 100) / 100 < dropRate) {
      throw const SyncApiException('connexion coupée (mock)');
    }

    final accepted = <Ack>[];
    final conflicts = <ConflictResult>[];
    final rejected = <RejectedResult>[];

    for (final op in operations) {
      final uuid = op.clientUuid;
      // Une opération monétaire SANS montant et SANS report (archive) est un
      // rejet de validation (champ requis côté serveur). Les cash_op de type
      // `report_run` (archivage de rapport hors-ligne, US-O-38) n'ont pas de
      // montant : elles sont acceptées telles quelles.
      final isMonetaryOp = op.entityType == SyncEntityType.repayment ||
          op.entityType == SyncEntityType.savingsTxn ||
          (op.entityType == SyncEntityType.cashOp &&
              op.payload['report_run'] == null);
      if (uuid.isEmpty || isMonetaryOp && op.payload['montant'] == null) {
        rejected.add(RejectedResult(
          clientUuid: uuid,
          errorCode: 'VALIDATION',
          message: 'champ montant manquant',
        ));
        continue;
      }
      // Idempotence : résultat déjà produit → réponse réentrante.
      final existing = _results[uuid] ?? _conflicts[uuid];
      if (existing != null) {
        if (existing is Ack) accepted.add(existing);
        if (existing is ConflictResult) conflicts.add(existing);
        continue;
      }
      // Règle de conflit simulée : prospect dupliqué.
      if (op.entityType == SyncEntityType.prospect && op.payload['duplicate'] == true) {
        final c = ConflictResult(
          clientUuid: uuid,
          conflictType: 'prospect',
          reason: 'coordonnées modifiées simultanément',
        );
        _conflicts[uuid] = c;
        conflicts.add(c);
        continue;
      }
      final ack = Ack(
        clientUuid: uuid,
        receiptNo: _nextReceipt(deviceId),
        processedAt: DateTime.now(),
      );
      _results[uuid] = ack;
      accepted.add(ack);
    }

    return PushResponse(
      accepted: accepted,
      conflicts: conflicts,
      rejected: rejected,
      nextToken: _sinceToken(),
    );
  }

  @override
  Future<void> ack({required String deviceId, required List<Ack> acks}) async {
    if (timeoutBeforeResponse != null) {
      await Future<void>.delayed(timeoutBeforeResponse!);
      throw const SyncApiException('timeout simulé (mock)');
    }
    // Acquittés : le mock retire le résultat mémorisé (le client a confirmé).
    for (final a in acks) {
      _results.remove(a.clientUuid);
    }
  }

  @override
  Future<PullResult> pull({String? sinceToken}) async {
    if (timeoutBeforeResponse != null) {
      await Future<void>.delayed(timeoutBeforeResponse!);
      throw const SyncApiException('timeout simulé (mock)');
    }
    final version = _sinceVersion(sinceToken);
    final entities = <CatalogEntity>[];
    for (final items in _catalogs.values) {
      for (final item in items) {
        if (item.version > version) entities.add(item);
      }
    }
    return PullResult(
      sinceToken: _sinceToken(),
      entities: entities,
      receipts: _results.values.toList(),
      resolvedConflicts: const [],
    );
  }

  @override
  Future<bool> healthCheck() async {
    healthCalls++;
    return true;
  }
}
