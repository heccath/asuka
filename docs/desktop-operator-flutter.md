# Desktop opérateur — Implémentation Flutter

## 1. Objectif & périmètre

Ce document décrit **l'implémentation Flutter du desktop opérateur** : caisse
(opérations, clôture), rapports hors-ligne et mode dégradé papier. Il est le
**symétrique** du [Mobile agent Flutter](mobile-agent-flutter.md) : mêmes
patterns (repository hors-ligne, file d'attente, détection réseau, synchro),
mais adaptés aux écrans larges, au poste de caisse et au volume de saisie.

Wireframes couverts : `SC-DK-01` (caisse & opérations) et `SC-DK-03` (rapports
hors-ligne) — [wireframes.md](wireframes.md) §11–12.

Périmètre couvert :

- **Architecture desktop** (écrans larges, multi-fenêtres, raccourcis) ;
- **Caisse** : encaissement/décaissement, plafonds, double validation + OTP,
  multidevise, reçus ;
- **Clôture de journée** : comptage par coupures, écart, dépôt banque, PV ;
- **Rapports hors-ligne** : états du jour, exports, archivage `report_runs` ;
- **Mode dégradé papier** : resaisie (US-O-13) ;
- **Réutilisation du socle** commun avec le mobile.

> ⚠️ Cible de conception v1 — pseudo-Dart indicatif, à raffiner au sprint 0
> ([architecture.md](architecture.md) §3.3, choix à figer dans `pubspec.yaml`).

## 2. Réutilisation du socle commun

Le desktop partage **le socle hors-ligne** avec le mobile agent :

| Brique                       | Mobile agent | Desktop opérateur | Note                                                                        |
| ---------------------------- | ------------ | ----------------- | --------------------------------------------------------------------------- |
| Drift + SQLCipher            | ✅           | ✅                | Même base chiffrée, mêmes tables locales                                    |
| File d'attente (`SyncQueue`) | ✅           | ✅                | Même implémentation ([mobile-agent-flutter.md](mobile-agent-flutter.md) §5) |
| Détection réseau             | ✅           | ✅                | Même machine à états (connectivity + ping)                                  |
| Orchestrateur de synchro     | ✅           | ✅                | Même protocole 6 phases ([offline-sync.md](offline-sync.md) §9)             |
| Idempotence `client_uuid`    | ✅           | ✅                | Même mécanisme                                                              |
| Reçu provisoire `P-`         | ✅           | ✅                | Même règle ([cash-management.md](cash-management.md) §8)                    |

> **Modèle recommandé** : extraire le socle dans un **package partagé**
> (`packages/offline_sync/` ou module Flutter partagé) pour la file, la synchro
> et la base locale — les deux apps l'importent ([mobile-agent-flutter.md](mobile-agent-flutter.md)
> §3 le place pour l'instant dans `apps/mobile/core/` ; à aligner en sprint 0 :
> extraction du socle commun avant de dupliquer). Seules les **UI** diffèrent
> (mobile vs desktop) et le **modèle de saisie** (caisse).

## 3. Structure du projet (`apps/desktop/`)

```
apps/desktop/
├── pubspec.yaml                  # Dépendances Flutter desktop
├── lib/
│   ├── main.dart                 # Point d'entrée (fenêtre principale)
│   ├── app.dart                  # MaterialApp, thème, routes
│   ├── core/                     # Réutilisé du socle partagé (sync, storage, network)
│   ├── data/
│   │   ├── local/                # Tables Drift (dont tables caisse, clôtures)
│   │   ├── remote/               # Client API (Dio)
│   │   └── repositories/         # Repositories caisse, clôture, rapports
│   ├── domain/
│   │   ├── models/               # Opération, Clôture, ComptageCoupures, Rapport…
│   │   ├── repositories/         # Interfaces
│   │   └── services/             # Règles : plafonds, écart, PV, numérotation
│   └── features/
│       ├── caisse/               # SC-DK-01 — opérations du jour
│       ├── cloture/              # Clôture de journée (SC-BO-*)
│       ├── rapports/             # SC-DK-03 — états du jour, exports
│       └── resaisie/             # Mode dégradé papier (US-O-13)
└── test/
```

> L'app desktop vit **dans le monorepo** (`apps/desktop/`), gérée par **pub**
> ([architecture.md](architecture.md) §3.3).

## 4. Caisse & opérations (SC-DK-01)

### 4.1 Écran principal

- **En-tête caisse** : caisse sélectionnée, agence, jour n°, devise, solde,
  plafond d'opération, plafond de caisse ;
