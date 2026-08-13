/// Paiement mobile money (SC-CL-08/09, US-C-29 → 33, client-portal.md §6) —
/// remboursement + dépôt épargne dès la v1. Initiation hors-ligne en file,
/// confirmation à la synchro (jamais de double débit).
library;

import 'package:flutter/material.dart';

import '../../core/client_di.dart';
import '../../domain/models/client_models.dart';

class PaiementScreen extends StatefulWidget {
  const PaiementScreen({super.key});

  @override
  State<PaiementScreen> createState() => _PaiementScreenState();
}

class _PaiementScreenState extends State<PaiementScreen> {
  final _montant = TextEditingController();
  String _type = 'repayment';
  String _canal = 'mobile_money';
  String? _erreur;
  String? _succes;

  Future<void> _payer() async {
    final deps = ClientScope.of(context);
    final montant = (double.tryParse(_montant.text.replaceAll(' ', '')) ?? 0).round() * 100;
    final paiement = PaiementClient(
      type: _type,
      montant: montant,
      canal: _canal,
    );
    final erreur = deps.paiements.valider(paiement);
    if (erreur != null) {
      setState(() {
        _erreur = erreur;
        _succes = null;
      });
      return;
    }
    final uuid = await deps.repository.payer(paiement);
    if (!mounted) return;
    setState(() {
      _succes = 'Paiement initié ($uuid) — confirmé à la synchronisation.';
      _erreur = null;
    });
    _montant.clear();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Payer')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Nouveau paiement',
                      style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
                  const SizedBox(height: 12),
                  SegmentedButton<String>(
                    segments: const [
                      ButtonSegment(value: 'repayment', label: Text('Échéance')),
                      ButtonSegment(value: 'depot_epargne', label: Text('Épargne')),
                      ButtonSegment(
                          value: 'cotisation_tontine', label: Text('Tontine')),
                    ],
                    selected: {_type},
                    onSelectionChanged: (s) => setState(() => _type = s.first),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _montant,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: 'Montant (FCFA)',
                      border: OutlineInputBorder(),
                      prefixIcon: Icon(Icons.attach_money),
                    ),
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    initialValue: _canal,
                    decoration: const InputDecoration(
                      labelText: 'Canal',
                      border: OutlineInputBorder(),
                    ),
                    items: const [
                      DropdownMenuItem(value: 'mobile_money', child: Text('Mobile money')),
                      DropdownMenuItem(value: 'carte', child: Text('Carte')),
                      DropdownMenuItem(value: 'virement', child: Text('Virement')),
                    ],
                    onChanged: (v) => setState(() => _canal = v ?? 'mobile_money'),
                  ),
                  const SizedBox(height: 16),
                  FilledButton.icon(
                    onPressed: _payer,
                    icon: const Icon(Icons.phone_android),
                    label: const Text('Payer'),
                  ),
                  if (_erreur != null) ...[
                    const SizedBox(height: 8),
                    Text(_erreur!, style: const TextStyle(color: Colors.red, fontSize: 13)),
                  ],
                  if (_succes != null) ...[
                    const SizedBox(height: 8),
                    Text(_succes!, style: const TextStyle(color: Colors.green, fontSize: 13)),
                  ],
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          const Card(
            child: Padding(
              padding: EdgeInsets.all(12),
              child: Text(
                '📴 Hors-ligne : le paiement est mis en file puis confirmé à la '
                'synchronisation — idempotence par client_uuid, jamais de double débit.',
                style: TextStyle(fontSize: 12, color: Colors.black54),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
