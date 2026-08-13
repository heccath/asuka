/// Repository de l'espace client — lecture locale d'abord (cache, hors-ligne),
/// paiements et demandes écrits en file (idempotence, confirmés à la synchro).
library;

import 'package:offline_sync/offline_sync.dart';

import '../domain/models/client_models.dart';

class ClientRepository {
  ClientRepository({required this.queue, required this.store});

  final SyncQueueService queue;
  final SyncStore store;

  // --- Consultation (lecture du cache — hors-ligne) -------------------------

  /// Positions du client — depuis le cache local (échéancier + épargne).
  Future<PositionsClient> positions() async {
    var encours = 0;
    var epargne = 0;
    var tontine = 0;
    for (final e in await store.catalogEntities('client_positions')) {
      final type = e.data['type'] as String?;
      final montant = (e.data['montant'] as num?)?.toInt() ?? 0;
      if (type == 'encours_credit') encours += montant;
      if (type == 'epargne') epargne += montant;
      if (type == 'tontine') tontine += montant;
    }
    return PositionsClient(
      encoursCredit: encours,
      soldeEpargne: epargne,
      cotisationsTontine: tontine,
    );
  }

  /// Échéancier — depuis le cache (hors-ligne) ou le pull.
  Future<List<EcheanceClient>> echeancier() async {
    final refs = await store.catalogEntities('echeances');
    return refs
        .map((e) => EcheanceClient.fromJson(e.data))
        .toList()
      ..sort((a, b) => a.date.compareTo(b.date));
  }

  /// Dernière synchronisation (fraîcheur affichée — §11).
  Future<DateTime?> lastSyncAt() => store.lastSyncAt();

  // --- Actions (écriture différée) ------------------------------------------

  /// Paiement mobile money initié hors-ligne (US-C-30) — en file, confirmé à la
  /// synchro (idempotence `client_uuid`, jamais de double débit).
  Future<String> payer(PaiementClient paiement) async {
    final op = await queue.enqueue(
      entityType: paiement.type == 'repayment'
          ? SyncEntityType.repayment
          : SyncEntityType.savingsTxn,
      payload: paiement.toJson(),
    );
    return op.clientUuid;
  }

  /// Demande en ligne (§4) — envoyée à la synchro, suivie côté serveur.
  Future<String> soumettreDemande(DemandeClient demande) async {
    final op = await queue.enqueue(
      entityType: SyncEntityType.cashOp,
      payload: {
        'demande': {
          'type': demande.type,
          'motif': demande.motif,
          'statut': demande.statut,
        }
      },
    );
    return op.clientUuid;
  }

  Future<int> pendingCount() => queue.pendingCount();
}
