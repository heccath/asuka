-- =============================================================================
-- Seed 0012 : matrice métier RÉELLE (CH-2)
--
-- Opérateur UNIQUE (migration 0052, ADR-007).
--
-- POURQUOI UN NOUVEAU SEED ET NON UNE RÉÉCRITURE DE 0010
--   Le seed 0010 est DÉJÀ APPLIQUÉ sur des installations existantes. Le
--   modifier ne les corrige pas et, au prochain `db:reset`, les deux versions
--   se marcheraient dessus. On corrige donc par l'AVANT — même précédent que
--   le seed 0009 (qui crée les rôles là où 0010 ne trouvait rien à modifier).
--
-- LE DÉFAUT CORRIGÉ
--   0010 (l. 39-44) rattache les rôles métier à `super_admin` en parent.
--   `app_user_permissions` (migration 0007) remonte récursivement `parent_id` :
--   les permissions s'AJOUTENT, jamais elles ne se retirent. Conséquence
--   mesurée sur `asuka_roles_test` : les 10 rôles métier avaient 78 permissions
--   EFFECTIVES contre 76 pour le `super_admin` lui-même — le rôle « le moins
--   privilège » était plus puissant que la racine. Tout le TODO produit du
--   seed 0010 (l. 21-23) restait ouvert.
--
--   Ce seed SUPPRIME l'héritage (parent_id = NULL) et applique une matrice
--   différenciée par rôle. Il lève le TODO.
--
-- DÉCISIONS RG (docs/plan-rg-decisions.md §5)
--   - Rôles LARGES, permissions FINES (module x action).
--   - Séparation des tâches : `credits.creer`/`credits.evaluer` (agent),
--     `credits.decider` (chef_agence), `credits.octroyer` (dg),
--     `caisse.encaisser` (caissier), `comptabilite.executer` (comptable).
--   - Un caissier n'a NI la comptabilité NI le reporting.
--
-- ⚠️ `super_admin` reste la RACINE D'INSTALLATION : il porte la matrice du
-- socle (seed 0007) et n'a AUCUN parent. Il n'est jamais modifié ici.
--
-- Ce seed est IDEMPOTENT : il se rejoue sans effet de bord.
--
-- 28/11/2026 (phase 4, decisions-phase4.md DEC-P4-roles) : `dg_cash`,
-- `dg_groups`, `dg_roles` et `dg_structures` sont désormais supprimés —
-- réaffectés à `dg` par la migration `0103_rbac_8_roles.sql` sur les
-- installations qui les avaient, jamais créés sur une installation neuve
-- (seed 0009 modifié). Le bloc 3-quater-bis ci-dessous les référence encore :
-- il ne trouve plus aucun rôle à ces codes et ne fait donc plus rien — laissé
-- tel quel pour ne pas rouvrir ce fichier de matrice déjà testé et pour
-- documenter la matrice historique de ces variantes dans l'historique git.
-- =============================================================================


-- ---------------------------------------------------------------------------
-- 1. Rôle manquant
-- ---------------------------------------------------------------------------
-- `recouvrement` est le seul rôle nouveau (décision RG §5.2). Les 10 rôles
-- existants sont créés par le seed 0009.
INSERT INTO roles (code, name, is_template)
VALUES ('recouvrement', 'Agent de recouvrement', false)
ON CONFLICT (code) DO NOTHING;


-- ---------------------------------------------------------------------------
-- 2. RUPTURE DE L'HÉRITAGE — le cœur du correctif
-- ---------------------------------------------------------------------------
-- On détache les rôles métier de `super_admin`. `parent_id = NULL` rend
-- `app_user_permissions` limité aux permissions DIRECTES du rôle.
--
-- ⚠️ Cette étape est INDISPENSABLE de l'étape 3 : les permissions s'ajoutent
-- par héritage mais ne se retirent jamais. Détacher l'héritage SANS réécrire
-- la matrice donne des rôles à 0 permission → menu vide, exactement le bug
-- que 0010 corrigeait à ses l. 11-14. Les deux étapes forment un seul état
-- cohérent, elles ne sont pas séparables.
UPDATE roles SET parent_id = NULL
 WHERE parent_id IS NOT NULL
   AND code IN ('agent', 'agent_portail', 'agent_groups', 'caissier',
                'chef_agence', 'dg', 'dg_cash', 'dg_groups', 'dg_roles',
                'dg_structures', 'comptable', 'recouvrement');


