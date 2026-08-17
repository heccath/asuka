-- =============================================================================
-- Migration 0027 : module « remboursements » (menu + permissions)
--
-- Le back-office /bo/remboursements n'était accessible qu'en mode démo :
-- la permission « remboursements » n'existait pas et le menu serveur ne
-- proposait pas l'entrée. On ajoute :
--   remboursements.lire / remboursements.executer au rôle dg + agent (DEMO)
-- (le menu serveur — me.controller MENU_DEFINITION — est mis à jour en code).
-- =============================================================================

INSERT INTO role_permissions (role_id, module, action)
SELECT r.id, p.module, p.action
FROM roles r
JOIN tenants t ON t.id = r.tenant_id
CROSS JOIN (VALUES
  ('remboursements', 'lire'),
  ('remboursements', 'executer')
) AS p(module, action)
WHERE t.code = 'DEMO' AND r.code IN ('dg', 'agent')
ON CONFLICT (role_id, module, action) DO NOTHING;