- **Nouvelle opération** : type (encaisser/décaisser), client, montant,
  imputation automatique (échéance, intérêts de retard, trop-perçu) ;
- **Raccourcis** : encaissement échéance, dépôt épargne, etc. (saisie rapide
  clavier, pavé numérique) ;
- **Opérations du jour** : journal des reçus émis, filtre, impression.

### 4.2 Règles métier (services purs)

```dart
class CaisseService {
  // Plafond d'opération (op_cap) : au-delà → double validation + OTP.
  bool requireDoubleValidation(double montant, CashRegister caisse) =>
      montant > caisse.opCap;

  // Plafond de caisse (cash_cap) : au-delà → encaissements espèces bloqués,
  // dépôt banque requis (cash-management.md §3, US-O-04).
  bool estBloquee(CashRegister caisse) => caisse.solde > caisse.cashCap;

  // Multidevise : taux configuré par l'opérateur ; écart de change comptabilisé
  // (cash-management.md §9.1).
  double convertir(double montant, Currency from, Currency to, double taux) =>
      montant * taux;
}
```

### 4.3 Double validation + OTP

- **Au-delà du plafond d'opération** : l'opération passe en
  `en_attente_double_validation` ; une **2ᵉ personne** valide avec **OTP**
  ([security.md](security.md) §8.1) ;
- **Sur desktop** : le contrôle se fait au **même poste** (superviseur qui
  saisit son OTP) ou sur un **second poste** (validation croisée) — décision
  opérateur ;
- La validation est tracée (`approved_by`, `otp_verified_at` — [database-schema.md](database-schema.md) §8.2).

## 5. Clôture de journée

### 5.1 Processus (étapes)

```
1. OUVRIR   → ouverture de caisse (fonds initial, solde théorique)
2. SAISIR   → opérations du jour (guichet + resaisies papier)
3. COMPTER  → comptage par coupures (cash_counts) — obligatoire
4. CONFRONTER → solde théorique vs compté → écart (excédent/déficit)
5. RÉGULARISER → procédure d'écart (strict : entretien, traçabilité)
6. DÉPOSER  → excédent au-delà du plafond → dépôt banque déclaré
7. VALIDER  → PV de caisse généré, écritures comptables de clôture
```

### 5.2 Services de clôture

```dart
class ClotureService {
  double soldeTheorique(CashRegister caisse, List<Operation> ops) =>
      caisse.ouverture + ops.encaissements - ops.decaissements - ops.depotsBanque;

  double ecart(CashRegister caisse, List<CashCount> comptage) =>
      soldeTheorique(caisse, …) - comptage.somme();

  // Règle stricte (cash-management.md §9.3, US-O-09/10) : tout écart ouvre
  // une procédure tracée (type, entretien, PV, OTP pour clôture écart).
  DiscrepancyProcedure ouvrirProcedure(double ecart, …) { … }
}
```

### 5.3 PV de caisse

- Généré à la validation de la clôture (US-O-11) : ouvertures, encaissements,
  décaissements, écarts, dépôts ;
- **Exportable** (PDF/Excel) et archivé (`report_runs`) — voir §6 ;
- La clôture est `UNIQUE (register_id, closure_date)` — pas de double clôture.

## 6. Rapports hors-ligne (SC-DK-03)

### 6.1 États du jour

Le desktop génère **hors-ligne** ses états : PV de caisse, encaissements,
échéances, épargnes, transferts, **recouvrement** (PAR 30, taux de recouvrement,
impayés par tranche) — [offline-sync.md](offline-sync.md) §11.

### 6.2 Génération & archivage

```dart
class RapportService {
  // Les données sont rapatriées au pull (données de travail du jour).
  // La génération est locale, horodatée et signée.
  Future<Rapport> generer(RapportDefinition def, DateTime jour) async { … }

  // À la reconnexion : le rapport (ou ses agrégats) est TÉLÉVERSÉ pour
  // alimenter report_runs — chaque génération est archivée côté serveur
  // (database-schema.md §11.1, US-O-38 ; offline-sync.md §11).
  Future<void> archiver(Rapport rapport) => _api.uploadReport(rapport);
}
```

### 6.3 KPI & fraîcheur

- Les KPI (PAR 30, recouvrement) sont calculés **à partir du cache** ;
- Le rapport affiche la **date de fraîcheur** (« données du 11/08, 08:12 ») pour
  éviter les lectures trompeuses ;
- Exports (PDF/Excel) **journalisés** (qui, quand, quels filtres).

## 7. Mode dégradé papier & resaisie (US-O-13)

- En cas d'indisponibilité du système, le caissier note les opérations sur le
  **cahier de caisse papier** puis les **ressaisit** à la reprise
  ([cash-management.md](cash-management.md) §9.4) ;
