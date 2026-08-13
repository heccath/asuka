/// Modèles métier du mobile agent — miroir local des entités serveur
/// (prospects, clients, échéances, tontines — mobile-agent-flutter.md §4.2).
library;

/// Fiche prospect créée hors-ligne (SC-MO-02, US-C-01/02).
class Prospect {
  Prospect({
    required this.nom,
    required this.telephone,
    this.zone,
    this.montantDemande,
    this.produit,
    this.id,
    this.piecesEnAttente = const [],
    DateTime? creeLe,
  }) : creeLe = creeLe ?? DateTime.now();

  final String? id; // client_uuid (généré par la file si null)
  final String nom;
  final String telephone;
  final String? zone;
  final int? montantDemande; // centimes
  final String? produit;
  final List<String> piecesEnAttente; // types de pièces à téléverser à la synchro
  final DateTime creeLe;

  Prospect copyWith({String? id, List<String>? piecesEnAttente}) => Prospect(
        id: id ?? this.id,
        nom: nom,
        telephone: telephone,
        zone: zone,
        montantDemande: montantDemande,
        produit: produit,
        piecesEnAttente: piecesEnAttente ?? this.piecesEnAttente,
        creeLe: creeLe,
      );

  Map<String, dynamic> toJson() => {
        'nom': nom,
        'telephone': telephone,
        'zone': zone,
        'montant_demande': montantDemande,
        'produit': produit,
        'pieces_en_attente': piecesEnAttente,
        'cree_le': creeLe.toIso8601String(),
      };

  static Prospect fromJson(Map<String, dynamic> j) => Prospect(
        id: j['id'] as String?,
        nom: j['nom'] as String,
        telephone: j['telephone'] as String,
        zone: j['zone'] as String?,
        montantDemande: j['montant_demande'] as int?,
        produit: j['produit'] as String?,
        piecesEnAttente: (j['pieces_en_attente'] as List? ?? [])
            .map((e) => e.toString())
            .toList(),
      );
}

/// Types d'encaissement hors-ligne (SC-MO-03).
enum EncaissementType {
  echeance('echeance'),
  epargne('epargne'),
  tontine('tontine');

  const EncaissementType(this.wire);
  final String wire;
}

/// Encaissement saisi hors-ligne (US-C-30, US-O-02).
class Encaissement {
  Encaissement({
    required this.clientUuid,
    required this.clientNom,
    required this.type,
    required this.montant,
    this.imputation,
    this.referenceContrat,
  });

  final String clientUuid;
  final String clientNom;
  final EncaissementType type;
  final int montant; // centimes — jamais de float pour l'argent (§4.2)
  final String? imputation; // échéance cible, intérêts de retard, trop-perçu
  final String? referenceContrat;

  Map<String, dynamic> toJson() => {
        'client_uuid': clientUuid,
        'client_nom': clientNom,
        'type': type.wire,
        'montant': montant,
        'imputation': imputation,
        'reference_contrat': referenceContrat,
      };
}

/// Résultat d'une relance terrain (US-O-25, US-C-37 — visite J+14).
class RelanceTerrain {
  RelanceTerrain({
    required this.clientUuid,
    required this.clientNom,
    required this.action,
    required this.resultat,
    this.commentaire,
    DateTime? aEteFaitLe,
  }) : aEteFaitLe = aEteFaitLe ?? DateTime.now();

  final String clientUuid;
  final String clientNom;
  final String action; // appel | visite | lettre | sms
  final String resultat; // promesse_paiement | impaye_confirme | introuvable | refuse
  final String? commentaire;
  final DateTime aEteFaitLe;

  Map<String, dynamic> toJson() => {
        'client_uuid': clientUuid,
        'client_nom': clientNom,
        'action': action,
        'resultat': resultat,
        'commentaire': commentaire,
        'fait_le': aEteFaitLe.toIso8601String(),
      };
}

/// Échéance du jour (lecture locale d'abord — §4.1).
class Echeance {
  Echeance({
    required this.clientUuid,
    required this.clientNom,
    required this.montantDu,
    this.retardJours = 0,
    this.referenceContrat,
  });

  final String clientUuid;
  final String clientNom;
  final int montantDu; // centimes
  final int retardJours;
  final String? referenceContrat;
}
