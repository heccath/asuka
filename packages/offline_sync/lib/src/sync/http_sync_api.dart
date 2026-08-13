/// Client HTTP réel de synchronisation — appelle l'API asuka
/// (`POST/GET /api/v1/sync/*`). Utilise `package:http`, testable avec un
/// `MockClient` (http/testing) ou contre le mock serveur Node (SP0-T4).
library;

import 'dart:convert';

import 'package:http/http.dart' as http;

import '../models/sync_models.dart';
import 'sync_api.dart';

class HttpSyncApiClient implements SyncApiClient {
  HttpSyncApiClient({
    required this.baseUrl,
    this.authToken,
    this.client,
    this.timeout = const Duration(seconds: 20),
  });

  final String baseUrl;
  final String? authToken;
  final http.Client? client;
  final Duration timeout;

  http.Client get _client => client ?? http.Client();

  Uri _uri(String path, [Map<String, String>? query]) =>
      Uri.parse('$baseUrl$path').replace(queryParameters: query);

  Map<String, String> get _headers => {
        'Content-Type': 'application/json',
        if (authToken != null) 'Authorization': 'Bearer $authToken',
      };

  Map<String, dynamic> _decode(http.Response res) {
    if (res.body.isEmpty) return const {};
    try {
      return jsonDecode(res.body) as Map<String, dynamic>;
    } catch (_) {
      throw SyncApiException('Réponse JSON invalide', statusCode: res.statusCode);
    }
  }

  @override
  Future<PushResponse> push({
    required String deviceId,
    required List<SyncOperation> operations,
  }) async {
    final res = await _client
        .post(
          _uri('/api/v1/sync/push'),
          headers: _headers,
          body: jsonEncode({
            'device_id': deviceId,
            'operations': operations.map((o) => o.toJson()).toList(),
          }),
        )
        .timeout(timeout);
    if (res.statusCode != 200) {
      throw SyncApiException('push refusé', statusCode: res.statusCode);
    }
    final j = _decode(res);
    return PushResponse(
      accepted: (j['accepted'] as List? ?? [])
          .map((e) => Ack.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList(),
      conflicts: (j['conflicts'] as List? ?? [])
          .map((e) => ConflictResult.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList(),
      rejected: (j['rejected'] as List? ?? [])
          .map((e) => RejectedResult.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList(),
      nextToken: j['next_token'] as String?,
    );
  }

  @override
  Future<void> ack({required String deviceId, required List<Ack> acks}) async {
    final res = await _client
        .post(
          _uri('/api/v1/sync/ack'),
          headers: _headers,
          body: jsonEncode({
            'device_id': deviceId,
            'acks': acks
                .map((a) => {
                      'client_uuid': a.clientUuid,
                      'receipt_no': a.receiptNo,
                    })
                .toList(),
          }),
        )
        .timeout(timeout);
    if (res.statusCode != 204 && res.statusCode != 200) {
      throw SyncApiException('ack refusé', statusCode: res.statusCode);
    }
  }

  @override
  Future<PullResult> pull({String? sinceToken}) async {
    final res = await _client
        .get(
          _uri('/api/v1/sync/pull', {if (sinceToken != null) 'since': sinceToken}),
          headers: _headers,
        )
        .timeout(timeout);
    if (res.statusCode != 200) {
      throw SyncApiException('pull refusé', statusCode: res.statusCode);
    }
    return PullResult.fromJson(_decode(res));
  }

  @override
  Future<bool> healthCheck() async {
    try {
      final res = await _client
          .get(_uri('/health'), headers: _headers)
          .timeout(const Duration(seconds: 3));
      return res.statusCode == 200;
    } catch (_) {
      return false;
    }
  }
}