-- ---------------------------------------------------------------------------
-- 3. Matrice différenciée
-- ---------------------------------------------------------------------------
-- On repart d'une matrice PROPRE pour chaque rôle métier : sans cette purge,
-- les 31 permissions identiques ajoutées par 0010 resteraient en base et
-- `comptabilite.lire` demeurerait au caissier même après la rupture
-- d'héritage. `role_permissions` n'est PAS versionné : c'est cette purge
-- qui fait foi.
--
-- La liste complète (module x action par rôle) est dans la suite de ce fichier.
DELETE FROM role_permissions
 WHERE role_id IN (SELECT id FROM roles WHERE code IN (
           'agent', 'agent_portail', 'agent_groups', 'caissier',
           'chef_agence', 'dg', 'dg_cash', 'dg_groups', 'dg_roles',
           'dg_structures', 'comptable', 'recouvrement'))
   AND role_id NOT IN (SELECT id FROM roles WHERE is_template = true
                       AND code IN ('super_admin', 'system'));

-- ---------------------------------------------------------------------------
-- 3-bis. Matrice : terrain et caisse
-- ---------------------------------------------------------------------------
INSERT INTO role_permissions (role_id, module, action)
SELECT r.id, v.module, v.action
  FROM roles r
 CROSS JOIN (VALUES
    -- ===== AGENT / AGENT_PORTAIL : instruit le dossier, ne décide pas =====
    -- PAS de comptabilite.*, PAS de roles.*.
    ('agent',             'tableau_de_bord', 'lire'),
    ('agent',             'prospects',       'lire'),
    ('agent',             'prospects',       'creer'),
    ('agent',             'prospects',       'modifier'),
    ('agent',             'clients',         'lire'),
    ('agent',             'clients',         'creer'),
    ('agent',             'clients',         'modifier'),
    ('agent',             'clients',         'approuver'),  -- dépôt KYC
    ('agent',             'demandes',        'lire'),
    ('agent',             'demandes',        'creer'),
    ('agent',             'credits',         'lire'),
    ('agent',             'credits',         'creer'),      -- monte le dossier
    ('agent',             'credits',         'evaluer'),    -- 5 C / capacité
    ('agent',             'epargne',         'lire'),
    ('agent',             'tontines',        'lire'),
    ('agent',             'groupes',         'lire'),
    ('agent',             'remboursements',  'lire'),
    ('agent',             'recouvrement',    'lire'),
    ('agent',             'notifications',   'lire'),

    -- `agent_portail` : même rôle dans l'exigence « portail » (le back-office
    -- du terrain). Conservé car l'E2E s'en sert comme rôle de référence.
    ('agent_portail',     'tableau_de_bord', 'lire'),
    ('agent_portail',     'prospects',       'lire'),
    ('agent_portail',     'prospects',       'creer'),
    ('agent_portail',     'prospects',       'modifier'),
    ('agent_portail',     'clients',         'lire'),
    ('agent_portail',     'clients',         'creer'),
    ('agent_portail',     'clients',         'modifier'),
    ('agent_portail',     'clients',         'approuver'),
    ('agent_portail',     'demandes',        'lire'),
    ('agent_portail',     'demandes',        'creer'),
    ('agent_portail',     'credits',         'lire'),
    ('agent_portail',     'credits',         'creer'),
    ('agent_portail',     'credits',         'evaluer'),
    ('agent_portail',     'epargne',         'lire'),
    ('agent_portail',     'tontines',        'lire'),
    ('agent_portail',     'groupes',         'lire'),
    ('agent_portail',     'remboursements',  'lire'),
    ('agent_portail',     'recouvrement',    'lire'),
    ('agent_portail',     'notifications',   'lire'),

    -- ==================== CAISSIER : tient sa caisse =======================
    -- NI comptabilite.*, NI reporting.*, NI credits.octroyer.
    -- Réponse directe au TODO du seed 0010.
    ('caissier',          'tableau_de_bord', 'lire'),
    ('caissier',          'clients',         'lire'),
    ('caissier',          'clients',         'modifier'),
    ('caissier',          'credits',         'lire'),
    ('caissier',          'epargne',         'lire'),
    ('caissier',          'epargne',         'creer'),
    ('caissier',          'remboursements',  'lire'),
    ('caissier',          'caisse',          'lire'),
    ('caissier',          'caisse',          'creer'),
    ('caissier',          'caisse',          'ouvrir'),
    ('caissier',          'caisse',          'encaisser'),   -- séparation des tâches
    ('caissier',          'caisse',          'cloturer'),
    ('caissier',          'notifications',   'lire'),

    -- ⚠️ `comptabilite.executer` n'est PAS accordé au caissier, bien que la
    -- décision RG §5.4 le liste comme « saisie d'écriture » du comptable.
    -- Raison, vérifiée dans le code : `comptabilite.executer` n'est contrôlé
    -- par AUCUN gate (apps/api/src/accounting/accounting.controller.ts ne
    -- contrôle que lire / creer / modifier / exporter). C'est une permission
    -- décorative : l'accorder au caissier ne lui donnerait aucun accès réel,
    -- mais violerait l'invariant (b) et l'esprit du TODO. La « saisie
    -- d'écriture » du RG correspond en réalité à `comptabilite.creer`, que le
    -- comptable détient bien ci-dessus.
    -- Si la saisie d'écriture par le caissier est un besoin réel, c'est un gate
    -- à poser sur la route concernée : chantier CH-3, pas le seed 0012.

    -- ================ CHEF D'AGENCE : décide dans sa délégation ============
    -- PAS de comptabilite.* : sa vision consolidée passe par le reporting.
    ('chef_agence',       'tableau_de_bord', 'lire'),
    ('chef_agence',       'prospects',       'lire'),
    ('chef_agence',       'clients',         'lire'),
    ('chef_agence',       'clients',         'creer'),
    ('chef_agence',       'demandes',        'lire'),
    ('chef_agence',       'demandes',        'creer'),
    ('chef_agence',       'credits',         'lire'),
    ('chef_agence',       'credits',         'decider'),      -- dans la délégation
    ('chef_agence',       'remboursements',  'lire'),
    ('chef_agence',       'groupes',         'lire'),
    ('chef_agence',       'tontines',        'lire'),
    ('chef_agence',       'epargne',         'lire'),
    ('chef_agence',       'caisse',          'lire'),
    ('chef_agence',       'caisse',          'encaisser'),
    ('chef_agence',       'caisse',          'cloturer'),
    ('chef_agence',       'recouvrement',    'lire'),
    ('chef_agence',       'recouvrement',    'executer'),
    ('chef_agence',       'reporting',       'lire'),
    ('chef_agence',       'reporting',       'exporter'),
    ('chef_agence',       'parametrage',     'lire'),        -- son agence
    ('chef_agence',       'structures',      'lire'),
    ('chef_agence',       'utilisateurs',    'lire'),
    ('chef_agence',       'utilisateurs',    'configurer'),
    ('chef_agence',       'notifications',   'lire')
  ) AS v(role_code, module, action)
 WHERE r.code = v.role_code
