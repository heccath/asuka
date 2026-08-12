-- =============================================================================
-- asuka — Migration 0007_rbac_user_roles : rattachement des utilisateurs aux
-- rôles (SP2-T3 — menu dynamique par permissions, actors.md §5-6).
--
-- Le RBAC (0001/0003) définissait rôles + permissions, mais AUCUN mécanisme ne
-- rattachait un utilisateur à un ou plusieurs rôles. Cette migration :
--   1. user_roles : table de liaison user ↔ rôle (PK composite) ;
--   2. RLS : hérite du scopage de `users` (parent direct, lui-même scopé) ;
--   3. app_user_permissions(user_id) : permissions effectives d'un utilisateur,
--      avec héritage de rôle via roles.parent_id (transitivité) — consommée par
--      le service « moi / menu » de l'API (SP2-T3).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. user_roles — liaison user ↔ rôle (un user peut avoir plusieurs rôles)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_roles (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, role_id)
);

CREATE INDEX IF NOT EXISTS idx_user_roles_role ON user_roles (role_id);

-- ---------------------------------------------------------------------------
-- 2. RLS — scopée via le parent users (lui-même scopé tenant/structure) :
--    un utilisateur ne rattache que des utilisateurs qu'il peut voir.
-- ---------------------------------------------------------------------------
ALTER TABLE user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_roles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON user_roles;
CREATE POLICY tenant_isolation ON user_roles
  USING (EXISTS (SELECT 1 FROM users u WHERE u.id = user_roles.user_id))
  WITH CHECK (EXISTS (SELECT 1 FROM users u WHERE u.id = user_roles.user_id));

-- ---------------------------------------------------------------------------
-- 3. app_user_permissions — permissions effectives (rôles directs + héritage)
--    SECURITY DEFINER : la lecture de user_roles/role_permissions ne doit pas
--    être limitée par le scopage de l'appelant (l'identité est passée en
--    paramètre — le rôle de migration est le propriétaire, les données restent
--    tenantes, aucun élévation de privilège).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_user_permissions(p_user_id uuid)
RETURNS TABLE (module varchar, action varchar)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH RECURSIVE user_role_tree AS (
    -- rôles directs de l'utilisateur (avec parent_id pour la remontée)
    SELECT r.id AS role_id, r.parent_id, ARRAY[r.id] AS path
    FROM user_roles ur
    JOIN roles r ON r.id = ur.role_id
    WHERE ur.user_id = p_user_id
    UNION ALL
    -- remontée vers les parents : r.id = t.parent_id — un rôle enfant hérite
    -- des permissions de son parent (transitivité, ex. « agent » hérite du socle).
    -- Garde anti-cycle : on n'emprunte jamais un rôle déjà visité (path).
    SELECT r.id, r.parent_id, t.path || r.id
    FROM roles r
    JOIN user_role_tree t ON r.id = t.parent_id
    WHERE NOT r.id = ANY(t.path)
  )
  SELECT DISTINCT rp.module, rp.action
  FROM user_role_tree t
  JOIN role_permissions rp ON rp.role_id = t.role_id
  ORDER BY rp.module, rp.action;
$$;

-- =============================================================================
-- NOTES
--  * user_roles est une table de liaison : insérée côté admin/RBAC (routes
--    « Utilisateurs »), jamais exposée telle quelle à l'API publique.
--  * Le menu dynamique (SP2-T3) est un reflet SERVEUR de app_user_permissions :
--    le client ne fait qu'afficher ce que l'API renvoie (actors.md §6.1).
--  * Perf : rôles directs → jointure simple ; l'héritage ne s'applique qu'aux
--    rôles qui déclarent parent_id (aucun en seed 0002 — coût nul en pratique).
-- =============================================================================
