-- =============================================================================
-- Seed 0007 : matrice RBAC + compte administrateur de l'opérateur
--
-- Opérateur UNIQUE (migration 0052, ADR-007).
--
-- Ce seed remplace ce que faisaient les migrations de la matrice RBAC
-- (0014 → 0029) pour un tenant. Ces migrations provisions des rôles modèles
-- PAR TENANT ; il n'y en a plus qu'un. Le seed 0003_rbac.sql est
-- explicitement vide (« la matrice est provisionnée par les migrations »).
-- Après 0052, plus aucune migration ne le fait : la matrice était donc vide,
-- et `GET /api/v1/me` renvoyait un menu vide — aucun utilisateur ne pouvait
-- naviguer dans /bo.
--
-- Ce seed est IDEMPOTENT (ON CONFLICT DO NOTHING) : il peut être rejoué.
--
-- ⚠️ MOT DE PASSE DE DÉVELOPPEMENT : `admin@asuka.test` / `Asuka2026!`
-- est un hash bcrypt en dur. C'est acceptable pour le développement local et
-- la CI, PAS pour un déploiement : en production, créez le compte via
-- `POST /api/v1/auth/invite` (migration 0037) pour définir le secret vous-même.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Les deux rôles racine
-- ---------------------------------------------------------------------------
INSERT INTO roles (code, name, is_template)
VALUES
  ('system',     'Racine technique',   true),
  ('super_admin', 'Administrateur',     true)
ON CONFLICT (code) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. Matrice du super_admin : toutes les permissions de l'application
--
--    La liste des modules est celle de MENU_DEFINITION (apps/api/src/me/
--    me.controller.ts) — toute entrée absente ici masque une page dans /bo.
--    Les actions suivent l'énumération de `role_permissions.action` :
--    lire / creer / modifier / supprimer / approuver / executer / exporter /
--    configurer.
-- ---------------------------------------------------------------------------
INSERT INTO role_permissions (role_id, module, action)
SELECT r.id, p.module, p.action
  FROM roles r
 CROSS JOIN (VALUES
    -- Pilotage
    ('tableau_de_bord',  'lire'),
    -- Configuration
    ('parametrage',     'lire'), ('parametrage',     'configurer'),
    -- Équipe
    ('utilisateurs',    'lire'), ('utilisateurs',    'creer'),
    ('utilisateurs',    'modifier'), ('utilisateurs', 'supprimer'),
    -- `configurer` conditionne l'affichage du bouton « Nouvel utilisateur »
    -- dans /bo/utilisateurs (utilisateurs/page.tsx → `canConfigure`). Sans
    -- elle, le super_admin est administrateur *en base* mais ne peut recruter
    -- personne depuis l'UI : incohérence constatée sur la page.
    ('utilisateurs',    'configurer'),
    -- Double validation d'un compte (BUG-3-002) : sans cette action,
    -- l'invitation envoyée reste bloquée en `en_attente` et personne ne peut
    -- la valider depuis /bo/utilisateurs.
    ('utilisateurs',    'approuver'),
    ('roles',           'lire'), ('roles',           'creer'),
    ('roles',           'modifier'), ('roles',        'supprimer'),
    -- `roles.configurer` gouverne PUT /roles/:id/permissions (CH-1 : gate
    -- séparé de `modifier`). Absente du socle, elle n'existait que dans le
    -- seed 0010 — donc SUPER_ADMIN ne pouvait pas réécrire une matrice et se
    -- serait vu refuser l'éditeur RBAC. Elle est ici avec `roles.lire` car
    -- les deux conditionnent l'écran « Rôles & permissions » côté web.
    ('roles',           'configurer'),
    -- Clients
    ('prospects',       'lire'), ('prospects',       'creer'),
    ('prospects',       'modifier'),
    ('clients',         'lire'), ('clients',         'creer'),
    ('clients',         'modifier'), ('clients',      'supprimer'),
    ('clients',         'exporter'),
    -- Crédits
    ('demandes',        'lire'), ('demandes',        'creer'),
    ('demandes',        'modifier'), ('demandes',     'approuver'),
    ('credits',         'lire'), ('credits',         'creer'),
    ('credits',         'modifier'), ('credits',      'approuver'),
    ('credits',         'executer'),
    -- Cycle de décision d'un crédit : trois gates serveur distincts
    -- (`credits.evaluer`, `.decider`, `.octroyer`) que `approuver` ne couvre pas.
    ('credits',         'evaluer'), ('credits',      'decider'),
    ('credits',         'octroyer'),
    -- Décision KYC d'un dossier client.
    ('clients',         'approuver'),
    ('remboursements',  'lire'), ('remboursements',  'creer'),
    ('remboursements',  'executer'),
    ('groupes',         'lire'), ('groupes',         'creer'),
    ('groupes',         'modifier'),
    -- Épargne
    ('tontines',        'lire'), ('tontines',        'creer'),
    ('tontines',        'executer'),
    ('epargne',         'lire'), ('epargne',         'creer'),
    ('epargne',         'executer'),
    -- Caisse
    ('caisse',          'lire'), ('caisse',          'creer'),
    ('caisse',          'modifier'), ('caisse',       'executer'),
    -- Actions exigées par les gates serveur (`gatePermission`) et absentes de
    -- cette matrice : sans elles le super_admin ne peut ni ouvrir une journée,
    -- ni encaisser, ni clôturer, ni transférer entre caisses.
    ('caisse',          'ouvrir'), ('caisse',        'encaisser'),
    ('caisse',          'cloturer'), ('caisse',       'transferer'),
    ('recouvrement',    'lire'), ('recouvrement',    'creer'),
    ('recouvrement',    'modifier'), ('recouvrement', 'executer'),
    -- Finances
    ('comptabilite',    'lire'), ('comptabilite',    'creer'),
    ('comptabilite',    'executer'), ('comptabilite', 'configurer'),
    ('comptabilite',    'modifier'), ('comptabilite', 'exporter'),
    ('reporting',       'lire'), ('reporting',       'creer'),
    ('reporting',       'executer'), ('reporting',    'exporter'),
    ('reporting',       'configurer'),
    ('facturation',     'lire'), ('facturation',     'creer'),
    ('facturation',     'executer'),
    -- Suivi
    ('notifications',   'lire'), ('notifications',   'creer'),
    ('notifications',   'executer'), ('notifications', 'envoyer')
  ) AS p(module, action)
 WHERE r.code = 'super_admin'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- Le rôle `system` (racine technique) hérite de tout : il sert au support et
