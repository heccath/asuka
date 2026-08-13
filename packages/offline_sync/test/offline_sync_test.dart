/// Tests du socle hors-ligne — couvre les critères du spike (spike-offline.md
/// C1–C6) et les DoD SPF-T1 (socle), SPF-T2 (orchestrateur 6 phases) et SPF-T3
/// (résolution de conflits).
library;

import 'package:offline_sync/offline_sync.dart';
import 'package:test/test.dart';

void main() {
  group('SyncQueueService — file d\'attente locale (SPF-T1)', () {
    late MemorySyncStore store;
    late SyncQueueService queue;

    setUp(() {
      store = MemorySyncStore();
      store.setDeviceId('dev-01');
      queue = SyncQueueService(store);
    });

    test('enqueue génère un client_uuid unique et une horloge logique', () async {
      final a = await queue.enqueue(
        entityType: SyncEntityType.repayment,
        payload: {'montant': 1000},
      );
      final b = await queue.enqueue(
        entityType: SyncEntityType.repayment,
        payload: {'montant': 2000},
      );
      expect(a.clientUuid, isNotEmpty);
      expect(a.clientUuid, isNot(b.clientUuid));
      expect(a.payload['logical_clock'], 1);
      expect(b.payload['logical_clock'], 2);
    });

    test('enqueue est idempotent dès l\'appareil (même client_uuid)', () async {
      final a = await queue.enqueue(
        entityType: SyncEntityType.repayment,
        payload: {'montant': 1000},
      );
      final b = await queue.enqueue(
        entityType: SyncEntityType.repayment,
        clientUuid: a.clientUuid,
        payload: {'montant': 1000},
      );
      expect(a.id, b.id);
      expect(await store.countByStatus(SyncStatus.enAttente), 1);
    });

    test('FIFO par dépendance : l\'enfant attend son parent (C-ord)', () async {
      final parent = await queue.enqueue(
        entityType: SyncEntityType.prospect,
        payload: {'nom': 'Diallo'},
      );
      await queue.enqueue(
        entityType: SyncEntityType.repayment,
        parentEntityUuid: parent.clientUuid,
        payload: {'montant': 500},
      );
      final batch = await queue.nextBatch();
      expect(batch.length, 1); // seul le parent est prêt
      expect(batch.first.clientUuid, parent.clientUuid);
    });

    test('backoff exponentiel plafonné à 10 min (C6/§5)', () async {
      final op = await queue.enqueue(
        entityType: SyncEntityType.repayment,
        payload: {'montant': 1000},
      );
      await queue.markFailed(op);
      await queue.markFailed(op.copyWith(attempts: 1));
      final after = await store.operationByClientUuid(op.clientUuid);
      expect(after!.attempts, 2);
      final delay = after.nextAttemptAt!.difference(DateTime.now());
      expect(delay.inSeconds, inInclusiveRange(3, 5)); // 2^2 = 4 s
    });

    test('marquage traitée puis purge (C6)', () async {
      final op = await queue.enqueue(
        entityType: SyncEntityType.repayment,
        payload: {'montant': 1000},
      );
      await queue.markTreated(op);
      expect(await store.countByStatus(SyncStatus.traitee), 1);
      expect(await queue.purgeTreated(), 1);
      expect(await store.pendingOperations(), isEmpty);
    });
  });

  group('MockSyncApiClient — contrat push/pull/ack (SP0-T4/SPF-T2)', () {
    late MockSyncApiClient api;

    setUp(() => api = MockSyncApiClient());

    SyncOperation op(String uuid,
            [Map<String, dynamic>? payload,
            SyncEntityType type = SyncEntityType.repayment]) =>
        SyncOperation(
          id: uuid,
          deviceId: 'dev-01',
          entityType: type,
          clientUuid: uuid,
          payload: payload ?? {'montant': 1000},
        );

    test('idempotence : lot renvoyé → une seule application, réponse réentrante (C1)',
        () async {
      final first = await api.push(deviceId: 'dev-01', operations: [op('u-1')]);
      final second = await api.push(deviceId: 'dev-01', operations: [op('u-1')]);
      expect(first.accepted.length, 1);
      expect(second.accepted.length, 1);
      expect(first.accepted.first.receiptNo, second.accepted.first.receiptNo);
      expect(first.accepted.first.receiptNo, startsWith('R-'));
    });

    test('reçu définitif attribué par le serveur (C2)', () async {
      final res = await api.push(deviceId: 'dev-01', operations: [op('u-2')]);
      expect(res.accepted.first.receiptNo, matches(RegExp(r'^R-\d{8}-\d{4}$')));
    });

    test('conflit prospect → en_conflit, jamais écrasé en silence (C5)', () async {
      final res = await api.push(deviceId: 'dev-01', operations: [
        op('u-3', {'nom': 'Diallo', 'duplicate': true},
            SyncEntityType.prospect),
      ]);
      expect(res.conflicts.length, 1);
      expect(res.conflicts.first.conflictType, 'prospect');
      // Re-push : le conflit est mémorisé (réponse réentrante)
      final retry = await api.push(deviceId: 'dev-01', operations: [
        op('u-3', {'nom': 'Diallo', 'duplicate': true},
            SyncEntityType.prospect),
      ]);
      expect(retry.conflicts.length, 1);
    });

    test('pull delta : une seule modif → un seul enregistrement (C4)', () async {
      api.seedCatalog('products', CatalogEntity(
        type: 'products',
        id: 'prod-1',
        version: 1,
        data: {'name': 'MCI'},
      ));
      final full = await api.pull();
      expect(full.entities.length, 1);
      final delta = await api.pull(sinceToken: full.sinceToken);
      expect(delta.entities, isEmpty);
    });
  });

  group('SyncOrchestrator — protocole 6 phases (SPF-T2)', () {
    late MemorySyncStore store;
    late SyncQueueService queue;
    late MockSyncApiClient api;
    late SyncOrchestrator orchestrator;

    setUp(() {
      store = MemorySyncStore();
      queue = SyncQueueService(store);
      api = MockSyncApiClient();
      orchestrator = SyncOrchestrator(store: store, queue: queue, api: api);
    });

    test('synchronisation complète : push + ack + purge', () async {
      await queue.enqueue(
        entityType: SyncEntityType.repayment,
        payload: {'montant': 1000},
      );
      final report = await orchestrator.synchronize();
      expect(report.ok, isTrue);
      expect(report.synced, 1);
      expect(await store.pendingOperations(), isEmpty);
      expect(await store.countByStatus(SyncStatus.traitee), 0); // purgé
      expect(await store.lastSyncAt(), isNotNull);
    });

    test('coupure réseau pendant le push → lot conservé + backoff, puis synchro unique (C1)',
        () async {
      await queue.enqueue(
        entityType: SyncEntityType.repayment,
        payload: {'montant': 1000},
      );
      // Simule une coupure : premier push échoue → exception propagée.
      api.dropRate = 1.0;
      await expectLater(
        orchestrator.synchronize(),
        throwsA(isA<SyncApiException>()),
      );
      // L'opération n'est PAS perdue : elle reste en attente avec backoff.
      expect(await store.pendingOperations(), isNotEmpty);
      // Réseau revenu : le lot est renvoyé en entier (idempotence → 1 opération).
      api.dropRate = 0.0;
      final report = await orchestrator.synchronize();
      expect(report.synced, 1);
      expect(await store.pendingOperations(), isEmpty);
    });

    test('conflit détecté → opération en_conflit, rapport non nul', () async {
      await queue.enqueue(
        entityType: SyncEntityType.prospect,
        payload: {'nom': 'Diallo', 'duplicate': true},
      );
      final report = await orchestrator.synchronize();
      expect(report.ok, isTrue);
      expect(report.conflicts, 1);
      expect(await store.countByStatus(SyncStatus.enConflit), 1);
    });

    test('rejet métier → statut rejetee (C-négatif)', () async {
      await queue.enqueue(
        entityType: SyncEntityType.cashOp,
        payload: <String, dynamic>{}, // champ manquant → rejet VALIDATION
      );
      final report = await orchestrator.synchronize();
      expect(report.rejected, 1);
      expect(await store.countByStatus(SyncStatus.rejetee), 1);
    });

    test('pull applique les référentiels au cache (C4)', () async {
      api.seedCatalog('products', CatalogEntity(
        type: 'products',
        id: 'prod-1',
        version: 1,
        data: {'name': 'MCI'},
      ));
      await orchestrator.synchronize();
      final products = await store.catalogEntities('products');
      expect(products.length, 1);
      expect(products.first.data['name'], 'MCI');
    });
  });

  group('ConflictResolver — résolution tracée (SPF-T3)', () {
    test('garder_appareil → l\'opération repart en file avec décision tracée',
        () async {
      final store = MemorySyncStore();
      final queue = SyncQueueService(store);
      final resolver = ConflictResolver(store);
      final op = await queue.enqueue(
        entityType: SyncEntityType.prospect,
        payload: {'nom': 'Diallo'},
      );
      final conflict = ConflictResult(
        clientUuid: op.clientUuid,
        conflictType: 'prospect',
        reason: 'coordonnées modifiées simultanément',
      );
      await resolver.recordConflict(op, conflict);

      final backInQueue = await resolver.resolve(
        op: op,
        decision: ConflictDecision.garderAppareil,
        resolvedBy: 'agent-01',
      );
      expect(backInQueue, isTrue);
      expect(await store.countByStatus(SyncStatus.enAttente), 1);
      expect(
        resolver.auditEvents.any((e) => e.type == 'conflict_resolved'),
        isTrue,
      );
      expect(
        (await store.operationByClientUuid(op.clientUuid))!
            .payload['resolved_conflict'],
        isNotNull,
      );
    });

    test('garder_serveur → l\'opération locale est retirée (vérité serveur)',
        () async {
      final store = MemorySyncStore();
      final queue = SyncQueueService(store);
      final resolver = ConflictResolver(store);
      final op = await queue.enqueue(
        entityType: SyncEntityType.prospect,
        payload: {'nom': 'Diallo'},
      );
      final kept = await resolver.resolve(
        op: op,
        decision: ConflictDecision.garderServeur,
        resolvedBy: 'agent-01',
      );
      expect(kept, isFalse);
      expect(await store.pendingOperations(), isEmpty);
      expect(
        resolver.resolutions.single.decision,
        ConflictDecision.garderServeur,
      );
    });

    test('annuler → retire l\'opération sans supprimer côté serveur', () async {
      final store = MemorySyncStore();
      final queue = SyncQueueService(store);
      final resolver = ConflictResolver(store);
      final op = await queue.enqueue(
        entityType: SyncEntityType.repayment,
        payload: {'montant': 1000},
      );
      await resolver.resolve(
        op: op,
        decision: ConflictDecision.annuler,
        resolvedBy: 'agent-01',
      );
      expect(await store.pendingOperations(), isEmpty);
    });

    test('stratégies par entité documentées (§7.2)', () {
      expect(
        ConflictResolver.strategiePour(SyncEntityType.prospect),
        contains('fusion'),
      );
      expect(
        ConflictResolver.strategiePour(SyncEntityType.repayment),
        contains('push gagne'),
      );
    });
  });

  group('ReceiptService — reçus provisoires (SPF-T5/§10)', () {
    test('P-<device>-<seq> puis définitif R- à la synchro', () {
      final svc = ReceiptService(deviceId: 'dev-01');
      final p1 = svc.provisoire();
      final p2 = svc.provisoire();
      expect(p1, startsWith('P-DEV01-'));
      expect(p2, endsWith('-002'));
      expect(ReceiptService.estProvisoire(p1), isTrue);
      expect(ReceiptService.estProvisoire('R-20260812-0001'), isFalse);
      expect(ReceiptService.estDefinitif('R-20260812-0001'), isTrue);
      expect(svc.mentionProvisoire(), contains('provisoire'));
    });
  });

  group('NetworkController — machine à états (SPF-T1/§6)', () {
    test('hors_ligne → vérification → en_ligne quand le ping passe', () async {
      final probe = FakeNetworkProbe(hasConnection: true, pingOk: true);
      final controller = NetworkController(probe: probe);
      final states = <NetworkState>[];
      controller.onStateChanged.listen(states.add);
      await controller.refresh();
      expect(controller.state, NetworkState.enLigne);
      // Les events de stream broadcast sont livrés en microtask.
      await Future<void>.delayed(const Duration(milliseconds: 20));
      expect(states, contains(NetworkState.enLigne));
      expect(probe.pingCalls, greaterThanOrEqualTo(1));
    });

    test('ping KO → reste hors_ligne (pas de faux positif)', () async {
      final probe = FakeNetworkProbe(hasConnection: true, pingOk: false);
      final controller = NetworkController(probe: probe);
      await controller.refresh();
      expect(controller.state, NetworkState.horsLigne);
    });

    test('coupure réseau → hors_ligne, reconnexion → en_ligne', () async {
      final probe = FakeNetworkProbe(hasConnection: true, pingOk: true);
      final controller = NetworkController(probe: probe);
      await controller.refresh();
      expect(controller.state, NetworkState.enLigne);

      probe.hasConnection = false;
      probe.simulateChange();
      await Future<void>.delayed(const Duration(milliseconds: 20));
      expect(controller.state, NetworkState.horsLigne);

      probe.hasConnection = true;
      probe.simulateChange();
      await Future<void>.delayed(const Duration(milliseconds: 20));
      expect(controller.state, NetworkState.enLigne);
    });
  });
}
