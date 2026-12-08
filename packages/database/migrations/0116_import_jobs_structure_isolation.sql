-- BUG B27 (campagne de recette) : `import_jobs` n'avait aucune colonne
-- `structure_id` et sa policy RLS, nommée « structure_isolation », était en
-- réalité `USING (true)` — un trompe-l'œil qui ne filtrait rien. L'historique
-- complet des imports (toutes agences confondues), y compris le rapport
-- d'erreurs qui peut porter des données personnelles des lignes en échec,
-- était visible par n'importe quel acteur habilité à lire les imports, quelle
-- que soit son agence.
--
-- Le chemin de lecture (`imports/service.ts`) passe par Prisma, qui ne voit
-- jamais le contexte RLS (voir db/prisma-client.ts) — la policy seule ne
-- suffit donc pas à elle seule à isoler ce module ; elle reste posée ici par
-- cohérence avec les autres tables métier et pour tout futur accès via
-- Drizzle, mais le filtrage réel est fait en application (imports/service.ts).
ALTER TABLE import_jobs ADD COLUMN structure_id uuid REFERENCES structures(id);
CREATE INDEX idx_import_jobs_structure_id ON import_jobs (structure_id);

DROP POLICY IF EXISTS structure_isolation ON import_jobs;
CREATE POLICY structure_isolation ON import_jobs
  USING (
    app_current_structure() IS NULL
    OR structure_id IS NULL
    OR structure_id = ANY (app_visible_structures())
  )
  WITH CHECK (
    app_current_structure() IS NULL
    OR structure_id IS NULL
    OR structure_id = ANY (app_visible_structures())
  );
