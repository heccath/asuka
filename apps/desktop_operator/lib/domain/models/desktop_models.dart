/// Modèles du desktop opérateur (desktop-operator-flutter.md §3) — caisse,
/// clôture, rapports, resaisie papier (US-O-13).
library;

/// Type d'opération de caisse (SC-DK-01, cash-management.md §3–4).
enum OperationType {
  encaissement('encaissement'),
  decaissement('decaissement'),
  depotBanque('depot_banque'),
  retraitBanque('retrait_banque');

  const OperationType(this.wire);
  final String wire;
}

/// Caisse courante (en-tête SC-DK-01 — §4.1).
class Caisse {
  Caisse({
    required this.id,
    required this.nom,
    required this.agence,
    required this.ouverture,
    required this.opCap,
    required this.cashCap,
    required this.operations,
    this.devise = 'FCFA',
  });

  final String id;
  final String nom;
  final String agence;
  final int ouverture; // fonds initial en centimes
  final int opCap; // plafond d'opération (centimes)
  final int cashCap; // plafond de caisse (centimes)
  final List<OperationCaisse> operations;
  final String devise;

  int get encaissements => operations
      .where((o) => o.type == OperationType.encaissement)
      .fold(0, (s, o) => s + o.montant);

  int get decaissements => operations
      .where((o) => o.type == OperationType.decaissement)
      .fold(0, (s, o) => s + o.montant);

  int get depotsBanque => operations
      .where((o) => o.type == OperationType.depotBanque)
      .fold(0, (s, o) => s + o.montant);

  int get solde => ouverture + encaissements - decaissements - depotsBanque;
}

/// Opération de caisse du jour.
class OperationCaisse {
  OperationCaisse({
    required this.type,
    required this.montant,
    this.clientNom,
    this.imputation,
    this.otpVerifie = false,
    this.deuxiemeValidation = false,
    this.resaisie = false,
    this.id,
    DateTime? date,
  }) : date = date ?? DateTime.now();

  final String? id;
  final OperationType type;
  final int montant; // centimes
  final String? clientNom;
  final String? imputation;
  final bool otpVerifie;
  final bool deuxiemeValidation;

  /// `true` si l'opération a été resaisie depuis le cahier papier (US-O-13).
  final bool resaisie;
  final DateTime date;

  Map<String, dynamic> toJson() => {
        'type': type.wire,
        'montant': montant,
        'client_nom': clientNom,
        'imputation': imputation,
        'otp_verifie': otpVerifie,
        'deuxieme_validation': deuxiemeValidation,
        'resaisie': resaisie,
        'date': date.toIso8601String(),
      };
}

/// Comptage par coupures (clôture — §5.1 étape 3).
class ComptageCoupures {
  ComptageCoupures({required this.coupures});

  /// Nombre de billets/pièces par valeur faciale (centimes).
  final Map<int, int> coupures;

  int get somme =>
      coupures.entries.fold(0, (s, e) => s + e.key * e.value);
}

/// Résultat de clôture de journée (§5.2).
class ResultatCloture {
  ResultatCloture({
    required this.soldeTheorique,
    required this.soldeCompte,
    required this.ecart,
  });

  final int soldeTheorique;
  final int soldeCompte;
  final int ecart; // positif = excédent, négatif = déficit

  bool get estEquilibre => ecart == 0;
}

/// PV de caisse généré à la validation (US-O-11).
class PvCaisse {
  PvCaisse({
    required this.caisseNom,
    required this.date,
    required this.ouverture,
    required this.encaissements,
    required this.decaissements,
    required this.depotsBanque,
    required this.soldeCompte,
    required this.ecart,
  });

  final String caisseNom;
  final DateTime date;
  final int ouverture;
  final int encaissements;
  final int decaissements;
  final int depotsBanque;
  final int soldeCompte;
  final int ecart;

  Map<String, dynamic> toJson() => {
        'caisse': caisseNom,
        'date': date.toIso8601String(),
        'ouverture': ouverture,
        'encaissements': encaissements,
        'decaissements': decaissements,
        'depots_banque': depotsBanque,
        'solde_compte': soldeCompte,
        'ecart': ecart,
      };
}

/// État du jour généré hors-ligne (SC-DK-03 — offline-sync.md §11).
class RapportJournalier {
  RapportJournalier({
    required this.titre,
    required this.date,
    required this.lignes,
    required this.genererHorsLigne,
  });

  final String titre;
  final DateTime date;
  final List<(String, int)> lignes; // (libellé, montant centimes)
  final bool genererHorsLigne;

  Map<String, dynamic> toJson() => {
        'titre': titre,
        'date': date.toIso8601String(),
        'lignes': lignes.map((l) => {'libelle': l.$1, 'montant': l.$2}).toList(),
        'generer_hors_ligne': genererHorsLigne,
      };
}
