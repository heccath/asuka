import 'package:flutter/material.dart';

import 'core/desktop_di.dart';

void main() {
  // Démo hors-ligne : stockage mémoire + mock sync (SPF-T9 → T11).
  final deps = DesktopDependencies(deviceId: 'desk-01');
  runApp(DesktopScope.demo(deps));
}
