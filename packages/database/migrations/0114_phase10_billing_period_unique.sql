-- Phase 10 (D10d) : génération réelle des factures mensuelles — une seule
-- facture par mois (opérateur unique, migration 0052). La contrainte UNIQUE
-- est la garantie d'idempotence de `generateMonthlyInvoice()`
-- (INSERT ... ON CONFLICT (period) DO NOTHING), pas une vérification
-- préalable : même convention que `uq_repayments_client_uuid` (phase 7/8).
ALTER TABLE billing_invoices ADD CONSTRAINT uq_billing_invoices_period UNIQUE (period);
