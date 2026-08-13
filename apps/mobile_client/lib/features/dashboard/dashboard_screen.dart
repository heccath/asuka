/// Tableau de bord client (SC-CL-03 → 06, client-portal.md §3) — solde &
/// positions, échéancier, prochaine échéance, fraîcheur du cache (SPF-T8).
library;

import 'package:flutter/material.dart';

import '../../core/client_di.dart';
import '../../domain/models/client_models.dart';
import '../../domain/services/client_services.dart';

class DashboardScreen extends StatefulWidget {
  const DashboardScreen({super.key});

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  Future<_DashboardData>? _future;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // Chargé une seule fois (et au refresh) : pas de nouvelle future à chaque
    // build, ce qui éviterait le clignotement du spinner.
    _future ??= _load(ClientScope.of(context));
  }

  @override
  Widget build(BuildContext context) {
    final deps = ClientScope.of(context);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Bonjour, Aïssatou'),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 12),
            child: CircleAvatar(
              backgroundColor: _accent.withValues(alpha: 0.12),
              child: const Icon(Icons.person, color: _accent),
            ),
          ),
        ],
      ),
      body: FutureBuilder<_DashboardData>(
        future: _future,
        builder: (context, snap) {
          if (!snap.hasData) {
            return const Center(child: CircularProgressIndicator());
          }
          final d = snap.data!;
          return RefreshIndicator(
            onRefresh: () async {
              final f = _load(deps);
              setState(() => _future = f);
              await f;
            },
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                // Bannière fraîcheur (offline-sync.md §11).
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  decoration: BoxDecoration(
                    color: const Color(0xFFF0F9FF),
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: const Color(0xFFBAE6FD)),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.info_outline, size: 16, color: Color(0xFF0369A1)),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          deps.fraicheur.libelle(d.lastSyncAt),
                          style: const TextStyle(fontSize: 12, color: Color(0xFF0369A1)),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 16),
                _CardSolde(positions: d.positions),
                const SizedBox(height: 16),
                Text('Prochaine échéance',
                    style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 8),
                _ProchaineEcheance(
                  echeance: d.echeancierService.prochaine(d.echeances),
                ),
                const SizedBox(height: 16),
                Text('Échéancier',
                    style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 8),
                _EcheancierList(echeances: d.echeances),
              ],
            ),
          );
        },
      ),
    );
  }

  static const _accent = Color(0xFF0E7490);

  Future<_DashboardData> _load(ClientDependencies deps) async {
    final echeances = await deps.repository.echeancier();
    return _DashboardData(
      positions: await deps.repository.positions(),
      echeances: echeances,
      lastSyncAt: await deps.repository.lastSyncAt(),
      echeancierService: deps.echeancier,
    );
  }
}

class _DashboardData {
  const _DashboardData({
    required this.positions,
    required this.echeances,
    required this.lastSyncAt,
    required this.echeancierService,
  });

  final PositionsClient positions;
  final List<EcheanceClient> echeances;
  final DateTime? lastSyncAt;
  final EcheancierService echeancierService;
}

class _CardSolde extends StatelessWidget {
  const _CardSolde({required this.positions});

  final PositionsClient positions;

  @override
  Widget build(BuildContext context) {
    String f(int c) => (c / 100).toStringAsFixed(0);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('Solde & positions',
                style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
            const SizedBox(height: 12),
            _Ligne(label: 'Encours de crédit', montant: f(positions.encoursCredit)),
            _Ligne(label: "Solde d'épargne", montant: f(positions.soldeEpargne)),
            _Ligne(label: 'Cotisations tontine', montant: f(positions.cotisationsTontine)),
            const Divider(height: 20),
            _Ligne(
              label: 'Total',
              montant: f(positions.total),
              gras: true,
              accent: true,
            ),
          ],
        ),
      ),
    );
  }
}

class _Ligne extends StatelessWidget {
  const _Ligne({required this.label, required this.montant, this.gras = false, this.accent = false});

  final String label;
  final String montant;
  final bool gras;
  final bool accent;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label,
              style: TextStyle(
                  fontWeight: gras ? FontWeight.bold : FontWeight.normal)),
          Text('$montant F',
              style: TextStyle(
                fontWeight: gras ? FontWeight.bold : FontWeight.w500,
                color: accent ? const Color(0xFF0E7490) : null,
              )),
        ],
      ),
    );
  }
}

class _ProchaineEcheance extends StatelessWidget {
  const _ProchaineEcheance({required this.echeance});

  final EcheanceClient? echeance;

  @override
  Widget build(BuildContext context) {
    if (echeance == null) {
      return const Card(
        child: Padding(
          padding: EdgeInsets.all(16),
          child: Text('Aucune échéance à venir 🎉'),
        ),
      );
    }
    final e = echeance!;
    final j = e.date.day.toString().padLeft(2, '0');
    final mo = e.date.month.toString().padLeft(2, '0');
    return Card(
      child: ListTile(
        leading: const CircleAvatar(
          backgroundColor: Color(0xFFFFF7ED),
          child: Icon(Icons.event, color: Color(0xFFC2410C)),
        ),
        title: Text('${(e.montantDu / 100).toStringAsFixed(0)} F'),
        subtitle: Text('Le $j/$mo · ${e.contrat}'),
        trailing: const Icon(Icons.chevron_right),
      ),
    );
  }
}

class _EcheancierList extends StatelessWidget {
  const _EcheancierList({required this.echeances});

  final List<EcheanceClient> echeances;

  @override
  Widget build(BuildContext context) {
    if (echeances.isEmpty) {
      return const Card(
        child: Padding(
          padding: EdgeInsets.all(16),
          child: Text('Échéancier vide — synchronisez pour charger vos données.'),
        ),
      );
    }
    return Card(
      child: Column(
        children: [
          for (final e in echeances)
            ListTile(
              dense: true,
              leading: Icon(
                e.estPayee ? Icons.check_circle : Icons.radio_button_unchecked,
                color: e.estPayee ? Colors.green : Colors.orange,
                size: 20,
              ),
              title: Text('${(e.montantDu / 100).toStringAsFixed(0)} F'),
              subtitle: Text(
                  '${e.date.day}/${e.date.month} · ${e.contrat}${e.estPayee ? ' · payée' : ''}'),
            ),
        ],
      ),
    );
  }
}
