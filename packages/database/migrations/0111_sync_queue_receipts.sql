-- Phase 8 (fin-E2) : endpoints de synchronisation réels. `sync_queue`
-- existait depuis la migration 0001 (idempotence déjà garantie par
-- `UNIQUE(entity_uuid)`) mais n'était alimentée par AUCUN code applicatif —
-- confirmé par recherche, aucun module `sync` n'existait avant cette phase.
--
-- Colonnes ajoutées pour la réponse réentrante (même `client_uuid` repoussé
-- deux fois → même résultat, jamais retraité) :
--  - `receipt_no` : reçu définitif (remplace le provisoire `P-…` du client,
--    offline-sync.md §10) ;
--  - `result` : résultat complet mis en cache (statut, conflit ou erreur) —
--    sans lui, un replay ne pourrait reconstituer QUE le statut/receipt_no,
--    pas le détail d'un conflit ou d'un rejet métier ;
--  - `acknowledged_at` : posé par `/sync/ack`, trace que l'appareil a bien
--    reçu le reçu définitif et peut purger sa file locale.
ALTER TABLE sync_queue
  ADD COLUMN IF NOT EXISTS receipt_no VARCHAR(40),
  ADD COLUMN IF NOT EXISTS result JSONB,
  ADD COLUMN IF NOT EXISTS acknowledged_at timestamptz;
