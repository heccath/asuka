# Décisions de la phase 2 — plan ERP global

Document de décision pour la **phase 2** de [plan-erp-global.md](plan-erp-global.md) (« Socle technique, données et multi-IMF »). Même format que [decisions-phase1.md](decisions-phase1.md).

Date : 28/11/2026.

## DEC-P0 — Prisma et la résolution du pool par IMF

**Constat, vérifié dans le code** : `apps/api/src/db/prisma-client.ts` construit le client Prisma sur le pool global de `client.ts` (`APP_DATABASE_URL`), **sans passer par la transaction/le contexte de la requête** — c'est documenté explicitement dans le fichier lui-même (« les requêtes Prisma ne voient PAS le contexte posé par le middleware »). Ce n'est pas un oubli récent : c'est une décision d'architecture déjà actée (`db/context.ts` : « `getPrisma()` avec filtre tenantId manuel »), antérieure à cette session.

**Découverte faite pendant cette phase** : il existe une infrastructure à moitié construite pour corriger cela — `apps/api/src/db/scoped-pool.ts` (`ScopedPool`, `bindClient`, `unbindClient`) — mais elle **n'est appelée nulle part** (vérifié par recherche dans tout `apps/api/src`). C'est du code mort, jamais branché.

**Analyse du risque d'un branchement naïf** : en inspectant `node_modules/@prisma/adapter-pg/dist/index.js`, `Pool.query()` (chemin des requêtes Prisma simples) et `PgTransaction.commit()/rollback()` (chemin des transactions imbriquées de Prisma) appellent `client.release()` sur la connexion. Si cette connexion est celle que le middleware tient ouverte pour toute la durée de la requête, cet appel la libérerait **prématurément** vers le pool — avant que le middleware ait fini son propre `COMMIT`/`ROLLBACK`. `ScopedPool` tel qu'il existe aujourd'hui ne neutralise pas ce `release()` : le brancher sans le corriger casserait des requêtes au hasard. C'est very probablement la raison pour laquelle il a été abandonné avant d'être relié.

**Décision** : ne pas corriger ce problème dans cette phase. Deux raisons :

1. Ce n'est **pas un blocage du multi-IMF** : le problème « Prisma ignore le RLS » est orthogonal à « quelle base Prisma doit-il utiliser ». Le multi-IMF a seulement besoin que la base cible change par IMF ; il n'exige pas que Prisma devienne RLS-strict.
2. Le corriger correctement exige de neutraliser `release()` pendant la durée de la liaison (restaurer l'original dans `unbindClient()`), **et** de garantir qu'aucun appel à `prisma.$transaction()` n'est jamais fait sous ce mécanisme (une transaction Prisma imbriquée dans la transaction du middleware committerait cette dernière trop tôt). Cette dernière garantie n'est vérifiable de façon fiable que par un audit exhaustif des ~180 usages Prisma (aucun `$transaction` trouvé aujourd'hui par recherche statique, mais rien n'empêche qu'un futur appel l'introduise sans que personne ne se souvienne de cette contrainte). C'est un chantier à part, avec son propre test de garde — pas une sous-tâche à faire en passant dans la construction du runner multi-IMF.

**Conséquence pour le multi-IMF** : `apps/api/src/db/client.ts` (pool Drizzle) et `apps/api/src/db/prisma-client.ts` (client Prisma) devront, en phase 3, devenir des **fabriques par IMF** (une paire pool/client par slug, créée à la demande) plutôt que des singletons liés à `APP_DATABASE_URL`. Ce changement ne requiert **aucune** modification du comportement RLS-bypass de Prisma : chaque IMF aura son propre pool Prisma non scopé, exactement comme aujourd'hui pour l'IMF unique — seule la base cible change.

**Reporté en conséquence** : les items `PLAN-P3-pools`, `PLAN-P3-jobs`, `PLAN-P3-connexions` (résolution du pool par requête, jobs planifiés par IMF) dépendent du claim `est` introduit par `PLAN-P4-connexion` (phase 3 du plan ERP global, « Identité, accès et canaux de confiance »). Il n'existe aujourd'hui aucun moyen de savoir quelle IMF une requête cible, donc aucun moyen de tester une résolution de pool par IMF de façon significative. Ces trois items sont déplacés de la phase 2 vers la phase 3 dans [plan-erp-global.md](plan-erp-global.md) — voir la note de la phase 2 pour le détail.

**Hardening Prisma/RLS** : ajouté comme item de phase 4 (gouvernance des accès), sous le nom `ES-PRISMA-RLS` — corriger `scoped-pool.ts` (neutralisation de `release()`), le brancher dans le middleware, ajouter un test de garde qui échoue si `$transaction` est utilisé sous un client lié, puis migrer prudemment les ~180 usages vers ce mécanisme un service à la fois, avec les tests d'isolation existants comme filet de sécurité (la suite complète de 370 tests a été rejouée sans régression après chaque changement de cette session).

## DEC-P2-schema — Suppression des tables mortes `tenant_wizard_steps` / `tenant_feature_flags`

**Constat** : `single-operator-audit.mjs` échouait (code 1) en trouvant deux déclarations Drizzle (`tenantWizardSteps`, `tenantFeatureFlags`) dans `apps/api/src/db/schema.ts`, orphelines depuis la migration 0052 (ADR-007) qui a supprimé les tables SQL correspondantes (`DROP TABLE tenant_wizard_steps CASCADE`, `DROP TABLE tenant_feature_flags CASCADE`). Aucun autre fichier ne les importait.

**Décision** : supprimées. Aucun impact fonctionnel (code mort, jamais exécuté) ; `typecheck` et la suite complète de tests API restent verts après suppression.

## DEC-P2-CI — CI `db-integration` corrigée

**Constat** : `.github/workflows/ci.yml` référençait encore la table `tenants` (jointures `JOIN tenants t`, comptage `SELECT count(*) FROM tenants`), supprimée par ADR-007. Cette étape de CI aurait échoué sur n'importe quelle exécution récente (relation `tenants` inexistante).

**Décision** : remplacée par une vérification du socle opérateur unique (1 opérateur, matrice `super_admin` ≥ 70 permissions, rôles métier présents) et par l'exécution de `single-operator-audit.mjs` (déjà existant, jamais câblé en CI). Non vérifié en conditions CI réelles dans cette phase (pas d'accès à GitHub Actions depuis ce poste) — à confirmer au premier run.

## DEC-P2-A16 — Pollution du catalogue par les tests (reportée)

**Constat** (`PT-A16`) : des produits de test (`MORA-…`, `TESTM-…`) et des rôles de fixtures (`agent_d1`, `limite_d1`, …) polluent le catalogue d'une base de développement/recette ayant servi aux tests manuels.

**Décision** : reportée à la phase 9 (exploitation). C'est un problème d'hygiène d'une base existante, pas une tâche de construction de l'infrastructure multi-IMF — et cette session n'a pas d'accès confirmé à la base de recette concernée pour la nettoyer en toute sécurité. Un script de nettoyage (`DELETE FROM products WHERE code LIKE 'MORA-%' OR code LIKE 'TESTM-%'`, puis les rôles de fixtures non utilisés) est à écrire en phase 9, avec une confirmation explicite avant exécution sur une base partagée.
