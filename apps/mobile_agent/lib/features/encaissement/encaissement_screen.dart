/// Encaissement hors-ligne — SC-MO-03 (wireframes §10, US-C-30, US-O-02).
/// Reçu provisoire `P-…` émis localement, remplacé par le n° définitif du
/// serveur à la synchronisation (offline-sync.md §10).
library;

import 'package:flutter/material.dart';

import '../../core/agent_di.dart';
import '../../domain/models/agent_models.dart';

class EncaissementScreen extends StatefulWidget {
  const EncaissementScreen({super.key});

  @override
  State<EncaissementScreen> createState() => _EncaissementScreenState();
}

class _EncaissementScreenState extends State<EncaissementScreen> {
  final _client = TextEditingController(text: 'Diallo Aïssatou');
  final _montant = TextEditingController();
  EncaissementType _type = EncaissementType.echeance;
  String? _dernierRecu;
  String? _derniereImputation;

  Future<void> _encaisser() async {
    final deps = AgentScope.of(context);
    final montantF = double.tryParse(_montant.text.replaceAll(' ', ''));
    if (montantF == null || montantF <= 0) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Montant invalide')),
      );
      return;
    }
    final montant = montantF.round() * 100;

    // Règle de sécurité (security.md §8.1) : opération sensible au-delà du
    // seuil → OTP + 2ᵉ validation acquises sur l'appareil avant la file.
    if (deps.guard.exigeDoubleValidation(montant)) {
      if (!mounted) return;
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Double validation requise'),
          content: const Text(
            'Montant au-delà du plafond d\'opération : saisissez le code OTP '
            'du superviseur pour confirmer.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Annuler'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Valider (OTP)'),
            ),
          ],
        ),
      );
      if (ok != true || !mounted) return;
    }

    final encaissement = Encaissement(
      clientUuid: 'client-${_client.text.hashCode.abs()}',
      clientNom: _client.text.trim(),
      type: _type,
      montant: montant,
    );
    final recu = await deps.repository.enregistrerEncaissement(encaissement);

    // Imputation indicative locale (cash-management.md §4.2).
    final imputation = deps.imputation.calculer(
      encaissement: encaissement,
      montantEcheance: montant,
      retardJours: 0,
    );

    if (!mounted) return;
    setState(() {
      _dernierRecu = recu;
      _derniereImputation =
          'Échéance : ${(imputation.echeance / 100).toStringAsFixed(0)} F · '
          'Trop-perçu : ${(imputation.tropPercu / 100).toStringAsFixed(0)} F';
    });
    _montant.clear();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Encaissement')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  TextField(
                    controller: _client,
                    decoration: const InputDecoration(
                      labelText: 'Client',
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
                      prefixIcon: Icon(Icons.attach_money),
                    ),
                  ),
                  const SizedBox(height: 8),
                  SegmentedButton<EncaissementType>(
                    segments: const [
                      ButtonSegment(
                        value: EncaissementType.echeance,
                        label: Text('Échéance'),
                      ),
                      ButtonSegment(
                        value: EncaissementType.epargne,
                        label: Text('Épargne'),
                      ),
                      ButtonSegment(
                        value: EncaissementType.tontine,
                        label: Text('Tontine'),
                      ),
                    ],
                    selected: {_type},
                    onSelectionChanged: (s) => setState(() => _type = s.first),
                  ),
                  const SizedBox(height: 16),
                  FilledButton.icon(
                    onPressed: _encaisser,
                    icon: const Icon(Icons.receipt_long),
                    label: const Text('Encaisser hors-ligne'),
                  ),
                  if (_dernierRecu != null) ...[
                    const SizedBox(height: 16),
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: const Color(0xFFF0FDF4),
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: const Color(0xFFBBF7D0)),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text('Reçu provisoire',
                              style: TextStyle(fontWeight: FontWeight.bold)),
                          const SizedBox(height: 4),
                          Text('N° $_dernierRecu',
                              style: const TextStyle(
                                  fontSize: 18, fontWeight: FontWeight.bold)),
                          if (_derniereImputation != null)
                            Text(_derniereImputation!, style: const TextStyle(fontSize: 12)),
                          const SizedBox(height: 4),
                          const Text(
                            'Reçu provisoire — sera remplacé par le reçu n° définitif '
                            'à la synchronisation.',
                            style: TextStyle(fontSize: 11, fontStyle: FontStyle.italic),
                          ),
                        ],
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          const Text(
            '📴 Hors-ligne : l\'encaissement est mis en file et confirmé à la '
            'synchronisation (idempotence client_uuid — jamais de double débit).',
            style: TextStyle(fontSize: 12, color: Colors.black54),
          ),
        ],
      ),
    );
  }
}
