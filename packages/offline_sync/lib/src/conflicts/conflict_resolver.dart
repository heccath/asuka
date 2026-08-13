/// Résolution de conflits — offline-sync.md §7.
///
/// Principes :
/// - **Jamais d'écrasement silencieux** : tout conflit est matérialisé
///   (`en_conflit`), visible et résolu humainement ;
/// - **Stratégie par type d'entité** (tableau §7.2) ;
/// - **Conflit = événement d'audit** : chaque résolution est tracée.
library;

import '../models/sync_models.dart';
import '../store/sync_store.dart';

/// Décision de résolution d'un conflit (écran de résolution — §8.3).
enum ConflictDecision {
  garderAppareil('garder_appareil'),
  garderServeur('garder_serveur'),
  fusionner('fusionner'),
  annuler('annuler');

  const ConflictDecision(this.wire);
  final String wire;
}

/// Résolution tracée d'un conflit.
class ConflictResolution {
  const ConflictResolution({
    required this.clientUuid,
    required this.decision,
    required this.resolvedBy,
    this.resolvedAt,
  });

  final String clientUuid;
  final ConflictDecision decision;
  final String resolvedBy;
  final DateTime? resolvedAt;

  Map<String, dynamic> toJson() => {
        'client_uuid': clientUuid,
        'decision': decision.wire,
        'resolved_by': resolvedBy,
        'resolved_at': resolvedAt?.toIso8601String(),
      };
}

/// Événement d'audit local (synchronisé ensuite dans `audit_log` — §13).
class LocalAuditEvent {
  const LocalAuditEvent({
    required this.type,
    required this.entityType,
    required this.clientUuid,
    required this.detail,
    this.at,
  });

  final String type; // conflict_detected | conflict_resolved | rejected
  final String entityType;
  final String clientUuid;
  final Map<String, dynamic> detail;
  final DateTime? at;

  Map<String, dynamic> toJson() => {
        'type': type,
        'entity_type': entityType,
        'client_uuid': clientUuid,
        'detail': detail,
        'at': (at ?? DateTime.now()).toIso8601String(),
      };
}

/// Service de résolution — applique la stratégie par entité et trace l'audit.
///
/// La stratégie « automatique » (§7.2) est évaluée **côté serveur** ; ce service
/// gère le côté appareil : matérialisation, décision humaine, traçage, et
/// notification de la résolution au prochain push (via l'opération résolue).
class ConflictResolver {
  ConflictResolver(this._store);

  final SyncStore _store;
  final List<LocalAuditEvent> _audit = [];
  final List<ConflictResolution> _resolutions = [];

  List<LocalAuditEvent> get auditEvents => List.unmodifiable(_audit);
  List<ConflictResolution> get resolutions => List.unmodifiable(_resolutions);

  /// Enregistre la détection d'un conflit (appelé par l'orchestrateur).
  Future<void> recordConflict(SyncOperation op, ConflictResult result) async {
    _audit.add(LocalAuditEvent(
      type: 'conflict_detected',
      entityType: op.entityType.wire,
      clientUuid: op.clientUuid,
      detail: {'reason': result.reason, 'server_status': 'en_conflit'},
    ));
  }

  /// Résout un conflit selon la décision de l'utilisateur.
  ///
  /// - `garder_appareil` / `fusionner` → l'opération repart en file
  ///   (payload mis à jour pour le serveur, qui revalide) ;
  /// - `garder_serveur` → l'opération locale est retirée, le cache serveur
  ///   (déjà appliqué) reste la vérité ;
  /// - `annuler` → retire l'opération sans l'appliquer (aucune suppression
  ///   de données serveur).
  ///
  /// Retourne `true` si l'opération reste en file (à re-pousser).
  Future<bool> resolve({
    required SyncOperation op,
    required ConflictDecision decision,
    required String resolvedBy,
    Map<String, dynamic>? mergedPayload,
  }) async {
    final resolution = ConflictResolution(
      clientUuid: op.clientUuid,
      decision: decision,
      resolvedBy: resolvedBy,
      resolvedAt: DateTime.now(),
    );
    _resolutions.add(resolution);
    _audit.add(LocalAuditEvent(
      type: 'conflict_resolved',
      entityType: op.entityType.wire,
      clientUuid: op.clientUuid,
      detail: {'decision': decision.wire, 'resolved_by': resolvedBy},
    ));

    switch (decision) {
      case ConflictDecision.garderAppareil:
      case ConflictDecision.fusionner:
        final newPayload = {...op.payload};
        newPayload['resolved_conflict'] = resolution.toJson();
        if (mergedPayload != null) newPayload.addAll(mergedPayload);
        await _store.updateOperation(SyncOperation(
          id: op.id,
          deviceId: op.deviceId,
          entityType: op.entityType,
          clientUuid: op.clientUuid,
          payload: newPayload,
          parentEntityUuid: op.parentEntityUuid,
          status: SyncStatus.enAttente,
          attempts: 0,
          createdAt: op.createdAt,
        ));
        return true;
      case ConflictDecision.garderServeur:
      case ConflictDecision.annuler:
        await _store.deleteOperation(op.id);
        return false;
    }
  }

  /// Stratégies par type d'entité (offline-sync.md §7.2) — utilisées par le
  /// back-office et documentées pour le serveur. Renvoie la stratégie lisible.
  static String strategiePour(SyncEntityType type) => switch (type) {
        SyncEntityType.repayment || SyncEntityType.cashOp =>
          'push gagne (dernier écrit) — idempotence par client_uuid',
        SyncEntityType.savingsTxn =>
          'push gagne ; solde recalculé côté serveur (jamais envoyé par l\'appareil)',
        SyncEntityType.prospect =>
          'fusion : la fiche la plus complète gagne, les pièces s\'additionnent',
        SyncEntityType.collectionAction =>
          'push gagne (chronologie) — horodatée',
      };
}