ON CONFLICT (role_id, module, action) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3-ter. Matrice : comptabilité et direction
-- ---------------------------------------------------------------------------
INSERT INTO role_permissions (role_id, module, action)
SELECT r.id, v.module, v.action
  FROM roles r
 CROSS JOIN (VALUES
    -- ============ COMPTABLE : comptabilité et rapprochement ==============
    ('comptable',         'tableau_de_bord', 'lire'),
    ('comptable',         'clients',         'lire'),
    ('comptable',         'credits',         'lire'),
    ('comptable',         'epargne',         'lire'),
    ('comptable',         'tontines',        'lire'),
    ('comptable',         'remboursements',  'lire'),
    ('comptable',         'recouvrement',    'lire'),
    ('comptable',         'caisse',          'lire'),
    ('comptable',         'comptabilite',    'lire'),
    ('comptable',         'comptabilite',    'creer'),
    ('comptable',         'comptabilite',    'modifier'),
    ('comptable',         'comptabilite',    'executer'),
    ('comptable',         'comptabilite',    'exporter'),
    ('comptable',         'comptabilite',    'configurer'),
    ('comptable',         'reporting',       'lire'),
    ('comptable',         'reporting',       'exporter'),
    ('comptable',         'facturation',     'lire'),
    ('comptable',         'notifications',   'lire'),

    -- ======== DG : opérateur entier, seul porteur de l'éditeur RBAC ======
    -- Seul à détenir `credits.octroyer` (au-delà de la délégation),
    -- `roles.configurer` et `utilisateurs.configurer`.
    ('dg',                'tableau_de_bord', 'lire'),
    ('dg',                'prospects',       'lire'),
    ('dg',                'prospects',       'creer'),
    ('dg',                'prospects',       'modifier'),
    ('dg',                'clients',         'lire'),
    ('dg',                'clients',         'creer'),
    ('dg',                'clients',         'modifier'),
    ('dg',                'clients',         'approuver'),
    ('dg',                'demandes',        'lire'),
    ('dg',                'demandes',        'creer'),
    ('dg',                'demandes',        'modifier'),
    ('dg',                'demandes',        'approuver'),
    ('dg',                'credits',         'lire'),
    ('dg',                'credits',         'creer'),
    ('dg',                'credits',         'evaluer'),
    ('dg',                'credits',         'decider'),
    ('dg',                'credits',         'octroyer'),    -- au-delà délégation
    ('dg',                'credits',         'approuver'),
    ('dg',                'remboursements',  'lire'),
    ('dg',                'remboursements',  'creer'),
    ('dg',                'remboursements',  'executer'),
    ('dg',                'groupes',         'lire'),
    ('dg',                'groupes',         'creer'),
    ('dg',                'groupes',         'modifier'),
    ('dg',                'tontines',        'lire'),
    ('dg',                'tontines',        'creer'),
    ('dg',                'tontines',        'executer'),
    ('dg',                'epargne',         'lire'),
    ('dg',                'epargne',         'creer'),
    ('dg',                'epargne',         'executer'),
    ('dg',                'caisse',          'lire'),
    ('dg',                'caisse',          'ouvrir'),
    ('dg',                'caisse',          'encaisser'),
    ('dg',                'caisse',          'cloturer'),
    ('dg',                'caisse',          'transferer'),
    ('dg',                'recouvrement',    'lire'),
    ('dg',                'recouvrement',    'executer'),
    ('dg',                'recouvrement',    'creer'),
    ('dg',                'comptabilite',    'lire'),
    ('dg',                'comptabilite',    'creer'),
    ('dg',                'comptabilite',    'modifier'),
    ('dg',                'comptabilite',    'exporter'),
    ('dg',                'reporting',       'lire'),
    ('dg',                'reporting',       'exporter'),
    ('dg',                'reporting',       'configurer'),
    ('dg',                'facturation',     'lire'),
    ('dg',                'parametrage',     'lire'),
    ('dg',                'parametrage',     'configurer'),
    ('dg',                'structures',      'lire'),
    ('dg',                'utilisateurs',    'lire'),
    ('dg',                'utilisateurs',    'creer'),
    ('dg',                'utilisateurs',    'modifier'),
    ('dg',                'utilisateurs',    'configurer'),
    ('dg',                'utilisateurs',    'approuver'),
    ('dg',                'roles',           'lire'),
    ('dg',                'roles',           'configurer'),
    ('dg',                'notifications',   'lire'),
    ('dg',                'notifications',   'creer'),
    ('dg',                'notifications',   'executer'),
    ('dg',                'notifications',   'envoyer')
  ) AS v(role_code, module, action)
 WHERE r.code = v.role_code