-- à l'impersonation. On le modélise par un rôle parent plutôt que par une
-- seconde matrice identique — `app_user_permissions` suit parent_id.
UPDATE roles SET parent_id = (SELECT id FROM roles WHERE code = 'super_admin')
 WHERE code = 'system' AND parent_id IS NULL;

-- ---------------------------------------------------------------------------
-- 3. Siège de l'opérateur (structure racine)
--
--    AVANT ce seed, une base neuve n'avait AUCUNE structure : or
--    `POST /api/v1/portal/users` exige `structureId`, et le sélecteur « Agence
--    de rattachement » du formulaire de création est alimenté par
--    `GET /api/v1/structures`. Résultat : impossible de créer le moindre
--    utilisateur, alors que l'administrateur est censé être opérationnel.
--
--    Le siège est le point de rattachement naturel de l'opérateur (l'admin y
--    est d'ailleurs rattaché avec `structure_id IS NULL` = périmètre global).
-- ---------------------------------------------------------------------------
-- Phase 5 (D11) : `structures` n'a AUCUNE contrainte unique sur (type, name) —
-- `ON CONFLICT DO NOTHING` ci-dessus ne retenait donc RIEN : chaque replay de
-- ce seed sur une base déjà seedée insérait un second « Siège » (constaté en
-- développement : deux lignes identiques, clé React dupliquée sur /bo et
-- /bo/reporting). `WHERE NOT EXISTS` rend l'insertion réellement idempotente
-- sans ajouter de contrainte (une contrainte unique est un chantier à part,
-- qui doit d'abord vérifier qu'aucune installation réelle n'a déjà deux sièges
-- légitimement nommés pareil).
INSERT INTO structures (type, name, zone)
SELECT 'siege', 'Siège', 'Dakar'
WHERE NOT EXISTS (SELECT 1 FROM structures WHERE type = 'siege');

-- ---------------------------------------------------------------------------
-- 4. Compte administrateur de l'opérateur
--    `structure_id IS NULL` = périmètre global (l'administrateur voit tout
--    l'opérateur). C'est cohérent avec la policy RLS 0057 : une session sans
--    structure n'est pas restreinte.
-- ---------------------------------------------------------------------------
INSERT INTO users (structure_id, level, email, phone, password_hash, status, first_name, last_name)
VALUES (
  NULL, 'operateur', 'admin@asuka.test', '+221700000001',
  -- bcrypt (12 rounds, bcryptjs) de « Asuka2026! »
  -- MOT DE PASSE DE DÉVELOPPEMENT, cf. en-tête de fichier.
  '$2b$12$x5uf4iXIl./BN7XwvKmM8OH1eWFycKJ3VTDdw48zMeM3F10fUGPNa',
  'actif', 'Admin', 'Asuka'
)
ON CONFLICT DO NOTHING;

UPDATE users SET password_hash =
  '$2b$12$x5uf4iXIl./BN7XwvKmM8OH1eWFycKJ3VTDdw48zMeM3F10fUGPNa'
 WHERE email = 'admin@asuka.test';

INSERT INTO user_roles (user_id, role_id)
SELECT u.id, r.id
  FROM users u, roles r
 WHERE u.email = 'admin@asuka.test' AND r.code = 'super_admin'
ON CONFLICT DO NOTHING;
