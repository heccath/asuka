-- =============================================================================
-- Seed 0013 : correction de `caisse.creer` (DEC-A9, docs/decisions-phase1.md)
--
-- LE DÉFAUT CORRIGÉ
--   Le seed 0012 accorde `caisse.creer` au `caissier`, alors que
--   `apps/api/src/cash/cash.controller.ts` documente cette route comme
--   réservée au DG (« Création d'une caisse rattachée à une agence —
--   caisse.creer (DG) »). Le `dg` lui-même n'avait PAS cette permission.
--   Conséquence observée en recette (A9) : un caissier pouvait créer une
--   caisse (201), contrairement à l'intention documentée du contrôleur, et
--   sans pouvoir ensuite la supprimer depuis l'écran.
--
-- DÉCISION (DEC-A9) : créer une caisse est un acte d'organisation de
-- l'agence (rattachement à une structure, plafonds), pas un acte quotidien
-- de guichet. Seul le `dg` le fait.
--
-- Comme pour le seed 0012 (cf. son §4), on NE MODIFIE PAS le seed 0012 déjà
-- appliqué : on corrige par l'avant, dans un seed séparé, idempotent.
-- =============================================================================

DELETE FROM role_permissions
 WHERE role_id = (SELECT id FROM roles WHERE code = 'caissier')
   AND module = 'caisse' AND action = 'creer';

INSERT INTO role_permissions (role_id, module, action)
SELECT id, 'caisse', 'creer' FROM roles WHERE code = 'dg'
ON CONFLICT (role_id, module, action) DO NOTHING;

DO $$
DECLARE
  v_caissier_creer INT;
  v_dg_creer INT;
BEGIN
  SELECT count(*) INTO v_caissier_creer FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
   WHERE r.code = 'caissier' AND rp.module = 'caisse' AND rp.action = 'creer';
  SELECT count(*) INTO v_dg_creer FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
   WHERE r.code = 'dg' AND rp.module = 'caisse' AND rp.action = 'creer';
  IF v_caissier_creer > 0 THEN
    RAISE EXCEPTION 'DEC-A9 : le caissier détient encore caisse.creer';
  END IF;
  IF v_dg_creer <> 1 THEN
    RAISE EXCEPTION 'DEC-A9 : le dg ne détient pas caisse.creer (attendu 1, trouvé %)', v_dg_creer;
  END IF;
  RAISE NOTICE 'DEC-A9 OK : caisse.creer réservé au dg';
END $$;
