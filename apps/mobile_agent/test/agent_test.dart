/// Tests du mobile agent - SPF-T4 (tournees & prospects), SPF-T5 (encaissements
/// hors-ligne + recu P-) et SPF-T6 (recouvrement terrain).
library;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_agent/core/agent_di.dart';
import 'package:mobile_agent/domain/models/agent_models.dart';
import 'package:mobile_agent/domain/services/agent_services.dart';
import 'package:mobile_agent/features/sync/sync_screen.dart';
import 'package:offline_sync/offline_sync.dart';

void main() {
  group('ImputationService - regles metier pures (cash-management §4.2)', () {
    test('imputation exacte : echeance puis interets de retard, trop-percu reporte',
        () {
      final svc = ImputationService();
      final r = svc.calculer(
        encaissement: Encaissement(
          clientUuid: 'c1',
          clientNom: 'Diallo',
          type: EncaissementType.echeance,
          montant: 100000, // 1 000 F
        ),
        montantEcheance: 50000, // echeance 500 F
        retardJours: 10,
        tauxRetard: 0.5,
      );
      expect(r.echeance, 50000);
      expect(r.interetsRetard, 2500); // 500 F x 0,5% x 10 j
      expect(r.tropPercu, 47500);
    });
  });

  group('SensitiveOperationGuard - OTP & double validation (security §8.1)', () {
    test('au-dela du seuil -> double validation requise avant mise en file', () {
      const guard = SensitiveOperationGuard(seuilCentimes: 1000000);
      expect(guard.exigeDoubleValidation(1500000), isTrue);
      expect(guard.exigeDoubleValidation(900000), isFalse);
      expect(
        guard.peutEntrerEnFile(otpVerifie: false, deuxiemeValidation: true),
        isFalse,
      );
      expect(
        guard.peutEntrerEnFile(otpVerifie: true, deuxiemeValidation: true),
        isTrue,
      );
    });
  });

  group('AgentRepository - ecriture hors-ligne (SPF-T4/T5/T6)', () {
    late AgentDependencies deps;

    setUp(() => deps = AgentDependencies(deviceId: 'agent-t'));

    test('SPF-T4 : fiche prospect creee hors-ligne avec client_uuid + pieces',
        () async {
      final uuid = await deps.repository.creerProspect(Prospect(
        nom: 'Diallo',
        telephone: '77 000 00 00',
        zone: 'Zone A',
        piecesEnAttente: const ['CNI'],
      ));
      expect(uuid, isNotEmpty);
      final ops = await deps.store.allOperations();
      expect(ops.single.entityType, SyncEntityType.prospect);
      expect(ops.single.payload['pieces_en_attente'], isNotEmpty);
      final tournee = await deps.repository.prospectsTournee();
      expect(tournee.single.nom, 'Diallo');
    });

    test('SPF-T5 : encaissement hors-ligne -> recu P-, synchro -> n defintif',
        () async {
      final recu = await deps.repository.enregistrerEncaissement(Encaissement(
        clientUuid: 'client-1',
        clientNom: 'Diallo',
        type: EncaissementType.echeance,
        montant: 50000,
      ));
      expect(ReceiptService.estProvisoire(recu), isTrue);
      expect(recu, startsWith('P-'));

      final report = await deps.orchestrator.synchronize();
      expect(report.ok, isTrue);
      expect(report.synced, 1);
      // Le recu definitif a ete applique au cache local (pull APPLY).
      final receipts = await deps.store.catalogEntities('receipt');
      expect(receipts, isNotEmpty);
      final definitive = receipts.first.data['receipt_no'] as String;
      expect(ReceiptService.estDefinitif(definitive), isTrue);
    });

    test('SPF-T6 : relance terrain enregistree hors-ligne (US-O-25, US-C-37)',
        () async {
      final uuid = await deps.repository.enregistrerRelance(RelanceTerrain(
        clientUuid: 'client-2',
        clientNom: 'Sarr',
        action: 'visite',
        resultat: 'promesse_paiement',
      ));
      expect(uuid, isNotEmpty);
      final ops = await deps.store.allOperations();
      expect(ops.single.entityType, SyncEntityType.collectionAction);
    });
  });

  group('Écrans (widgets)', () {
    Future<void> pumpApp(WidgetTester tester, AgentDependencies deps) async {
      await tester.pumpWidget(AgentScope.demo(deps));
      await tester.pumpAndSettle();
    }

    testWidgets('SC-MO-02 : creer une fiche prospect depuis l\'ecran tournee',
        (tester) async {
      final deps = AgentDependencies(deviceId: 'agent-w');
      await pumpApp(tester, deps);

      expect(find.text('Tournée du jour'), findsOneWidget);
      await tester.enterText(
          find.widgetWithText(TextField, 'Nom complet'), 'Sarr Fatou');
      await tester.enterText(
          find.widgetWithText(TextField, 'Téléphone'), '77 123 45 67');
      await tester.ensureVisible(find.text('Enregistrer hors-ligne'));
      await tester.tap(find.text('Enregistrer hors-ligne'));
      await tester.pumpAndSettle();

      expect(find.textContaining('Fiche créée hors-ligne'), findsOneWidget);
      // La liste des prospects est sous le formulaire : faire défiler.
      await tester.drag(find.byType(ListView), const Offset(0, -400));
      await tester.pumpAndSettle();
      expect(find.text('Sarr Fatou'), findsOneWidget);
    });

    testWidgets('SC-MO-03 : encaisser hors-ligne affiche le recu provisoire P-',
        (tester) async {
      final deps = AgentDependencies(deviceId: 'agent-w');
      await pumpApp(tester, deps);

      await tester.tap(find.text('Encaisser'));
      await tester.pumpAndSettle();
      await tester.enterText(
          find.widgetWithText(TextField, 'Montant (FCFA)'), '5000');
      await tester.ensureVisible(find.text('Encaisser hors-ligne'));
      await tester.tap(find.text('Encaisser hors-ligne'));
      await tester.pumpAndSettle();

      expect(find.text('Reçu provisoire'), findsOneWidget);
      expect(find.textContaining('P-'), findsWidgets);
    });

    testWidgets('Écran sync : synchronisation reussie vide la file (SPF-T2)',
        (tester) async {
      final deps = AgentDependencies(deviceId: 'agent-w');
      await deps.repository.enregistrerEncaissement(Encaissement(
        clientUuid: 'client-9',
        clientNom: 'Fall',
        type: EncaissementType.tontine,
        montant: 10000,
      ));

      // L'ecran lit AgentScope : on pump directement avec le scope.
      await tester.pumpWidget(AgentScope(
        deps: deps,
        child: const MaterialApp(home: SyncScreen()),
      ));
      await tester.pumpAndSettle();

      expect(find.textContaining('En attente (1)'), findsOneWidget);
      await tester.ensureVisible(find.text('Synchroniser'));
      await tester.tap(find.text('Synchroniser'));
      await tester.pumpAndSettle();

      expect(find.textContaining('opération(s) synchronisée(s)'), findsOneWidget);
    });
  });
}
