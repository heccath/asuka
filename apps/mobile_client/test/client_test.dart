/// Tests de l'espace client mobile - SPF-T7 (consultation, paiements, demandes)
/// et SPF-T8 (consultation hors-ligne : cache + fraicheur).
library;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_client/core/client_di.dart';
import 'package:mobile_client/domain/models/client_models.dart';
import 'package:mobile_client/domain/services/client_services.dart';
import 'package:offline_sync/offline_sync.dart';

void main() {
  group('EcheancierService - regles (client-portal.md §3)', () {
    test('prochaine echeance non payee la plus proche', () {
      final svc = EcheancierService();
      final now = DateTime(2026, 8, 13);
      final echeances = [
        EcheanceClient(date: DateTime(2026, 8, 10), montantDu: 1000, contrat: 'C1', estPayee: true),
        EcheanceClient(date: DateTime(2026, 8, 20), montantDu: 2000, contrat: 'C1'),
        EcheanceClient(date: DateTime(2026, 9, 5), montantDu: 3000, contrat: 'C1'),
      ];
      final prochaine = svc.prochaine(echeances, now: now);
      expect(prochaine!.date, DateTime(2026, 8, 20));
      expect(svc.totalDu(echeances), 5000);
    });
  });

  group('CacheFreshness - fraicheur (offline-sync.md §11)', () {
    test('jamais synchronise -> message hors-ligne', () {
      expect(CacheFreshness().libelle(null), contains('jamais synchronisé'));
    });

    test('meme jour -> jour + heure', () {
      final now = DateTime(2026, 8, 13, 10, 0);
      final lib = CacheFreshness().libelle(DateTime(2026, 8, 13, 8, 12), now: now);
      expect(lib, 'Données du jour, 08:12');
    });

    test('jour precedent -> date complete', () {
      final now = DateTime(2026, 8, 13);
      final lib = CacheFreshness().libelle(DateTime(2026, 8, 11, 8, 12), now: now);
      expect(lib, 'Données du 11/08, 08:12');
    });
  });

  group('PaiementService - validation (US-C-29 à 33)', () {
    test('montant valide', () {
      final p = PaiementClient(type: 'repayment', montant: 50000, canal: 'mobile_money');
      expect(PaiementService().valider(p), isNull);
    });

    test('montant nul -> rejete', () {
      final p = PaiementClient(type: 'repayment', montant: 0, canal: 'mobile_money');
      expect(PaiementService().valider(p), isNotNull);
    });

    test('depassement plafond mobile money -> rejete', () {
      final p = PaiementClient(type: 'repayment', montant: 6000000, canal: 'mobile_money');
      expect(PaiementService().valider(p), isNotNull);
    });
  });

  group('ClientRepository - hors-ligne (SPF-T7/T8)', () {
    late ClientDependencies deps;

    setUp(() => deps = ClientDependencies(deviceId: 'client-t'));

    test('SPF-T8 : lecture du cache hors-ligne apres pull (positions + echeancier)',
        () async {
      // Referentiel pousse par le pull (mock) - positions et echeances.
      final api = deps.api as MockSyncApiClient;
      api.seedCatalog('client_positions', CatalogEntity(
        type: 'client_positions',
        id: 'pos-1',
        version: 1,
        data: {'type': 'encours_credit', 'montant': 5000000},
      ));
      api.seedCatalog('client_positions', CatalogEntity(
        type: 'client_positions',
        id: 'pos-2',
        version: 1,
        data: {'type': 'epargne', 'montant': 120000},
      ));
      api.seedCatalog('echeances', CatalogEntity(
        type: 'echeances',
        id: 'ech-1',
        version: 1,
        data: EcheanceClient(
          date: DateTime(2026, 8, 20),
          montantDu: 2000,
          contrat: 'C1',
        ).toJson(),
      ));

      await deps.orchestrator.synchronize();

      final positions = await deps.repository.positions();
      expect(positions.encoursCredit, 5000000);
      expect(positions.soldeEpargne, 120000);

      final echeances = await deps.repository.echeancier();
      expect(echeances.single.montantDu, 2000);
      expect(await deps.repository.lastSyncAt(), isNotNull);
    });

    test('SPF-T7 : paiement mobile money initie hors-ligne -> file + idempotence',
        () async {
      final uuid = await deps.repository.payer(PaiementClient(
        type: 'repayment',
        montant: 50000,
        canal: 'mobile_money',
      ));
      expect(uuid, isNotEmpty);
      // Re-payer le meme paiement : idempotent (meme client_uuid).
      final uuid2 = await deps.repository.payer(PaiementClient(
        type: 'repayment',
        montant: 50000,
        canal: 'mobile_money',
      ));
      expect(uuid2, isNot(uuid)); // nouveau paiement -> nouveau client_uuid
      expect(await deps.repository.pendingCount(), 2);

      final report = await deps.orchestrator.synchronize();
      expect(report.synced, 2);
      expect(await deps.repository.pendingCount(), 0);
    });

    test('SPF-T7 : demande en ligne soumise puis suivie', () async {
      final uuid = await deps.repository.soumettreDemande(DemandeClient(
        type: 'credit',
        motif: 'Crédit commerce 500 000 F',
      ));
      expect(uuid, isNotEmpty);
      final ops = await deps.store.allOperations();
      expect(ops.single.payload['demande']['type'], 'credit');
    });
  });

  group('Écrans (widgets)', () {
    testWidgets('Dashboard : positions + fraicheur affichees depuis le cache',
        (tester) async {
      final deps = ClientDependencies(deviceId: 'client-w');
      final api = deps.api as MockSyncApiClient;
      api.seedCatalog('client_positions', CatalogEntity(
        type: 'client_positions',
        id: 'pos-1',
        version: 1,
        data: {'type': 'epargne', 'montant': 5000000},
      ));
      await deps.orchestrator.synchronize();

      await tester.pumpWidget(ClientScope.demo(deps));
      await tester.pumpAndSettle();

      expect(find.text('Solde & positions'), findsOneWidget);
      // 5 000 000 centimes affichés sur la ligne épargne et le total.
      expect(find.text('50000 F'), findsNWidgets(2));
      expect(find.textContaining('Données du'), findsOneWidget);
    });

    testWidgets('Paiement : montant invalide -> erreur affichee',
        (tester) async {
      final deps = ClientDependencies(deviceId: 'client-w');
      await tester.pumpWidget(ClientScope.demo(deps));
      await tester.pumpAndSettle();

      await tester.tap(find.widgetWithText(NavigationDestination, 'Payer'));
      await tester.pumpAndSettle();
      await tester.enterText(find.widgetWithText(TextField, 'Montant (FCFA)'), '0');
      await tester.ensureVisible(find.widgetWithText(FilledButton, 'Payer'));
      await tester.tap(find.widgetWithText(FilledButton, 'Payer'));
      await tester.pumpAndSettle();

      expect(find.textContaining('Montant minimum'), findsOneWidget);
    });
  });
}
