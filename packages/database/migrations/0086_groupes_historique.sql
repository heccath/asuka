-- =============================================================================
-- Migration 0086 : groupes solidaires — retrait de membre et historique (D4)
-- =============================================================================
ALTER TABLE group_members
  ADD COLUMN IF NOT EXISTS left_reason TEXT;

CREATE TABLE IF NOT EXISTS group_member_events (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id   UUID NOT NULL REFERENCES solidary_groups(id) ON DELETE CASCADE,
  client_id  UUID NOT NULL REFERENCES clients(id),
  event      VARCHAR(20) NOT NULL CHECK (event IN ('ajout', 'retrait')),
  reason     TEXT,
  role       VARCHAR(40),
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_group_member_events_group ON group_member_events (group_id, created_at);
GRANT SELECT, INSERT ON group_member_events TO asuka_app;
