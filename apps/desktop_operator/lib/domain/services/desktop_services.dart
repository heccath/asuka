/// Services métier purs du desktop opérateur (testables sans Flutter) :
/// plafonds (desktop-operator-flutter.md §4.2), clôture & écart (§5.2),
/// resaisie / contrôle des doublons (US-O-13, §7), multidevise (§9.1).
library;

import '../models/desktop_models.dart';

/// Règles de caisse : plafonds, double validation + OTP, multidevise.
class CaisseService {
  /// Plafond d'opération dépassé → double validation + OTP (§4.2).
  bool exigeDoubleValidation(int montant, Caisse caisse) =>
      montant > caisse.opCap;

  /// Plafond de caisse dépassé → encaissements espèces bloqués, dépôt banque
  /// requis (US-O-04, cash-management.md §3).
  bool caisseBloquee(Caisse caisse) => caisse.solde > caisse.cashCap;

  /// Conversion multidevise — écart de change comptabilisé (§9.1).
  /// `montant` en centimes, `taux` = valeur d'1 unité de devise source en
  /// centimes de devise cible.
  int convertir(int montant, double taux) => (montant * taux).round();

  /// Devise autorisée ? (liste configurée par l'opérateur — §9.1).
  bool deviseAutorisee(String devise, Set<String> autorisees) =>
      autorisees.contains(devise);
}

/// Clôture de journée : solde théorique, écart, procédure (US-O-08 → 11).
class ClotureService {
  ResultatCloture calculer(Caisse caisse, ComptageCoupures comptage) =>
      ResultatCloture(
        soldeTheorique: caisse.solde,
        soldeCompte: comptage.somme,
        ecart: comptage.somme - caisse.solde,
      );

  /// Règle stricte (cash-management.md §9.3) : tout écart ouvre une procédure
  /// tracée (type, entretien, PV, OTP pour clôture écart).
  bool exigeProcedureEcart(ResultatCloture r) => !r.estEquilibre;

  /// PV généré à la validation de la clôture (US-O-11).
  PvCaisse genererPv(Caisse caisse, ComptageCoupures comptage) {
    final r = calculer(caisse, comptage);
    return PvCaisse(
      caisseNom: caisse.nom,
      date: DateTime.now(),
      ouverture: caisse.ouverture,
      encaissements: caisse.encaissements,
      decaissements: caisse.decaissements,
      depotsBanque: caisse.depotsBanque,
      soldeCompte: r.soldeCompte,
      ecart: r.ecart,
    );
  }
}

/// Mode dégradé papier : contrôle des doublons avant resaisie (US-O-13, §7).
class ResaisieService {
  /// Vrai si une opération identique (client + montant + jour) existe déjà.
  /// Le contrôle s'applique sur la file locale et l'historique du jour.
  bool estDoublon({
    required OperationCaisse nouvelle,
    required List<OperationCaisse> existantes,
  }) =>
      existantes.any((o) =>
          o.clientNom == nouvelle.clientNom &&
          o.montant == nouvelle.montant &&
          o.date.year == nouvelle.date.year &&
          o.date.month == nouvelle.date.month &&
          o.date.day == nouvelle.date.day);
}

/// Rapports hors-ligne (SC-DK-03 — offline-sync.md §11) : agrégats du jour.
class RapportService {
  RapportJournalier etatCaisse(Caisse caisse) => RapportJournalier(
        titre: 'PV de caisse',
        date: DateTime.now(),
        lignes: [
          ('Ouverture', caisse.ouverture),
          ('Encaissements', caisse.encaissements),
          ('Décaissements', caisse.decaissements),
          ('Dépôts banque', caisse.depotsBanque),
          ('Solde', caisse.solde),
        ],
        genererHorsLigne: true,
      );

  /// Taux de recouvrement (collections — PAR 30) calculé à partir du cache.
  double tauxRecouvrement({required int rembourse, required int du}) =>
      du == 0 ? 1.0 : rembourse / du;
}
