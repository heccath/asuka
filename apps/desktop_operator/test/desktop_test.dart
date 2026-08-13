/// Tests du desktop opérateur - SPF-T9 (caisse : plafonds, double validation +
/// OTP, multidevise), SPF-T10 (clôture : comptage, écart, PV) et SPF-T11
/// (rapports hors-ligne + resaisie papier US-O-13).
library;

import 'package:desktop_operator/core/desktop_di.dart';
import 'package:desktop_operator/domain/models/desktop_models.dart';
import 'package:desktop_operator/domain/services/desktop_services.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  Caisse caisse({int opCap = 1000000, int cashCap = 5000000}) => Caisse(
        id: 'reg-1',
        nom: 'Caisse principale',
        agence: 'Agence Centrale',
        ouverture: 250000,
        opCap: opCap,
        cashCap: cashCap,
        operations: [
          OperationCaisse(type: OperationType.encaissement, montant: 500000),
          OperationCaisse(type: OperationType.decaissement, montant: 100000),
        ],
      );

  group('CaisseService - plafonds & OTP (SPF-T9, §4.2)', () {
    test('plafond d\'opération -> double validation requise', () {
      final svc = CaisseService();
      expect(svc.exigeDoubleValidation(1500000, caisse()), isTrue);
      expect(svc.exigeDoubleValidation(500000, caisse()), isFalse);
    });

    test('plafond de caisse -> caisse bloquee (US-O-04)', () {
      final svc = CaisseService();
      final pleine = caisse(cashCap: 600000); // solde = 650 000
      expect(svc.caisseBloquee(pleine), isTrue);
      expect(svc.caisseBloquee(caisse()), isFalse);
    });

    test('multidevise : conversion avec taux (pas d\'arrondi silencieux §9.1)',
        () {
      final svc = CaisseService();
      // 100 USD x 600 FCFA/USD = 60 000 FCFA.
      expect(svc.convertir(10000, 6.0), 60000);
      expect(svc.deviseAutorisee('FCFA', {'FCFA', 'USD'}), isTrue);
      expect(svc.deviseAutorisee('EUR', {'FCFA', 'USD'}), isFalse);
    });
  });

  group('ClotureService - comptage, écart, PV (SPF-T10, §5)', () {
    test('solde théorique = ouverture + encaissements - décaissements - dépôts',
        () {
      final c = caisse();
      expect(c.solde, 250000 + 500000 - 100000);
    });

    test('écart nul quand comptage = solde théorique', () {
      final c = caisse();
      final svc = ClotureService();
      final r = svc.calculer(c, ComptageCoupures(coupures: {500: 1, 1000: 1, 100: 6}));
      // 500 + 1000 + 600 = 2100 F = 210 000... on construit le bon comptage.
      final ok = svc.calculer(c, ComptageCoupures(coupures: {50000: 13})); // 650 000
      expect(ok.ecart, 0);
      expect(ok.estEquilibre, isTrue);
      expect(r.ecart, isNot(0)); // comptage volontairement faux
      expect(svc.exigeProcedureEcart(r), isTrue);
    });

    test('PV généré avec toutes les lignes (US-O-11)', () {
      final c = caisse();
      final pv = ClotureService().genererPv(
          c, ComptageCoupures(coupures: {50000: 13}));
      expect(pv.ouverture, c.ouverture);
      expect(pv.encaissements, c.encaissements);
      expect(pv.decaissements, c.decaissements);
      expect(pv.soldeCompte, 650000);
      expect(pv.ecart, 0);
    });
  });

  group('ResaisieService - mode papier (SPF-T11, US-O-13)', () {
    test('doublon détecté : client + montant + même jour', () {
      final svc = ResaisieService();
      final existante = OperationCaisse(
        type: OperationType.encaissement,
        montant: 50000,
        clientNom: 'Diallo',
        date: DateTime(2026, 8, 13),
      );
      final nouvelle = OperationCaisse(
        type: OperationType.encaissement,
        montant: 50000,
        clientNom: 'Diallo',
        resaisie: true,
        date: DateTime(2026, 8, 13, 15, 30),
      );
      expect(svc.estDoublon(nouvelle: nouvelle, existantes: [existante]), isTrue);

      final autreJour = OperationCaisse(
        type: OperationType.encaissement,
        montant: 50000,
        clientNom: 'Diallo',
        date: DateTime(2026, 8, 14),
      );
      expect(
        svc.estDoublon(nouvelle: autreJour, existantes: [existante]),
        isFalse,
      );
    });
  });

  group('RapportService - rapports hors-ligne (SPF-T11, §11)', () {
    test('état caisse généré hors-ligne avec agrégats', () {
      final c = caisse();
      final rapport = RapportService().etatCaisse(c);
      expect(rapport.genererHorsLigne, isTrue);
      expect(rapport.titre, 'PV de caisse');
      expect(rapport.lignes.length, 5);
      expect(rapport.toJson()['generer_hors_ligne'], isTrue);
    });

    test('taux de recouvrement (PAR)', () {
      expect(RapportService().tauxRecouvrement(rembourse: 840000, du: 1000000),
          closeTo(0.84, 0.001));
      expect(RapportService().tauxRecouvrement(rembourse: 0, du: 0), 1.0);
    });
  });

  group('DesktopRepository - écriture hors-ligne (SPF-T9/T11)', () {
    late DesktopDependencies deps;

    setUp(() => deps = DesktopDependencies(deviceId: 'desk-t'));

    test('opération de caisse en file puis synchronisée', () async {
      final uuid = await deps.repository.enregistrerOperation(OperationCaisse(
        type: OperationType.encaissement,
        montant: 50000,
        clientNom: 'Diallo',
      ));
      expect(uuid, isNotEmpty);
      expect(await deps.repository.pendingCount(), 1);

      final report = await deps.orchestrator.synchronize();
      expect(report.synced, 1);
      expect(await deps.repository.pendingCount(), 0);
    });

    test('rapport archivé (report_runs) puis téléversé à la synchro', () async {
      final rapport = RapportService().etatCaisse(deps.caisseDemo);
      final uuid = await deps.repository.archiverRapport(rapport);
      expect(uuid, isNotEmpty);
      final report = await deps.orchestrator.synchronize();
      expect(report.synced, 1);
    });
  });

  group('Écrans (widgets)', () {
    testWidgets('Caisse : plafond opération -> double validation (SPF-T9)',
        (tester) async {
      final deps = DesktopDependencies(deviceId: 'desk-w');
      await tester.pumpWidget(DesktopScope.demo(deps));
      await tester.pumpAndSettle();

      // Montant au-delà du plafond d'opération (1 000 000 F).
      await tester.enterText(
          find.widgetWithText(TextField, 'Montant (FCFA)'), '1500000');
      await tester.drag(find.byType(ListView), const Offset(0, -300));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Valider l\'opération'));
      await tester.pumpAndSettle();

      expect(find.text('Double validation requise'), findsOneWidget);
      await tester.tap(find.text('Annuler'));
      await tester.pumpAndSettle();
    });

    testWidgets('Clôture : écart détecté -> procédure (SPF-T10)', (tester) async {
      final deps = DesktopDependencies(deviceId: 'desk-w');
      await tester.pumpWidget(DesktopScope.demo(deps));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Clôture'));
      await tester.pumpAndSettle();
      // Comptage faux (0 partout) -> écart par rapport au solde théorique.
      await tester.ensureVisible(find.text('Valider la clôture'));
      await tester.tap(find.text('Valider la clôture'));
      await tester.pumpAndSettle();

      expect(find.text('Écart détecté — procédure requise'), findsOneWidget);
    });
  });
}
