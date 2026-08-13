/// Détection réseau — machine à états (mobile-agent-flutter.md §6).
///
/// `connectivity_plus` signale les types de connexion ; un simple changement de
/// type ne garantit pas l'accès à l'API : l'app **confirme** par un ping léger
/// (`GET /health`, timeout court) avant de déclarer le réseau disponible.
/// Le socle expose [NetworkProbe] (abstrait) pour rester testable sans plugin.
library;

import 'dart:async';

/// États de la machine (mobile-agent-flutter.md §6.2).
enum NetworkState {
  /// Pas de réseau — l'app fonctionne en cache, la file accumule (📴).
  horsLigne,
  /// Type réseau présent mais non confirmé — ping API en cours.
  verification,
  /// Ping OK — l'orchestrateur peut déclencher la synchro automatique.
  enLigne,
}

/// Sonde de connectivité — le socle ne dépend pas de `connectivity_plus`.
abstract interface class NetworkProbe {
  /// `true` si un type de connexion est présent (wifi/mobile…).
  Future<bool> hasConnectionType();

  /// Ping léger de l'API (`GET /health`) — timeout court.
  Future<bool> pingApi({Duration timeout = const Duration(seconds: 3)});

  /// Stream des changements de type de connexion (déclenche la machine).
  Stream<void> get onConnectivityChanged;
}

/// Contrôleur de la machine à états.
///
/// - `hors_ligne` → (type réseau) → `vérification` → (ping OK) → `en_ligne`
/// - `en_ligne` → (ping KO / type perdu) → `hors_ligne`
class NetworkController {
  // ignore: prefer_initializing_formals — la sonde est un paramètre requis nommé.
  NetworkController({required NetworkProbe probe}) : _probe = probe {
    _sub = _probe.onConnectivityChanged.listen((_) => refresh());
  }

  final NetworkProbe _probe;
  final _state = StreamController<NetworkState>.broadcast();
  StreamSubscription<void>? _sub;

  NetworkState _current = NetworkState.horsLigne;
  NetworkState get state => _current;

  /// Écoute les changements d'état (pour Riverpod/UI réactive).
  Stream<NetworkState> get onStateChanged => _state.stream;

  /// Vérifie l'état courant et bascule si besoin.
  Future<NetworkState> refresh() async {
    final hasType = await _probe.hasConnectionType();
    if (!hasType) return _set(NetworkState.horsLigne);

    _set(NetworkState.verification);
    final pingOk = await _probe.pingApi();
    return _set(pingOk ? NetworkState.enLigne : NetworkState.horsLigne);
  }

  NetworkState _set(NetworkState next) {
    if (next != _current) {
      _current = next;
      _state.add(next);
    }
    return _current;
  }

  void dispose() {
    _sub?.cancel();
    _state.close();
  }
}

/// Sonde de test/démo : type de connexion simulable + ping simulable.
class FakeNetworkProbe implements NetworkProbe {
  FakeNetworkProbe({this.hasConnection = true, this.pingOk = true});

  bool hasConnection;
  bool pingOk;
  final _events = StreamController<void>.broadcast();
  int pingCalls = 0;

  @override
  Future<bool> hasConnectionType() async => hasConnection;

  @override
  Future<bool> pingApi({Duration timeout = const Duration(seconds: 3)}) async {
    pingCalls++;
    return pingOk;
  }

  @override
  Stream<void> get onConnectivityChanged => _events.stream;

  /// Simule un changement de type réseau (coupure / reconnexion).
  void simulateChange() => _events.add(null);

  void dispose() => _events.close();
}
