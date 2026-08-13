/// Injection de dépendances du desktop opérateur — assemble le socle offline_sync.
library;

import 'package:flutter/widgets.dart';
import 'package:offline_sync/offline_sync.dart';

import '../app.dart';
import '../data/desktop_repository.dart';
import '../domain/models/desktop_models.dart';
import '../domain/services/desktop_services.dart';

class DesktopDependencies {
  DesktopDependencies({
    SyncStore? store,
    SyncApiClient? api,
    String deviceId = 'desk-demo',
  })  : store = store ?? MemorySyncStore(),
        api = api ?? MockSyncApiClient() {
    this.store.setDeviceId(deviceId);
    queue = SyncQueueService(this.store);
    orchestrator = SyncOrchestrator(store: this.store, queue: queue, api: this.api);
    repository = DesktopRepository(queue: queue, store: this.store);
    caisse = CaisseService();
    cloture = ClotureService();
    resaisie = ResaisieService();
    rapports = RapportService();

    // Caisse de démonstration (SC-DK-01) : plafond op 1 000 000 F,
    // plafond caisse 5 000 000 F.
    caisseDemo = Caisse(
      id: 'reg-1',
      nom: 'Caisse principale',
      agence: 'Agence Centrale',
      ouverture: 250000, // 2 500 F
      opCap: 1000000,
      cashCap: 5000000,
      operations: [],
    );
  }

  final SyncStore store;
  final SyncApiClient api;
  late final SyncQueueService queue;
  late final SyncOrchestrator orchestrator;
  late final DesktopRepository repository;
  late final CaisseService caisse;
  late final ClotureService cloture;
  late final ResaisieService resaisie;
  late final RapportService rapports;
  late final Caisse caisseDemo;
}

class DesktopScope extends InheritedWidget {
  const DesktopScope({super.key, required this.deps, required super.child});

  final DesktopDependencies deps;

  static DesktopDependencies of(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<DesktopScope>()!.deps;

  @override
  bool updateShouldNotify(DesktopScope oldWidget) => deps != oldWidget.deps;

  static Widget demo(DesktopDependencies deps) =>
      DesktopScope(deps: deps, child: const DesktopApp());
}
