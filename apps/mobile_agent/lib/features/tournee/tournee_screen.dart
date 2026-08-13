/// Tournée & prospects — SC-MO-02 (wireframes §9, US-C-01/02).
/// Fiche prospect créée **hors-ligne** (file d'attente), pièces en attente
/// téléversées à la synchro.
library;

import 'package:flutter/material.dart';

import '../../core/agent_di.dart';
import '../../domain/models/agent_models.dart';
import '../sync/sync_screen.dart';

class TourneeScreen extends StatefulWidget {
  const TourneeScreen({super.key});

  @override
  State<TourneeScreen> createState() => _TourneeScreenState();
}

class _TourneeScreenState extends State<TourneeScreen> {
  final _nom = TextEditingController();
  final _tel = TextEditingController();
  final _montant = TextEditingController();
  String? _produit = 'MCI';
  String? _confirmation;

  Future<void> _creerProspect() async {
    final deps = AgentScope.of(context);
    final nom = _nom.text.trim();
    final tel = _tel.text.trim();
    if (nom.isEmpty || tel.isEmpty) {
      setState(() => _confirmation = null);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Nom et téléphone requis')),
      );
      return;
    }
    final prospect = Prospect(
      nom: nom,
      telephone: tel,
      zone: 'Zone A',
      produit: _produit,
      montantDemande: _montant.text.isEmpty
          ? null
          : (double.tryParse(_montant.text) ?? 0).round() * 100,
      piecesEnAttente: const ['CNI', 'Justificatif revenus'],
    );
    final uuid = await deps.repository.creerProspect(prospect);
    if (!mounted) return;
    _nom.clear();
    _tel.clear();
    _montant.clear();
    setState(() => _confirmation = 'Prospect enregistré hors-ligne ($uuid)');
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('Fiche créée hors-ligne · $uuid')),
    );
  }

  @override
  Widget build(BuildContext context) {
    final deps = AgentScope.of(context);
    return Scaffold(
      appBar: AppBar(
        title: const Text('Tournée du jour'),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 12),
            child: IconButton(
              tooltip: 'Synchroniser',
              icon: const Icon(Icons.sync),
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => const SyncScreen(embedded: true),
                ),
              ),
            ),
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Nouvelle fiche prospect',
                      style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _nom,
                    decoration: const InputDecoration(
                      labelText: 'Nom complet',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _tel,
                    keyboardType: TextInputType.phone,
                    decoration: const InputDecoration(
                      labelText: 'Téléphone',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _montant,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: 'Montant demandé (FCFA)',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 8),
                  DropdownButtonFormField<String>(
                    initialValue: _produit,
                    decoration: const InputDecoration(
                      labelText: 'Produit',
                      border: OutlineInputBorder(),
                    ),
                    items: const [
                      DropdownMenuItem(value: 'MCI', child: Text('Micro-crédit individuel')),
                      DropdownMenuItem(value: 'EPG', child: Text('Épargne')),
                      DropdownMenuItem(value: 'TNT', child: Text('Tontine')),
                    ],
                    onChanged: (v) => setState(() => _produit = v),
                  ),
                  const SizedBox(height: 16),
                  FilledButton.icon(
                    onPressed: _creerProspect,
                    icon: const Icon(Icons.add),
                    label: const Text('Enregistrer hors-ligne'),
                  ),
                  if (_confirmation != null) ...[
                    const SizedBox(height: 8),
                    Text(_confirmation!,
                        style: const TextStyle(color: Colors.green, fontSize: 12)),
                  ],
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          const Text('Prospects de la zone',
              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
          const SizedBox(height: 8),
          FutureBuilder<List<Prospect>>(
            future: deps.repository.prospectsTournee(),
            builder: (context, snap) {
              if (!snap.hasData) {
                return const Center(child: CircularProgressIndicator());
              }
              final items = snap.data!;
              if (items.isEmpty) {
                return const Card(
                  child: Padding(
                    padding: EdgeInsets.all(16),
                    child: Text('Aucun prospect — créez une fiche hors-ligne.'),
                  ),
                );
              }
              return Column(
                children: [
                  for (final p in items)
                    Card(
                      child: ListTile(
                        leading: CircleAvatar(
                          backgroundColor: const Color(0xFF0E7490).withValues(alpha: 0.12),
                          child: const Icon(Icons.person_outline,
                              color: Color(0xFF0E7490)),
                        ),
                        title: Text(p.nom),
                        subtitle: Text('${p.telephone} · ${p.produit}'),
                        trailing: p.piecesEnAttente.isNotEmpty
                            ? const Tooltip(
                                message: 'Pièces à téléverser à la synchro',
                                child: Icon(Icons.image_not_supported_outlined, size: 18),
                              )
                            : null,
                      ),
                    ),
                ],
              );
            },
          ),
        ],
      ),
    );
  }
}
