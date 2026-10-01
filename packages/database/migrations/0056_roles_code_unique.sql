-- ============================================================================
-- 0056 — `roles.code` redevient UNIQUE (suite de 0052, ADR-007)
--
-- La contrainte d'origine était `UNIQUE (tenant_id, code)` : un même code de
-- rôle pouvait exister chez plusieurs opérateurs. La suppression de
-- `tenant_id` (0052, `DROP COLUMN ... CASCADE`) a emporté la contrainte, et
-- `roles.code` est devenue libre.
--
-- Effet observé : deux suites de test tournées en parallèle pouvaient créer
-- chacune un rôle `super_admin`, et les requêtes `WHERE code = 'super_admin'`
-- (attribution des rôles, contrôle d'accès à l'impersonation) devenaient
-- ambiguës.
--
-- Il n'y a plus qu'un opérateur : `code` doit être unique. On déduplique
-- d'abord en gardant le plus ancien rôle de chaque code — les tables
-- pivotées sont purgées pour ne pas laisser de références orphelines.
-- ============================================================================

-- PostgreSQL n'a pas d'agrégat MIN() sur uuid : on garde le rôle le plus
-- ancien de chaque code via DISTINCT ON (trié par id, qui est un uuid
-- comparable).
CREATE TEMP TABLE _roles_keep ON COMMIT DROP AS
SELECT DISTINCT ON (code) id FROM roles ORDER BY code, id;

DELETE FROM user_roles WHERE role_id IN (SELECT id FROM roles EXCEPT SELECT id FROM _roles_keep);
DELETE FROM role_permissions WHERE role_id IN (SELECT id FROM roles EXCEPT SELECT id FROM _roles_keep);
DELETE FROM role_delegations WHERE role_id IN (SELECT id FROM roles EXCEPT SELECT id FROM _roles_keep);
DELETE FROM roles WHERE id IN (SELECT id FROM roles EXCEPT SELECT id FROM _roles_keep);

ALTER TABLE roles ADD CONSTRAINT roles_code_key UNIQUE (code);
