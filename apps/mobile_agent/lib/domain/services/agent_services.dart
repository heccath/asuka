/// Services métier purs du mobile agent (testables sans Flutter) :
/// imputation (cash-management.md §4.2) et reçu provisoire (offline-sync.md §10).
library;

import '../models/agent_models.dart';

/// Résultat d'imputation d'un encaissement.
class ImputationResult {
  const ImputationResult({
    required this.echeance,
    required this.interetsRetard,
    required this.tropPercu,
  });

  /// Part imputée sur l'échéance courante.
  final int echeance;
  /// Intérêts de retard (règle %/jour — cash-management.md §4.2).
  final int interetsRetard;
  /// Trop-perçu → échéances suivantes ou compte d'attente.
  final int tropPercu;
}

/// Imputation exacte : échéance d'abord, intérêts de retard ensuite, le
/// trop-perçu est reporté sur les échéances suivantes (jamais perdu).
class ImputationService {
  /// `tauxRetard` en %/jour (ex. 0.5 → 0,5 % par jour de retard).
  ImputationResult calculer({
    required Encaissement encaissement,
    required int montantEcheance,
    required int retardJours,
    double tauxRetard = 0.5,
  }) {
    var reste = encaissement.montant;
    var interets = 0;

    if (retardJours > 0) {
      interets = (montantEcheance * tauxRetard / 100 * retardJours).round();
    }

    final echeance = reste >= montantEcheance ? montantEcheance : reste;
    reste -= echeance;

    var pourInterets = 0;
    if (reste > 0 && interets > 0) {
      pourInterets = reste >= interets ? interets : reste;
      reste -= pourInterets;
    }

    return ImputationResult(
      echeance: echeance,
      interetsRetard: pourInterets,
      tropPercu: reste,
    );
  }
}

/// Vérification des opérations sensibles avant mise en file
/// (security.md §8.1 — OTP + 2ᵉ validation acquises sur l'appareil).
class SensitiveOperationGuard {
  /// Seuil au-delà duquel une opération exige double validation + OTP.
  final int seuilCentimes;

  const SensitiveOperationGuard({this.seuilCentimes = 1000000}); // 1 000 000 F

  bool exigeDoubleValidation(int montant) => montant > seuilCentimes;

  bool peutEntrerEnFile({
    required bool otpVerifie,
    required bool deuxiemeValidation,
  }) =>
      otpVerifie && deuxiemeValidation;
}
