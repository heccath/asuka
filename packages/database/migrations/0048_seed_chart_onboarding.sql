-- =============================================================================
-- Migration 0048 — Provisionnement du plan comptable SYSCOHADA à l'onboarding
-- (BUG-1-001, campagne de recette 1)
--
-- Problème : app_platform_create_tenant (0014/0041/0043) ne provisionnait PAS
-- chart_accounts ni le compte bancaire par défaut. Tout tenant neuf échouait
-- dès la première écriture comptable (ouverture de caisse avec fond →
-- « Compte SYSCOHADA absent du plan comptable » → HTTP 500).
--
-- Contenu :
--   1. Fonction partagée app_seed_chart_of_accounts(p_tenant_id) — miroir
--      exact du seed 0006 (87 comptes SYSCOHADA + compte bancaire par défaut
--      BQ-PRINCIPALE). Idempotente (ON CONFLICT DO NOTHING).
--   2. Backfill : tous les tenants existants (dont TEST1, pilot) reçoivent le
--      plan s'il leur manque.
--   3. app_platform_create_tenant réécrite : appelle la fonction partagée à
--      l'étape 3bis, et retourne accounts dans le jsonb résultat.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Fonction partagée — provisionne le plan SYSCOHADA d'un tenant
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_seed_chart_of_accounts(p_tenant_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count integer;
BEGIN
  INSERT INTO chart_accounts (tenant_id, code, label, class, type, is_system, is_hidden)
  SELECT p_tenant_id, c.code, c.label, c.class, c.type::account_class_type, true, false
  FROM (VALUES
    -- Classe 1 — Ressources durables (passif)
    ('101000','Capital social',1,'passif'),
    ('102000','Capital individuel',1,'passif'),
    ('106000','Réserves',1,'passif'),
    ('107000','Report à nouveau',1,'passif'),
    ('108000','Résultat net',1,'passif'),
    ('131000','Subventions d''investissement',1,'passif'),
    ('151000','Provisions réglementées',1,'passif'),
    ('154000','Provisions pour risques et charges',1,'passif'),
    ('161000','Emprunts et dettes assimilées',1,'passif'),
    ('166000','Dettes de location-acquisition',1,'passif'),
    -- Classe 2 — Actif immobilisé
    ('211000','Immobilisations incorporelles',2,'actif'),
    ('213000','Logiciels',2,'actif'),
    ('221000','Terrains',2,'actif'),
    ('231000','Bâtiments',2,'actif'),
    ('241000','Matériel et outillage',2,'actif'),
    ('245000','Mobilier et matériel de bureau',2,'actif'),
    ('246000','Matériel informatique',2,'actif'),
    ('247000','Matériel de transport',2,'actif'),
    ('281000','Amortissements des immobilisations incorporelles',2,'actif'),
    ('283000','Amortissements des immobilisations corporelles',2,'actif'),
    -- Classe 3 — Stocks
    ('311000','Marchandises',3,'actif'),
    ('321000','Matières premières',3,'actif'),
    ('351000','Produits finis',3,'actif'),
    -- Classe 4 — Tiers
    ('410000','Clients',4,'actif'),
    ('411000','Clients — crédits en cours',4,'actif'),
    ('414000','Clients — créances douteuses',4,'actif'),
    ('416000','Clients créditeurs — épargne (dépôts)',4,'passif'),
    ('421000','Personnel — avances et acomptes',4,'actif'),
    ('425000','Personnel — rémunérations dues',4,'passif'),
    ('431000','État — impôts et taxes',4,'passif'),
    ('432000','Organismes de prévoyance sociale',4,'passif'),
    ('441000','Fournisseurs',4,'passif'),
    ('461000','Débiteurs divers',4,'actif'),
    ('471000','Comptes d''attente / transitoires',4,'actif'),
    ('481000','Créances sur établissements financiers',4,'actif'),
    ('491000','Dépréciation des comptes clients',4,'actif'),
    ('495000','Dépréciation des comptes de tiers',4,'actif'),
    -- Classe 5 — Trésorerie
    ('501000','Titres de placement',5,'actif'),
    ('521000','Banques — comptes à vue',5,'actif'),
    ('523000','Banques — comptes à terme',5,'actif'),
    ('531000','Caisse — siège',5,'actif'),
    ('532000','Caisse — agences',5,'actif'),
    ('533000','Caisse — points de service',5,'actif'),
    ('534000','Caisse — mobile (agents)',5,'actif'),
    ('541000','Règlements par virement',5,'actif'),
    ('542000','Règlements par carte',5,'actif'),
    ('543000','Règlements par chèques',5,'actif'),
    ('544000','Règlements par espèces',5,'actif'),
    ('548000','Comptes de transit (dépôts banque non confirmés)',5,'actif'),
    ('561000','Virements de fonds (transferts entre caisses)',5,'actif'),
    ('571000','Comptes de liaison',5,'actif'),
    -- Classe 6 — Charges
    ('601000','Achats de marchandises',6,'charge'),
    ('602000','Achats de matières premières',6,'charge'),
    ('621000','Locations et charges locatives',6,'charge'),
    ('622000','Entretien et réparations',6,'charge'),
    ('623000','Primes d''assurance',6,'charge'),
    ('626000','Publicité, publications',6,'charge'),
    ('628000','Frais de télécommunications',6,'charge'),
    ('631000','Impôts et taxes directs',6,'charge'),
    ('632000','Impôts et taxes indirects',6,'charge'),
    ('641000','Rémunérations du personnel',6,'charge'),
    ('642000','Charges sociales',6,'charge'),
    ('651000','Pertes sur créances clients',6,'charge'),
    ('656000','Autres charges diverses',6,'charge'),
    ('661000','Intérêts servis sur épargne',6,'charge'),
    ('671000','Charges exceptionnelles',6,'charge'),
    ('681000','Dotations aux amortissements',6,'charge'),
    ('691000','Dotations aux provisions (créances)',6,'charge'),
    ('695000','Impôts sur le résultat',6,'charge'),
    -- Classe 7 — Produits
    ('701000','Ventes de marchandises',7,'produit'),
    ('711000','Subventions d''exploitation',7,'produit'),
    ('731000','Produits accessoires',7,'produit'),
    ('751000','Autres produits de gestion courante',7,'produit'),
    ('761000','Intérêts et produits assimilés — crédits',7,'produit'),
    ('762000','Commissions et courtages',7,'produit'),
    ('763000','Frais de dossier et pénalités',7,'produit'),
    ('771000','Produits exceptionnels',7,'produit'),
    ('781000','Reprises sur amortissements',7,'produit'),
    ('791000','Reprises sur provisions',7,'produit'),
    ('799000','Transferts de charges',7,'produit'),
    -- Classe 8 — Résultats hors activités ordinaires
    ('811000','Subventions et dons',8,'produit'),
    ('831000','Résultat hors activités ordinaires',8,'produit'),
    ('851000','Résultat net',8,'passif'),
    -- Classe 9 — Engagements hors bilan
    ('911000','Engagements donnés — cautions données',9,'hors_bilan'),
    ('921000','Engagements reçus — garanties reçues',9,'hors_bilan'),
    ('931000','Contreparties des engagements donnés',9,'hors_bilan'),
    ('941000','Contreparties des engagements reçus',9,'hors_bilan')
  ) AS c(code, label, class, type)
  ON CONFLICT (tenant_id, code) DO NOTHING;

  SELECT count(*) INTO v_count FROM chart_accounts WHERE tenant_id = p_tenant_id;

  -- Compte bancaire par défaut : « Banque principale » rattaché au 521000
  -- (US-O-18 — import de relevés), dans la devise du tenant.
  INSERT INTO bank_accounts (tenant_id, account_no, bank_name, label, currency, chart_account_id)
  SELECT p_tenant_id, 'BQ-PRINCIPALE', 'Banque principale', 'Banque — compte principal',
         t.base_currency, ca.id
  FROM tenants t
  JOIN chart_accounts ca ON ca.tenant_id = t.id AND ca.code = '521000'
  WHERE t.id = p_tenant_id
    AND NOT EXISTS (
      SELECT 1 FROM bank_accounts ba
      WHERE ba.tenant_id = p_tenant_id AND ba.account_no = 'BQ-PRINCIPALE'
    );

  RETURN v_count;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Backfill — tous les tenants existants reçoivent le plan s'il manque
-- ---------------------------------------------------------------------------
SELECT app_seed_chart_of_accounts(t.id)
FROM tenants t
WHERE NOT EXISTS (
  SELECT 1 FROM chart_accounts ca WHERE ca.tenant_id = t.id
);

-- ---------------------------------------------------------------------------
-- 3. app_platform_create_tenant — réécrite pour provisionner le plan comptable
--    (corps identique à 0043 + appel app_seed_chart_of_accounts + accounts)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_platform_create_tenant(
  p_created_by uuid,
  p_code varchar,
  p_name varchar,
  p_country char(2),
  p_currency char(3),
  p_admin_email varchar,
  p_admin_password_hash varchar,
  p_admin_first_name varchar DEFAULT '',
  p_admin_last_name varchar DEFAULT '',
  p_config jsonb DEFAULT '{}'
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant_id     uuid;
  v_structure_id  uuid;
  v_admin_id      uuid;
  v_roles         integer;
  v_products      integer;
  v_accounts      integer;
BEGIN
  IF NOT app_platform_is_superadmin(p_created_by) THEN
    RAISE EXCEPTION 'super admin plateforme requis' USING ERRCODE = '42501';
  END IF;

  IF p_code IS NULL OR length(trim(p_code)) = 0 THEN
    RAISE EXCEPTION 'code tenant requis' USING ERRCODE = '22004';
  END IF;
  IF p_name IS NULL OR length(trim(p_name)) = 0 THEN
    RAISE EXCEPTION 'nom tenant requis' USING ERRCODE = '22004';
  END IF;
  IF p_country IS NULL OR length(trim(p_country)) <> 2 THEN
    RAISE EXCEPTION 'pays requis (ISO 3166, 2 lettres)' USING ERRCODE = '22004';
  END IF;
  IF p_currency IS NULL OR length(trim(p_currency)) <> 3 THEN
    RAISE EXCEPTION 'devise requise (ISO 4217, 3 lettres)' USING ERRCODE = '22004';
  END IF;
  IF p_admin_email IS NULL OR position('@' in p_admin_email) = 0 THEN
    RAISE EXCEPTION 'email admin invalide' USING ERRCODE = '22004';
  END IF;
  IF p_admin_password_hash IS NULL OR length(p_admin_password_hash) < 20 THEN
    RAISE EXCEPTION 'mot de passe admin invalide' USING ERRCODE = '22004';
  END IF;
  IF EXISTS (SELECT 1 FROM tenants WHERE code = upper(trim(p_code))) THEN
    RAISE EXCEPTION 'code tenant déjà utilisé' USING ERRCODE = '23505';
  END IF;

  INSERT INTO tenants (code, name, country, base_currency, status, config, created_by)
  VALUES (upper(trim(p_code)), p_name, upper(trim(p_country)), upper(trim(p_currency)),
          'essai', p_config, p_created_by)
  RETURNING id INTO v_tenant_id;

  INSERT INTO structures (tenant_id, type, name)
  VALUES (v_tenant_id, 'siege', 'Siège social')
  RETURNING id INTO v_structure_id;

  INSERT INTO roles (tenant_id, code, name, is_template)
  SELECT v_tenant_id, code, name, false
  FROM roles WHERE tenant_id IS NULL AND is_template AND code <> 'support';

  INSERT INTO role_permissions (role_id, module, action)
  SELECT nr.id, rp.module, rp.action
  FROM roles tr
  JOIN role_permissions rp ON rp.role_id = tr.id
  JOIN roles nr ON nr.tenant_id = v_tenant_id AND nr.code = tr.code
  WHERE tr.tenant_id IS NULL AND tr.is_template;

  SELECT count(*) INTO v_roles FROM roles WHERE tenant_id = v_tenant_id;

  -- 3bis. Plan comptable SYSCOHADA + compte bancaire par défaut (BUG-1-001).
  v_accounts := app_seed_chart_of_accounts(v_tenant_id);

  INSERT INTO users (tenant_id, structure_id, level, email, first_name, last_name, password_hash, status, created_by)
  VALUES (v_tenant_id, v_structure_id, 'operateur', lower(trim(p_admin_email)),
          trim(p_admin_first_name), trim(p_admin_last_name),
          p_admin_password_hash, 'actif', p_created_by)
  RETURNING id INTO v_admin_id;

  INSERT INTO user_roles (user_id, role_id)
  SELECT v_admin_id, id FROM roles WHERE tenant_id = v_tenant_id AND code = 'super_admin';

  INSERT INTO products (tenant_id, code, name, type, currencies, status)
  VALUES
    (v_tenant_id, 'MCI', 'Micro-crédit individuel', 'credit_individuel', ARRAY['XOF'], 'actif'),
    (v_tenant_id, 'EPN', 'Épargne nanoprog', 'epargne', ARRAY['XOF'], 'actif'),
    (v_tenant_id, 'TON', 'Tontine solidaire', 'tontine', ARRAY['XOF'], 'actif')
  ON CONFLICT DO NOTHING;

  SELECT count(*) INTO v_products FROM products WHERE tenant_id = v_tenant_id;

  INSERT INTO tenant_wizard_steps (tenant_id, step_key, status)
  SELECT v_tenant_id, s.key, 'a_faire'
  FROM (VALUES
    ('identite_localisation'), ('devises_langues'), ('structure_organisationnelle'),
    ('profils_roles'), ('catalogue_produits'), ('parametres_financiers'),
    ('integrations'), ('branding'), ('utilisateurs_initiaux'), ('import_donnees')
  ) AS s(key)
  ON CONFLICT DO NOTHING;

  -- Feature flags par défaut (config du tenant, activables en self-service).
  INSERT INTO tenant_feature_flags (tenant_id, flag_key, enabled)
  SELECT v_tenant_id, f.k, f.v
  FROM (VALUES
    ('multi_devises', true), ('multi_langues', true),
    ('mobile_money', true), ('hors_ligne', true), ('audit_complet', true)
  ) AS f(k, v);

  PERFORM app_audit(
    v_tenant_id, p_created_by, 'platform.tenant_created', 'tenants', v_tenant_id,
    NULL, NULL, NULL,
    jsonb_build_object('code', upper(trim(p_code)), 'name', p_name, 'admin_email', lower(trim(p_admin_email)))
  );

  RETURN jsonb_build_object(
    'tenant_id', v_tenant_id, 'code', upper(trim(p_code)), 'structure_id', v_structure_id, 'admin_user_id', v_admin_id,
    'roles', v_roles, 'products', v_products, 'accounts', v_accounts
  );
END;
$$;

GRANT EXECUTE ON FUNCTION app_platform_create_tenant(uuid, varchar, varchar, char, char, varchar, varchar, varchar, varchar, jsonb) TO asuka_app;
