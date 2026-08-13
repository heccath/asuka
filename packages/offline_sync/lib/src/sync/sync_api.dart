/// Client API de synchronisation (offline-sync.md §9, spec SP0-T4).
///
/// Contrat (miroir de `packages/api-contracts/mock/mock-sync.mjs`) :
/// - `POST /api/v1/sync/push`  → lot ordonné d'opérations → acquittements
/// - `POST /api/v1/sync/ack`   → acquittements (reçu définitif ↔ provisoire)
/// - `GET  /api/v1/sync/pull?since=…` → delta référentiels + résultats
/// - `GET  /api/v1/sync/catalog/{type}` → référentiel complet
/// - `GET  /health` → ping (détection réseau)
library;

import '../models/sync_models.dart';

/// Erreur réseau/serveur de synchronisation.
class SyncApiException implements Exception {
  const SyncApiException(this.message, {this.statusCode, this.requestId});
  final String message;
  final int? statusCode;
  final String? requestId;
  @override
  String toString() =>
      'SyncApiException($statusCode): $message${requestId != null ? ' [req $requestId]' : ''}';
}

abstract interface class SyncApiClient {
  /// Push d'un lot d'opérations (idempotent par `client_uuid`).
  Future<PushResponse> push({
    required String deviceId,
    required List<SyncOperation> operations,
  });

  /// Acquittements : le serveur confirme le traitement (reçus définitifs).
  Future<void> ack({required String deviceId, required List<Ack> acks});

  /// Pull delta depuis `sinceToken` (référentiels + résultats + conflits résolus).
  Future<PullResult> pull({String? sinceToken});

  /// Ping léger (détection réseau).
  Future<bool> healthCheck();
}
