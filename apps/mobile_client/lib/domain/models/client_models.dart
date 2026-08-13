/// Modèles de l'espace client mobile (client-portal.md §3) — consultation
/// solde/positions, échéancier, historique, demandes.
library;

/// Positions financières du client (solde & positions — §3).
class PositionsClient {
  PositionsClient({
    required this.encoursCredit,
    required this.soldeEpargne,
    this.cotisationsTontine = 0,
  });

  /// Encours de crédit en centimes (0 si aucun contrat de crédit).
  final int encoursCredit;
  /// Solde d'épargne en centimes.
  final int soldeEpargne;
  /// Cotisations tontine du mois en centimes.
  final int cotisationsTontine;

  int get total =>
      encoursCredit + soldeEpargne + cotisationsTontine;
}

/// Une échéance à venir (échéancier — §3).
class EcheanceClient {
  EcheanceClient({
    required this.date,
    required this.montantDu,
    required this.contrat,
    this.estPayee = false,
  });

  final DateTime date;
  final int montantDu; // centimes
  final String contrat;
  final bool estPayee;

  Map<String, dynamic> toJson() => {
        'date': date.toIso8601String(),
        'montant_du': montantDu,
        'contrat': contrat,
        'est_payee': estPayee,
      };

  static EcheanceClient fromJson(Map<String, dynamic> j) => EcheanceClient(
        date: DateTime.parse(j['date'] as String),
        montantDu: (j['montant_du'] as num).toInt(),
        contrat: j['contrat'] as String,
        estPayee: (j['est_payee'] as bool?) ?? false,
      );
}

/// Paiement initié depuis l'espace client (US-C-29 → 33 — mobile money).
class PaiementClient {
  PaiementClient({
    required this.type,
    required this.montant,
    required this.canal,
    this.referenceContrat,
  });

  final String type; // repayment | depot_epargne | cotisation_tontine
  final int montant; // centimes
  final String canal; // mobile_money | carte | virement
  final String? referenceContrat;

  Map<String, dynamic> toJson() => {
        'type': type,
        'montant': montant,
        'canal': canal,
        'reference_contrat': referenceContrat,
      };
}

/// Demande en ligne (§4) — crédit, retrait épargne, rééchelonnement, réclamation.
class DemandeClient {
  DemandeClient({
    required this.type,
    required this.motif,
    this.id,
    this.statut = 'soumise',
    DateTime? creeLe,
  }) : creeLe = creeLe ?? DateTime.now();

  final String? id;
  final String type;
  final String motif;
  final String statut;
  final DateTime creeLe;
}
