-- =============================================================================
-- asuka — Migration 0001_init : schéma initial (v1)
-- Source : docs/database-schema.md  ·  PostgreSQL 16  ·  Sprint 0 (SP0-T3)
--
-- Conventions (schéma §2.1) :
--   * tables au pluriel, PK uuid, FK <table>_id, enums en snake_case
--   * colonnes système : created_at, updated_at (+ created_by/updated_by/
--     deleted_at sur les tables racines)
--   * montants en NUMERIC(19,2), taux en NUMERIC(7,4)
--   * multi-tenant : tenant_id sur les tables racines ; dénormalisation sur
--     installments, journal_lines, arrears, cash_operations (RLS — §13.1).
--   * RLS activé en Phase 0 (migration dédiée) — non activé ici.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- ENUMS
-- ---------------------------------------------------------------------------
CREATE TYPE tenant_status        AS ENUM ('essai', 'actif', 'suspendu', 'sortie');
CREATE TYPE structure_type       AS ENUM ('siege', 'agence', 'point_de_service');
CREATE TYPE user_level           AS ENUM ('plateforme', 'operateur', 'organisation', 'client');
CREATE TYPE user_status          AS ENUM ('actif', 'desactive', 'suspendu');
CREATE TYPE entity_status        AS ENUM ('prospect', 'prospect_qualifie', 'client', 'cloture', 'refuse');
CREATE TYPE kyc_status           AS ENUM ('a_valider', 'valide', 'pieces_demandees', 'bloque');
CREATE TYPE document_status      AS ENUM ('a_verifier', 'valide', 'illisible', 'expire');
CREATE TYPE kyc_decision         AS ENUM ('valide', 'refuse', 'pieces_demandees');
CREATE TYPE aml_status           AS ENUM ('ok', 'gel', 'vigilance_renforcee', 'ppe');
CREATE TYPE application_status   AS ENUM ('brouillon', 'soumise', 'en_evaluation', 'en_comite', 'approuvee', 'refusee', 'complements', 'annulee');
CREATE TYPE vote_type            AS ENUM ('pour', 'contre', 'abstention');
CREATE TYPE complaint_status     AS ENUM ('ouverte', 'en_traitement', 'resolue', 'cloturee');
CREATE TYPE product_type         AS ENUM ('credit_individuel', 'credit_groupe', 'credit_micro_entreprise', 'epargne', 'tontine', 'compose');
CREATE TYPE product_status       AS ENUM ('actif', 'suspendu', 'archive');
CREATE TYPE contract_type        AS ENUM ('credit', 'epargne', 'credit_epargne');
CREATE TYPE contract_status      AS ENUM ('actif', 'solde', 'impaye', 'contentieux', 'radie', 'cloture');
CREATE TYPE schedule_type        AS ENUM ('initial', 'reechelonne', 'moratoire');
CREATE TYPE installment_status   AS ENUM ('a_venir', 'payee', 'partielle', 'impayee', 'suspendue');
CREATE TYPE repayment_channel    AS ENUM ('guichet', 'mobile_money', 'carte', 'virement', 'hors_ligne');
CREATE TYPE excess_allocation    AS ENUM ('echeances_suivantes', 'compte_attente');
CREATE TYPE guarantee_type       AS ENUM ('caution', 'nantissement', 'hypotheque', 'epargne_garantie');
CREATE TYPE guarantee_status     AS ENUM ('constituee', 'en_mise_en_demeure', 'evaluee', 'realisee', 'liberee');
CREATE TYPE sync_status          AS ENUM ('en_attente', 'confirme');
CREATE TYPE cash_register_type   AS ENUM ('principale', 'agence', 'point_service', 'mobile');
CREATE TYPE cash_register_status AS ENUM ('fermee', 'ouverte');
CREATE TYPE cash_op_type         AS ENUM ('encaissement', 'decaissement', 'depot_banque', 'retrait_banque', 'transfert');
CREATE TYPE cash_op_category     AS ENUM ('echeance', 'epargne', 'tontine', 'caution', 'frais', 'credit', 'autre');
CREATE TYPE cash_op_status       AS ENUM ('enregistree', 'en_attente_double_validation', 'validee', 'resaisie', 'annulee');
CREATE TYPE transfer_status      AS ENUM ('emis', 'en_transit', 'receptionne', 'cloture');
CREATE TYPE closure_status       AS ENUM ('brouillon', 'soumise', 'validee');
CREATE TYPE discrepancy_type     AS ENUM ('excedent', 'deficit');
CREATE TYPE discrepancy_status   AS ENUM ('ouverte', 'en_entretien', 'regularisee');
CREATE TYPE transit_status       AS ENUM ('en_attente', 'solde', 'anormal');
CREATE TYPE sync_queue_status    AS ENUM ('en_attente', 'en_cours', 'traitee', 'en_conflit', 'rejetee');
CREATE TYPE account_class_type   AS ENUM ('actif', 'passif', 'charge', 'produit', 'hors_bilan');
CREATE TYPE journal_status       AS ENUM ('brouillon', 'validee', 'contre_passee');
CREATE TYPE period_status        AS ENUM ('ouverte', 'cloturee', 'rouverte', 'verrouillee');
CREATE TYPE depreciation_mode    AS ENUM ('lineaire', 'degressif');
CREATE TYPE asset_status         AS ENUM ('en_service', 'cede', 'sorti');
CREATE TYPE provision_category   AS ENUM ('saine', 'sous_surveillance', 'douteuse', 'compromise');
CREATE TYPE provision_status     AS ENUM ('calculee', 'validee', 'ajustee');
CREATE TYPE arrear_status        AS ENUM ('sous_surveillance', 'douteuse', 'compromise', 'regularise');
CREATE TYPE collection_action_type AS ENUM ('sms', 'appel', 'lettre', 'visite', 'mobilisation_caution', 'mise_en_demeure');
CREATE TYPE rescheduling_status  AS ENUM ('demandee', 'approuvee', 'refusee');
CREATE TYPE litigation_status    AS ENUM ('ouvert', 'avec_huissier', 'audience', 'clos');
CREATE TYPE billing_status       AS ENUM ('emise', 'payee', 'partielle');
CREATE TYPE insurance_status     AS ENUM ('active', 'echeance', 'resiliee');
CREATE TYPE savings_txn_type     AS ENUM ('depot', 'retrait', 'interets_crediteurs', 'transfert');
CREATE TYPE notification_status  AS ENUM ('planifiee', 'envoyee', 'echouee');
CREATE TYPE aml_alert_type       AS ENUM ('gel', 'fractionnement', 'operation_anormale', 'ppe');
CREATE TYPE aml_alert_status     AS ENUM ('ouverte', 'analysee', 'declaree', 'cloturee');

