-- BUG B21 (campagne de recette) : toute agence/point de service créé avant
-- le correctif applicatif de `createStructure()` a pu être inséré avec
-- `parent_id` NULL (cf. apps/api/src/structures/service.ts). Rattache
-- rétroactivement toute structure non-siège orpheline au siège de
-- l'opérateur (opérateur unique, ADR-007 — un seul siège par base).
UPDATE structures
   SET parent_id = (SELECT id FROM structures WHERE type = 'siege' AND deleted_at IS NULL ORDER BY created_at LIMIT 1)
 WHERE type IN ('agence', 'point_de_service')
   AND parent_id IS NULL
   AND deleted_at IS NULL
   AND id <> (SELECT id FROM structures WHERE type = 'siege' AND deleted_at IS NULL ORDER BY created_at LIMIT 1);
