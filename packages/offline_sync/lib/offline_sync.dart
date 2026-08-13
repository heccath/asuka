/// Socle partagé hors-ligne des apps Flutter asuka.
///
/// Référence : `docs/offline-sync.md` (file d'attente, idempotence, conflits,
/// protocole 6 phases) et `docs/mobile-agent-flutter.md` (implémentation).
library;

// Modèles
export 'src/models/sync_models.dart';

// Persistance
export 'src/store/sync_store.dart';

// File d'attente locale
export 'src/queue/sync_queue.dart';

// Détection réseau
export 'src/network/network_probe.dart';

// Client API de synchronisation (mock + HTTP)
export 'src/sync/sync_api.dart';
export 'src/sync/mock_sync_api.dart';
export 'src/sync/http_sync_api.dart';

// Orchestrateur 6 phases
export 'src/sync/orchestrator.dart';

// Résolution de conflits
export 'src/conflicts/conflict_resolver.dart';

// Reçus provisoires → définitifs
export 'src/receipts/receipt_service.dart';
