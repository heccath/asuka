/// Services purs de l'espace client — testables sans Flutter.
/// Règles : fraîcheur du cache (offline-sync.md §11), validation paiement.
library;

import '../models/client_models.dart';

/// Calcul de la prochaine échéance et du total dû (échéancier — §3).
class EcheancierService {
  EcheanceClient? prochaine(List<EcheanceClient> echeances, {DateTime? now}) {
    final today = now ?? DateTime.now();
    final futures =
        echeances.where((e) => !e.estPayee && !e.date.isBefore(today)).toList()
          ..sort((a, b) => a.date.compareTo(b.date));
    return futures.isEmpty ? null : futures.first;
  }

  int totalDu(List<EcheanceClient> echeances) =>
      echeances.where((e) => !e.estPayee).fold(0, (s, e) => s + e.montantDu);
}

/// Fraîcheur du cache — « données du 11/08, 08:12 » (offline-sync.md §11) pour
/// éviter les lectures trompeuses hors-ligne.
class CacheFreshness {
  /// `null` si jamais synchronisé (affiché « Hors-ligne — jamais synchronisé »).
  String libelle(DateTime? lastSyncAt, {DateTime? now}) {
    if (lastSyncAt == null) {
      return 'Hors-ligne — données jamais synchronisées';
    }
    final t = now ?? DateTime.now();
    final sameDay = lastSyncAt.year == t.year &&
        lastSyncAt.month == t.month &&
        lastSyncAt.day == t.day;
    final hh = lastSyncAt.hour.toString().padLeft(2, '0');
    final mm = lastSyncAt.minute.toString().padLeft(2, '0');
    if (sameDay) {
      return 'Données du jour, $hh:$mm';
    }
    final dd = lastSyncAt.day.toString().padLeft(2, '0');
    final mo = lastSyncAt.month.toString().padLeft(2, '0');
    return 'Données du $dd/$mo, $hh:$mm';
  }
}

/// Validation d'un paiement mobile money (US-C-29 → 33).
class PaiementService {
  static const _montantMin = 100; // 1 F minimum
  static const _montantMax = 5000000; // 50 000 F par opération (mobile money)

  /// `null` si valide, sinon message d'erreur.
  String? valider(PaiementClient paiement) {
    if (paiement.montant < _montantMin) {
      return 'Montant minimum : 1 F';
    }
    if (paiement.montant > _montantMax) {
      return 'Montant maximum par opération : 50 000 F';
    }
    if (paiement.type != 'repayment' &&
        paiement.type != 'depot_epargne' &&
        paiement.type != 'cotisation_tontine') {
      return 'Type de paiement inconnu';
    }
    return null;
  }
}
