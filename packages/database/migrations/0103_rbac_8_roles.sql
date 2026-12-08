-- =============================================================================
-- Migration 0103 : matrice RBAC à HUIT rôles métier (phase 4, decisions-phase4.md
-- DEC-P4-roles)
--
-- CONTEXTE
--   Le seed 0012 (phase 1) a déjà coupé l'héritage et différencié la matrice
--   de douze rôles métier : les huit rôles cibles (agent, agent_portail,
--   agent_groups, caissier, chef_agence, dg, comptable, recouvrement) et
--   quatre variantes historiques de `dg` — `dg_cash`, `dg_groups`, `dg_roles`,
--   `dg_structures` — héritées de l'ancien modèle multi-opérateurs (ADR-007),
--   gardées À DESSEIN par ce seed (son §3-quater-bis l. 329-353) car un DELETE
--   y aurait perdu le rattachement de comptes réels sans les réaffecter.
--
--   C'est exactement ce que fait CETTE migration : réaffecter, PUIS supprimer.
--   Une migration (exécutée une fois, traçée) est le bon outil pour une
--   opération sur des données réelles — pas un nouveau seed idempotent, qui
--   rejouerait l'absence sans jamais avoir réaffecté personne sur une base où
--   elle n'aurait pas déjà tourné.
--
-- CE QUE FAIT CETTE MIGRATION, DANS L'ORDRE (l'ordre compte : les FK ci-dessous
-- empêcheraient la suppression si on l'inversait)
--   1. role_delegations (UNIQUE(role_id, action)) : les délégations des 4
--      variantes sont reprises par `dg` SEULEMENT s'il n'a pas déjà de
--      délégation sur la même action (`dg` est hiérarchiquement supérieur :
--      sa propre délégation, si elle existe, prévaut).
--   2. user_roles : tout compte rattaché à une variante est RATTACHÉ À `dg`
--      EN PLUS (jamais à la place : ON CONFLICT DO NOTHING, un compte qui a
--      déjà `dg` ne duplique rien).
--   3. roles : les 4 lignes sont supprimées. role_permissions et user_roles
--      des variantes sont supprimés par CASCADE (FK `ON DELETE CASCADE`) —
--      sans risque, puisque l'étape 2 a déjà copié le rattachement vers `dg`.
--      role_delegations n'a PAS de CASCADE (FK simple) : sans l'étape 1, cette
--      migration échouerait elle-même à l'étape 3, plutôt que de supprimer
--      silencieusement une délégation.
--
-- Après cette migration, `roles` ne contient plus que les HUIT rôles métier
-- (plus `super_admin` et `system`, les deux racines) — le critère de sortie
-- de la phase 4 (« matrice à huit rôles »).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Délégations : reprises par `dg` si l'action n'y est pas déjà déléguée.
-- ---------------------------------------------------------------------------
INSERT INTO role_delegations (role_id, action, max_amount)
SELECT (SELECT id FROM roles WHERE code = 'dg'), rd.action, rd.max_amount
  FROM role_delegations rd
  JOIN roles r ON r.id = rd.role_id
 WHERE r.code IN ('dg_cash', 'dg_groups', 'dg_roles', 'dg_structures')
ON CONFLICT (role_id, action) DO NOTHING;

DELETE FROM role_delegations
 WHERE role_id IN (
   SELECT id FROM roles WHERE code IN ('dg_cash', 'dg_groups', 'dg_roles', 'dg_structures')
 );

-- ---------------------------------------------------------------------------
-- 2. Comptes utilisateurs : rattachés à `dg` en plus de la variante.
-- ---------------------------------------------------------------------------
INSERT INTO user_roles (user_id, role_id)
SELECT DISTINCT ur.user_id, (SELECT id FROM roles WHERE code = 'dg')
  FROM user_roles ur
  JOIN roles r ON r.id = ur.role_id
 WHERE r.code IN ('dg_cash', 'dg_groups', 'dg_roles', 'dg_structures')
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Suppression des quatre rôles (CASCADE sur role_permissions/user_roles).
-- ---------------------------------------------------------------------------
DELETE FROM roles WHERE code IN ('dg_cash', 'dg_groups', 'dg_roles', 'dg_structures');

-- ---------------------------------------------------------------------------
-- 4. Invariant
-- ---------------------------------------------------------------------------
-- Seule chose que CETTE migration peut garantir : les quatre variantes ont
-- disparu. Elle ne peut PAS vérifier « huit rôles métier au total » — sur une
-- installation neuve, `migrate` s'exécute AVANT `seed` (AGENTS.md) : les huit
-- rôles métier eux-mêmes n'existent pas encore à cet instant (ils sont créés
-- par le seed 0009, pas par une migration). Cette vérification plus large vit
-- dans le seed 0012 (qui tourne après, et où les huit rôles sont garantis
-- exister), pas ici.
DO $$
DECLARE
  v_restants TEXT;
BEGIN
  SELECT string_agg(code, ', ') INTO v_restants
    FROM roles WHERE code IN ('dg_cash', 'dg_groups', 'dg_roles', 'dg_structures');
  IF v_restants IS NOT NULL THEN
    RAISE EXCEPTION 'DEC-P4-roles : variante(s) encore présente(s) : %', v_restants;
  END IF;

  RAISE NOTICE 'DEC-P4-roles OK : variantes DG_* absentes (supprimées si présentes, jamais créées sinon)';
END $$;