-- ---------------------------------------------------------------------------
-- DOMAINE 1 — Plateforme & tenancy
-- ---------------------------------------------------------------------------
CREATE TABLE tenants (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code           VARCHAR(20)  NOT NULL UNIQUE,
  name           VARCHAR(120) NOT NULL,
  country        CHAR(2)      NOT NULL,              -- ISO 3166
  base_currency  CHAR(3)      NOT NULL,
  status         tenant_status NOT NULL DEFAULT 'essai',
  config         JSONB        NOT NULL DEFAULT '{}', -- branding, langues, seuils, feature flags, wizard
  created_at     timestamptz  NOT NULL DEFAULT now(),
  updated_at     timestamptz  NOT NULL DEFAULT now(),
  created_by     UUID,
  updated_by     UUID,
  deleted_at     timestamptz
);

CREATE TABLE tenant_feature_flags (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  flag_key   VARCHAR(80) NOT NULL,
  enabled    BOOLEAN NOT NULL DEFAULT false,
  updated_by UUID,                                  -- FK users (voir ALTER TABLE en fin de migration)
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, flag_key)
);

CREATE TABLE billing_invoices (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id),
  period      DATE NOT NULL,                         -- 1er du mois
  status      billing_status NOT NULL DEFAULT 'emise',
  amount      NUMERIC(19,2) NOT NULL CHECK (amount >= 0),
  amount_paid NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE billing_line_items (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id   UUID NOT NULL REFERENCES billing_invoices(id) ON DELETE CASCADE,
  type         VARCHAR(40) NOT NULL,                 -- abonnement / sms / transactions
  structure_id UUID,                               -- FK structures (voir ALTER TABLE en fin de migration)
  qty          INTEGER NOT NULL DEFAULT 1 CHECK (qty >= 0),
  unit_price   NUMERIC(19,2) NOT NULL CHECK (unit_price >= 0),
  amount       NUMERIC(19,2) NOT NULL CHECK (amount >= 0)
);

CREATE TABLE otp_codes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL,                         -- FK users (ou client)
  purpose     VARCHAR(40) NOT NULL,
  code_hash   VARCHAR(64) NOT NULL,                  -- jamais en clair
  expires_at  timestamptz NOT NULL,
  verified_at timestamptz,
  attempts    SMALLINT NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- DOMAINE 2 — Organisation & accès
-- ---------------------------------------------------------------------------
CREATE TABLE structures (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID NOT NULL REFERENCES tenants(id),
  parent_id  UUID REFERENCES structures(id),
  type       structure_type NOT NULL,
  name       VARCHAR(120) NOT NULL,
  zone       VARCHAR(80),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE TABLE users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID REFERENCES tenants(id),         -- NULL = super admin plateforme
  structure_id  UUID REFERENCES structures(id),      -- entité de rattachement unique
  level         user_level NOT NULL,
  email         VARCHAR(160),
  phone         VARCHAR(20),
  password_hash VARCHAR(255) NOT NULL,
  status        user_status NOT NULL DEFAULT 'actif',
  mfa_enabled   BOOLEAN NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  created_by    UUID REFERENCES users(id),
  updated_by    UUID REFERENCES users(id),
  deleted_at    timestamptz,
  UNIQUE (tenant_id, email),
  UNIQUE (tenant_id, phone)
);

CREATE TABLE roles (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID REFERENCES tenants(id),           -- NULL = rôles plateforme
  code        VARCHAR(40) NOT NULL,
  name        VARCHAR(120) NOT NULL,
  is_template BOOLEAN NOT NULL DEFAULT false,        -- profils pré-configurés US-P-05
  parent_id   UUID REFERENCES roles(id),             -- héritage
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

CREATE TABLE role_permissions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role_id    UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  module     VARCHAR(80) NOT NULL,
  action     VARCHAR(40) NOT NULL,                   -- lire/creer/modifier/supprimer/approuver/executer/exporter/configurer
  UNIQUE (role_id, module, action)
);

CREATE TABLE permission_groups (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID REFERENCES tenants(id),
  name       VARCHAR(120) NOT NULL                   -- « Guichet », « Comité de crédit »…
);

CREATE TABLE user_groups (
  user_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  group_id UUID NOT NULL REFERENCES permission_groups(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, group_id)
);

