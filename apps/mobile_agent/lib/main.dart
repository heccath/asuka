import 'package:flutter/material.dart';

import 'core/agent_di.dart';

void main() {
  // Démo hors-ligne : stockage mémoire + mock sync (SPF-T1 → T6).
  // En prod : brancher Drift+SQLCipher et HttpSyncApiClient (voir README).
  final deps = AgentDependencies(deviceId: 'agent-01');
  runApp(AgentScope.demo(deps));
}