ON CONFLICT (role_id, module, action) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3-quater. Matrice : groupes, recouvrement et variantes DG
-- ---------------------------------------------------------------------------
INSERT INTO role_permissions (role_id, module, action)
SELECT r.id, v.module, v.action
  FROM roles r
 CROSS JOIN (VALUES
    -- ======== AGENT GROUPES : groupes solidaires & tontines ==============
    ('agent_groups',      'tableau_de_bord', 'lire'),
    ('agent_groups',      'clients',         'lire'),
    ('agent_groups',      'credits',         'lire'),
    ('agent_groups',      'epargne',         'lire'),
    ('agent_groups',      'groupes',         'lire'),
    ('agent_groups',      'groupes',         'creer'),
    ('agent_groups',      'groupes',         'modifier'),
    ('agent_groups',      'tontines',        'lire'),
    ('agent_groups',      'tontines',        'creer'),
    ('agent_groups',      'tontines',        'executer'),
    ('agent_groups',      'remboursements',  'lire'),
    ('agent_groups',      'recouvrement',    'lire'),
    ('agent_groups',      'caisse',          'lire'),
    ('agent_groups',      'notifications',   'lire'),

    -- ========== RECOUVREMENT : relance et encaissement sur place =========
    ('recouvrement',      'tableau_de_bord', 'lire'),
    ('recouvrement',      'clients',         'lire'),
    ('recouvrement',      'clients',         'modifier'),
    ('recouvrement',      'credits',         'lire'),
    ('recouvrement',      'remboursements',  'lire'),
    ('recouvrement',      'remboursements',  'executer'),
    ('recouvrement',      'recouvrement',    'lire'),
    ('recouvrement',      'recouvrement',    'creer'),
    ('recouvrement',      'recouvrement',    'executer'),
    ('recouvrement',      'recouvrement',    'modifier'),
    ('recouvrement',      'caisse',          'lire'),
    ('recouvrement',      'notifications',   'lire')
  ) AS v(role_code, module, action)
 WHERE r.code = v.role_code
