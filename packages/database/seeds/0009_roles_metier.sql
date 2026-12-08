-- =============================================================================
-- Seed 0011 : création des rôles MÉTIER
--
-- BUG CORRIGÉ : sur une base neuve, `roles` ne contenait que `super_admin` et
-- `system` (seeds 0007/0035). Les rôles métier — `dg`, `agent_portail`,
-- `chef_agence`, `caissier`, `agent`, `comptable`, `agent_groups` — étaient
-- créés par la fonction `app_platform_create_role` (migrations 0014/0034),
-- appelée uniquement lors de l'onboarding d'un tenant. Le multi-tenant ayant
-- disparu (migration 0052), plus personne n'appelle cette fonction : les
-- rôles n'existaient que sur les bases upgrades, jamais sur une installation
-- neuve.
--
-- Conséquence observée : le seed 0009 (matrice des rôles métier) ne trourait
-- rien à modifier, et un déploiement neuf n'avait aucun rôle métier à
-- attribuer — impossible de créer le moindre utilisateur opérationnel.
--
-- Ce seed crée les rôles s'ils manquent. Il est idempotent et ne touche pas
-- aux permissions (celles-ci restent dans 0009).
--
-- 28/11/2026 (phase 4, decisions-phase4.md DEC-P4-roles) : `dg_cash`,
-- `dg_groups`, `dg_roles` et `dg_structures` — variantes de `dg` héritées de
-- l'ancien modèle multi-opérateurs, sans fonction propre après ADR-007 —
-- retirées de la liste créée ici. Une base déjà installée les a réellement
-- en base : la migration `0103_rbac_8_roles.sql` les réaffecte à `dg` puis
-- les supprime, UNE fois, sur ces installations ; ce seed ne les recrée plus
-- sur une base neuve.
-- =============================================================================

INSERT INTO roles (code, name, is_template)
VALUES
  ('dg',              'Directeur général',            false),
  ('agent_portail',   'Agent de terrain / portail',  false),
  ('agent_groups',    'Agent groupes',               false),
  ('chef_agence',     'Chef d’agence',              false),
  ('caissier',        'Caissier',                   false),
  ('comptable',       'Comptable',                   false),
  ('agent',           'Agent de terrain',            false)
ON CONFLICT (code) DO NOTHING;

-- Ne PAS toucher à `roles.parent_id` ici.
--
-- Le seed 0007 rattache `system` à `super_admin` pour que la racine technique
-- hérite de sa matrice. Le remettre à NULL ici annulait cet héritage et laissait
-- le rôle `system` avec 0 permission — donc un compte technique incapable de
-- faire quoi que ce soit, alors qu'il est censé être la racine du support.