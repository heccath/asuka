/// Clôture de journée — comptage par coupures, écart, PV, dépôt banque
/// (desktop-operator-flutter.md §5, US-O-08 → 11).
library;

import 'package:flutter/material.dart';

import '../../core/desktop_di.dart';
import '../../domain/models/desktop_models.dart';

class ClotureScreen extends StatefulWidget {
  const ClotureScreen({super.key});

  @override
  State<ClotureScreen> createState() => _ClotureScreenState();
}

class _ClotureScreenState extends State<ClotureScreen> {
  final _billets = <int, int>{
    10000: 0,
    5000: 0,
    2000: 0,
    1000: 0,
    500: 0,
  };
  ResultatCloture? _resultat;
  PvCaisse? _pv;
  bool _pvArchive = false;

  int get _totalCompte =>
      _billets.entries.fold(0, (s, e) => s + e.key * e.value);

  void _cloturer() async {
    final deps = DesktopScope.of(context);
    final comptage = ComptageCoupures(coupures: {..._billets});
    final r = deps.cloture.calculer(deps.caisseDemo, comptage);

    // Règle stricte (§5.2) : tout écart ouvre une procédure tracée.
    if (deps.cloture.exigeProcedureEcart(r)) {
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Écart détecté — procédure requise'),
          content: Text(
            'Solde théorique ${(r.soldeTheorique / 100).toStringAsFixed(0)} F · '
            'Compté ${(r.soldeCompte / 100).toStringAsFixed(0)} F · '
            'Écart ${(r.ecart / 100).toStringAsFixed(0)} F.\n\n'
            'Tout écart ouvre une procédure tracée (entretien, PV, OTP).',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Reprendre le comptage'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Ouvrir la procédure d\'écart'),
            ),
          ],
        ),
      );
      if (ok != true || !mounted) return;
    }

    final pv = deps.cloture.genererPv(deps.caisseDemo, comptage);
    final uuid = await deps.repository.archiverRapport(
      RapportJournalier(
        titre: 'PV de caisse',
        date: DateTime.now(),
        lignes: [
          ('Ouverture', pv.ouverture),
          ('Encaissements', pv.encaissements),
          ('Décaissements', pv.decaissements),
          ('Dépôts banque', pv.depotsBanque),
          ('Solde compté', pv.soldeCompte),
          ('Écart', pv.ecart),
        ],
        genererHorsLigne: true,
      ),
    );
    if (!mounted) return;
    setState(() {
      _resultat = r;
      _pv = pv;
      _pvArchive = true;
    });
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('Clôture archivée ($uuid) — téléversée à la synchro.')),
    );
  }

  @override
  Widget build(BuildContext context) {
    final deps = DesktopScope.of(context);
    return ListView(
      padding: const EdgeInsets.all(24),
      children: [
        Text(
          'Clôture de ${deps.caisseDemo.nom}',
          style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16),
        ),
        const SizedBox(height: 4),
        const Text(
          'Étapes : comptage → confrontation → écart → PV → dépôt banque (§5.1).',
          style: TextStyle(fontSize: 12, color: Colors.black54),
        ),
        const SizedBox(height: 16),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Comptage par coupures',
                    style: TextStyle(fontWeight: FontWeight.bold)),
                const SizedBox(height: 12),
                for (final coupure in _billets.keys)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Row(
                      children: [
                        SizedBox(
                          width: 120,
                          child: Text('${(coupure / 100).toStringAsFixed(0)} F'),
                        ),
                        Expanded(
                          child: TextField(
                            keyboardType: TextInputType.number,
                            decoration: InputDecoration(
                              labelText: 'Quantité',
                              border: const OutlineInputBorder(),
                              isDense: true,
                              suffixText: '= ${(coupure * (_billets[coupure] ?? 0) / 100).toStringAsFixed(0)} F',
                            ),
                            onChanged: (v) => setState(() =>
                                _billets[coupure] = int.tryParse(v) ?? 0),
                          ),
                        ),
                      ],
                    ),
                  ),
                const SizedBox(height: 8),
                Text('Total compté : ${(_totalCompte / 100).toStringAsFixed(0)} F',
                    style: const TextStyle(fontWeight: FontWeight.bold)),
                const SizedBox(height: 12),
                FilledButton.icon(
                  onPressed: _cloturer,
                  icon: const Icon(Icons.lock_outline),
                  label: const Text('Valider la clôture'),
                ),
              ],
            ),
          ),
        ),
        if (_resultat != null) ...[
          const SizedBox(height: 16),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Résultat & PV',
                      style: TextStyle(fontWeight: FontWeight.bold)),
                  const SizedBox(height: 8),
                  Text(
                      'Solde théorique : ${(_resultat!.soldeTheorique / 100).toStringAsFixed(0)} F'),
                  Text(
                      'Solde compté : ${(_resultat!.soldeCompte / 100).toStringAsFixed(0)} F'),
                  Text(
                    'Écart : ${(_resultat!.ecart / 100).toStringAsFixed(0)} F',
                    style: TextStyle(
                      color: _resultat!.estEquilibre ? Colors.green : Colors.orange,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                  const Divider(),
                  if (_pv != null)
                    Text(
                      'PV généré : ouverture ${(_pv!.ouverture / 100).toStringAsFixed(0)} F · '
                      'encaissements ${(_pv!.encaissements / 100).toStringAsFixed(0)} F · '
                      'décaissements ${(_pv!.decaissements / 100).toStringAsFixed(0)} F',
                      style: const TextStyle(fontSize: 12),
                    ),
                  if (_pvArchive)
                    const Text(
                      '✅ PV archivé (report_runs) — téléversé à la synchro.',
                      style: TextStyle(color: Colors.green, fontSize: 12),
                    ),
                ],
              ),
            ),
          ),
        ],
      ],
    );
  }
}