ON CONFLICT (role_id, module, action) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3-quater-bis. Variantes DG_CASH / DG_GROUPS / DG_ROLES / DG_STRUCTURES
-- ---------------------------------------------------------------------------
-- La décision RG §5.2 est de SUPPRIMER ces quatre rôles : variantes de `dg`
-- nées de l'ancien modèle multi-opérateurs, sans fonction propre (ADR-007).
--
-- ⚠️ On ne supprime PAS ici, volontairement. Motifs :
--   1. `user_roles` pointe vers ces rôles sur toute installation ayant servi
--      un compte `cash@…`, `grp@…`, `roles@…`, `struct@…`. Un DELETE physique
--      perdrait le rattachement de ces comptes (menu vide) sans migrer leurs
--      utilisateurs — perte de données d'affectation.
--   2. Les tests d'intégration les créent VIA `createTestRole` avec des
--      permissions à périmètre volontaire (cash/registers.test.ts:86,
--      groups.test.ts:106, roles/service.test.ts:87 et :93) : ces suites
--      créent leurs propres rôles, elles n'ont pas besoin du seed.
--   3. Une suppression physique n'est pas réversible par un seed idempotent :
--      la rejouer constaterait l'absence, elle ne recréerait pas le rôle.
--
--   → Une migration de `user_roles` (rattachement vers `dg`) est la suite
--     propre. PROPOSÉE, pas appliquée : elle touche des comptes réels et
--     relève d'une décision RG, pas d'un chantier technique.
--
--   Ces quatre rôles sont traités comme des SPÉCIALISATIONS du `dg` :
--   héritage coupé (étape 2), puis SEULEMENT le périmètre de leur spécialité.
--   Sans cela un `cash@…` existant perdrait tout accès ; avec la matrice de
--   0010 il garderait 78 permissions.
INSERT INTO role_permissions (role_id, module, action)
SELECT r.id, v.module, v.action
  FROM roles r
 CROSS JOIN (VALUES
    ('dg_cash',           'tableau_de_bord', 'lire'),
    ('dg_cash',           'caisse',          'lire'),
    ('dg_cash',           'caisse',          'ouvrir'),
    ('dg_cash',           'caisse',          'encaisser'),
    ('dg_cash',           'caisse',          'cloturer'),
    ('dg_cash',           'caisse',          'transferer'),
    ('dg_cash',           'clients',         'lire'),
    ('dg_cash',           'credits',         'lire'),
    ('dg_cash',           'recouvrement',    'lire'),
    ('dg_cash',           'recouvrement',    'executer'),
    ('dg_cash',           'reporting',       'lire'),
    ('dg_cash',           'notifications',   'lire'),
    ('dg_groups',         'tableau_de_bord', 'lire'),
    ('dg_groups',         'clients',         'lire'),
    ('dg_groups',         'credits',         'lire'),
    ('dg_groups',         'groupes',         'lire'),
    ('dg_groups',         'groupes',         'creer'),
    ('dg_groups',         'groupes',         'modifier'),
    ('dg_groups',         'tontines',        'lire'),
    ('dg_groups',         'tontines',        'creer'),
    ('dg_groups',         'tontines',        'executer'),
    ('dg_groups',         'epargne',         'lire'),
    ('dg_groups',         'remboursements',  'lire'),
    ('dg_groups',         'caisse',          'lire'),
    ('dg_groups',         'reporting',       'lire'),
    ('dg_groups',         'notifications',   'lire'),
    ('dg_roles',          'tableau_de_bord', 'lire'),
    ('dg_roles',          'utilisateurs',    'lire'),
    ('dg_roles',          'utilisateurs',    'configurer'),
    ('dg_roles',          'utilisateurs',    'approuver'),
    ('dg_roles',          'roles',           'lire'),
    ('dg_roles',          'roles',           'configurer'),
    ('dg_roles',          'parametrage',     'lire'),
    ('dg_roles',          'structures',      'lire'),
    ('dg_roles',          'notifications',   'lire'),
    ('dg_structures',     'tableau_de_bord', 'lire'),
    ('dg_structures',     'structures',      'lire'),
    ('dg_structures',     'parametrage',     'lire'),
    ('dg_structures',     'parametrage',     'configurer'),
    ('dg_structures',     'clients',         'lire'),
    ('dg_structures',     'utilisateurs',    'lire'),
    ('dg_structures',     'reporting',       'lire'),
    ('dg_structures',     'notifications',   'lire')
  ) AS v(role_code, module, action)
 WHERE r.code = v.role_code
