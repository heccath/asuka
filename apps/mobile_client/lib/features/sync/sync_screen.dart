/// Synchronisation de l'espace client (SPF-T8) — même orchestrateur 6 phases.
/// Affiche le compteur d'attente, la fraîcheur et les conflits.
library;

import 'package:flutter/material.dart';
import 'package:offline_sync/offline_sync.dart';

import '../../core/client_di.dart';

class SyncScreen extends StatefulWidget {
  const SyncScreen({super.key});

  @override
  State<SyncScreen> createState() => _SyncScreenState();
}

class _SyncScreenState extends State<SyncScreen> {
  bool _syncing = false;
  SyncReport? _rapport;
  String? _erreur;
  List<SyncOperation> _conflits = [];

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _chargerConflits();
  }

  Future<void> _chargerConflits() async {
    final deps = ClientScope.of(context);
    final ops = await deps.store.allOperations();
    if (!mounted) return;
    setState(() => _conflits = ops.where((o) => o.status == SyncStatus.enConflit).toList());
  }

  Future<void> _synchroniser() async {
    final deps = ClientScope.of(context);
    setState(() {
      _syncing = true;
      _erreur = null;
    });
    try {
      final report = await deps.orchestrator.synchronize();
      if (!mounted) return;
      setState(() {
        _rapport = report;
        _syncing = false;
      });
      _chargerConflits();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            report.hasPendingIssues
                ? '${report.synced} synchro · ${report.conflicts} conflits'
                : '${report.synced} opération(s) synchronisée(s)',
          ),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _syncing = false;
        _erreur = 'Synchronisation échouée : $e';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final deps = ClientScope.of(context);
    return Scaffold(
      appBar: AppBar(title: const Text('Synchronisation')),
      body: FutureBuilder<int>(
        future: deps.repository.pendingCount(),
        builder: (context, snap) {
          final pending = snap.data ?? 0;
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          const Icon(Icons.offline_bolt, color: Color(0xFF0E7490)),
                          const SizedBox(width: 8),
                          Text('En attente ($pending)',
                              style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
                        ],
                      ),
                      const SizedBox(height: 8),
                      FutureBuilder<DateTime?>(
                        future: deps.repository.lastSyncAt(),
                        builder: (context, s) => Text(
                          deps.fraicheur.libelle(s.data),
                          style: const TextStyle(color: Colors.black54, fontSize: 13),
                        ),
                      ),
                      const SizedBox(height: 16),
                      FilledButton.icon(
                        onPressed: _syncing ? null : _synchroniser,
                        icon: _syncing
                            ? const SizedBox(
                                width: 18,
                                height: 18,
                                child: CircularProgressIndicator(strokeWidth: 2),
                              )
                            : const Icon(Icons.sync),
                        label: Text(_syncing ? 'Synchronisation…' : 'Synchroniser'),
                      ),
                      if (_erreur != null) ...[
                        const SizedBox(height: 12),
                        Text(_erreur!, style: const TextStyle(color: Colors.red, fontSize: 13)),
                      ],
                      if (_rapport != null) ...[
                        const SizedBox(height: 12),
                        Text(
                          '✅ ${_rapport!.synced} synchronisées · ${_rapport!.conflicts} conflits · '
                          '${_rapport!.rejected} rejets',
                          style: const TextStyle(fontSize: 13),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
              if (_conflits.isNotEmpty) ...[
                const SizedBox(height: 16),
                for (final c in _conflits)
                  Card(
                    child: ListTile(
                      leading: const Icon(Icons.warning_amber, color: Colors.orange),
                      title: Text(c.clientUuid),
                      subtitle: const Text('Conflit — sera résolu côté back-office'),
                    ),
                  ),
              ],
            ],
          );
        },
      ),
    );
  }
}
