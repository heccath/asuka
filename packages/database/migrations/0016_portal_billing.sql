-- =============================================================================
-- Migration 0016 — Portail self-service & facturation (Sprints 18–19)
-- -----------------------------------------------------------------------------
-- * billing_payments : paiements de facture (US-P-21) — partiel ou total,
--   méthode (mobile money / virement / espèces), référence, rapprochement ;
-- * permissions du module « facturation » : templates plateforme (0014) +
--   tenant DEMO (miroir seed 0003) — lire / exporter / executer (régler).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Paiements de facture
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS billing_payments (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id   UUID NOT NULL REFERENCES billing_invoices(id) ON DELETE CASCADE,
  tenant_id    UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,  -- dénormalisé (RLS)
  amount       NUMERIC(19,2) NOT NULL CHECK (amount > 0),
  method       VARCHAR(30) NOT NULL,          -- mobile_money / virement / especes / carte
  reference    VARCHAR(120),                  -- référence de rapprochement (paiement, virement)
  paid_at      timestamptz NOT NULL DEFAULT now(),
  received_by  UUID NOT NULL REFERENCES users(id),  -- qui a enregistré le paiement
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_billing_payments_invoice ON billing_payments (invoice_id);
CREATE INDEX IF NOT EXISTS idx_billing_payments_tenant  ON billing_payments (tenant_id);

-- RLS tenante : un opérateur ne voit que les paiements de ses factures.
ALTER TABLE billing_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_payments FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
  EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON billing_payments');
  EXECUTE format(
    'CREATE POLICY tenant_isolation ON billing_payments
     USING (tenant_id = app_current_tenant())
     WITH CHECK (tenant_id = app_current_tenant())'
  );
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON billing_payments TO asuka_app;

-- ---------------------------------------------------------------------------
-- 1bis. RLS billing_line_items — les lignes globales (abonnement, SMS) ont
--      structure_id NULL ; la policy 0005 (scopage structure) exigeait
--      structure_id ∈ structures visibles → INSERT refusé. On recrée la
--      policy en acceptant NULL (ligne tenant, pas structure).
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS tenant_isolation ON billing_line_items;
CREATE POLICY tenant_isolation ON billing_line_items
  USING (EXISTS (SELECT 1 FROM billing_invoices p WHERE p.id = billing_line_items.invoice_id)
         AND (app_current_structure() IS NULL
              OR billing_line_items.structure_id IS NULL
              OR billing_line_items.structure_id = ANY(app_visible_structures())))
  WITH CHECK (EXISTS (SELECT 1 FROM billing_invoices p WHERE p.id = billing_line_items.invoice_id)
              AND (app_current_structure() IS NULL
                   OR billing_line_items.structure_id IS NULL
                   OR billing_line_items.structure_id = ANY(app_visible_structures())));

-- ---------------------------------------------------------------------------
-- 2. Module « facturation » — templates plateforme (matrice 0014)
-- ---------------------------------------------------------------------------
-- super_admin : toutes les actions du module.
INSERT INTO role_permissions (role_id, module, action)
SELECT t.id, 'facturation', a.action
FROM roles t
CROSS JOIN (VALUES ('lire'), ('exporter'), ('executer'), ('configurer')) AS a(action)
WHERE t.tenant_id IS NULL AND t.code = 'super_admin'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- dg : consultation, export, règlement (US-P-19 → 21).
INSERT INTO role_permissions (role_id, module, action)
SELECT t.id, 'facturation', a.action
FROM roles t
CROSS JOIN (VALUES ('lire'), ('exporter'), ('executer')) AS a(action)
WHERE t.tenant_id IS NULL AND t.code = 'dg'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- comptable : consultation + export (suivi des coûts US-P-20).
INSERT INTO role_permissions (role_id, module, action)
SELECT t.id, 'facturation', a.action
FROM roles t
CROSS JOIN (VALUES ('lire'), ('exporter')) AS a(action)
WHERE t.tenant_id IS NULL AND t.code = 'comptable'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Module « facturation » — tenant DEMO (miroir du seed 0003, idempotent)
-- ---------------------------------------------------------------------------
INSERT INTO role_permissions (role_id, module, action)
SELECT r.id, 'facturation', a.action
FROM roles r
JOIN tenants t ON t.id = r.tenant_id
CROSS JOIN (VALUES ('lire'), ('exporter'), ('executer'), ('configurer')) AS a(action)
WHERE t.code = 'DEMO' AND r.code = 'super_admin'
ON CONFLICT (role_id, module, action) DO NOTHING;

INSERT INTO role_permissions (role_id, module, action)
SELECT r.id, 'facturation', a.action
FROM roles r
JOIN tenants t ON t.id = r.tenant_id
CROSS JOIN (VALUES ('lire'), ('exporter'), ('executer')) AS a(action)
WHERE t.code = 'DEMO' AND r.code IN ('dg', 'comptable')
ON CONFLICT (role_id, module, action) DO NOTHING;