CREATE TABLE user_delegations (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  grantor_id UUID NOT NULL REFERENCES users(id),
  grantee_id UUID NOT NULL REFERENCES users(id),
  starts_at  timestamptz NOT NULL,
  ends_at    timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);

-- ---------------------------------------------------------------------------
-- DOMAINE 3 — Clients & parcours
-- ---------------------------------------------------------------------------
CREATE TABLE clients (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES tenants(id),
  structure_id      UUID NOT NULL REFERENCES structures(id),
  type              VARCHAR(20) NOT NULL DEFAULT 'personne_physique'
                    CHECK (type IN ('personne_physique', 'personne_morale')),
  first_name        VARCHAR(80),
  last_name         VARCHAR(80),
  legal_name        VARCHAR(160),                    -- raison sociale (personne morale)
  phone             VARCHAR(20),
  email             VARCHAR(160),
  status            entity_status NOT NULL DEFAULT 'prospect',
  kyc_status        kyc_status NOT NULL DEFAULT 'a_valider',
  kyc_validated_at  timestamptz,
  aml_checked_at    timestamptz,                     -- gel des avoirs US-C-03
  relationship_end  DATE,                            -- purge KYC 5 ans US-C-44
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  created_by        UUID REFERENCES users(id),
  updated_by        UUID REFERENCES users(id),
  deleted_at        timestamptz,
  UNIQUE (tenant_id, phone)
);

CREATE TABLE client_documents (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id     UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  document_type VARCHAR(40) NOT NULL,                -- cni / passeport / justificatif_revenus / contrat / recu…
  storage_ref   VARCHAR(255) NOT NULL,               -- S3 / stockage chiffré
  ocr_data      JSONB,
  valid_until   DATE,
  status        document_status NOT NULL DEFAULT 'a_verifier',
  created_at    timestamptz NOT NULL DEFAULT now(),
  created_by    UUID REFERENCES users(id)
);

