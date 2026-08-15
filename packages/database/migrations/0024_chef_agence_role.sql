-- =============================================================================
-- Migration 0024 : rôle chef_agence (S5.3 — plan-structures-agences.md)
--
-- Synchronise les bases existantes avec les seeds 0002/0003 : le rôle
-- chef_agence (template DEMO) + sa matrice de permissions. Le périmètre du
-- chef d'agence est imposé par la RLS de la migration 0005 (sous-arbre de sa
-- structure) — pas de paramétrage (configurer) : création/fermeture d'agence
-- reste un acte de DG.
-- =============================================================================

INSERT INTO roles (tenant_id, code, name, is_template)
SELECT t.id, 'chef_agence', 'Chef d’agence', true
FROM tenants t
WHERE t.code = 'DEMO'
ON CONFLICT (tenant_id, code) DO NOTHING;

INSERT INTO role_permissions (role_id, module, action)
SELECT r.id, p.module, p.action
FROM roles r
JOIN tenants t ON t.id = r.tenant_id
CROSS JOIN (VALUES
  ('tableau_de_bord','lire'),
  ('prospects','lire'), ('prospects','creer'), ('prospects','modifier'),
  ('clients','lire'), ('clients','creer'), ('clients','modifier'),
  ('demandes','lire'), ('demandes','creer'),
  ('credits','lire'), ('credits','creer'), ('credits','evaluer'), ('credits','decider'),
  ('groupes','lire'), ('groupes','creer'), ('groupes','modifier'),
  ('tontines','lire'), ('tontines','creer'), ('tontines','executer'),
  ('epargne','lire'), ('epargne','creer'), ('epargne','executer'),
  ('caisse','lire'), ('caisse','creer'), ('caisse','executer'),
  ('recouvrement','lire'), ('recouvrement','executer'),
  ('parametrage','lire'),
  ('utilisateurs','lire'),
  ('notifications','lire'), ('notifications','envoyer')
) AS p(module, action)
WHERE t.code = 'DEMO' AND r.code = 'chef_agence'
ON CONFLICT (role_id, module, action) DO NOTHING;
