-- RGPD / LCB-FT (phase 6, fin-A4b) : anonymisation à l'échéance des 5 ans de
-- rétention (loi 2024-016 art. 33) après la fin de relation
-- (`clients.relationship_end`). `anonymized_at` trace le passage et évite de
-- ré-anonymiser (idempotent) un client déjà traité.
ALTER TABLE clients ADD COLUMN IF NOT EXISTS anonymized_at timestamptz;
