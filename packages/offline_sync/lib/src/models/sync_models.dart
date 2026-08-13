/// Modèles du socle hors-ligne — miroir du contrat [docs/offline-sync.md §5–9]
/// et de la spec `packages/api-contracts/mock/mock-sync.mjs`.
library;

/// Statuts d'une opération dans la file locale (offline-sync.md §5.1).
enum SyncStatus {
  enAttente('en_attente'),
  enCours('en_cours'),
  traitee('traitee'),
  rejetee('rejetee'),
  enConflit('en_conflit');

  const SyncStatus(this.wire);
  final String wire;

  static SyncStatus fromWire(String v) =>
      values.firstWhere((s) => s.wire == v, orElse: () => SyncStatus.enAttente);
}

/// Types d'entités poussables (extensible — offline-sync.md §5).
enum SyncEntityType {
  repayment('repayment'),
  savingsTxn('savings_txn'),
  prospect('prospect'),
  collectionAction('collection_action'),
  cashOp('cash_op');

  const SyncEntityType(this.wire);
  final String wire;

  static SyncEntityType fromWire(String v) => values
      .firstWhere((s) => s.wire == v, orElse: () => SyncEntityType.cashOp);
}

/// Une opération en file locale. `clientUuid` garantit l'idempotence (§6).
class SyncOperation {
  const SyncOperation({
    required this.id,
    required this.deviceId,
    required this.entityType,
    required this.clientUuid,
    required this.payload,
    this.parentEntityUuid,
    this.status = SyncStatus.enAttente,
    this.attempts = 0,
    this.createdAt,
    this.nextAttemptAt,
    this.syncedAt,
  });

  final String id; // PK locale (uuid)
  final String deviceId;
  final SyncEntityType entityType;
  final String clientUuid; // idempotence — généré sur l'appareil
  final Map<String, dynamic> payload;
  final String? parentEntityUuid; // FIFO par dépendance (§5)
  final SyncStatus status;
  final int attempts;
  final DateTime? createdAt;
  final DateTime? nextAttemptAt;
  final DateTime? syncedAt;

  SyncOperation copyWith({
    SyncStatus? status,
    int? attempts,
    DateTime? nextAttemptAt,
    DateTime? syncedAt,
  }) =>
      SyncOperation(
        id: id,
        deviceId: deviceId,
        entityType: entityType,
        clientUuid: clientUuid,
        payload: payload,
        parentEntityUuid: parentEntityUuid,
        status: status ?? this.status,
        attempts: attempts ?? this.attempts,
        createdAt: createdAt,
        nextAttemptAt: nextAttemptAt ?? this.nextAttemptAt,
        syncedAt: syncedAt ?? this.syncedAt,
      );

  Map<String, dynamic> toJson() => {
        'client_uuid': clientUuid,
        'entity_type': entityType.wire,
        'parent_entity_uuid': parentEntityUuid,
        'payload': payload,
      };
}

/// Réponse d'un push (miroir de `handlePush` du mock — mock-sync.mjs).
class PushResponse {
  const PushResponse({
    required this.accepted,
    required this.conflicts,
    required this.rejected,
    this.nextToken,
  });

  /// Opérations acquittées : `client_uuid` → reçu définitif.
  final List<Ack> accepted;
  /// Opérations passées en conflit (jamais écrasées en silence — §7).
  final List<ConflictResult> conflicts;
  /// Opérations rejetées (erreur métier / validation).
  final List<RejectedResult> rejected;
  final String? nextToken;
}

/// Acquittement d'une opération traitée (reçu définitif — §10).
class Ack {
  const Ack({
    required this.clientUuid,
    required this.receiptNo,
    this.processedAt,
  });

  final String clientUuid;
  final String receiptNo;
  final DateTime? processedAt;

  factory Ack.fromJson(Map<String, dynamic> j) => Ack(
        clientUuid: j['client_uuid'] as String,
        receiptNo: (j['receipt_no'] ?? '') as String,
        processedAt: j['processed_at'] != null
            ? DateTime.tryParse(j['processed_at'] as String)
            : null,
      );
}

/// Conflit retourné par le serveur (§7) — l'appareil ne l'écrase jamais.
class ConflictResult {
  const ConflictResult({
    required this.clientUuid,
    this.conflictType,
    this.reason,
  });

  final String clientUuid;
  final String? conflictType;
  final String? reason;

  factory ConflictResult.fromJson(Map<String, dynamic> j) => ConflictResult(
        clientUuid: j['client_uuid'] as String,
        conflictType: j['conflict']?['type'] as String?,
        reason: j['conflict']?['reason'] as String?,
      );
}

/// Rejet métier (ex. solde insuffisant au traitement).
class RejectedResult {
  const RejectedResult({required this.clientUuid, this.errorCode, this.message});

  final String clientUuid;
  final String? errorCode;
  final String? message;

  factory RejectedResult.fromJson(Map<String, dynamic> j) => RejectedResult(
        clientUuid: j['client_uuid'] as String,
        errorCode: j['error']?['code'] as String?,
        message: j['error']?['message'] as String?,
      );
}

/// Entité de référentiel reçue au pull (delta).
class CatalogEntity {
  const CatalogEntity({
    required this.type,
    required this.id,
    required this.version,
    required this.data,
  });

  final String type;
  final String id;
  final int version;
  final Map<String, dynamic> data;

  factory CatalogEntity.fromJson(Map<String, dynamic> j) => CatalogEntity(
        type: j['type'] as String,
        id: j['id'] as String,
        version: (j['version'] as num?)?.toInt() ?? 0,
        data: Map<String, dynamic>.from(j['data'] as Map? ?? {}),
      );
}

/// Résultat du pull delta (mock-sync.mjs `handlePull`).
class PullResult {
  const PullResult({
    required this.sinceToken,
    required this.entities,
    required this.receipts,
    required this.resolvedConflicts,
  });

  final String sinceToken;
  final List<CatalogEntity> entities;

  /// Reçus définitifs déjà attribués (remplacent les P- — §10).
  final List<Ack> receipts;
  /// Conflits résolus par le back-office — à répercuter dans le cache.
  final List<ConflictResult> resolvedConflicts;

  factory PullResult.fromJson(Map<String, dynamic> j) => PullResult(
        sinceToken: (j['since_token'] ?? '') as String,
        entities: (j['entities'] as List? ?? [])
            .map((e) => CatalogEntity.fromJson(Map<String, dynamic>.from(e as Map)))
            .toList(),
        receipts: (j['receipts'] as List? ?? [])
            .map((e) => Ack.fromJson(Map<String, dynamic>.from(e as Map)))
            .toList(),
        resolvedConflicts: (j['resolved_conflicts'] as List? ?? [])
            .map((e) => ConflictResult.fromJson(Map<String, dynamic>.from(e as Map)))
            .toList(),
      );
}

/// Rapport final d'une synchronisation (affiché par l'écran — §8.2).
class SyncReport {
  const SyncReport({
    required this.ok,
    this.synced = 0,
    this.conflicts = 0,
    this.rejected = 0,
    this.pulledEntities = 0,
    this.error,
  });

  final bool ok;
  final int synced;
  final int conflicts;
  final int rejected;
  final int pulledEntities;
  final String? error;

  bool get hasPendingIssues => conflicts > 0 || rejected > 0;

  @override
  String toString() =>
      'SyncReport(ok: $ok, synced: $synced, conflicts: $conflicts, '
      'rejected: $rejected, pulled: $pulledEntities${error != null ? ', error: $error' : ''})';
}
