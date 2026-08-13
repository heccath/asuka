/// Test d'intégration contre le **vrai** mock serveur Node (SP0-T4) :
/// `packages/api-contracts/mock/mock-sync.mjs`.
///
/// Le socle est testé en unitaire contre `MockSyncApiClient` (reproduction Dart
/// du contrat) ; ce test ferme la boucle du DoD SPF-T2 en vérifiant que
/// `HttpSyncApiClient` fonctionne contre l'implémentation Node de référence.
///
/// Prérequis : `node` disponible (le monorepo en dépend). Sinon, test ignoré.
library;

import 'dart:async';
import 'dart:io';

import 'package:offline_sync/offline_sync.dart';
import 'package:test/test.dart';

void main() {
  test(
    'HttpSyncApiClient contre le mock serveur Node : push idempotent + pull delta',
    () async {
      final node = await _findNode();
      if (node == null) {
        markTestSkipped('node non disponible — test ignoré');
        return;
      }

      // Démarre le mock sur un port libre. Le test tourne depuis le package
      // (cwd = packages/offline_sync) : chemin relatif au monorepo.
      final port = 4210 + (DateTime.now().millisecondsSinceEpoch % 100);
      final mockPath = File('../api-contracts/mock/mock-sync.mjs').absolute.path;
      final process = await Process.start(node, [mockPath],
          environment: {'PORT': '$port'});
      // Consomme stdout/stderr pour éviter le blocage du buffer du process.
      unawaited(process.stdout.drain<void>());
      unawaited(process.stderr.drain<void>());

      try {
        // Attend que le mock réponde.
        final client = HttpSyncApiClient(baseUrl: 'http://localhost:$port');
        var up = false;
        for (var i = 0; i < 40 && !up; i++) {
          up = await client.healthCheck();
          if (!up) await Future<void>.delayed(const Duration(milliseconds: 250));
        }
        expect(up, isTrue, reason: 'mock serveur Node non joignable');

        // Push idempotent : lot renvoyé → un seul reçu définitif.
        final op = SyncOperation(
          id: 'u-int-1',
          deviceId: 'dev-int',
          entityType: SyncEntityType.repayment,
          clientUuid: 'int-1',
          payload: {'montant': 50000},
        );
        final r1 = await client.push(deviceId: 'dev-int', operations: [op]);
        final r2 = await client.push(deviceId: 'dev-int', operations: [op]);
        expect(r1.accepted.single.receiptNo, r2.accepted.single.receiptNo);
        expect(r1.accepted.single.receiptNo, startsWith('R-'));

        // Pull delta : le reçu est retourné, le since_token avance.
        final pull = await client.pull();
        expect(pull.sinceToken, isNotEmpty);
        expect(pull.receipts.any((a) => a.clientUuid == 'int-1'), isTrue);

        // Ack : confirme les acquittements.
        await client.ack(deviceId: 'dev-int', acks: r1.accepted);
      } finally {
        process.kill();
      }
    },
    timeout: const Timeout(Duration(seconds: 60)),
  );
}

Future<String?> _findNode() async {
  if (Platform.isWindows) {
    for (final cmd in ['node.exe', 'node']) {
      final r = await Process.run('where', [cmd]).catchError((_) => ProcessResult(0, 1, '', ''));
      if (r.exitCode == 0) return cmd;
    }
    return null;
  }
  final r = await Process.run('which', ['node']).catchError((_) => ProcessResult(0, 1, '', ''));
  return r.exitCode == 0 ? 'node' : null;
}