CREATE TABLE kyc_checks (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id   UUID NOT NULL REFERENCES clients(id),
  checked_by  UUID NOT NULL REFERENCES users(id),
  decision    kyc_decision NOT NULL,
  motif       TEXT,                                  -- opposable US-C-07
  aml_status  aml_status NOT NULL DEFAULT 'ok',
  decision_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE campaigns (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID NOT NULL REFERENCES tenants(id),
  name       VARCHAR(120) NOT NULL,
  zone       VARCHAR(80),
  starts_at  DATE,
  ends_at    DATE,
  status     VARCHAR(20) NOT NULL DEFAULT 'en_preparation', -- en_preparation / active / terminee / annulee
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE campaign_targets (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id  UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  structure_id UUID NOT NULL REFERENCES structures(id),
  agent_id     UUID NOT NULL REFERENCES users(id),
  objective    INTEGER NOT NULL DEFAULT 0,
  achieved     INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE loan_applications (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id         UUID NOT NULL REFERENCES clients(id),
  product_id        UUID NOT NULL,                 -- FK products (voir ALTER TABLE en fin de migration)
  amount_requested  NUMERIC(19,2) NOT NULL CHECK (amount_requested > 0),
  duration          SMALLINT NOT NULL CHECK (duration > 0),
  status            application_status NOT NULL DEFAULT 'brouillon',
  pre_qualification JSONB,                           -- RND, endettement — indicatif
  consent_version   VARCHAR(20),
  consent_at        timestamptz,
  submitted_at      timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  created_by        UUID REFERENCES users(id),
  updated_by        UUID REFERENCES users(id)
);

CREATE TABLE committee_votes (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES loan_applications(id) ON DELETE CASCADE,
  voter_id       UUID NOT NULL REFERENCES users(id),
  vote           vote_type NOT NULL,
  comment        TEXT,
  voted_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (application_id, voter_id)
);

CREATE TABLE application_decisions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id   UUID NOT NULL REFERENCES loan_applications(id) ON DELETE CASCADE,
  decided_by       UUID NOT NULL REFERENCES users(id),
  approved_by      UUID REFERENCES users(id),        -- 2ᵉ personne US-C-20
  otp_verified_at  timestamptz,
  decision         VARCHAR(20) NOT NULL,             -- approuvee / refusee / complements
  decided_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE complaints (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id           UUID NOT NULL REFERENCES clients(id),
  subject             VARCHAR(120) NOT NULL,
  status              complaint_status NOT NULL DEFAULT 'ouverte',
  resolution_deadline DATE,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- DOMAINE 4 — Produits & contrats
-- ---------------------------------------------------------------------------
CREATE TABLE products (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID NOT NULL REFERENCES tenants(id),
  code       VARCHAR(40) NOT NULL,
  name       VARCHAR(120) NOT NULL,
  type       product_type NOT NULL,
  currencies TEXT[] NOT NULL DEFAULT '{XOF}',
  status     product_status NOT NULL DEFAULT 'actif',
  version    INTEGER NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

CREATE TABLE product_parameters (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  key        VARCHAR(60) NOT NULL,                   -- montant_min, duree_max, taux_mode, amortissement…
  value      JSONB NOT NULL,
  UNIQUE (product_id, key)
);

CREATE TABLE product_fees (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  fee_type   VARCHAR(40) NOT NULL,                   -- dossier / assurance / administration / penalite_retard / frais_contentieux
  mode       VARCHAR(20) NOT NULL DEFAULT 'forfait', -- pourcentage / forfait
  value      NUMERIC(19,2) NOT NULL CHECK (value >= 0),
  imputation VARCHAR(20) NOT NULL DEFAULT 'client',  -- client / imf
  UNIQUE (product_id, fee_type)                      -- idempotence du seed
);

CREATE TABLE contracts (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES tenants(id),
  client_id        UUID NOT NULL REFERENCES clients(id),
  product_id       UUID NOT NULL REFERENCES products(id),
  structure_id     UUID NOT NULL REFERENCES structures(id),
  contract_no      VARCHAR(40) NOT NULL,             -- séquence par tenant
  type             contract_type NOT NULL,
  status           contract_status NOT NULL DEFAULT 'actif',
  amount           NUMERIC(19,2) CHECK (amount >= 0),
  currency         CHAR(3) NOT NULL DEFAULT 'XOF',
  interest_rate    NUMERIC(7,4),
  params_snapshot  JSONB NOT NULL DEFAULT '{}',      -- copie des paramètres produit (§2.11)
  issued_at        DATE,
  maturity_date    DATE,
  insurance_ref    UUID,                           -- lien logique vers insurances (circularité : FK via insurances.contract_id, validé par l'app)
  approved_by      UUID REFERENCES users(id),
  otp_verified_at  timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       UUID REFERENCES users(id),
  updated_by       UUID REFERENCES users(id),
  deleted_at       timestamptz,
  UNIQUE (tenant_id, contract_no)
);

CREATE TABLE loan_schedules (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id  UUID NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  type         schedule_type NOT NULL DEFAULT 'initial',
  generated_at timestamptz NOT NULL DEFAULT now(),
  generated_by UUID REFERENCES users(id)
);

CREATE TABLE installments (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES tenants(id), -- dénormalisé (RLS §13.1)
  schedule_id  UUID NOT NULL REFERENCES loan_schedules(id) ON DELETE CASCADE,
  due_date     DATE NOT NULL,
  principal    NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (principal >= 0),
  interest     NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (interest >= 0),
  fees         NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (fees >= 0),
  total        NUMERIC(19,2) NOT NULL CHECK (total >= 0),
  status       installment_status NOT NULL DEFAULT 'a_venir',
  paid_amount  NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  paid_at      timestamptz,
  grace_until  DATE,                                 -- moratoire US-C-34
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_installments_schedule ON installments (schedule_id);

CREATE TABLE repayments (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id      UUID NOT NULL REFERENCES contracts(id),
  installment_id   UUID REFERENCES installments(id), -- imputation « tombe juste »
  amount           NUMERIC(19,2) NOT NULL CHECK (amount > 0),
  currency         CHAR(3) NOT NULL DEFAULT 'XOF',
  channel          repayment_channel NOT NULL,
  excess_allocation excess_allocation NOT NULL DEFAULT 'echeances_suivantes',
  late_interest    NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (late_interest >= 0),
  receipt_ref      VARCHAR(40),
  client_uuid      UUID,                             -- idempotence hors-ligne (§2.10)
  sync_status      sync_status NOT NULL DEFAULT 'confirme',
  created_at       timestamptz NOT NULL DEFAULT now(),
  created_by       UUID REFERENCES users(id),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
-- Idempotence : au plus une application par opération émise hors-ligne
CREATE UNIQUE INDEX uq_repayments_client_uuid ON repayments (client_uuid)
  WHERE client_uuid IS NOT NULL AND sync_status = 'confirme';

CREATE TABLE guarantees (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id UUID NOT NULL REFERENCES contracts(id),
  type        guarantee_type NOT NULL,
  description VARCHAR(255),
  valuation   NUMERIC(19,2) CHECK (valuation >= 0),
  status      guarantee_status NOT NULL DEFAULT 'constituee',
  realization JSONB,                                 -- produit de vente, répartition solde/surplus
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE solidary_groups (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID NOT NULL REFERENCES tenants(id),
  name       VARCHAR(120) NOT NULL,
  product_id UUID NOT NULL REFERENCES products(id),
  status     VARCHAR(20) NOT NULL DEFAULT 'actif',
  rules      JSONB NOT NULL DEFAULT '{}',            -- taille 3-20, rôles
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE group_members (
  id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id  UUID NOT NULL REFERENCES solidary_groups(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id),
  role      VARCHAR(40),                             -- president / secretaire / tresorier
  joined_at DATE NOT NULL DEFAULT CURRENT_DATE,
  left_at   DATE,
  status    VARCHAR(20) NOT NULL DEFAULT 'actif',
  UNIQUE (group_id, client_id)
);

CREATE TABLE group_cycles (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id     UUID NOT NULL REFERENCES solidary_groups(id) ON DELETE CASCADE,
  cycle_no     SMALLINT NOT NULL,
  start_at     DATE,
  end_at       DATE,
  amount_total NUMERIC(19,2) CHECK (amount_total >= 0),
  status       VARCHAR(20) NOT NULL DEFAULT 'actif',
  UNIQUE (group_id, cycle_no)
);

CREATE TABLE tontines (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenants(id),
  name          VARCHAR(120) NOT NULL,
  type          VARCHAR(20) NOT NULL DEFAULT 'rotative', -- rotative / accumulation / encheres / mixte
  periodicity   VARCHAR(20) NOT NULL DEFAULT 'mensuelle',
  contribution  NUMERIC(19,2) NOT NULL CHECK (contribution > 0),
  cycle_length  SMALLINT NOT NULL DEFAULT 12,
  management    VARCHAR(20) NOT NULL DEFAULT 'imf',  -- imf / autogeree
  status        VARCHAR(20) NOT NULL DEFAULT 'actif',
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE tontine_members (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tontine_id      UUID NOT NULL REFERENCES tontines(id) ON DELETE CASCADE,
  client_id       UUID NOT NULL REFERENCES clients(id),
  rotation_order  SMALLINT,
  status          VARCHAR(20) NOT NULL DEFAULT 'actif',
  UNIQUE (tontine_id, client_id)
);

CREATE TABLE tontine_sessions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tontine_id UUID NOT NULL REFERENCES tontines(id) ON DELETE CASCADE,
  session_no SMALLINT NOT NULL,
  date       DATE NOT NULL,
  pot_amount NUMERIC(19,2) CHECK (pot_amount >= 0),
  winner_id  UUID REFERENCES tontine_members(id),    -- rotative
  status     VARCHAR(20) NOT NULL DEFAULT 'planifiee',
  UNIQUE (tontine_id, session_no)
);

CREATE TABLE tontine_contributions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id       UUID NOT NULL REFERENCES tontine_sessions(id) ON DELETE CASCADE,
  member_id        UUID NOT NULL REFERENCES tontine_members(id),
  amount           NUMERIC(19,2) NOT NULL CHECK (amount > 0),
  cash_operation_id UUID,                          -- FK cash_operations (voir ALTER TABLE en fin de migration)
  penalty          NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (penalty >= 0),
  status           VARCHAR(20) NOT NULL DEFAULT 'payee'
);

CREATE TABLE savings_accounts (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id),
  client_id      UUID NOT NULL REFERENCES clients(id),
  product_id     UUID NOT NULL REFERENCES products(id),
  account_no     VARCHAR(40) NOT NULL,               -- séquence tenant
  balance        NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (balance >= 0),
  blocked_amount NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (blocked_amount >= 0),
  interest_rate  NUMERIC(7,4),
  status         VARCHAR(20) NOT NULL DEFAULT 'actif',
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, account_no)
);

CREATE TABLE savings_transactions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id   UUID NOT NULL REFERENCES savings_accounts(id),
  type         savings_txn_type NOT NULL,
  amount       NUMERIC(19,2) NOT NULL CHECK (amount > 0),
  channel      repayment_channel NOT NULL DEFAULT 'guichet',
  receipt_ref  VARCHAR(40),
  preavis_ok   BOOLEAN NOT NULL DEFAULT false,       -- retrait US-O-03
  client_uuid  UUID,                                 -- idempotence hors-ligne
  sync_status  sync_status NOT NULL DEFAULT 'confirme',
  created_at   timestamptz NOT NULL DEFAULT now(),
  created_by   UUID REFERENCES users(id)
);
CREATE UNIQUE INDEX uq_savings_txn_client_uuid ON savings_transactions (client_uuid)
  WHERE client_uuid IS NOT NULL AND sync_status = 'confirme';

CREATE TABLE insurances (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id),
  contract_id UUID REFERENCES contracts(id),
  product_id  UUID NOT NULL REFERENCES products(id),
  client_id   UUID NOT NULL REFERENCES clients(id),
  premium     NUMERIC(19,2) NOT NULL CHECK (premium >= 0),
  coverage    JSONB NOT NULL DEFAULT '{}',
  status      insurance_status NOT NULL DEFAULT 'active',
  started_at  DATE,
  ends_at     DATE,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- DOMAINE 5 — Caisse & trésorerie
-- ---------------------------------------------------------------------------
CREATE TABLE cash_registers (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id),
  structure_id   UUID NOT NULL REFERENCES structures(id),
  type           cash_register_type NOT NULL,
  name           VARCHAR(80) NOT NULL,
  currencies     TEXT[] NOT NULL DEFAULT '{XOF}',
  fund_floor     NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (fund_floor >= 0),
  cash_cap       NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (cash_cap >= 0),  -- plafond caisse (0 = illimité)
  op_cap         NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (op_cap >= 0),    -- plafond opération (double validation)
  responsible_id UUID REFERENCES users(id),
  status         cash_register_status NOT NULL DEFAULT 'fermee',
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE cash_operations (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             UUID NOT NULL REFERENCES tenants(id),  -- dénormalisé (RLS)
  register_id           UUID NOT NULL REFERENCES cash_registers(id),
  operation_date        DATE NOT NULL DEFAULT CURRENT_DATE,    -- numérotation caisse/jour
  type                  cash_op_type NOT NULL,
  category              cash_op_category NOT NULL DEFAULT 'autre',
  amount                NUMERIC(19,2) NOT NULL CHECK (amount >= 0),
  currency              CHAR(3) NOT NULL DEFAULT 'XOF',
  exchange_rate         NUMERIC(19,6) NOT NULL DEFAULT 1,
  client_id             UUID REFERENCES clients(id),
  contract_id           UUID REFERENCES contracts(id),
  account_id            UUID REFERENCES savings_accounts(id),
  counterpart_user      UUID REFERENCES users(id),             -- 2ᵉ personne (contrôle)
  otp_verified_at       timestamptz,
  status                cash_op_status NOT NULL DEFAULT 'enregistree',
  receipt_no            VARCHAR(40),                           -- UNIQUE caisse/jour (ADR-004)
  client_uuid           UUID,                                  -- idempotence hors-ligne
  sync_status           sync_status NOT NULL DEFAULT 'confirme',
  resaisie_flag         BOOLEAN NOT NULL DEFAULT false,        -- mode papier US-O-13
  created_at            timestamptz NOT NULL DEFAULT now(),
  created_by            UUID REFERENCES users(id),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, register_id, operation_date, receipt_no)
);
CREATE INDEX idx_cash_ops_register_date ON cash_operations (register_id, operation_date);
CREATE UNIQUE INDEX uq_cash_ops_client_uuid ON cash_operations (client_uuid)
  WHERE client_uuid IS NOT NULL AND sync_status = 'confirme';

CREATE TABLE cash_transfers (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_register UUID NOT NULL REFERENCES cash_registers(id),
  to_register   UUID NOT NULL REFERENCES cash_registers(id),
  amount        NUMERIC(19,2) NOT NULL CHECK (amount > 0),
  currency      CHAR(3) NOT NULL DEFAULT 'XOF',
  transport_ref VARCHAR(80),
  status        transfer_status NOT NULL DEFAULT 'emis',
  received_by   UUID REFERENCES users(id),
  received_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  created_by    UUID REFERENCES users(id)
);

CREATE TABLE cash_closures (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  register_id         UUID NOT NULL REFERENCES cash_registers(id),
  closure_date        DATE NOT NULL DEFAULT CURRENT_DATE,
  journal_no          INTEGER NOT NULL,
  theoretical_balance NUMERIC(19,2) NOT NULL DEFAULT 0,
  counted_balance     NUMERIC(19,2) NOT NULL DEFAULT 0,
  discrepancy         NUMERIC(19,2) NOT NULL DEFAULT 0,
  status              closure_status NOT NULL DEFAULT 'brouillon',
  validated_by        UUID REFERENCES users(id),
  otp_verified_at     timestamptz,
  pv_no               VARCHAR(40),
  created_at          timestamptz NOT NULL DEFAULT now(),
  created_by          UUID REFERENCES users(id),
  UNIQUE (register_id, closure_date)
);

CREATE TABLE cash_counts (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  closure_id    UUID NOT NULL REFERENCES cash_closures(id) ON DELETE CASCADE,
  denomination  NUMERIC(19,2) NOT NULL CHECK (denomination > 0),
  quantity      INTEGER NOT NULL CHECK (quantity >= 0),
  amount        NUMERIC(19,2) NOT NULL CHECK (amount >= 0)
);

CREATE TABLE discrepancy_procedures (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  closure_id       UUID NOT NULL REFERENCES cash_closures(id) ON DELETE CASCADE,
  type             discrepancy_type NOT NULL,
  procedure_status discrepancy_status NOT NULL DEFAULT 'ouverte',
  pv_ref           VARCHAR(80),
  otp_verified_at  timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  created_by       UUID REFERENCES users(id)
);

CREATE TABLE transit_accounts (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID NOT NULL REFERENCES tenants(id),
  name       VARCHAR(80) NOT NULL,
  balance    NUMERIC(19,2) NOT NULL DEFAULT 0,
  status     transit_status NOT NULL DEFAULT 'en_attente',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sync_queue (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES tenants(id),
  device_id    VARCHAR(80) NOT NULL,
  entity_type  VARCHAR(40) NOT NULL,                 -- repayment / savings_txn / prospect / collection_action / cash_op
  entity_uuid  UUID NOT NULL,                        -- client_uuid (idempotence)
  payload      JSONB NOT NULL,
  status       sync_queue_status NOT NULL DEFAULT 'en_attente',
  attempts     SMALLINT NOT NULL DEFAULT 0,
  processed_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entity_uuid)
);

-- ---------------------------------------------------------------------------
-- DOMAINE 6 — Comptabilité
-- ---------------------------------------------------------------------------
CREATE TABLE chart_accounts (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID NOT NULL REFERENCES tenants(id),
  code       VARCHAR(20) NOT NULL,                   -- SYSCOHADA 6 chiffres
  label      VARCHAR(160) NOT NULL,
  class      SMALLINT NOT NULL CHECK (class BETWEEN 1 AND 9),
  type       account_class_type NOT NULL,
  is_system  BOOLEAN NOT NULL DEFAULT false,
  is_hidden  BOOLEAN NOT NULL DEFAULT false,
  analytics  JSONB NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

CREATE TABLE journal_entries (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES tenants(id),
  journal      VARCHAR(40) NOT NULL,                 -- caisse / banque / operations_diverses / a_nouveaux
  entry_no     VARCHAR(40) NOT NULL,
  entry_date   DATE NOT NULL DEFAULT CURRENT_DATE,
  source_type  VARCHAR(40),                          -- cash_operation / repayment / savings_txn / manual…
  source_id    UUID,
  status       journal_status NOT NULL DEFAULT 'brouillon',
  created_by   UUID REFERENCES users(id),
  validated_by UUID REFERENCES users(id),
  validated_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, journal, entry_no)
);

CREATE TABLE journal_lines (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenants(id), -- dénormalisé (RLS)
  entry_id        UUID NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  account_id      UUID NOT NULL REFERENCES chart_accounts(id),
  debit           NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit          NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  amount_currency CHAR(3) NOT NULL DEFAULT 'XOF',
  structure_id    UUID REFERENCES structures(id),     -- analytique par structure
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (debit > 0 OR credit > 0)                    -- une ligne n'est jamais vide
);
CREATE INDEX idx_journal_lines_entry ON journal_lines (entry_id);

-- Équilibre des écritures : débit = crédit par pièce (ADR-005)
-- Trigger différé (INITIALLY DEFERRED) : la vérification a lieu à la fin de la
-- transaction, quand toutes les lignes de la pièce sont posées.
CREATE OR REPLACE FUNCTION check_journal_balance() RETURNS trigger AS $$
DECLARE
  entry_id_uuid UUID := COALESCE(NEW.entry_id, OLD.entry_id);
  d NUMERIC(19,2); c NUMERIC(19,2);
BEGIN
  SELECT COALESCE(SUM(debit),0), COALESCE(SUM(credit),0) INTO d, c
    FROM journal_lines WHERE entry_id = entry_id_uuid;
  IF d <> c THEN
    RAISE EXCEPTION 'journal non équilibré: débit % ≠ crédit %', d, c;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER trg_journal_balance
  AFTER INSERT OR UPDATE OR DELETE ON journal_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_journal_balance();

CREATE TABLE accounting_periods (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenants(id),
  year          SMALLINT NOT NULL,
  month         SMALLINT CHECK (month BETWEEN 1 AND 12), -- NULL = clôture annuelle
  status        period_status NOT NULL DEFAULT 'ouverte',
  reopened_by   UUID REFERENCES users(id),           -- réouverture contrôlée US-O-19
  reopen_reason TEXT,
  closed_by     UUID REFERENCES users(id),
  closed_at     timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, year, month)
);

CREATE TABLE fixed_assets (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES tenants(id),
  name              VARCHAR(120) NOT NULL,
  acquisition_value NUMERIC(19,2) NOT NULL CHECK (acquisition_value >= 0),
  depreciation_mode depreciation_mode NOT NULL DEFAULT 'lineaire',
  useful_life       SMALLINT NOT NULL CHECK (useful_life > 0),  -- mois
  net_book_value    NUMERIC(19,2) NOT NULL,
  status            asset_status NOT NULL DEFAULT 'en_service',
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE provisions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES tenants(id),
  period           DATE NOT NULL,                    -- 1er du mois
  category         provision_category NOT NULL,
  rate             NUMERIC(7,4) NOT NULL,
  base_amount      NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (base_amount >= 0),
  provision_amount NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (provision_amount >= 0),
  status           provision_status NOT NULL DEFAULT 'calculee',
  validated_by     UUID REFERENCES users(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, period, category)
);

-- ---------------------------------------------------------------------------
-- DOMAINE 7 — Recouvrement
-- ---------------------------------------------------------------------------
CREATE TABLE arrears (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES tenants(id), -- dénormalisé (RLS)
  contract_id      UUID NOT NULL REFERENCES contracts(id),
  installment_id   UUID NOT NULL REFERENCES installments(id),
  due_date         DATE NOT NULL,
  days_overdue     SMALLINT NOT NULL DEFAULT 0,
  status           arrear_status NOT NULL DEFAULT 'sous_surveillance',
  collection_score SMALLINT CHECK (collection_score BETWEEN 0 AND 100), -- indicatif, jamais automatique
  next_action      VARCHAR(40),
  next_action_at   DATE,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (installment_id)
);

CREATE TABLE collection_actions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  arrear_id   UUID NOT NULL REFERENCES arrears(id) ON DELETE CASCADE,
  action_type collection_action_type NOT NULL,
  executed_by UUID NOT NULL REFERENCES users(id),
  result      TEXT,
  executed_at timestamptz NOT NULL DEFAULT now(),
  channel_ref VARCHAR(80)                             -- réf notification / lettre
);
CREATE INDEX idx_collection_actions_arrear ON collection_actions (arrear_id);

CREATE TABLE reschedulings (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id      UUID NOT NULL REFERENCES contracts(id),
  requested_by     UUID NOT NULL REFERENCES users(id),
  down_payment     NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (down_payment >= 0), -- apport obligatoire
  new_schedule_id  UUID REFERENCES loan_schedules(id),
  counter          SMALLINT NOT NULL DEFAULT 0,       -- max 1 par défaut (§9.4)
  status           rescheduling_status NOT NULL DEFAULT 'demandee',
  approved_by      UUID REFERENCES users(id),
  otp_verified_at  timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE litigation_cases (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id UUID NOT NULL REFERENCES contracts(id),
  opened_at   DATE NOT NULL DEFAULT CURRENT_DATE,
  opened_by   UUID NOT NULL REFERENCES users(id),
  status      litigation_status NOT NULL DEFAULT 'ouvert',
  total_costs NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (total_costs >= 0),
  recovered   NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (recovered >= 0),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE litigation_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id     UUID NOT NULL REFERENCES litigation_cases(id) ON DELETE CASCADE,
  event_type  VARCHAR(40) NOT NULL,                  -- mandat_huissier / audience / decision / saisie / vente…
  description TEXT,
  amount      NUMERIC(19,2) CHECK (amount >= 0),
  event_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE litigation_costs (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id    UUID NOT NULL REFERENCES litigation_cases(id) ON DELETE CASCADE,
  cost_type  VARCHAR(40) NOT NULL,                   -- huissier / avocat / justice
  amount     NUMERIC(19,2) NOT NULL CHECK (amount >= 0),
  imputation VARCHAR(20) NOT NULL DEFAULT 'client',  -- client / imf (règle produit)
  invoiced   BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE write_offs (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id                UUID NOT NULL REFERENCES contracts(id),
  proposed_by                UUID NOT NULL REFERENCES users(id),
  approved_by                UUID REFERENCES users(id),  -- double validation
  approved_by_2              UUID REFERENCES users(id),
  otp_verified_at            timestamptz,
  amount                     NUMERIC(19,2) NOT NULL CHECK (amount >= 0),
  off_balance_since          DATE,
  post_writeoff_recovered    NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (post_writeoff_recovered >= 0),
  created_at                 timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- DOMAINE 8 — Reporting, notifications, conformité, audit
-- ---------------------------------------------------------------------------
CREATE TABLE report_definitions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id),
  name        VARCHAR(120) NOT NULL,
  type        VARCHAR(20) NOT NULL,                  -- kpi / consolide / reglementaire / social
  config      JSONB NOT NULL DEFAULT '{}',           -- filtres, périodicité
  recipients  TEXT[] NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE report_runs (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  definition_id UUID NOT NULL REFERENCES report_definitions(id) ON DELETE CASCADE,
  run_at        timestamptz NOT NULL DEFAULT now(),
  params        JSONB NOT NULL DEFAULT '{}',
  file_ref      VARCHAR(255),
  created_by    UUID REFERENCES users(id)
);

CREATE TABLE notification_templates (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID NOT NULL REFERENCES tenants(id),
  code       VARCHAR(40) NOT NULL,
  channel    VARCHAR(20) NOT NULL,                   -- sms / whatsapp / email / in_app
  body       TEXT NOT NULL,
  variables  TEXT[] NOT NULL DEFAULT '{}',
  UNIQUE (tenant_id, code)
);

CREATE TABLE notifications (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id),
  template_id    UUID REFERENCES notification_templates(id),
  recipient_type VARCHAR(20) NOT NULL,               -- client / agent / caissier…
  recipient_id   UUID NOT NULL,
  context        JSONB NOT NULL DEFAULT '{}',
  status         notification_status NOT NULL DEFAULT 'planifiee',
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notification_deliveries (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id UUID NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  channel         VARCHAR(20) NOT NULL,
  provider_ref    VARCHAR(120),
  delivered_at    timestamptz,
  cost            NUMERIC(19,2) NOT NULL DEFAULT 0 CHECK (cost >= 0)
);

CREATE TABLE sanctioned_persons (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source      VARCHAR(20) NOT NULL,                  -- abonnement / manuel
  name        VARCHAR(160) NOT NULL,
  document_no VARCHAR(80),
  added_at    timestamptz NOT NULL DEFAULT now(),
  added_by    UUID REFERENCES users(id)
);

CREATE TABLE aml_alerts (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenants(id),
  client_id     UUID NOT NULL REFERENCES clients(id),
  type          aml_alert_type NOT NULL,
  triggering_tx UUID,                                -- opération à l'origine
  status        aml_alert_status NOT NULL DEFAULT 'ouverte',
  analyst_id    UUID REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE aml_declarations (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenants(id),
  alert_id    UUID NOT NULL REFERENCES aml_alerts(id),
  declared_to VARCHAR(80) NOT NULL,                  -- CENTIF…
  declared_at timestamptz NOT NULL DEFAULT now(),
  file_ref    VARCHAR(255)
);

CREATE TABLE audit_log (
  id          BIGSERIAL PRIMARY KEY,                 -- séquentiel : ordre d'audit
  tenant_id   UUID REFERENCES tenants(id),           -- NULL = plateforme
  user_id     UUID REFERENCES users(id),             -- ou actor_type/actor_id (clients)
  action      VARCHAR(80) NOT NULL,                  -- cash_operation.create / kyc.validate…
  entity_type VARCHAR(40) NOT NULL,
  entity_id   UUID,
  before      JSONB,
  after       JSONB,
  terminal    VARCHAR(80),
  created_at  timestamptz NOT NULL DEFAULT now()
);
-- Écriture seule : aucune UPDATE/DELETE autorisée sur audit_log (sécurité §3)
REVOKE UPDATE, DELETE ON audit_log FROM PUBLIC;

CREATE TABLE status_history (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type VARCHAR(40) NOT NULL,                  -- contracts / loan_applications / cash_closures…
  entity_id   UUID NOT NULL,
  from_status VARCHAR(40),
  to_status   VARCHAR(40) NOT NULL,
  changed_by  UUID REFERENCES users(id),
  changed_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_status_history_entity ON status_history (entity_type, entity_id);

-- ---------------------------------------------------------------------------
-- FKs différées (ordre de création des tables) — posées ici, tout existe déjà.
-- ---------------------------------------------------------------------------
ALTER TABLE tenant_feature_flags
  ADD CONSTRAINT fk_tenant_feature_flags_updated_by FOREIGN KEY (updated_by) REFERENCES users(id);

ALTER TABLE billing_line_items
  ADD CONSTRAINT fk_billing_line_items_structure FOREIGN KEY (structure_id) REFERENCES structures(id);

ALTER TABLE loan_applications
  ADD CONSTRAINT fk_loan_applications_product FOREIGN KEY (product_id) REFERENCES products(id);

ALTER TABLE tontine_contributions
  ADD CONSTRAINT fk_tontine_contributions_cash_op FOREIGN KEY (cash_operation_id) REFERENCES cash_operations(id);

-- =============================================================================
-- NOTES
--  * RLS : activé en Phase 0 (migration 0002_rls.sql) sur les tables portant
--    tenant_id, avec variable de session app.tenant_id (ADR-003).
--  * updated_at : maintenu par l'application (convention, pas de trigger).
--  * Séquences métier (contract_no, account_no, entry_no, receipt_no) :
--    compteurs Redis côté serveur (ADR-004) + valeurs de secours MAX+1.
-- =============================================================================
