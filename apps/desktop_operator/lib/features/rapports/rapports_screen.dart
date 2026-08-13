/// Rapports hors-ligne — SC-DK-03 (offline-sync.md §11) : états du jour
/// générés localement, archivés (`report_runs`) à la synchro.
library;

import 'package:flutter/material.dart';

import '../../core/desktop_di.dart';
import '../../domain/models/desktop_models.dart';

class RapportsScreen extends StatefulWidget {
  const RapportsScreen({super.key});

  @override
  State<RapportsScreen> createState() => _RapportsScreenState();
}

class _RapportsScreenState extends State<RapportsScreen> {
  RapportJournalier? _rapport;
  String? _archive;

  Future<void> _generer() async {
    final deps = DesktopScope.of(context);
    final rapport = deps.rapports.etatCaisse(deps.caisseDemo);
    setState(() => _rapport = rapport);
  }

  Future<void> _archiver() async {
    final deps = DesktopScope.of(context);
    if (_rapport == null) return;
    final uuid = await deps.repository.archiverRapport(_rapport!);
    if (!mounted) return;
    setState(() => _archive = 'Archivé ($uuid) — téléversé à la synchro.');
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('Rapport archivé dans report_runs ($uuid)')),
    );
  }

  String _f(int c) => (c / 100).toStringAsFixed(0);

  @override
  Widget build(BuildContext context) {
    final deps = DesktopScope.of(context);
    return ListView(
      padding: const EdgeInsets.all(24),
      children: [
        const Text('États du jour (hors-ligne)',
            style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
        const SizedBox(height: 4),
        const Text(
          'Générés localement, horodatés et signés — archivés côté serveur à la '
          'synchronisation (report_runs, US-O-38).',
          style: TextStyle(fontSize: 12, color: Colors.black54),
        ),
        const SizedBox(height: 16),
        Row(
          children: [
            FilledButton.icon(
              onPressed: _generer,
              icon: const Icon(Icons.insert_chart),
              label: const Text('Générer le PV de caisse'),
            ),
            const SizedBox(width: 12),
            if (_rapport != null)
              FilledButton.tonalIcon(
                onPressed: _archiver,
                icon: const Icon(Icons.archive_outlined),
                label: const Text('Archiver'),
              ),
          ],
        ),
        const SizedBox(height: 16),
        if (_rapport != null)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(_rapport!.titre,
                      style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
                  const SizedBox(height: 4),
                  Text(
                    '📴 Généré hors-ligne · ${_rapport!.date.day}/${_rapport!.date.month} '
                    '${_rapport!.date.hour.toString().padLeft(2, '0')}:'
                    '${_rapport!.date.minute.toString().padLeft(2, '0')}',
                    style: const TextStyle(fontSize: 11, color: Colors.black54),
                  ),
                  const SizedBox(height: 8),
                  for (final (libelle, montant) in _rapport!.lignes)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 2),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(libelle),
                          Text('${_f(montant)} F',
                              style: const TextStyle(fontWeight: FontWeight.w600)),
                        ],
                      ),
                    ),
                  if (_archive != null) ...[
                    const Divider(),
                    Text(_archive!,
                        style: const TextStyle(color: Colors.green, fontSize: 12)),
                  ],
                ],
              ),
            ),
          ),
        const SizedBox(height: 16),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Indicateurs (à partir du cache)',
                    style: TextStyle(fontWeight: FontWeight.bold)),
                const SizedBox(height: 8),
                FutureBuilder<DateTime?>(
                  future: deps.store.lastSyncAt(),
                  builder: (context, s) => Text(
                    s.data != null
                        ? 'Fraîcheur : données du ${s.data!.day}/${s.data!.month}, '
                            '${s.data!.hour.toString().padLeft(2, '0')}:'
                            '${s.data!.minute.toString().padLeft(2, '0')}'
                        : 'Fraîcheur : jamais synchronisé',
                    style: const TextStyle(fontSize: 12, color: Color(0xFF0369A1)),
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  'Taux de recouvrement (ex.) : '
                  '${(deps.rapports.tauxRecouvrement(rembourse: 840000, du: 1000000) * 100).toStringAsFixed(0)} %',
                  style: const TextStyle(fontSize: 12, color: Colors.black54),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
