-- =============================================================================
-- Migration 0014 : onboarding opérateur (SP16, US-P-01 → 06, multi-tenant.md §3.2)
--   1. tenant_wizard_steps : progression du wizard 10 étapes (sauvegardable et
--      reprenable — états ✓/⏳/○ persistés, multi-tenant.md §3.2).
--   2. Rôles templates PLATEFORME (tenant_id NULL, is_template=true) : le
--      référentiel des profils pré-configurés (US-P-05, actors.md §9.4) cloné
--      dans chaque nouveau tenant par app_platform_create_tenant.
--   3. Fonctions SECURITY DEFINER (pattern app_audit / app_user_permissions :
--      le rôle de migration est propriétaire, les données restent tenantes,
--      aucun élévation de privilège) pour les opérations trans-tenant du
--      super admin plateforme — la RLS FORCE rendant les tables invisibles à
--      un utilisateur sans tenant (app_current_tenant() = NULL).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Progression du wizard (données tenantes, RLS 0002)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tenant_wizard_steps (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  step_key     VARCHAR(40) NOT NULL,
  status       VARCHAR(12) NOT NULL DEFAULT 'a_faire',  -- a_faire / en_cours / fait
  data         JSONB NOT NULL DEFAULT '{}',             -- contenu de l'étape (devises, structures, produits…)
  completed_at timestamptz,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, step_key)
);

CREATE INDEX IF NOT EXISTS idx_tenant_wizard_tenant ON tenant_wizard_steps (tenant_id);

-- RLS : isolation par tenant (policy 0002 — app_current_tenant).
ALTER TABLE tenant_wizard_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_wizard_steps FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
  EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON tenant_wizard_steps');
  EXECUTE format(
    'CREATE POLICY tenant_isolation ON tenant_wizard_steps
     USING (tenant_id = app_current_tenant())
     WITH CHECK (tenant_id = app_current_tenant())'
  );
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON tenant_wizard_steps TO asuka_app;

-- ---------------------------------------------------------------------------
-- 2. Rôles templates plateforme (référentiel US-P-05) + matrice RBAC
-- ---------------------------------------------------------------------------
INSERT INTO roles (tenant_id, code, name, is_template)
SELECT NULL, r.code, r.name, true
FROM (VALUES
  ('super_admin',  'Administrateur plateforme'),
  ('dg',           'Directeur général'),
  ('risques',      'Risques & conformité'),
  ('comptable',    'Comptable'),
  ('caissier',     'Caissier'),
  ('comite',       'Comité de crédit'),
  ('agent',        'Agent de terrain'),
  ('recouvrement', 'Agent de recouvrement')
) AS r(code, name)
WHERE NOT EXISTS (SELECT 1 FROM roles WHERE tenant_id IS NULL AND code = r.code);

