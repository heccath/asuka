/// Écran de synchronisation (mobile-agent-flutter.md §8) + résolution de
/// conflits (SPF-T3, offline-sync.md §7). États : idle / synchro / succès /
/// erreur / conflit.
library;

import 'package:flutter/material.dart';
import 'package:offline_sync/offline_sync.dart';

import '../../core/agent_di.dart';

class SyncScreen extends StatefulWidget {
  const SyncScreen({super.key, this.embedded = false});

  /// `true` quand l'écran est ouvert en poussée (depuis la tournée).
  final bool embedded;

  @override
  State<SyncScreen> createState() => _SyncScreenState();
}

class _SyncScreenState extends State<SyncScreen> {
  bool _syncing = false;
  SyncReport? _rapport;
  String? _erreur;
  List<SyncOperation> _conflits = [];

  Future<void> _synchroniser() async {
    final deps = AgentScope.of(context);
    setState(() {
      _syncing = true;
      _erreur = null;
      _rapport = null;
    });
    try {
      final report = await deps.orchestrator.synchronize();
      if (!mounted) return;
      setState(() {
        _rapport = report;
        _syncing = false;
      });
      _chargerConflits();
      if (report.hasPendingIssues) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              '${report.synced} synchro · ${report.conflicts} conflits · '
              '${report.rejected} rejets',
            ),
          ),
        );
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('${report.synced} opération(s) synchronisée(s)')),
        );
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _syncing = false;
        _erreur = 'Synchronisation échouée : $e';
      });
    }
  }

  Future<void> _chargerConflits() async {
    final deps = AgentScope.of(context);
    final ops = await deps.store.allOperations();
    if (!mounted) return;
    setState(() {
      _conflits =
          ops.where((o) => o.status == SyncStatus.enConflit).toList();
    });
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _chargerConflits();
  }

  @override
  Widget build(BuildContext context) {
    final deps = AgentScope.of(context);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Synchronisation'),
        automaticallyImplyLeading: widget.embedded,
      ),
      body: FutureBuilder<int>(
        future: deps.pendingCount(),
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
                              style: const TextStyle(
                                  fontWeight: FontWeight.bold, fontSize: 16)),
                        ],
                      ),
                      const SizedBox(height: 8),
                      FutureBuilder<DateTime?>(
                        future: deps.store.lastSyncAt(),
                        builder: (context, s) => Text(
                          s.data != null
                              ? 'Dernière synchro : ${s.data!.hour.toString().padLeft(2, '0')}:'
                                    '${s.data!.minute.toString().padLeft(2, '0')}'
                              : 'Jamais synchronisé',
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
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: const Color(0xFFFEF2F2),
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Row(
                            children: [
                              const Icon(Icons.error_outline, color: Colors.red),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Text(_erreur!,
                                    style: const TextStyle(
                                        color: Colors.red, fontSize: 13)),
                              ),
                            ],
                          ),
                        ),
                      ],
                      if (_rapport != null) ...[
                        const SizedBox(height: 12),
                        Text(
                          '✅ ${_rapport!.synced} synchronisées · '
                          '${_rapport!.conflicts} conflits · '
                          '${_rapport!.rejected} rejets · '
                          '${_rapport!.pulledEntities} réf.',
                          style: const TextStyle(fontSize: 13),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
              if (_conflits.isNotEmpty) ...[
                const SizedBox(height: 16),
                const Text('⚠ Conflits à résoudre',
                    style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
                const SizedBox(height: 8),
                for (final c in _conflits)
                  Card(
                    child: ListTile(
                      leading: const Icon(Icons.warning_amber, color: Colors.orange),
                      title: Text('${c.entityType.wire} · ${c.clientUuid}'),
                      subtitle: const Text('Résolution humaine requise — '
                          'jamais d\'écrasement silencieux (offline-sync §7)'),
                      trailing: FilledButton.tonal(
                        onPressed: () => _resoudre(c),
                        child: const Text('Résoudre'),
                      ),
                    ),
                  ),
              ],
            ],
          );
        },
      ),
    );
  }

  Future<void> _resoudre(SyncOperation op) async {
    final deps = AgentScope.of(context);
    final decision = await showDialog<ConflictDecision>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Résolution du conflit'),
        content: const Text(
          'L\'opération locale diffère du serveur. Choisissez la vérité :\n\n'
          '• Garder appareil : relance l\'opération (le serveur revalide)\n'
          '• Garder serveur : la version serveur reste la vérité\n'
          '• Fusionner : combine les deux versions\n'
          '• Annuler : retire l\'opération sans toucher au serveur',
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, ConflictDecision.garderServeur),
              child: const Text('Garder serveur')),
          TextButton(
              onPressed: () => Navigator.pop(ctx, ConflictDecision.fusionner),
              child: const Text('Fusionner')),
          TextButton(
              onPressed: () => Navigator.pop(ctx, ConflictDecision.annuler),
              child: const Text('Annuler')),
          FilledButton(
              onPressed: () => Navigator.pop(ctx, ConflictDecision.garderAppareil),
              child: const Text('Garder appareil')),
        ],
      ),
    );
    if (decision == null || !mounted) return;
    await deps.resolver.resolve(
      op: op,
      decision: decision,
      resolvedBy: 'agent-demo',
    );
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('Conflit résolu : ${decision.wire}')),
    );
    _chargerConflits();
  }
}
