-- BUG B19 (campagne de recette) : poser une structure dans le sélecteur de
-- périmètre de consultation (« Toutes les agences » → une agence précise)
-- cassait la session d'un acteur sans structure propre (`super_admin`,
-- `system` : `users.structure_id` NULL) — `GET /api/v1/me` échouait en
-- boucle (403) car la policy RLS sur `users` ne couvre jamais une ligne à
-- `structure_id` NULL via `structure_id = ANY(app_visible_structures())`
-- (NULL = ANY(...) n'est jamais vrai en SQL), pas même la ligne de
-- l'acteur CONNECTÉ lui-même une fois une structure posée. `AuthGate`
-- basculait alors silencieusement en repli démo (bug de robustesse
-- distinct, corrigé côté web).
--
-- Une session doit toujours pouvoir lire SA PROPRE ligne, quel que soit le
-- périmètre posé.
DROP POLICY IF EXISTS structure_isolation ON users;
CREATE POLICY structure_isolation ON users
  USING (
    app_current_structure() IS NULL
    OR id = app_current_user()
    OR structure_id = ANY (app_visible_structures())
  )
  WITH CHECK (
    app_current_structure() IS NULL
    OR id = app_current_user()
    OR structure_id = ANY (app_visible_structures())
  );
