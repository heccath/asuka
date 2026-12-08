-- BUG B26 / FAC-S2 (campagne de recette) : aucune protection d'idempotence
-- n'existait sur `POST /billing/invoices/:id/payments` — un double-clic (ou
-- un retry) soumettant exactement le même règlement (même facture, même
-- montant, même méthode, même référence) était accepté deux fois tant que
-- la somme restait sous le solde de la facture, créant un double
-- encaissement silencieux.
--
-- Une référence de rapprochement réutilisée pour la MÊME facture est
-- désormais rejetée (contrainte UNIQUE partielle, même convention que
-- `uq_billing_invoices_period`/`uq_repayments_client_uuid`) ; le verrou de
-- ligne posé par `recordInvoicePayment()` (SELECT ... FOR UPDATE) ferme en
-- complément la fenêtre de course entre deux soumissions concurrentes.
CREATE UNIQUE INDEX uq_billing_payments_invoice_reference
  ON billing_payments (invoice_id, reference)
  WHERE reference IS NOT NULL;
