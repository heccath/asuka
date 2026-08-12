-- =============================================================================
-- asuka — Migration 0009_credits_cash : évaluation du dossier & décaissement
-- Références : client-lifecycle.md §12 (évaluation 5C, capacité, RND),
--   products.md §9.3 (octroi), cash-management.md §3–4 (décaissement),
--   user-stories US-C-18/19 (évaluation), US-C-25 → 28 (octroi & décaissement),
--   US-O-01 → 07 (caisse). Sprint 5–6.
--
-- 1. loan_evaluations : analyse humaine (5 C, RND, capacité, endettement) —
--    recommandation INDICATIVE (décision réservée à l'humain, US-C-19) ;
-- 2. disbursements : décaissement tracé (guichet / mobile money), montant brut,
--    frais + prime d'assurance prélevés (US-C-28), montant net versé ;
-- 3. RLS : loan_evaluations → enfant de loan_applications (niveau 2, pattern
--    0005 §3.2) ; disbursements → tenant_id + EXISTS sur contracts (pattern
--    0005 §4.2 : hérite du scopage structure de contracts).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Enum du cycle de décaissement
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE disbursement_status AS ENUM
    ('planifie', 'en_attente', 'execute', 'echec', 'annule');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- 2. loan_evaluations — évaluation du dossier (une par demande, versionnée)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS loan_evaluations (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id     UUID NOT NULL REFERENCES loan_applications(id) ON DELETE CASCADE,
  version            INTEGER NOT NULL DEFAULT 1,
  evaluator_id       UUID REFERENCES users(id),
  -- Compte d'exploitation (US-C-19)
  monthly_income     NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (monthly_income >= 0),
  monthly_expenses   NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (monthly_expenses >= 0),
  rnd                NUMERIC(19,2) NOT NULL DEFAULT 0,  -- revenu net disponible = income - expenses
  debt_ratio         NUMERIC(7,4) NOT NULL DEFAULT 0,   -- endettement (cible 40–50 %)
  capacity           NUMERIC(19,2) NOT NULL DEFAULT 0,  -- capacité de remboursement mensuelle
  -- Grille 5 C (client-lifecycle.md §12.2) — appréciation qualitative
  five_c             JSONB NOT NULL DEFAULT '{}',
  -- Recommandation INDICATIVE : jamais bloquante (US-C-19 « jamais de blocage
  -- automatique »). L'agent peut justifier un avis divergent.
  recommendation     VARCHAR(20) NOT NULL DEFAULT 'reserve',
                     -- favorable / reserve / defavorable
  justification      TEXT,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_loan_eval_application
  ON loan_evaluations (application_id, version);

-- ---------------------------------------------------------------------------
-- 3. disbursements — décaissement du crédit (US-C-26 → 28)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS disbursements (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          UUID NOT NULL REFERENCES tenants(id),
  contract_id        UUID NOT NULL REFERENCES contracts(id),
  application_id     UUID REFERENCES loan_applications(id),
  register_id        UUID REFERENCES cash_registers(id),  -- guichet (US-C-26)
  channel            repayment_channel NOT NULL DEFAULT 'guichet',
                     -- guichet / mobile_money (US-C-27)
  gross_amount       NUMERIC(19,2) NOT NULL CHECK (gross_amount > 0),
  fees_total         NUMERIC(19,2) NOT NULL DEFAULT 0,        -- frais déduits (dossier…)
  insurance_premium  NUMERIC(19,2) NOT NULL DEFAULT 0,        -- prime assurance (US-C-28)
  savings_blocked    NUMERIC(19,2) NOT NULL DEFAULT 0,        -- épargne verrouillée (produits composés)
  net_amount         NUMERIC(19,2) NOT NULL DEFAULT 0,        -- montant effectivement versé
  status             disbursement_status NOT NULL DEFAULT 'planifie',
  provider_ref       VARCHAR(120),                            -- référence mobile money / virement
  receipt_no         VARCHAR(40),                             -- reçu guichet (US-C-26)
  otp_verified_at    timestamptz,
  sync_status        sync_status NOT NULL DEFAULT 'confirme',
  client_uuid        UUID,                                    -- idempotence hors-ligne
  created_at         timestamptz NOT NULL DEFAULT now(),
  created_by         UUID REFERENCES users(id),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, contract_id, status)
);
CREATE INDEX IF NOT EXISTS idx_disbursements_contract ON disbursements (contract_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_disbursements_client_uuid ON disbursements (client_uuid)
  WHERE client_uuid IS NOT NULL AND sync_status = 'confirme';

-- ---------------------------------------------------------------------------
-- 4. RLS
-- ---------------------------------------------------------------------------
-- 4.1 loan_evaluations — enfant de loan_applications (niveau 2 : 2 sauts
--     jusqu'à clients, scopé par structure en 0005 §4.1 → héritage complet)
ALTER TABLE loan_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE loan_evaluations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON loan_evaluations;
CREATE POLICY tenant_isolation ON loan_evaluations
  USING (EXISTS (SELECT 1 FROM loan_applications a WHERE a.id = application_id))
  WITH CHECK (EXISTS (SELECT 1 FROM loan_applications a WHERE a.id = application_id));
CREATE INDEX IF NOT EXISTS idx_loan_evaluations_application ON loan_evaluations (application_id);

-- 4.2 disbursements — tenant_id + EXISTS sur contracts (scopé structure 0005 §4.1)
ALTER TABLE disbursements ENABLE ROW LEVEL SECURITY;
ALTER TABLE disbursements FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON disbursements;
CREATE POLICY tenant_isolation ON disbursements
  USING (tenant_id = app_current_tenant()
         AND (app_current_structure() IS NULL
              OR EXISTS (SELECT 1 FROM contracts c
                         WHERE c.id = contract_id
                           AND c.structure_id = ANY(app_visible_structures()))))
  WITH CHECK (tenant_id = app_current_tenant()
              AND (app_current_structure() IS NULL
                   OR EXISTS (SELECT 1 FROM contracts c
                              WHERE c.id = contract_id
                                AND c.structure_id = ANY(app_visible_structures()))));

-- =============================================================================
-- NOTES
--  * updated_at : maintenu par l'application (convention socle).
--  * L'évaluation est versionnée (version) : chaque correction produit une
--    nouvelle ligne — la précédente reste tracée (audit métier).
--  * Le statut de décaissement suit le cycle : planifie → en_attente
--    (mobile money, webhook) / execute (guichet) ; echec / annule possibles.
--  * L'unicité (tenant, contract, status) garantit qu'un contrat n'a qu'UN
--    décaissement planifié à la fois (idempotence des clics répétés).
-- =============================================================================
