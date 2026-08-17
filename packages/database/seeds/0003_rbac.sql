-- =============================================================================
-- Seed 0003 : matrice de permissions RBAC (US-P-05, actors.md §5)
-- Modules : tableau_de_bord, prospects, clients, demandes, credits, groupes,
--           tontines, epargne, caisse, comptabilite, reporting, parametrage,
--           utilisateurs, notifications
-- Actions : lire, creer, modifier, supprimer, approuver, executer, exporter,
--           configurer, envoyer
-- Idempotent (ON CONFLICT DO NOTHING). Tenant DEMO.
-- =============================================================================

-- 1. super_admin — tous les modules, toutes les actions (console plateforme)
INSERT INTO role_permissions (role_id, module, action)
SELECT r.id, m.module, a.action
FROM roles r
JOIN tenants t ON t.id = r.tenant_id
CROSS JOIN (VALUES
  ('tableau_de_bord'), ('prospects'), ('clients'), ('demandes'), ('credits'),
  ('groupes'), ('tontines'), ('epargne'), ('caisse'), ('comptabilite'),
  ('reporting'), ('parametrage'), ('utilisateurs'), ('notifications'), ('roles')
) AS m(module)
CROSS JOIN (VALUES
  ('lire'), ('creer'), ('modifier'), ('supprimer'), ('approuver'),
  ('executer'), ('exporter'), ('configurer'), ('evaluer'), ('decider'),
  ('octroyer'), ('ouvrir'), ('encaisser'), ('transferer'), ('cloturer')
) AS a(action)
WHERE t.code = 'DEMO' AND r.code = 'super_admin'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- 2. dg — direction générale
INSERT INTO role_permissions (role_id, module, action)
SELECT r.id, p.module, p.action
FROM roles r
JOIN tenants t ON t.id = r.tenant_id
CROSS JOIN (VALUES
  ('tableau_de_bord','lire'), ('tableau_de_bord','exporter'),
  ('prospects','lire'),
  ('clients','lire'), ('clients','exporter'),
  ('demandes','lire'), ('demandes','approuver'),
  ('credits','lire'), ('credits','approuver'), ('credits','exporter'),
  ('remboursements','lire'), ('remboursements','executer'),
  ('groupes','lire'), ('tontines','lire'), ('epargne','lire'),
  ('caisse','lire'), ('caisse','cloturer'), ('caisse','creer'),
  ('recouvrement','lire'), ('recouvrement','exporter'),
  ('comptabilite','lire'), ('comptabilite','exporter'),
  ('reporting','lire'), ('reporting','exporter'), ('reporting','configurer'),
  ('parametrage','lire'), ('parametrage','configurer'),
  ('utilisateurs','lire'), ('utilisateurs','configurer'),
  ('roles','lire'), ('roles','creer'), ('roles','modifier'),
  ('notifications','lire'), ('notifications','envoyer')
) AS p(module, action)
WHERE t.code = 'DEMO' AND r.code = 'dg'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- 3. risques — risques & conformité
INSERT INTO role_permissions (role_id, module, action)
SELECT r.id, p.module, p.action
FROM roles r
JOIN tenants t ON t.id = r.tenant_id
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
WHERE t.code = 'DEMO' AND r.code = 'risques'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- 4. comptable — comptabilité & états financiers
INSERT INTO role_permissions (role_id, module, action)
SELECT r.id, p.module, p.action
FROM roles r
JOIN tenants t ON t.id = r.tenant_id
CROSS JOIN (VALUES
  ('tableau_de_bord','lire'),
  ('clients','lire'),
  ('credits','lire'),
  ('caisse','lire'),
  ('comptabilite','lire'), ('comptabilite','creer'), ('comptabilite','modifier'),
  ('comptabilite','exporter'), ('comptabilite','configurer'),
  ('reporting','lire'), ('reporting','exporter'),
  ('parametrage','lire'),
  ('utilisateurs','lire')
) AS p(module, action)
WHERE t.code = 'DEMO' AND r.code = 'comptable'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- 5. caissier — guichet (caisse, encaissements)
INSERT INTO role_permissions (role_id, module, action)
SELECT r.id, p.module, p.action
FROM roles r
JOIN tenants t ON t.id = r.tenant_id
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
WHERE t.code = 'DEMO' AND r.code = 'caissier'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- 6. comite — comité de crédit (évaluation & décision)
INSERT INTO role_permissions (role_id, module, action)
SELECT r.id, p.module, p.action
FROM roles r
JOIN tenants t ON t.id = r.tenant_id
CROSS JOIN (VALUES
  ('tableau_de_bord','lire'),
  ('prospects','lire'),
  ('clients','lire'),
  ('demandes','lire'), ('demandes','approuver'),
  ('credits','lire'), ('credits','evaluer'), ('credits','decider'),
  ('reporting','lire')
) AS p(module, action)
WHERE t.code = 'DEMO' AND r.code = 'comite'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- 7. agent — agent de terrain (prospection, encaissements hors-ligne)
INSERT INTO role_permissions (role_id, module, action)
SELECT r.id, p.module, p.action
FROM roles r
JOIN tenants t ON t.id = r.tenant_id
CROSS JOIN (VALUES
  ('tableau_de_bord','lire'),
  ('prospects','lire'), ('prospects','creer'), ('prospects','modifier'), ('prospects','exporter'),
  ('clients','lire'), ('clients','creer'), ('clients','modifier'), ('clients','approuver'),
  ('demandes','lire'), ('demandes','creer'),
  ('credits','lire'), ('credits','creer'), ('credits','evaluer'), ('credits','decider'), ('credits','octroyer'),
  ('recouvrement','lire'), ('recouvrement','executer'),
  ('remboursements','lire'), ('remboursements','executer'),
  ('groupes','lire'), ('groupes','creer'), ('groupes','modifier'),
  ('tontines','lire'), ('tontines','creer'), ('tontines','executer'),
  ('epargne','lire'), ('epargne','creer'), ('epargne','executer'),
  ('caisse','lire'), ('caisse','creer'), ('caisse','executer'),
  ('notifications','lire'), ('notifications','envoyer')
) AS p(module, action)
WHERE t.code = 'DEMO' AND r.code = 'agent'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- 8. recouvrement — contentieux & relances
INSERT INTO role_permissions (role_id, module, action)
SELECT r.id, p.module, p.action
FROM roles r
JOIN tenants t ON t.id = r.tenant_id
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
WHERE t.code = 'DEMO' AND r.code = 'recouvrement'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- 9. chef_agence — pilotage d'une agence (S5.3 — plan-structures-agences.md).
-- Le périmètre est limité à son agence par la RLS (migration 0005) ; pas de
-- parametrage.configurer (création/fermeture d'agence = DG).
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
