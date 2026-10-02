-- =============================================================================
-- Migration 0064 : `roles.configurer` au socle du `super_admin`
--
-- Contexte (audit RBAC / CH-1) :
--   Les quatre routes d'écriture de `roles.controller.ts` partageaient le gate
--   `roles.modifier`. CH-1 les sépare :
--     POST   /roles                 → roles.creer
--     PATCH  /roles/:id             → roles.modifier
--     PUT    /roles/:id/permissions → roles.configurer   ← NOUVEAU GATE
--     DELETE /roles/:id             → roles.supprimer
--
-- Problème : `roles.configurer` n'existait QUE dans le seed 0010 (l. 83),
-- qui l'accorde aux rôles MÉTIER. Le `super_admin`, dont la matrice vient du
-- seul seed 0007, n'avait donc pas cette permission : après CH-1, il se
-- serait vu refuser `PUT /roles/:id/permissions` — l'éditeur RBAC du web
-- aurait été cassé pour le seul compte censé administrer le RBAC.
--
--   Corrigé côté seed : `0007_rbac_operateur.sql` gains `roles.configurer`.
--   Cette migration rattrape les installations DÉJÀ peuplées (un seed ne
--   s'applique qu'à un `db:reset`). Elle est idempotente.
-- =============================================================================

INSERT INTO role_permissions (role_id, module, action)
SELECT r.id, 'roles', 'configurer'
  FROM roles r
 WHERE r.code IN ('super_admin', 'system')
ON CONFLICT (role_id, module, action) DO NOTHING;

-- `system` hérite de `super_admin` (0007 l. 118) : il reçoit la permission
-- par héritage, mais on l'inscrit explicitement pour que le rôle racine reste
-- lisible en base sans dépendre du graphe `parent_id`.