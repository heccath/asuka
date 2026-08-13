/// Repository du desktop opérateur — mêmes patterns que le mobile (repository
/// hors-ligne, file d'attente, idempotence), adaptés au poste de caisse.
library;

import 'package:offline_sync/offline_sync.dart';

import '../domain/models/desktop_models.dart';

class DesktopRepository {
  DesktopRepository({required this.queue, required this.store});

  final SyncQueueService queue;
  final SyncStore store;

  /// Enregistre une opération de caisse (US-O-01 → 04) — en file, confirmée à
  /// la synchro. Les opérations sensibles exigent OTP + 2ᵉ validation acquises
  /// AVANT la mise en file (security.md §8.1).
  Future<String> enregistrerOperation(
    OperationCaisse op, {
    String? clientUuid,
  }) async {
    final opQueue = await queue.enqueue(
      entityType: SyncEntityType.cashOp,
      clientUuid: clientUuid,
      payload: op.toJson(),
    );
    return opQueue.clientUuid;
  }

  /// Déclare un dépôt banque (au-delà du plafond de caisse — US-O-04).
  Future<String> depotBanque(int montant) => enregistrerOperation(
        OperationCaisse(type: OperationType.depotBanque, montant: montant),
      );

  /// Archive un rapport généré hors-ligne — téléversé à la synchro pour
  /// alimenter `report_runs` (offline-sync.md §11, US-O-38).
  Future<String> archiverRapport(RapportJournalier rapport) async {
    final op = await queue.enqueue(
      entityType: SyncEntityType.cashOp,
      payload: {
        'report_run': rapport.toJson(),
        'generer_hors_ligne': true,
      },
    );
    return op.clientUuid;
  }

  /// Opérations du jour (lecture locale d'abord — §4.1).
  Future<List<OperationCaisse>> operationsDuJour() async {
    final ops = await store.allOperations();
    return ops
        .where((o) => o.entityType == SyncEntityType.cashOp)
        .map((o) => OperationCaisse(
              type: OperationType.values.firstWhere(
                (t) => t.wire == o.payload['type'],
              ),
              montant: (o.payload['montant'] as num).toInt(),
              clientNom: o.payload['client_nom'] as String?,
              imputation: o.payload['imputation'] as String?,
              otpVerifie: (o.payload['otp_verifie'] as bool?) ?? false,
              deuxiemeValidation:
                  (o.payload['deuxieme_validation'] as bool?) ?? false,
              resaisie: (o.payload['resaisie'] as bool?) ?? false,
              id: o.clientUuid,
            ))
        .toList();
  }

  Future<int> pendingCount() => queue.pendingCount();
}
