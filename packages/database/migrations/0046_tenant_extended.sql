-- =============================================================================
-- Migration 0046 : champs étendus pour le modèle Opérateur (tenants)
--
-- Contexte : le super_admin de l'opérateur doit pouvoir mettre à jour son
-- propre tenant (PUT /api/v1/tenant) et des informations manquent (logo, etc.)
-- Voir plan validé : Identité & légal, Contact & adresse, Branding.
-- Toutes les colonnes sont NULLables pour rétrocompatibilité ; legal_name
-- est copié depuis name si absent.
-- =============================================================================

-- Identité & légal
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS legal_name          VARCHAR(160);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS sigle               VARCHAR(40);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS registration_number VARCHAR(60);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS tax_id              VARCHAR(40);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS license_number      VARCHAR(60);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS license_date        DATE;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS incorporation_date  DATE;

-- Contact & adresse
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS headquarters_address TEXT;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS city                VARCHAR(80);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS region              VARCHAR(80);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS postal_code         VARCHAR(20);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS contact_phone       VARCHAR(40);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS contact_email       VARCHAR(160);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS website             VARCHAR(160);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS director_name       VARCHAR(120);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS director_email      VARCHAR(160);

-- Branding
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS display_name        VARCHAR(120);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS logo_url            VARCHAR(255);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS logo_dark_url       VARCHAR(255);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS favicon_url         VARCHAR(255);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS primary_color       VARCHAR(7);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS secondary_color     VARCHAR(7);

-- Rétrocompatibilité : legal_name = name si NULL
UPDATE tenants SET legal_name = name WHERE legal_name IS NULL;

-- Index pour recherche console
CREATE INDEX IF NOT EXISTS idx_tenants_city ON tenants (city);
CREATE INDEX IF NOT EXISTS idx_tenants_legal_name ON tenants (legal_name);
