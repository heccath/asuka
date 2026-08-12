-- =============================================================================
-- asuka — Migration 0012_closing_provisions : clôtures, immobilisations,
-- provisions (Sprint 12–13, US-O-19/20/22/23).
-- Le DDL 0001 couvre déjà fixed_assets, provisions et accounting_periods
-- (statuts ouverte/cloturee/rouverte/verrouillee).
--
-- 1. Immobilisations (US-O-22) : date d'acquisition, comptes SYSCOHADA
--    rattachés (2xxx immobilisation, 281/283 amortissement), champs de cession ;
-- 2. Journal des amortissements : asset_depreciations (une ligne par actif
--    et par mois — idempotent par UNIQUE (asset_id, period)) ;
-- 3. Provisions (US-O-23) : justification + auteur pour les ajustements ;
-- 4. Périodes annuelles : index unique partiel (tenant, year) quand month IS
--    NULL (la contrainte UNIQUE (tenant, year, month) de 0001 ne couvre pas
--    les NULL — deux périodes annuelles du même exercice seraient possibles) ;
-- 5. RLS : asset_depreciations (tenant_isolation, pattern 0002 §3.1).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Immobilisations — colonnes complémentaires (US-O-22, accounting.md §7)
-- ---------------------------------------------------------------------------
ALTER TABLE fixed_assets
  ADD COLUMN IF NOT EXISTS acquisition_date    DATE,
  ADD COLUMN IF NOT EXISTS chart_account_id    UUID REFERENCES chart_accounts(id),
  ADD COLUMN IF NOT EXISTS depreciation_account_id UUID REFERENCES chart_accounts(id),
  ADD COLUMN IF NOT EXISTS disposal_date       DATE,
  ADD COLUMN IF NOT EXISTS disposal_value      NUMERIC(19,2),
  ADD COLUMN IF NOT EXISTS sold_to             VARCHAR(120);

-- ---------------------------------------------------------------------------
-- 2. Journal des amortissements (US-O-22 — amortissement automatique)
--    Une ligne par (actif, mois) : dotation du mois + cumul. La pièce
--    comptable associée reste idempotente via uq_journal_entries_source.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS asset_depreciations (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID NOT NULL REFERENCES tenants(id),
  asset_id   UUID NOT NULL REFERENCES fixed_assets(id) ON DELETE CASCADE,
  period     DATE NOT NULL,                       -- 1er jour du mois doté
  amount     NUMERIC(19,2) NOT NULL CHECK (amount >= 0),
  cumulative NUMERIC(19,2) NOT NULL CHECK (cumulative >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (asset_id, period)
);
CREATE INDEX IF NOT EXISTS idx_asset_depreciations_tenant
  ON asset_depreciations (tenant_id, period);

-- ---------------------------------------------------------------------------
-- 3. Provisions — ajustement justifié (US-O-23)
-- ---------------------------------------------------------------------------
ALTER TABLE provisions
  ADD COLUMN IF NOT EXISTS justification TEXT,
  ADD COLUMN IF NOT EXISTS adjusted_by  UUID REFERENCES users(id);

-- ---------------------------------------------------------------------------
-- 4. Périodes annuelles : une seule période (year, month NULL) par exercice
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS uq_accounting_periods_annual
  ON accounting_periods (tenant_id, year)
  WHERE month IS NULL;

-- ---------------------------------------------------------------------------
-- 5. RLS — asset_depreciations (pattern 0002 §3.1, tenant_isolation)
-- ---------------------------------------------------------------------------
ALTER TABLE asset_depreciations ENABLE ROW LEVEL SECURITY;
ALTER TABLE asset_depreciations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON asset_depreciations;
CREATE POLICY tenant_isolation ON asset_depreciations
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- =============================================================================
-- NOTES
--  * Les tables fixed_assets / provisions / accounting_periods (DDL 0001) sont
--    déjà couvertes par la RLS tenant_isolation de la migration 0002 §3.1 ;
--    asset_depreciations (nouvelle table enfant) reçoit la même isolation.
--  * L'amortissement est mensuel (fixed_assets.useful_life est en MOIS) :
--    linéaire = valeur / durée ; dégressif = linéaire × coefficient selon la
--    durée (≤4 ans ×1,5 ; 5-6 ans ×2 ; >6 ans ×2,5 — pratique UEMOA).
--  * Les provisions : taux indicatifs 1 % sain / 10 % sous surveillance /
--    50 % douteuse / 100 % compromise (collections.md §5), configurables par
--    ajustement justifié (US-O-23) ; la dotation/reprise est comptabilisée à
--    la validation du mois (D 691 | C 491 — reprise D 491 | C 791).
--  * Clôture annuelle : les à-nouveaux sont postés au journal 'a_nouveaux'
--    (une pièce par exercice, source 'cloture_annuelle') et la période
--    annuelle passe en 'verrouillee' (lecture seule, US-O-20).
-- =============================================================================
