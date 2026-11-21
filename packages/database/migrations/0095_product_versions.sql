-- =============================================================================
-- Migration 0095 : versionnage réel des produits (plan de finalisation D9)
--
-- Avant : `products.version` n'était qu'un compteur incrémenté à chaque PATCH,
-- sans historique, et la version n'était portée ni par la demande ni par le
-- contrat : modifier un taux changeait la lecture des contrats en cours.
--
-- 1. product_versions — snapshot IMMUABLE (paramètres + frais + métadonnées),
--    un par version, avec auteur, motif et date.
-- 2. loan_applications.product_version / contracts.product_version — version
--    épinglée. Valeur par défaut = version courante du produit, posée par un
--    trigger BEFORE INSERT (un DEFAULT SQL ne peut pas lire une autre table).
-- 3. Reprise : un snapshot pour la version courante de chaque produit existant,
--    et épinglage des demandes / contrats existants sur cette version.
-- =============================================================================

CREATE TABLE IF NOT EXISTS product_versions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id  UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  version     INTEGER NOT NULL CHECK (version >= 1),
  snapshot    JSONB NOT NULL,
  reason      TEXT,
  created_by  UUID REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_product_versions UNIQUE (product_id, version)
);

CREATE INDEX IF NOT EXISTS idx_product_versions_product
  ON product_versions (product_id, version DESC);

-- Immuable : aucune modification d'un snapshot publié.
CREATE OR REPLACE FUNCTION product_versions_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'product_versions est immuable : un snapshot de version ne se modifie pas.';
END;
$$;

DROP TRIGGER IF EXISTS trg_product_versions_immutable ON product_versions;
CREATE TRIGGER trg_product_versions_immutable
  BEFORE UPDATE ON product_versions
  FOR EACH ROW EXECUTE FUNCTION product_versions_immutable();

-- Pas d'UPDATE ni de DELETE pour le rôle applicatif.
GRANT SELECT, INSERT ON product_versions TO asuka_app;

-- ---------------------------------------------------------------------------
-- Reprise : snapshot de la version courante de chaque produit
-- ---------------------------------------------------------------------------
INSERT INTO product_versions (product_id, version, snapshot, reason)
SELECT p.id,
       p.version,
       jsonb_build_object(
         'code', p.code,
         'name', p.name,
         'type', p.type::text,
         'currencies', to_jsonb(p.currencies),
         'status', p.status::text,
         'parameters', COALESCE(
           (SELECT jsonb_object_agg(pp.key, pp.value)
              FROM product_parameters pp WHERE pp.product_id = p.id), '{}'::jsonb),
         'fees', COALESCE(
           (SELECT jsonb_agg(jsonb_build_object(
                     'feeType', pf.fee_type, 'mode', pf.mode,
                     'value', pf.value::text, 'imputation', pf.imputation)
                   ORDER BY pf.fee_type)
              FROM product_fees pf WHERE pf.product_id = p.id), '[]'::jsonb)
       ),
       'Reprise de l''historique (version courante à la migration 0095)'
  FROM products p
ON CONFLICT (product_id, version) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Épinglage de la version sur les demandes et les contrats
-- ---------------------------------------------------------------------------
ALTER TABLE loan_applications ADD COLUMN IF NOT EXISTS product_version INTEGER;
ALTER TABLE contracts         ADD COLUMN IF NOT EXISTS product_version INTEGER;

UPDATE loan_applications la
   SET product_version = p.version
  FROM products p
 WHERE p.id = la.product_id AND la.product_version IS NULL;

UPDATE contracts c
   SET product_version = p.version
  FROM products p
 WHERE p.id = c.product_id AND c.product_version IS NULL;

-- Valeur par défaut = version courante du produit, posée à l'insertion si
-- l'appelant ne la fournit pas.
CREATE OR REPLACE FUNCTION pin_product_version() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.product_version IS NULL THEN
    SELECT version INTO NEW.product_version FROM products WHERE id = NEW.product_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_loan_applications_pin_version ON loan_applications;
CREATE TRIGGER trg_loan_applications_pin_version
  BEFORE INSERT ON loan_applications
  FOR EACH ROW EXECUTE FUNCTION pin_product_version();

DROP TRIGGER IF EXISTS trg_contracts_pin_version ON contracts;
CREATE TRIGGER trg_contracts_pin_version
  BEFORE INSERT ON contracts
  FOR EACH ROW EXECUTE FUNCTION pin_product_version();

-- Le produit existe toujours (FK) : après le trigger, la valeur est non nulle.
ALTER TABLE loan_applications ALTER COLUMN product_version SET NOT NULL;
ALTER TABLE contracts         ALTER COLUMN product_version SET NOT NULL;

COMMENT ON COLUMN loan_applications.product_version IS
  'Version du produit épinglée à la création de la demande (product_versions).';
COMMENT ON COLUMN contracts.product_version IS
  'Version du produit épinglée au contrat : un changement de taux ne le modifie pas.';