ON CONFLICT (role_id, module, action) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 4. Le seed 0010 doit cesser de NUISIRE aux installations neuves
-- ---------------------------------------------------------------------------
-- Sur un `db:reset` complet, l'ordre alphabétique joue 0010 PUIS 0012 : ce
-- dernier détachera l'héritage et purgera la matrice, donc le résultat final
-- est correct. Ce seed est une BOUTEILLE CORRECTIVE, pas le correctif
-- définitif.
--
-- ⚠️ Action requise, MÊME LOT : retirer du seed 0010 le
-- `UPDATE roles SET parent_id = racine` (l. 39-44) et son bloc de 31
-- permissions (l. 52-91). Sans cela le dépôt garde deux sources de vérité
-- contradictoires et le prochain lecteur réintroduira l'héritage en croyant
-- bien faire. Propriétaire du seed 0010 : CH-2 (docs/plan-chantiers.md).


-- ---------------------------------------------------------------------------
-- 5. Preuve : invariants vérifiables immédiatement après exécution
-- ---------------------------------------------------------------------------
-- Le seed ÉCHOUE (RAISE EXCEPTION) si un invariant est rompu : impossible de
-- laisser passer une matrice qui réintroduirait la fuite du TODO de 0010.
DO $$
DECLARE
  v_heritage  INT;
  v_caisse_c  INT;
  v_caisse_r  INT;
  v_huit      INT;
  v_comptable_lire TEXT[];
  v_vides     TEXT;
  v_racine    INT;
