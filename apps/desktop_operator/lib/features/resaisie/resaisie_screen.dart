/// Mode dégradé papier & resaisie — US-O-13 (desktop-operator-flutter.md §7,
/// cash-management.md §9.4) : les opérations notées sur le cahier papier sont
/// resaisies à la reprise, avec contrôle des doublons (client+montant+jour).
library;

import 'package:flutter/material.dart';

import '../../core/desktop_di.dart';
import '../../domain/models/desktop_models.dart';

class ResaisieScreen extends StatefulWidget {
  const ResaisieScreen({super.key});

  @override
  State<ResaisieScreen> createState() => _ResaisieScreenState();
}

class _ResaisieScreenState extends State<ResaisieScreen> {
  final _client = TextEditingController();
  final _montant = TextEditingController();
  final _date = TextEditingController();
  OperationType _type = OperationType.encaissement;
  String? _message;
  bool _doublonSignale = false;

  Future<void> _resaisir() async {
    final deps = DesktopScope.of(context);
    final montant = (double.tryParse(_montant.text.replaceAll(' ', '')) ?? 0).round() * 100;
    final nom = _client.text.trim();
    if (nom.isEmpty || montant <= 0) {
      setState(() => _message = 'Client et montant requis.');
      return;
    }

    final date = DateTime.tryParse(_date.text.replaceAll('/', '-')) ?? DateTime.now();
    final nouvelle = OperationCaisse(
      type: _type,
      montant: montant,
      clientNom: nom,
      resaisie: true,
      date: date,
    );

    // Contrôle des doublons (même client, même montant, même jour).
    final existantes = await deps.repository.operationsDuJour();
    final doublon = deps.resaisie.estDoublon(nouvelle: nouvelle, existantes: existantes);
    if (doublon) {
      setState(() {
        _doublonSignale = true;
        _message = '⚠ Doublon détecté (client + montant + jour) — vérifiez le cahier.';
      });
      return;
    }

    final uuid = await deps.repository.enregistrerOperation(nouvelle);
    if (!mounted) return;
    setState(() {
      _doublonSignale = false;
      _message = 'Opération resaisie en file ($uuid) — resaisie_flag=true.';
    });
    _client.clear();
    _montant.clear();
    _date.clear();
  }

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(24),
      children: [
        const Text('Resaisie du cahier papier (US-O-13)',
            style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
        const SizedBox(height: 4),
        const Text(
          'En cas d\'indisponibilité du système, le caissier note les opérations '
          'sur le cahier papier puis les ressaisit à la reprise. Chaque opération '
          'est marquée resaisie et passe par le contrôle des doublons.',
          style: TextStyle(fontSize: 12, color: Colors.black54),
        ),
        const SizedBox(height: 16),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Nouvelle resaisie',
                    style: TextStyle(fontWeight: FontWeight.bold)),
                const SizedBox(height: 12),
                SegmentedButton<OperationType>(
                  segments: const [
                    ButtonSegment(
                        value: OperationType.encaissement, label: Text('Encaisser')),
                    ButtonSegment(
                        value: OperationType.decaissement, label: Text('Décaisser')),
                  ],
                  selected: {_type},
                  onSelectionChanged: (s) => setState(() => _type = s.first),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _client,
                  decoration: const InputDecoration(
                    labelText: 'Client (du cahier)',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _montant,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(
                    labelText: 'Montant (FCFA)',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _date,
                  decoration: const InputDecoration(
                    labelText: 'Date (AAAA-MM-JJ, vide = aujourd\'hui)',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 16),
                FilledButton.icon(
                  onPressed: _resaisir,
                  icon: const Icon(Icons.post_add),
                  label: const Text('Resaisir l\'opération'),
                ),
                if (_message != null) ...[
                  const SizedBox(height: 8),
                  Text(
                    _message!,
                    style: TextStyle(
                      color: _doublonSignale ? Colors.red : Colors.green,
                      fontSize: 13,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ],
    );
  }
}
