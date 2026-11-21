-- ============================================================================
-- 0077 — Contrat de crédit de groupe (plan de finalisation, D1)
--
-- contracts.group_id : groupe emprunteur, copié depuis loan_applications.group_id
-- (migration 0075) à l'octroi. Lu par la gestion des groupes (D4) pour refuser
-- le retrait d'un membre tant que le crédit de groupe n'est pas soldé.
-- ============================================================================
ALTER TABLE contracts
  ADD COLUMN IF NOT EXISTS group_id UUID REFERENCES solidary_groups(id);
CREATE INDEX IF NOT EXISTS idx_contracts_group ON contracts (group_id)
  WHERE group_id IS NOT NULL;
