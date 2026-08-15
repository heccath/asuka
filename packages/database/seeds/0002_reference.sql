-- =============================================================================
-- Seed 0002 : rôles pré-configurés (templates US-P-05) + produit standard.
-- Idempotent (ON CONFLICT DO NOTHING). Tenant DEMO.
-- =============================================================================

INSERT INTO roles (tenant_id, code, name, is_template)
SELECT t.id, r.code, r.name, true
FROM tenants t
CROSS JOIN (VALUES
  ('dg',          'Directeur général'),
  ('risques',     'Risques & conformité'),
  ('comptable',   'Comptable'),
  ('caissier',    'Caissier'),
  ('comite',      'Comité de crédit'),
  ('agent',       'Agent de terrain'),
  ('chef_agence', 'Chef d’agence'),
  ('recouvrement','Agent de recouvrement'),
  ('super_admin', 'Administrateur plateforme')
) AS r(code, name)
WHERE t.code = 'DEMO'
ON CONFLICT (tenant_id, code) DO NOTHING;

-- Permissions minimales du rôle « caissier » (exemple — complété en Phase 0)
INSERT INTO role_permissions (role_id, module, action)
SELECT r.id, p.module, p.action
FROM roles r
JOIN tenants t ON t.id = r.tenant_id
CROSS JOIN (VALUES
  ('caisse','lire'), ('caisse','creer'), ('caisse','executer'),
  ('clients','lire'), ('clients','creer'), ('clients','modifier'),
  ('recouvrement','lire'), ('recouvrement','executer')
) AS p(module, action)
WHERE t.code = 'DEMO' AND r.code = 'caissier'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- Produit standard : micro-crédit individuel (paramètres + frais)
INSERT INTO products (tenant_id, code, name, type, currencies, status)
SELECT t.id, 'MCI', 'Micro-crédit individuel', 'credit_individuel'::product_type, '{XOF}', 'actif'::product_status
FROM tenants t WHERE t.code = 'DEMO'
ON CONFLICT (tenant_id, code) DO NOTHING;

INSERT INTO product_parameters (product_id, key, value)
SELECT p.id, kv.key, to_jsonb(kv.value)
FROM products p
JOIN tenants t ON t.id = p.tenant_id
CROSS JOIN (VALUES
  ('montant_min','25000'), ('montant_max','5000000'),
  ('duree_min','1'), ('duree_max','24'),
  ('taux_mode','decroissant'), ('taux_mensuel','0.03'),
  ('amortissement','constant'), ('epargne_prealable','0.05'),
  ('apport_reechelonnement','0.10')
) AS kv(key, value)
WHERE t.code = 'DEMO' AND p.code = 'MCI'
ON CONFLICT (product_id, key) DO NOTHING;

INSERT INTO product_fees (product_id, fee_type, mode, value, imputation)
SELECT p.id, f.fee_type, f.mode, f.value, f.imputation
FROM products p
JOIN tenants t ON t.id = p.tenant_id
CROSS JOIN (VALUES
  ('dossier','forfait',5000,'client'),
  ('assurance','pourcentage',0.01,'client'),
  ('penalite_retard','pourcentage',0.02,'client')
) AS f(fee_type, mode, value, imputation)
WHERE t.code = 'DEMO' AND p.code = 'MCI'
ON CONFLICT (product_id, fee_type) DO NOTHING;
