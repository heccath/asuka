-- 0038 : l'agence de rattachement d'un dossier client devient optionnelle.
--
-- La zone est déclarative (US-C-04) : un prospect peut être créé avant toute
-- affectation d'agence (opérateur sans agence, zone inconnue…). L'affectation
-- reste possible ensuite ; le contrôle bloquant « Aucune agence disponible »
-- est supprimé côté service.
--
-- Les policies RLS clients sont étendues (`OR structure_id IS NULL`) sur le
-- modèle de billing_line_items (0016) : un dossier non affecté reste visible
-- et insérable par tout utilisateur du tenant.

ALTER TABLE clients ALTER COLUMN structure_id DROP NOT NULL;

DROP POLICY IF EXISTS tenant_isolation ON clients;
CREATE POLICY tenant_isolation ON clients
  USING (
    tenant_id = app_current_tenant()
    AND (
      app_current_structure() IS NULL
      OR structure_id = ANY (app_visible_structures())
      OR structure_id IS NULL
    )
  )
  WITH CHECK (
    tenant_id = app_current_tenant()
    AND (
      app_current_structure() IS NULL
      OR structure_id = ANY (app_visible_structures())
      OR structure_id IS NULL
    )
  );