-- Matrice de permissions des templates (miroir du seed 0003, tenante DEMO).
-- super_admin : tous les modules × toutes les actions.
INSERT INTO role_permissions (role_id, module, action)
SELECT t.id, m.module, a.action
FROM roles t
CROSS JOIN (VALUES
  ('tableau_de_bord'), ('prospects'), ('clients'), ('demandes'), ('credits'),
  ('groupes'), ('tontines'), ('epargne'), ('caisse'), ('comptabilite'),
  ('reporting'), ('parametrage'), ('utilisateurs'), ('notifications'), ('recouvrement')
) AS m(module)
CROSS JOIN (VALUES
  ('lire'), ('creer'), ('modifier'), ('supprimer'), ('approuver'),
  ('executer'), ('exporter'), ('configurer'), ('evaluer'), ('decider'),
  ('octroyer'), ('ouvrir'), ('encaisser'), ('transferer'), ('cloturer')
) AS a(action)
WHERE t.tenant_id IS NULL AND t.code = 'super_admin'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- dg — direction générale
INSERT INTO role_permissions (role_id, module, action)
SELECT t.id, p.module, p.action
FROM roles t
CROSS JOIN (VALUES
  ('tableau_de_bord','lire'), ('tableau_de_bord','exporter'),
  ('prospects','lire'),
  ('clients','lire'), ('clients','exporter'),
  ('demandes','lire'), ('demandes','approuver'),
  -- BUG-3-001 (recette 3) : la décision de crédit et le vote comité passent
  -- par le gate `credits.decider` (US-C-20/21) — `credits.approuver` n'est
  -- exploité par aucune route. Le DG décide, donc il lui faut `decider`.
  ('credits','lire'), ('credits','approuver'), ('credits','decider'),
  ('credits','exporter'),
  ('groupes','lire'), ('tontines','lire'), ('epargne','lire'),
  ('caisse','lire'), ('caisse','cloturer'),
  ('recouvrement','lire'), ('recouvrement','exporter'),
  ('comptabilite','lire'), ('comptabilite','exporter'),
  ('reporting','lire'), ('reporting','exporter'), ('reporting','configurer'),
  ('parametrage','lire'), ('parametrage','configurer'),
  ('utilisateurs','lire'), ('utilisateurs','configurer'), ('utilisateurs','approuver'),
  ('notifications','lire'), ('notifications','envoyer')
) AS p(module, action)
WHERE t.tenant_id IS NULL AND t.code = 'dg'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- risques — risques & conformité
INSERT INTO role_permissions (role_id, module, action)
SELECT t.id, p.module, p.action
FROM roles t
CROSS JOIN (VALUES
  ('tableau_de_bord','lire'), ('tableau_de_bord','exporter'),
  ('prospects','lire'),
  ('clients','lire'), ('clients','exporter'),
  ('demandes','lire'),
  ('credits','lire'), ('credits','exporter'),
  ('caisse','lire'),
  ('reporting','lire'), ('reporting','exporter'),
  ('parametrage','lire'),
  ('utilisateurs','lire')
) AS p(module, action)
WHERE t.tenant_id IS NULL AND t.code = 'risques'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- comptable — comptabilité & états financiers
INSERT INTO role_permissions (role_id, module, action)
SELECT t.id, p.module, p.action
FROM roles t
CROSS JOIN (VALUES
  ('tableau_de_bord','lire'),
  ('clients','lire'),
  ('credits','lire'),
  ('caisse','lire'),
  ('comptabilite','lire'), ('comptabilite','creer'), ('comptabilite','modifier'),
  ('comptabilite','exporter'), ('comptabilite','configurer'),
  ('reporting','lire'), ('reporting','exporter'),
  ('parametrage','lire'), ('parametrage','configurer'),
  ('utilisateurs','lire')
) AS p(module, action)
WHERE t.tenant_id IS NULL AND t.code = 'comptable'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- caissier — guichet (caisse, encaissements)
INSERT INTO role_permissions (role_id, module, action)
SELECT t.id, p.module, p.action
FROM roles t
CROSS JOIN (VALUES
  ('tableau_de_bord','lire'),
  ('prospects','lire'), ('prospects','creer'),
  ('clients','lire'), ('clients','creer'), ('clients','modifier'),
  ('credits','lire'),
  ('groupes','lire'),
  ('tontines','lire'), ('tontines','creer'),
  ('epargne','lire'), ('epargne','creer'),
  ('caisse','lire'), ('caisse','creer'), ('caisse','executer'), ('caisse','exporter'),
  ('caisse','ouvrir'), ('caisse','encaisser'), ('caisse','transferer'), ('caisse','cloturer'),
  ('notifications','lire'), ('notifications','envoyer')
) AS p(module, action)
WHERE t.tenant_id IS NULL AND t.code = 'caissier'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- comite — comité de crédit (évaluation & décision)
INSERT INTO role_permissions (role_id, module, action)
SELECT t.id, p.module, p.action
FROM roles t
CROSS JOIN (VALUES
  ('tableau_de_bord','lire'),
  ('prospects','lire'),
  ('clients','lire'),
  ('demandes','lire'), ('demandes','approuver'),
  ('credits','lire'), ('credits','evaluer'), ('credits','decider'),
  ('reporting','lire')
) AS p(module, action)
WHERE t.tenant_id IS NULL AND t.code = 'comite'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- agent — agent de terrain (prospection, encaissements hors-ligne)
INSERT INTO role_permissions (role_id, module, action)
SELECT t.id, p.module, p.action
FROM roles t
CROSS JOIN (VALUES
  ('tableau_de_bord','lire'),
  ('prospects','lire'), ('prospects','creer'), ('prospects','modifier'), ('prospects','exporter'),
  ('clients','lire'), ('clients','creer'), ('clients','modifier'), ('clients','approuver'),
  ('demandes','lire'), ('demandes','creer'),
  ('credits','lire'), ('credits','creer'), ('credits','evaluer'), ('credits','decider'), ('credits','octroyer'),
  ('recouvrement','lire'), ('recouvrement','executer'),
  ('groupes','lire'), ('groupes','creer'), ('groupes','modifier'),
  ('tontines','lire'), ('tontines','creer'), ('tontines','executer'),
  ('epargne','lire'), ('epargne','creer'), ('epargne','executer'),
  ('caisse','lire'), ('caisse','creer'), ('caisse','executer'),
  ('notifications','lire'), ('notifications','envoyer')
) AS p(module, action)
WHERE t.tenant_id IS NULL AND t.code = 'agent'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- recouvrement — contentieux & relances
INSERT INTO role_permissions (role_id, module, action)
SELECT t.id, p.module, p.action
FROM roles t
CROSS JOIN (VALUES
  ('tableau_de_bord','lire'),
  ('prospects','lire'),
  ('clients','lire'),
  ('demandes','lire'),
  ('credits','lire'), ('credits','creer'), ('credits','modifier'), ('credits','exporter'),
  ('caisse','lire'),
  ('recouvrement','lire'), ('recouvrement','executer'), ('recouvrement','exporter'),
  ('reporting','lire')
) AS p(module, action)
WHERE t.tenant_id IS NULL AND t.code = 'recouvrement'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Fonctions SECURITY DEFINER plateforme (super admin sans tenant)
-- ---------------------------------------------------------------------------