- Chaque opération resaisie est marquée `resaisie_flag = true` et passe par le
  **contrôle des doublons** (même client, même montant, même jour) avant
  confirmation ([database-schema.md](database-schema.md) §8.2) ;

```dart
class ResaisieService {
  // Contrôle des doublons : client + montant + jour déjà enregistrés ?
  Future<bool> estDoublon(Resaisie op, LocalDatabase db) => db.estDoublon(
      clientId: op.clientId, montant: op.montant, date: op.date);
}
```

- **Écran de resaisie** : liste des opérations papier à saisir, progression,
  doublons signalés en rouge, validation par lots ;
- Les opérations resaisies entrent dans la **file d'attente** comme les autres
  (idempotence).

## 8. Sécurité côté desktop

| Exigence                    | Implémentation desktop                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------ |
| **Chiffrement de la base**  | Drift + SQLCipher, clé dérivée de la session ([security.md](security.md) §4)               |
| **Secrets & jetons**        | `flutter_secure_storage` (DPAPI Windows, Keychain macOS)                                   |
| **Verrouillage d'écran**    | Verrouillage après inactivité (poste de caisse partagé)                                    |
| **OTP & double validation** | OTP requis pour : décaissement, clôture avec écart, resaisie en lot                        |
| **Journal local**           | Événements de caisse journalisés localement, synchronisés dans `audit_log`                 |
| **Impression**              | Reçus et PV imprimés localement (imprimante thermique/A4) — pas de copie serveur du papier |

## 9. Tests

| Niveau           | Cible                                                                 | Exemples                                            |
| ---------------- | --------------------------------------------------------------------- | --------------------------------------------------- |
| **Unit (Dart)**  | Services purs : plafonds, conversion, écart, doublons, PV             | `requireDoubleValidation`, `ecart()`, `estDoublon`  |
| **Unit (Drift)** | Repository caisse avec base mémoire                                   | `enregistrerOperation` → file + `client_uuid`       |
| **Widget**       | Écran caisse, clôture, rapports dans chaque état                      | États idle/synchro/succès/erreur/conflit            |
| **Intégration**  | Clôture complète + génération PV + archivage `report_runs` (Dio mock) | PV archivé une seule fois (idempotence)             |
| **E2E (manuel)** | Poste de caisse réel, coupures réseau, mode papier → resaisie         | Clôture de journée complète hors-ligne puis synchro |

> Mêmes stratégies que le mobile ([mobile-agent-flutter.md](mobile-agent-flutter.md) §10) ;
> la **clôture de caisse** et la **multidevise** sont les points critiques à
> tester en premier.

## 10. Matrice stories ↔ composants

| Composant desktop              | Stories                        | Références                                    |
| ------------------------------ | ------------------------------ | --------------------------------------------- |
| Caisse & opérations (SC-DK-01) | US-O-01 → 04, 07               | [cash-management.md](cash-management.md) §4   |
| Double validation + OTP        | US-O-03                        | [security.md](security.md) §8.1               |
| Clôture & PV                   | US-O-08 → 11                   | [cash-management.md](cash-management.md) §6   |
| Écart / procédure              | US-O-09, US-O-10               | [cash-management.md](cash-management.md) §9.3 |
| Rapports hors-ligne (SC-DK-03) | US-O-11, US-O-32 → 34, US-O-38 | [offline-sync.md](offline-sync.md) §11        |
| Mode papier + resaisie         | US-O-13                        | [cash-management.md](cash-management.md) §9.4 |
| Multidevise                    | US-O-02, US-O-07               | [cash-management.md](cash-management.md) §9.1 |

## 11. Points de vigilance pour l'implémentation

1. **Clôture d'abord** : la clôture de journée est le flux le plus critique —
   la prototyper en premier (comptage, écart, PV) ;
2. **Volume de saisie** : le desktop traite des volumes plus importants que le
   mobile — pagination locale, index Drift sur (caisse, jour) ;
3. **Poste partagé** : verrouillage d'écran, sessions par caissier, aucun état
   persistant entre utilisateurs non tracé ;
4. **Impression** : gérer les files d'impression (reçus, PV) avec reprise en
   cas d'erreur imprimante — les reçus restent re-générables ;
5. **Cohérence multidevise** : les écarts de change sont comptabilisés — ne
   jamais arrondir silencieusement ([cash-management.md](cash-management.md) §9.1) ;
6. **Partage du socle** : ne pas dupliquer la file/synchro entre mobile et
   desktop — package partagé obligatoire (§2).