BEGIN
  -- (a) plus aucun rôle métier n'hérite de super_admin
  SELECT count(*) INTO v_heritage
    FROM roles
   WHERE parent_id IS NOT NULL
     AND code IN ('agent','agent_portail','agent_groups','caissier','chef_agence',
                  'dg','dg_cash','dg_groups','dg_roles','dg_structures',
                  'comptable','recouvrement');
  IF v_heritage > 0 THEN
    RAISE EXCEPTION 'CH-2 : % rôle(s) métier conservent un héritage vers super_admin', v_heritage;
  END IF;

  -- (b) le caissier n'a NI comptabilite.* NI reporting.* (TODO du seed 0010)
  SELECT count(*) INTO v_caisse_c FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
   WHERE r.code = 'caissier' AND rp.module = 'comptabilite';
  SELECT count(*) INTO v_caisse_r FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
   WHERE r.code = 'caissier' AND rp.module = 'reporting';
  IF v_caisse_c > 0 OR v_caisse_r > 0 THEN
    RAISE EXCEPTION 'CH-2 : le caissier possède % permission(s) comptabilite et % reporting — attendu 0/0',
      v_caisse_c, v_caisse_r;
  END IF;

  -- (c) comptabilite.lire : EXACTEMENT `comptable` et `dg`.
  --     Comparaison par TABLEAU trié (`array_agg ... ORDER BY`), pas par
  --     `string_agg` sur une sous-requête : l'ordre d'agrégation n'y est pas
  --     garanti, PostgreSQL renvoie « dg, comptable » et la comparaison de
  --     texte échoue alors que la matrice est correcte — un faux négatif qui
  --     ferait échouer le seed à CHAQUE exécution.
  SELECT array_agg(code ORDER BY code) INTO v_comptable_lire
    FROM (SELECT r.code FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
           WHERE rp.module = 'comptabilite' AND rp.action = 'lire'
             AND r.code IN ('agent','agent_portail','agent_groups','caissier',
                            'chef_agence','dg','dg_cash','dg_groups','dg_roles',
                            'dg_structures','comptable','recouvrement')) s;
  IF v_comptable_lire IS DISTINCT FROM ARRAY['comptable','dg']::text[] THEN
    RAISE EXCEPTION 'CH-2 : comptabilite.lire détenue par « % » — attendu exactement {comptable,dg}',
      coalesce(array_to_string(v_comptable_lire, ', '), '(personne)');
  END IF;

  -- (d) aucun rôle métier vide : le symptôme « menu vide » ne doit pas revenir
  SELECT string_agg(code, ', ' ORDER BY code) INTO v_vides
    FROM (SELECT r.code FROM roles r
           WHERE r.code IN ('agent','agent_portail','agent_groups','caissier','chef_agence',
                            'dg','dg_cash','dg_groups','dg_roles','dg_structures',
                            'comptable','recouvrement')
             AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id)) s;
  IF v_vides IS NOT NULL THEN
    RAISE EXCEPTION 'CH-2 : rôle(s) métier sans aucune permission (menu vide) : %', v_vides;
  END IF;

  -- (e) la racine d'installation reste intacte et sans parent
  --
  -- ES-RBAC-77-76 (phase 4, decisions-phase4.md) : la dérive documentaire
  -- entre « 76 » (plan-chantiers.md, plan-conformite.md) et « 77 »
  -- (etat-systeme.md) venait de versions différentes du seed 0007 au moment
  -- où chaque document a été écrit. Compte DIRECT des permissions du seed
  -- 0007 actuel (packages/database/seeds/0007_rbac_operateur.sql) : 77. C'est
  -- le chiffre qui fait foi désormais — les documents cités ci-dessus sont
  -- corrigés en conséquence par cette même phase.
  SELECT count(*) INTO v_racine
    FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
   WHERE r.code = 'super_admin';
  IF v_racine <> 77 THEN
    RAISE EXCEPTION 'CH-2 : le socle du super_admin est à % permissions — attendu exactement 77 (ES-RBAC-77-76)', v_racine;
  END IF;
  IF EXISTS (SELECT 1 FROM roles WHERE code = 'super_admin' AND parent_id IS NOT NULL) THEN
    RAISE EXCEPTION 'CH-2 : super_admin a un parent — la racine doit rester racine';
  END IF;

  -- (f) DEC-P4-roles (phase 4) : exactement huit rôles métier, sans parent_id.
  -- Vérifiable ICI (pas dans la migration 0103) car ce seed tourne APRÈS que
  -- seed 0009 a créé les rôles et que la migration 0103 a supprimé les
  -- quatre variantes DG_* sur une installation qui les avait.
  SELECT count(*) INTO v_huit
    FROM roles
   WHERE code IN ('agent', 'agent_portail', 'agent_groups', 'caissier',
                  'chef_agence', 'dg', 'comptable', 'recouvrement');
  IF v_huit <> 8 THEN
    RAISE EXCEPTION 'DEC-P4-roles : % rôle(s) métier trouvé(s) — attendu exactement 8', v_huit;
  END IF;
  IF EXISTS (
    SELECT 1 FROM roles
     WHERE code IN ('agent', 'agent_portail', 'agent_groups', 'caissier',
                    'chef_agence', 'dg', 'comptable', 'recouvrement')
       AND parent_id IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'DEC-P4-roles : un rôle métier a encore un parent_id';
  END IF;
  IF EXISTS (SELECT 1 FROM roles WHERE code IN ('dg_cash', 'dg_groups', 'dg_roles', 'dg_structures')) THEN
    RAISE EXCEPTION 'DEC-P4-roles : une variante DG_* existe encore — migration 0103 non appliquée ?';
  END IF;

  RAISE NOTICE 'CH-2 OK : héritage coupé, invariants (a)-(f) vérifiés, socle racine = % permissions, 8 rôles métier',
    v_racine;
END $$;