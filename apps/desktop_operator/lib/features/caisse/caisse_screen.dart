/// Caisse & opérations — SC-DK-01 (desktop-operator-flutter.md §4).
/// Plafond d'opération → double validation + OTP ; plafond de caisse →
/// encaissements espèces bloqués (dépôt banque requis).
library;

import 'package:flutter/material.dart';

import '../../core/desktop_di.dart';
import '../../domain/models/desktop_models.dart';

class CaisseScreen extends StatefulWidget {
  const CaisseScreen({super.key});

  @override
  State<CaisseScreen> createState() => _CaisseScreenState();
}

class _CaisseScreenState extends State<CaisseScreen> {
  final _montant = TextEditingController();
  final _client = TextEditingController();
  OperationType _type = OperationType.encaissement;
  String? _info;
  String? _erreur;

  String _f(int c) => (c / 100).toStringAsFixed(0);

  Future<void> _nouvelleOperation() async {
    final deps = DesktopScope.of(context);
    final caisse = deps.caisseDemo;
    final montant = (double.tryParse(_montant.text.replaceAll(' ', '')) ?? 0).round() * 100;
    if (montant <= 0) {
      setState(() => _erreur = 'Montant invalide');
      return;
    }

    // Plafond de caisse : encaissements espèces bloqués si dépassé (US-O-04).
    if (_type == OperationType.encaissement && deps.caisse.caisseBloquee(caisse)) {
      setState(() {
        _erreur = 'Plafond de caisse dépassé — effectuez un dépôt banque.';
      });
      return;
    }

    // Plafond d'opération → double validation + OTP acquises avant la file.
    var otp = false;
    var dv = false;
    if (deps.caisse.exigeDoubleValidation(montant, caisse)) {
      if (!mounted) return;
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Double validation requise'),
          content: const Text(
            'Opération au-delà du plafond : une 2ᵉ personne doit saisir son OTP.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Annuler'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Valider avec OTP'),
            ),
          ],
        ),
      );
      if (ok != true || !mounted) return;
      otp = true;
      dv = true;
    }

    final op = OperationCaisse(
      type: _type,
      montant: montant,
      clientNom: _client.text.trim().isEmpty ? null : _client.text.trim(),
      otpVerifie: otp,
      deuxiemeValidation: dv,
    );
    final uuid = await deps.repository.enregistrerOperation(op);
    if (!mounted) return;
    setState(() {
      _info = 'Opération en file ($uuid) — confirmée à la synchro.';
      _erreur = null;
    });
    _montant.clear();
    _client.clear();
  }

  @override
  Widget build(BuildContext context) {
    final deps = DesktopScope.of(context);
    final caisse = deps.caisseDemo;
    return ListView(
      padding: const EdgeInsets.all(24),
      children: [
        // En-tête caisse (§4.1).
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Row(
              children: [
                const Icon(Icons.storefront, color: Color(0xFF0E7490), size: 28),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(caisse.nom,
                          style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
                      Text('${caisse.agence} · ${caisse.devise}',
                          style: const TextStyle(color: Colors.black54, fontSize: 12)),
                    ],
                  ),
                ),
                _Stat(label: 'Solde', value: '${_f(caisse.solde)} F'),
                _Stat(label: 'Plafond op.', value: '${_f(caisse.opCap)} F'),
                _Stat(label: 'Plafond caisse', value: '${_f(caisse.cashCap)} F'),
                _Stat(
                  label: 'État',
                  value: deps.caisse.caisseBloquee(caisse) ? '🔒 bloquée' : '✓ ok',
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Formulaire nouvelle opération.
            Expanded(
              flex: 2,
              child: Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text('Nouvelle opération',
                          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
                      const SizedBox(height: 12),
                      SegmentedButton<OperationType>(
                        segments: const [
                          ButtonSegment(
                              value: OperationType.encaissement,
                              label: Text('Encaisser')),
                          ButtonSegment(
                              value: OperationType.decaissement,
                              label: Text('Décaisser')),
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
                        ),
                      ),
                      const SizedBox(height: 8),
                      TextField(
                        controller: _client,
                        decoration: const InputDecoration(
                          labelText: 'Client (facultatif)',
                          border: OutlineInputBorder(),
                        ),
                      ),
                      const SizedBox(height: 16),
                      FilledButton.icon(
                        onPressed: _nouvelleOperation,
                        icon: const Icon(Icons.add),
                        label: const Text('Valider l\'opération'),
                      ),
                      if (_info != null) ...[
                        const SizedBox(height: 8),
                        Text(_info!, style: const TextStyle(color: Colors.green, fontSize: 12)),
                      ],
                      if (_erreur != null) ...[
                        const SizedBox(height: 8),
                        Text(_erreur!, style: const TextStyle(color: Colors.red, fontSize: 12)),
                      ],
                      const SizedBox(height: 8),
                      const Text(
                        'Opérations sensibles (au-delà du plafond) : double '
                        'validation + OTP exigées avant mise en file.',
                        style: TextStyle(fontSize: 11, color: Colors.black54),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            const SizedBox(width: 16),
            // Journal des opérations du jour (§4.1).
            Expanded(
              flex: 3,
              child: Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text('Opérations du jour',
                          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
                      const SizedBox(height: 8),
                      FutureBuilder<List<OperationCaisse>>(
                        future: deps.repository.operationsDuJour(),
                        builder: (context, snap) {
                          final ops = snap.data ?? const <OperationCaisse>[];
                          if (ops.isEmpty) {
                            return const Padding(
                              padding: EdgeInsets.all(8),
                              child: Text('Aucune opération aujourd\'hui.'),
                            );
                          }
                          return Column(
                            children: [
                              for (final o in ops)
                                ListTile(
                                  dense: true,
                                  leading: Icon(
                                    o.type == OperationType.encaissement
                                        ? Icons.south_west
                                        : Icons.north_east,
                                    color: o.type == OperationType.encaissement
                                        ? Colors.green
                                        : Colors.red,
                                  ),
                                  title: Text('${(o.montant / 100).toStringAsFixed(0)} F'),
                                  subtitle: Text(
                                      '${o.clientNom ?? '-'}${o.resaisie ? ' · resaisie' : ''}'),
                                  trailing: o.otpVerifie
                                      ? const Icon(Icons.verified_user, size: 16)
                                      : null,
                                ),
                            ],
                          );
                        },
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      ],
    );
  }
}

class _Stat extends StatelessWidget {
  const _Stat({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: const TextStyle(fontSize: 11, color: Colors.black54)),
          const SizedBox(height: 2),
          Text(value,
              style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
        ],
      ),
    );
  }
}
