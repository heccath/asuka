/// Repository hors-ligne du mobile agent — lecture locale d'abord, écriture
/// différée dans la file d'attente (mobile-agent-flutter.md §4).
///
/// Aucun appel réseau direct depuis un écran : tout passe par [SyncQueueService]
/// et la synchronisation est la seule couche qui parle à l'API (§12 point 1).
library;

import 'package:offline_sync/offline_sync.dart';

import '../domain/models/agent_models.dart';

class AgentRepository {
  AgentRepository({
    required this.queue,
    required this.store,
    ReceiptService? receipts,
  }) : receipts = receipts ?? ReceiptService();

  final SyncQueueService queue;
  final SyncStore store;
  final ReceiptService receipts;

  /// Crée une fiche prospect hors-ligne (US-C-01/02) — renvoie le client_uuid.
  /// Les pièces sont téléversées à la synchro (OCR — document-management.md §9.1).
  Future<String> creerProspect(Prospect prospect) async {
    final op = await queue.enqueue(
      entityType: SyncEntityType.prospect,
      payload: prospect.toJson(),
    );
    return op.clientUuid;
  }

  /// Enregistre un encaissement hors-ligne (US-C-30) et renvoie le reçu
  /// provisoire `P-…` (§10) qui sera remplacé par le n° définitif à la synchro.
  Future<String> enregistrerEncaissement(
    Encaissement encaissement, {
    String? parentProspectUuid,
  }) async {
    final op = await queue.enqueue(
      entityType: SyncEntityType.repayment,
      payload: {
        ...encaissement.toJson(),
        'receipt_provisoire': receipts.provisoire(),
      },
      parentEntityUuid: parentProspectUuid,
    );
    return (op.payload['receipt_provisoire'] ?? 'P-') as String;
  }

  /// Enregistre une relance terrain hors-ligne (US-O-25, US-C-37).
  Future<String> enregistrerRelance(RelanceTerrain relance) async {
    final op = await queue.enqueue(
      entityType: SyncEntityType.collectionAction,
      payload: relance.toJson(),
    );
    return op.clientUuid;
  }

  /// Échéances du jour — lecture locale d'abord (cache, §4.1).
  Future<List<Echeance>> echeancesDuJour() async {
    final refs = await store.catalogEntities('echeances');
    return refs
        .map((e) => Echeance(
              clientUuid: e.data['client_uuid'] as String,
              clientNom: e.data['client_nom'] as String,
              montantDu: (e.data['montant_du'] as num).toInt(),
              retardJours: (e.data['retard_jours'] as num?)?.toInt() ?? 0,
              referenceContrat: e.data['reference_contrat'] as String?,
            ))
        .toList();
  }

  /// Prospects locaux de la tournée (SC-MO-02) — depuis la file + cache.
  Future<List<Prospect>> prospectsTournee() async {
    final ops = await store.allOperations();
    final seen = <String>{};
    final result = <Prospect>[];
    for (final op in ops) {
      if (op.entityType == SyncEntityType.prospect && seen.add(op.clientUuid)) {
        result.add(Prospect.fromJson({
          'id': op.clientUuid,
          ...op.payload,
        }));
      }
    }
    // + prospects du référentiel (poussés par le pull).
    for (final e in await store.catalogEntities('prospects')) {
      if (seen.add(e.id)) result.add(Prospect.fromJson({'id': e.id, ...e.data}));
    }
    result.sort((a, b) => a.creeLe.compareTo(b.creeLe));
    return result;
  }
}
