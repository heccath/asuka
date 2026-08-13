/// Orchestrateur de synchronisation — protocole 6 phases (offline-sync.md §9).
///
/// ```
/// 1. AUTH    → session valide (jeton + device_id)
/// 2. PULL    → GET /sync/pull?since=<since_token> (delta référentiels + résultats)
/// 3. APPLY   → mise à jour du cache (produits, reçus définitifs, conflits résolus)
/// 4. PUSH    → POST /sync/push : lot ordonné d'opérations (statut en_attente)
/// 5. ACK     → acquittements (reçu définitif ↔ provisoire)
/// 6. CONVERGE→ répéter 2–5 jusqu'à since_token stable (file vide)
/// ```
///
/// - **Reprise** : si la connexion est coupée pendant le push, le lot est
///   renvoyé en entier (idempotence `client_uuid` — §6) ;
/// - **Exécution unique** : protégé contre les déclenchements simultanés
///   (manuel + reconnexion auto) ;
/// - **Convergence** : ne s'arrête que lorsque la file est vide et le
///   `since_token` stable.
library;

import 'dart:async';

import '../models/sync_models.dart';
import '../queue/sync_queue.dart';
import '../store/sync_store.dart';
import 'sync_api.dart';

class SyncOrchestrator {
  SyncOrchestrator({
    required this.store,
    required this.queue,
    required this.api,
    this.batchSize = 100,
  });

  final SyncStore store;
  final SyncQueueService queue;
  final SyncApiClient api;
  final int batchSize;

  bool _running = false;
  bool get isRunning => _running;

  /// Déclenche une synchronisation complète (convergence incluse).
  /// Retourne le rapport final, ou lève [SyncApiException] en cas d'échec.
  Future<SyncReport> synchronize() async {
    if (_running) {
      return const SyncReport(ok: false, error: 'synchronisation déjà en cours');
    }
    _running = true;
    try {
      return await _run();
    } finally {
      _running = false;
    }
  }

  Future<SyncReport> _run() async {
    // 1. AUTH — identité d'appareil (device_id) et horloge locale.
    var deviceId = await store.deviceId();
    if (deviceId == null || deviceId.isEmpty) {
      final id = 'dev-${DateTime.now().millisecondsSinceEpoch}';
      await store.setDeviceId(id);
      deviceId = id;
    }

    var sinceToken = await store.catalogSinceToken();
    var synced = 0;
    var conflicts = 0;
    var rejected = 0;
    var pulled = 0;

    // 6. CONVERGE — boucle jusqu'à stabilité (pull vide + file vide).
    var stable = false;
    var guard = 0;
    while (!stable && guard < 20) {
      guard++;
      stable = true;

      // 2. PULL — delta des référentiels + résultats traités (réentrants).
      final pull = await api.pull(sinceToken: sinceToken);

      // 3. APPLY — référentiels versionnés dans le cache local.
      for (final entity in pull.entities) {
        await store.upsertCatalogEntity(entity);
        pulled++;
      }
      // Reçus définitifs : remplace les P- (mise en cache, voir §10).
      for (final ack in pull.receipts) {
        await store.upsertCatalogEntity(CatalogEntity(
          type: 'receipt',
          id: ack.clientUuid,
          version: 1,
          data: {'receipt_no': ack.receiptNo, 'processed_at': ack.processedAt?.toIso8601String()},
        ));
      }
      if (sinceToken != pull.sinceToken) {
        sinceToken = pull.sinceToken;
        await store.setCatalogSinceToken(sinceToken);
        if (pull.entities.isNotEmpty || pull.receipts.isNotEmpty) stable = false;
      }

      // 4. PUSH — lot ordonné (FIFO par dépendance).
      final batch = await queue.nextBatch(limit: batchSize);
      if (batch.isEmpty) break;
      if (!await queue.tryLock(batch.first)) {
        throw const SyncApiException('verrou local non acquis');
      }
      try {
        late final PushResponse res;
        try {
          res = await api.push(deviceId: deviceId, operations: batch);
        } catch (_) {
          // Échec réseau : le lot est remis en attente avec backoff (jamais
          // perdu — §5) puis l'erreur est propagée à l'appelant (écran).
          for (final op in batch) {
            await queue.markFailed(op);
          }
          rethrow;
        }
        for (final ack in res.accepted) {
          final op = await store.operationByClientUuid(ack.clientUuid);
          if (op != null) {
            await queue.markTreated(op);
            synced++;
          }
          // Reçu définitif attribué par le serveur : mis en cache local, il
          // remplace le provisoire P- (offline-sync.md §10).
          await store.upsertCatalogEntity(CatalogEntity(
            type: 'receipt',
            id: ack.clientUuid,
            version: 1,
            data: {
              'receipt_no': ack.receiptNo,
              'processed_at': ack.processedAt?.toIso8601String(),
            },
          ));
        }
        for (final c in res.conflicts) {
          final op = await store.operationByClientUuid(c.clientUuid);
          if (op != null) {
            await queue.markConflict(op);
            conflicts++;
          }
          stable = false; // résolution humaine requise — on s'arrête proprement
        }
        for (final r in res.rejected) {
          final op = await store.operationByClientUuid(r.clientUuid);
          if (op != null) {
            await queue.markRejected(op);
            rejected++;
          }
        }

        // 5. ACK — le client confirme les acquittements (reçus définitifs).
        if (res.accepted.isNotEmpty) {
          await api.ack(deviceId: deviceId, acks: res.accepted);
          await store.setLastSyncAt(DateTime.now());
        }
        stable = stable && !(await queue.hasPending());
      } finally {
        await queue.releaseLock();
      }
    }

    // Purge des opérations acquittées (offline-sync.md §4.2).
    await queue.purgeTreated();

    // Même une synchro « pull seul » (référentiels, aucune opération) est une
    // vraie synchro : la fraîcheur du cache doit être mise à jour (§11).
    await store.setLastSyncAt(DateTime.now());

    return SyncReport(
      ok: true,
      synced: synced,
      conflicts: conflicts,
      rejected: rejected,
      pulledEntities: pulled,
    );
  }
}