-- Vérifie que l'utilisateur est un super admin plateforme : level 'plateforme'
-- + rôle plateforme (tenant_id NULL) super_admin via user_roles.
CREATE OR REPLACE FUNCTION app_platform_is_superadmin(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM users u
    JOIN user_roles ur ON ur.user_id = u.id
    JOIN roles r ON r.id = ur.role_id
    WHERE u.id = p_user_id
      AND u.deleted_at IS NULL
      AND u.level = 'plateforme'
      AND r.tenant_id IS NULL
      AND r.code = 'super_admin'
  );
$$;

-- Permission (module, action) d'un utilisateur — fonctionne aussi pour un
-- opérateur tenante (le super admin plateforme passe par ses rôles NULL).
CREATE OR REPLACE FUNCTION app_platform_has_permission(p_user_id uuid, p_module varchar, p_action varchar)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM app_user_permissions(p_user_id)
    WHERE module = p_module AND action = p_action
  );
$$;

-- Crée un tenant complet (US-P-01) :
--   tenant 'essai' + config, structure siège, rôles clonés depuis les templates
--   plateforme, utilisateur admin (super_admin du tenant), produits standards
--   (MCI/EPN/TON), 10 étapes du wizard, feature flags par défaut.
-- Retourne un jsonb { tenant_id, code, structure_id, admin_user_id, rôles, produits, wizard }.
CREATE OR REPLACE FUNCTION app_platform_create_tenant(
  p_created_by uuid,
  p_code varchar,
  p_name varchar,
  p_country char(2),
  p_currency char(3),
  p_admin_email varchar,
  p_admin_password_hash varchar,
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
BEGIN
  IF NOT app_platform_is_superadmin(p_created_by) THEN
    RAISE EXCEPTION 'super admin plateforme requis' USING ERRCODE = '42501';
  END IF;

  -- Validation de la demande (US-P-01 : champs obligatoires pays/devise).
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

  -- 1. Tenant en essai (l'activation est une décision séparée — US-P-09).
  INSERT INTO tenants (code, name, country, base_currency, status, config, created_by)
  VALUES (upper(trim(p_code)), p_name, upper(trim(p_country)), upper(trim(p_currency)),
          'essai', p_config, p_created_by)
  RETURNING id INTO v_tenant_id;

  -- 2. Structure siège (US-P-04 : chaque structure = unité de scopage).
  INSERT INTO structures (tenant_id, type, name)
  VALUES (v_tenant_id, 'siege', 'Siège social')
  RETURNING id INTO v_structure_id;

  -- 3. Profils pré-configurés clonés (US-P-05) : rôles + permissions.
  --    Le rôle plateforme « support » (0017) n'est PAS cloné : c'est un rôle
  --    de la plateforme, pas un profil d'opérateur.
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

  -- 4. Utilisateur initial : super admin opérateur (US-P-01 « accès provisionné »).
  INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status, created_by)
  VALUES (v_tenant_id, v_structure_id, 'operateur', lower(trim(p_admin_email)),
          p_admin_password_hash, 'actif', p_created_by)
  RETURNING id INTO v_admin_id;

  INSERT INTO user_roles (user_id, role_id)
  SELECT v_admin_id, id FROM roles WHERE tenant_id = v_tenant_id AND code = 'super_admin';

  -- 5. Produits standards (US-P-06 : catalogue activable/personnalisable).
  INSERT INTO products (tenant_id, code, name, type, currencies, status)
  VALUES
    (v_tenant_id, 'MCI', 'Micro-crédit individuel', 'credit_individuel',
     ARRAY[upper(trim(p_currency))], 'actif'),
    (v_tenant_id, 'EPN', 'Épargne', 'epargne',
     ARRAY[upper(trim(p_currency))], 'actif'),
    (v_tenant_id, 'TON', 'Tontine', 'tontine',
     ARRAY[upper(trim(p_currency))], 'actif');

  INSERT INTO product_parameters (product_id, key, value)
  SELECT p.id, kv.key, to_jsonb(kv.value)
  FROM products p
  CROSS JOIN (VALUES
    ('montant_min','25000'), ('montant_max','5000000'),
    ('duree_min','1'), ('duree_max','24'),
    ('taux_mode','decroissant'), ('taux_mensuel','0.03'),
    ('amortissement','constant'), ('epargne_prealable','0.05'),
    ('apport_reechelonnement','0.10')
  ) AS kv(key, value)
  WHERE p.tenant_id = v_tenant_id AND p.code = 'MCI'
  ON CONFLICT (product_id, key) DO NOTHING;

  INSERT INTO product_fees (product_id, fee_type, mode, value, imputation)
  SELECT p.id, f.fee_type, f.mode, f.value, f.imputation
  FROM products p
  CROSS JOIN (VALUES
    ('dossier','forfait',5000,'client'),
    ('assurance','pourcentage',0.01,'client'),
    ('penalite_retard','pourcentage',0.02,'client')
  ) AS f(fee_type, mode, value, imputation)
  WHERE p.tenant_id = v_tenant_id AND p.code = 'MCI'
  ON CONFLICT (product_id, fee_type) DO NOTHING;

  SELECT count(*) INTO v_products FROM products WHERE tenant_id = v_tenant_id;

  -- 6. Les 10 étapes du wizard (multi-tenant.md §3.2).
  INSERT INTO tenant_wizard_steps (tenant_id, step_key, status)
  SELECT v_tenant_id, s.key, 'a_faire'
  FROM (VALUES
    ('identite_localisation'), ('devises_langues'), ('structure_organisationnelle'),
    ('profils_roles'), ('catalogue_produits'), ('parametres_financiers'),
    ('integrations'), ('branding'), ('utilisateurs_initiaux'), ('import_donnees')
  ) AS s(key);

  -- 7. Feature flags par défaut (config du tenant, activables en self-service).
  INSERT INTO tenant_feature_flags (tenant_id, flag_key, enabled)
  SELECT v_tenant_id, f.k, f.v
  FROM (VALUES
    ('multi_devises', true), ('multi_langues', true),
    ('mobile_money', true), ('hors_ligne', true), ('audit_complet', true)
  ) AS f(k, v);

  -- Audit (app_audit est SECURITY DEFINER : écrit possible sans tenant posé).
  PERFORM app_audit(
    v_tenant_id, p_created_by, 'onboarding.tenant_created', 'tenant', v_tenant_id, NULL,
    NULL, NULL, jsonb_build_object('code', upper(trim(p_code)), 'admin', p_admin_email)
  );

  RETURN jsonb_build_object(
    'tenant_id', v_tenant_id,
    'code', upper(trim(p_code)),
    'structure_id', v_structure_id,
    'admin_user_id', v_admin_id,
    'roles', v_roles,
    'products', v_products
  );
END;
$$;

-- Liste des tenants (console plateforme). Retourne jsonb[].
CREATE OR REPLACE FUNCTION app_platform_list_tenants(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenants jsonb;
BEGIN
  IF NOT app_platform_is_superadmin(p_user_id) THEN
    RAISE EXCEPTION 'super admin plateforme requis' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(jsonb_agg(row_to_json(t)::jsonb ORDER BY t.created_at DESC), '[]'::jsonb)
  INTO v_tenants
  FROM (
    SELECT tn.id, tn.code, tn.name, tn.country, tn.base_currency, tn.status,
           tn.created_at,
           (SELECT count(*) FROM tenant_wizard_steps w
            WHERE w.tenant_id = tn.id AND w.status = 'fait') AS wizard_done,
           (SELECT count(*) FROM tenant_wizard_steps w WHERE w.tenant_id = tn.id) AS wizard_total
    FROM tenants tn
    WHERE tn.deleted_at IS NULL
  ) t;

  RETURN v_tenants;
END;
$$;

-- Détail d'un tenant (structure, wizard, produits) — super admin plateforme.
CREATE OR REPLACE FUNCTION app_platform_get_tenant(p_user_id uuid, p_tenant_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant jsonb;
BEGIN
  IF NOT app_platform_is_superadmin(p_user_id) THEN
    RAISE EXCEPTION 'super admin plateforme requis' USING ERRCODE = '42501';
  END IF;

  SELECT to_jsonb(t) INTO v_tenant
  FROM (
    SELECT tn.*,
      (SELECT jsonb_agg(s) FROM (
         SELECT id, parent_id, type, name, zone FROM structures
         WHERE tenant_id = tn.id AND deleted_at IS NULL ORDER BY type, name
       ) s) AS structures,
      (SELECT jsonb_agg(w ORDER BY array_position(
            ARRAY['identite_localisation','devises_langues','structure_organisationnelle',
                  'profils_roles','catalogue_produits','parametres_financiers',
                  'integrations','branding','utilisateurs_initiaux','import_donnees'],
            w.step_key))
       FROM (SELECT step_key, status, data, completed_at FROM tenant_wizard_steps
             WHERE tenant_id = tn.id) w) AS wizard,
      (SELECT jsonb_agg(p) FROM (
         SELECT id, code, name, type, status FROM products
         WHERE tenant_id = tn.id ORDER BY code
       ) p) AS products
    FROM tenants tn
    WHERE tn.id = p_tenant_id AND tn.deleted_at IS NULL
  ) t;

  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'tenant introuvable' USING ERRCODE = 'P0002';
  END IF;

  RETURN v_tenant;
END;
$$;

-- Change le statut d'un tenant (essai → actif/suspendu/sortie — US-P-09/11).
-- Passage en production (actif) : exige un wizard de configuration COMPLET
-- (10/10 étapes faites — US-P-11, multi-tenant.md §3.1 : « tenant configuré et
-- recetté »). Les autres transitions restent libres (suspension/sortie).
CREATE OR REPLACE FUNCTION app_platform_update_tenant_status(
  p_user_id uuid, p_tenant_id uuid, p_status varchar
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant jsonb;
  v_wizard_done integer;
  v_wizard_total integer;
BEGIN
  IF NOT app_platform_is_superadmin(p_user_id) THEN
    RAISE EXCEPTION 'super admin plateforme requis' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('essai', 'actif', 'suspendu', 'sortie') THEN
    RAISE EXCEPTION 'statut invalide' USING ERRCODE = '22023';
  END IF;

  IF p_status = 'actif' THEN
    SELECT count(*) FILTER (WHERE status = 'fait'), count(*)
    INTO v_wizard_done, v_wizard_total
    FROM tenant_wizard_steps WHERE tenant_id = p_tenant_id;
    IF v_wizard_total <> 10 OR v_wizard_done <> 10 THEN
      RAISE EXCEPTION 'wizard incomplet (%%/10 étapes faites) — configurer le tenant avant la mise en production'
        USING ERRCODE = '22023',
              DETAIL = 'Mise en production refusée (US-P-11) : compléter les 10 étapes du wizard.';
    END IF;
  END IF;

  UPDATE tenants
  SET status = p_status::tenant_status, updated_at = now(), updated_by = p_user_id
  WHERE id = p_tenant_id AND deleted_at IS NULL
  RETURNING to_jsonb(tenants) INTO v_tenant;

  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'tenant introuvable' USING ERRCODE = 'P0002';
  END IF;

  PERFORM app_audit(
    p_tenant_id, p_user_id, 'onboarding.tenant_status', 'tenant', p_tenant_id, NULL,
    NULL, NULL, jsonb_build_object('status', p_status)
  );

  RETURN v_tenant;
END;
$$;

-- Liste les étapes du wizard d'un tenant.
-- Accessible au super admin plateforme OU à un opérateur DU tenant
-- (permission parametrage.configurer + appartenance vérifiée — US-P-02).
CREATE OR REPLACE FUNCTION app_platform_wizard_list(p_user_id uuid, p_tenant_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_steps jsonb;
BEGIN
  IF NOT app_platform_is_superadmin(p_user_id)
     AND NOT (app_platform_has_permission(p_user_id, 'parametrage', 'configurer')
              AND EXISTS (
                SELECT 1 FROM users u
                WHERE u.id = p_user_id AND u.tenant_id = p_tenant_id AND u.deleted_at IS NULL
              )) THEN
    RAISE EXCEPTION 'permission parametrage.configurer requise' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_agg(w ORDER BY array_position(
           ARRAY['identite_localisation','devises_langues','structure_organisationnelle',
                 'profils_roles','catalogue_produits','parametres_financiers',
                 'integrations','branding','utilisateurs_initiaux','import_donnees'],
           w.step_key))
  INTO v_steps
  FROM (SELECT step_key, status, data, completed_at, updated_at
        FROM tenant_wizard_steps WHERE tenant_id = p_tenant_id) w;

  RETURN coalesce(v_steps, '[]'::jsonb);
END;
$$;

-- Enregistre la progression d'une étape du wizard (upsert — reprenable).
CREATE OR REPLACE FUNCTION app_platform_wizard_upsert(
  p_user_id uuid, p_tenant_id uuid, p_step_key varchar,
  p_status varchar, p_data jsonb DEFAULT '{}'
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row jsonb;
BEGIN
  IF NOT app_platform_is_superadmin(p_user_id)
     AND NOT (app_platform_has_permission(p_user_id, 'parametrage', 'configurer')
              AND EXISTS (
                SELECT 1 FROM users u
                WHERE u.id = p_user_id AND u.tenant_id = p_tenant_id AND u.deleted_at IS NULL
              )) THEN
    RAISE EXCEPTION 'permission parametrage.configurer requise' USING ERRCODE = '42501';
  END IF;
  IF p_step_key NOT IN (
       'identite_localisation', 'devises_langues', 'structure_organisationnelle',
       'profils_roles', 'catalogue_produits', 'parametres_financiers',
       'integrations', 'branding', 'utilisateurs_initiaux', 'import_donnees') THEN
    RAISE EXCEPTION 'étape de wizard inconnue' USING ERRCODE = '22023';
  END IF;
  IF p_status NOT IN ('a_faire', 'en_cours', 'fait') THEN
    RAISE EXCEPTION 'statut d''étape invalide' USING ERRCODE = '22023';
  END IF;

  INSERT INTO tenant_wizard_steps (tenant_id, step_key, status, data, completed_at, updated_at)
  VALUES (p_tenant_id, p_step_key, p_status, p_data,
          CASE WHEN p_status = 'fait' THEN now() END, now())
  ON CONFLICT (tenant_id, step_key) DO UPDATE SET
    status = EXCLUDED.status,
    data   = EXCLUDED.data,
    completed_at = CASE WHEN EXCLUDED.status = 'fait' THEN now() END,
    updated_at = now()
  RETURNING to_jsonb(tenant_wizard_steps) INTO v_row;

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION app_platform_is_superadmin(uuid) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_has_permission(uuid, varchar, varchar) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_create_tenant(uuid, varchar, varchar, char, char, varchar, varchar, jsonb) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_list_tenants(uuid) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_get_tenant(uuid, uuid) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_update_tenant_status(uuid, uuid, varchar) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_wizard_list(uuid, uuid) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_platform_wizard_upsert(uuid, uuid, varchar, varchar, jsonb) TO asuka_app;
