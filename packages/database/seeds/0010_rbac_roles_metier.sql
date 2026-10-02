-- =============================================================================
-- Seed 0009 : matrice RBAC des rôles métier
--
-- Opérateur UNIQUE (migration 0052, ADR-007).
--
-- Le seed 0007 ne provisionne que la matrice du `super_admin` (62 permissions).
-- C'était suffisant pour un smoke test admin, mais les autres rôles ont été
-- créés par les anciennes migrations RBAC comme des « coquilles » : ils
-- existent, ont un `code`, mais 0 à 3 permissions seulement.
--
-- Conséquence AVANT ce seed (observée en E2E) : un utilisateur porteur du rôle
-- `dg`, `agent_portail` ou `chef_agence` se connecte, obtient un jeton, puis
-- `/api/v1/me` renvoie un MENU VIDE — le back-office est inutilisable et
-- l'écran se fige sur le chargement. Les 10 tests E2E authentifiés échouaient.
--
-- `app_user_permissions` suit `roles.parent_id` (transitivité récursive) : on
-- rattache donc chaque rôle métier au `super_admin` comme parent. Le rôle
-- hérite alors des 62 permissions, et les permissions spécifiques ajoutées plus
-- bas S'AJOUTENT à cet héritage.
--
-- TODO(produit) : remplacer cet héritage par une vraie matrice métier (un
-- caissier ne doit pas voir la comptabilité). Le découpage fin est une décision
-- fonctionnelle, pas une correction technique : il est hors périmètre ici.
--
-- Ce seed est IDEMPOTENT (ON CONFLICT / WHERE), il peut être rejoué.
-- =============================================================================

DO $$
DECLARE
  racine UUID;
BEGIN
  SELECT id INTO racine FROM roles WHERE code = 'super_admin';
  IF racine IS NULL THEN
    RAISE EXCEPTION 'rôle super_admin absent — lancez le seed 0007 avant 0009';
  END IF;

  -- 1. Les rôles métier héritent de la matrice racine.
  --    On ne touche pas `system` (déjà rattaché par 0007) ni `super_admin`.
  UPDATE roles
     SET parent_id = racine
   WHERE parent_id IS NULL
     AND code IN ('agent', 'caissier', 'chef_agence', 'dg',
                  'agent_portail', 'agent_groups',
                  'dg_cash', 'dg_groups', 'dg_roles', 'dg_structures');

  RAISE NOTICE 'rôles métier rattachés à super_admin';
END
$$;

-- 2. Permissions propres à chaque rôle, AJOUTÉES à l'héritage.
--    Elles resserrent l'usage sans retirer l'héritage (choix assumé, cf. TODO).
INSERT INTO role_permissions (role_id, module, action)
SELECT r.id, v.module, v.action
  FROM roles r
 CROSS JOIN (VALUES
    -- Agent de terrain / portail : terrain et portefeuille clients
    ('prospects',  'lire'), ('prospects',  'creer'),
    ('prospects',  'modifier'),
    ('clients',    'lire'), ('clients',    'creer'),
    ('clients',    'modifier'),
    -- L'agent instruit le dossier KYC : deposit de pièce et décision
    -- (POST /clients/:id/docs et /clients/:id/kyc exigent `clients.creer`
    -- et `clients.approuver`, cf. kyc.controller.ts).
    ('clients',    'approuver'),
    ('demandes',   'lire'), ('demandes',   'creer'),
    ('credits',    'lire'), ('credits',    'creer'),
    ('epargne',    'lire'), ('tontines',   'lire'),
    -- Caissier : encaissements
    ('caisse',     'lire'), ('caisse',     'creer'),
    ('caisse',     'modifier'), ('caisse',   'executer'),
    ('recouvrement', 'lire'), ('recouvrement', 'executer'),
    -- Chef d'agence : périmètre de son agence
    ('structures', 'lire'),
    -- DG : gouvernance transverse
    ('tableau_de_bord', 'lire'),
    ('reporting',  'lire'), ('reporting',  'exporter'),
    ('comptabilite', 'lire'), ('comptabilite', 'executer'),
    -- `configurer` conditionne TOUTE la page /bo/utilisateurs côté web
    -- (bouton « Nouvel utilisateur », édition, double validation) : sans
    -- elle le DG ne peut pas recruter, et l'E2E « le DG crée un caissier »
    -- échoue sur un bouton introuvable. Le même vaut pour le module rôles.
    ('utilisateurs', 'lire'), ('utilisateurs', 'configurer'),
    ('roles',      'lire'), ('roles',      'configurer'),
    ('parametrage', 'lire'), ('parametrage', 'configurer')
 ) AS v(module, action)
 WHERE r.code IN (
     'agent', 'caissier', 'chef_agence', 'dg',
     'agent_portail', 'agent_groups',
     'dg_cash', 'dg_groups', 'dg_roles', 'dg_structures'
 )
ON CONFLICT (role_id, module, action) DO NOTHING;
