/// Recouvrement terrain — relances, résultats, visites (US-O-25, US-C-37).
/// Résultat enregistré **hors-ligne** puis synchronisé (collections.md §3).
library;

import 'package:flutter/material.dart';

import '../../core/agent_di.dart';
import '../../domain/models/agent_models.dart';

class RecouvrementScreen extends StatefulWidget {
  const RecouvrementScreen({super.key});

  @override
  State<RecouvrementScreen> createState() => _RecouvrementScreenState();
}

class _RecouvrementScreenState extends State<RecouvrementScreen> {
  static const _clients = [
    ('client-1', 'Sarr Moussa', 42),
    ('client-2', 'Fall Awa', 15),
    ('client-3', 'Ndiaye Ousmane', 8),
  ];

  String? _action = 'visite';
  String? _resultat = 'promesse_paiement';
  String? _dernier;

  Future<void> _enregistrer(String uuid, String nom) async {
    final deps = AgentScope.of(context);
    await deps.repository.enregistrerRelance(RelanceTerrain(
      clientUuid: uuid,
      clientNom: nom,
      action: _action!,
      resultat: _resultat!,
      commentaire: 'Saisie hors-ligne',
    ));
    if (!mounted) return;
    setState(() => _dernier = '$nom — $_resultat');
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('Relance $_resultat enregistrée hors-ligne')),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Recouvrement terrain')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Impayés de la zone (PAR 30)',
                      style: TextStyle(fontWeight: FontWeight.bold)),
                  const SizedBox(height: 8),
                  DropdownButtonFormField<String>(
                    initialValue: _action,
                    decoration: const InputDecoration(
                      labelText: 'Action',
                      border: OutlineInputBorder(),
                    ),
                    items: const [
                      DropdownMenuItem(value: 'visite', child: Text('Visite (J+14)')),
                      DropdownMenuItem(value: 'appel', child: Text('Appel')),
                      DropdownMenuItem(value: 'lettre', child: Text('Lettre')),
                      DropdownMenuItem(value: 'sms', child: Text('SMS')),
                    ],
                    onChanged: (v) => setState(() => _action = v),
                  ),
                  const SizedBox(height: 8),
                  DropdownButtonFormField<String>(
                    initialValue: _resultat,
                    decoration: const InputDecoration(
                      labelText: 'Résultat',
                      border: OutlineInputBorder(),
                    ),
                    items: const [
                      DropdownMenuItem(
                          value: 'promesse_paiement', child: Text('Promesse de paiement')),
                      DropdownMenuItem(
                          value: 'impaye_confirme', child: Text('Impayé confirmé')),
                      DropdownMenuItem(value: 'introuvable', child: Text('Introuvable')),
                      DropdownMenuItem(value: 'refuse', child: Text('Refus de payer')),
                    ],
                    onChanged: (v) => setState(() => _resultat = v),
                  ),
                  if (_dernier != null) ...[
                    const SizedBox(height: 8),
                    Text('Dernier : $_dernier',
                        style: const TextStyle(fontSize: 12, color: Colors.green)),
                  ],
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          for (final (uuid, nom, jours) in _clients)
            Card(
              child: ListTile(
                leading: CircleAvatar(
                  backgroundColor: Colors.red.withValues(alpha: 0.1),
                  child: const Icon(Icons.warning_amber, color: Colors.red, size: 20),
                ),
                title: Text(nom),
                subtitle: Text('Retard : $jours jours'),
                trailing: FilledButton.tonal(
                  onPressed: () => _enregistrer(uuid, nom),
                  child: const Text('Résultat'),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
