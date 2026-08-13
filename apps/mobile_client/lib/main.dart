import 'package:flutter/material.dart';

import 'core/client_di.dart';

void main() {
  // Démo hors-ligne : stockage mémoire + mock sync (SPF-T7/T8).
  final deps = ClientDependencies(deviceId: 'client-01');
  runApp(ClientScope.demo(deps));
}
