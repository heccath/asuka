/// Injection de dépendances du mobile client — assemble le socle offline_sync.
library;

import 'package:flutter/widgets.dart';
import 'package:offline_sync/offline_sync.dart';

import '../app.dart';
import '../data/client_repository.dart';
import '../domain/services/client_services.dart';

class ClientDependencies {
  ClientDependencies({
    SyncStore? store,
    SyncApiClient? api,
    String deviceId = 'client-demo',
  })  : store = store ?? MemorySyncStore(),
        api = api ?? MockSyncApiClient() {
    this.store.setDeviceId(deviceId);
    queue = SyncQueueService(this.store);
    orchestrator = SyncOrchestrator(store: this.store, queue: queue, api: this.api);
    repository = ClientRepository(queue: queue, store: this.store);
    echeancier = EcheancierService();
    fraicheur = CacheFreshness();
    paiements = PaiementService();
  }

  final SyncStore store;
  final SyncApiClient api;
  late final SyncQueueService queue;
  late final SyncOrchestrator orchestrator;
  late final ClientRepository repository;
  late final EcheancierService echeancier;
  late final CacheFreshness fraicheur;
  late final PaiementService paiements;
}

class ClientScope extends InheritedWidget {
  const ClientScope({super.key, required this.deps, required super.child});

  final ClientDependencies deps;

  static ClientDependencies of(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<ClientScope>()!.deps;

  @override
  bool updateShouldNotify(ClientScope oldWidget) => deps != oldWidget.deps;

  static Widget demo(ClientDependencies deps) =>
      ClientScope(deps: deps, child: const ClientApp());
}
