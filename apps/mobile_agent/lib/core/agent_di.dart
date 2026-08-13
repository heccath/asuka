/// Injection de dépendances du mobile agent — assemble le socle offline_sync
/// (store, file, orchestrateur, résolveur de conflits, détection réseau).
///
/// En prod : store SQLCipher (Drift) + client HTTP + connectivity_plus.
/// En démo/tests : MemorySyncStore + MockSyncApiClient + FakeNetworkProbe
/// (pattern repository — même comportement, zéro réseau).
library;

import 'package:flutter/widgets.dart';
import 'package:offline_sync/offline_sync.dart';

import '../app.dart';
import '../data/agent_repository.dart';
import '../domain/services/agent_services.dart';

class AgentDependencies {
  AgentDependencies({
    SyncStore? store,
    SyncApiClient? api,
    NetworkProbe? probe,
    String deviceId = 'agent-demo',
  })  : store = store ?? MemorySyncStore(),
        api = api ?? MockSyncApiClient(),
        probe = probe ?? FakeNetworkProbe() {
    this.store.setDeviceId(deviceId);
    queue = SyncQueueService(this.store);
    orchestrator = SyncOrchestrator(
      store: this.store,
      queue: queue,
      api: this.api,
    );
    resolver = ConflictResolver(this.store);
    repository = AgentRepository(queue: queue, store: this.store);
    network = NetworkController(probe: this.probe);
    imputation = ImputationService();
    guard = const SensitiveOperationGuard();
  }

  final SyncStore store;
  final SyncApiClient api;
  final NetworkProbe probe;
  late final SyncQueueService queue;
  late final SyncOrchestrator orchestrator;
  late final ConflictResolver resolver;
  late final AgentRepository repository;
  late final NetworkController network;
  late final ImputationService imputation;
  late final SensitiveOperationGuard guard;

  /// Compte les opérations en attente (compteur de l'écran sync).
  Future<int> pendingCount() => queue.pendingCount();

  /// Compte les conflits en attente de résolution.
  Future<int> conflictCount() => store.countByStatus(SyncStatus.enConflit);
}

/// Accès aux dépendances depuis les écrans (InheritedWidget — sans package
/// externe de state management).
class AgentScope extends InheritedWidget {
  const AgentScope({
    super.key,
    required this.deps,
    required super.child,
  });

  final AgentDependencies deps;

  static AgentDependencies of(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<AgentScope>()!.deps;

  @override
  bool updateShouldNotify(AgentScope oldWidget) => deps != oldWidget.deps;

  /// Écran de démonstration : assemble les dépendances mémoire et l'app.
  static Widget demo(AgentDependencies deps) => AgentScope(deps: deps, child: const MainAgentApp());
}

/// Point d'entrée (voir app.dart).
class MainAgentApp extends StatelessWidget {
  const MainAgentApp({super.key});

  @override
  Widget build(BuildContext context) => const AgentApp();
}
