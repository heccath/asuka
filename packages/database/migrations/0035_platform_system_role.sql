-- 0035_platform_system_role.sql
-- Rôle « system » : le compte racine de la plateforme. C'est le SEUL compte
-- seedé lors de la mise en production — c'est depuis lui que tous les autres
-- comptes sont créés et configurés (super admins opérateurs, support, etc.).
--   * « admin » / « super_admin » = rôle suprême d'UN opérateur (tenant) ;
--   * « system » = rôle du SYSTÈME ENTIER (plateforme, tenant_id NULL).
-- Le compte recit-pf@test.test (seed 0026) porte désormais ce rôle system.
-- SECURITY DEFINER : RLS FORCE contournée, autorisation app_platform_is_superadmin
-- (étendue ici au rôle system), audit via app_audit.

-- ---------------------------------------------------------------------------
-- 1. Rôle system (tenant_id NULL, non template — pas cloné dans les opérateurs)
-- ---------------------------------------------------------------------------
INSERT INTO roles (tenant_id, code, name, is_template)
SELECT NULL, 'system', 'Compte système', false
WHERE NOT EXISTS (SELECT 1 FROM roles WHERE tenant_id IS NULL AND code = 'system');

-- Permissions : TOUTES les permissions opérateur (référentiel RBAC 0014) ×
-- toutes les actions.
INSERT INTO role_permissions (role_id, module, action)
SELECT t.id, m.module, a.action
FROM roles t
CROSS JOIN (VALUES
  ('tableau_de_bord'), ('prospects'), ('clients'), ('demandes'), ('credits'),
  ('groupes'), ('tontines'), ('epargne'), ('caisse'), ('comptabilite'),
  ('reporting'), ('parametrage'), ('utilisateurs'), ('notifications'), ('recouvrement'),
  ('roles'), ('remboursements'), ('facturation'), ('support')
) AS m(module)
CROSS JOIN (VALUES
  ('lire'), ('creer'), ('modifier'), ('supprimer'), ('approuver'),
  ('executer'), ('exporter'), ('configurer'), ('evaluer'), ('decider'),
  ('octroyer'), ('ouvrir'), ('encaisser'), ('transferer'), ('cloturer'), ('envoyer')
) AS a(action)
WHERE t.tenant_id IS NULL AND t.code = 'system'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- Modules plateforme (console /pf) : pilotage du système.
INSERT INTO role_permissions (role_id, module, action)
SELECT t.id, m.module, a.action
FROM roles t
CROSS JOIN (VALUES
  ('onboarding'), ('billing'), ('supervision'), ('platform')
) AS m(module)
CROSS JOIN (VALUES
  ('lire'), ('creer'), ('modifier'), ('supprimer'), ('configurer'),
  ('executer'), ('exporter'), ('approuver')
) AS a(action)
WHERE t.tenant_id IS NULL AND t.code = 'system'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. Extension de app_platform_is_superadmin : accepte aussi le rôle system.
--    Le rôle system est le compte racine (seedé en prod) — il a les mêmes
--    droits que super_admin plateforme, voire plus.
-- ---------------------------------------------------------------------------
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
      AND r.code IN ('super_admin', 'system')
  );
$$;

-- ---------------------------------------------------------------------------
-- 3. Le compte system est INDÉSACTIVABLE : c'est le compte racine seedé en
--    prod, à partir duquel tous les autres comptes sont gérés. Personne ne
--    peut le désactiver (même pas lui-même). Les autres comptes plateforme
--    (super_admin, support) restent désactivables.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_platform_disable_user(
  p_operator uuid,
  p_user_id  uuid,
  p_motif    varchar
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_target users%ROWTYPE;
  v_is_system boolean;
BEGIN
  IF NOT app_platform_is_superadmin(p_operator) THEN
    RAISE EXCEPTION 'Accès console plateforme requis.' USING ERRCODE = '42501';
  END IF;
  IF p_operator = p_user_id THEN
    RAISE EXCEPTION 'Impossible de désactiver son propre compte (RG-3).' USING ERRCODE = '22023';
  END IF;
  IF p_motif IS NULL OR btrim(p_motif) = '' THEN
    RAISE EXCEPTION 'Motif de désactivation obligatoire (RG-2).' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_target FROM users WHERE id = p_user_id FOR UPDATE;
  IF v_target.id IS NULL THEN
    RAISE EXCEPTION 'Utilisateur introuvable.' USING ERRCODE = '22023';
  END IF;

  -- Le compte system (racine, seedé en prod) ne peut jamais être désactivé.
  SELECT EXISTS (
    SELECT 1 FROM user_roles ur
    JOIN roles r ON r.id = ur.role_id
    WHERE ur.user_id = p_user_id AND r.tenant_id IS NULL AND r.code = 'system'
  ) INTO v_is_system;
  IF v_is_system THEN
    RAISE EXCEPTION 'Le compte system (racine) ne peut pas être désactivé.' USING ERRCODE = '22023';
  END IF;

  -- Révocation des sessions actives (le compte ne peut plus appeler l'API).
  DELETE FROM user_sessions WHERE user_id = p_user_id;
  DELETE FROM otp_codes WHERE user_id = p_user_id;

  UPDATE users SET status = 'desactive', updated_at = now() WHERE id = p_user_id;

  PERFORM app_audit(
    v_target.tenant_id, p_operator, 'platform.user_disabled', 'user', p_user_id, NULL, NULL,
    jsonb_build_object('email', v_target.email, 'status', v_target.status),
    jsonb_build_object('motif', p_motif, 'status', 'desactive')
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Le compte seedé recit-pf@test.test porte le rôle system (idempotent).
--    Il conserve super_admin (rétrocompatibilité des tests existants).
-- ---------------------------------------------------------------------------
INSERT INTO user_roles (user_id, role_id)
SELECT u.id, r.id
FROM users u
JOIN roles r ON r.tenant_id IS NULL AND r.code = 'system'
WHERE u.email = 'recit-pf@test.test'
  AND NOT EXISTS (
    SELECT 1 FROM user_roles ur
    WHERE ur.user_id = u.id AND ur.role_id = r.id
  );