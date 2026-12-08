# Décisions de la phase 4 — plan ERP global

Document de décision pour la **phase 4** de [plan-erp-global.md](plan-erp-global.md)
(« Rôles, délégation et gouvernance des accès »). Même format que
[decisions-phase1.md](decisions-phase1.md), [decisions-phase2.md](decisions-phase2.md) et
[decisions-phase3.md](decisions-phase3.md).

Date : 28/11/2026.

## DEC-P4-roles — Matrice à huit rôles, variantes `dg_*` supprimées

**Constat d'ouverture** : le seed `0012_rbac_matrice_metier.sql` (phase 1) avait déjà
coupé l'héritage et différencié la matrice de douze rôles métier, mais gardait à dessein
les quatre variantes `dg_cash`/`dg_groups`/`dg_roles`/`dg_structures` — un `DELETE` les
aurait supprimées sans réaffecter les comptes réels qui les portaient.

**Décision** : migration `0103_rbac_8_roles.sql` — réaffecte à `dg` les délégations
(`role_delegations`, en respectant `UNIQUE(role_id, action)` : la délégation de `dg` si
elle existe déjà prévaut) et les comptes (`user_roles`, en plus de leurs rôles existants,
jamais à la place), PUIS supprime les quatre rôles (`role_permissions`/`user_roles` des
variantes partent par `ON DELETE CASCADE`). Seed `0009_roles_metier.sql` modifié pour ne
plus créer ces quatre codes sur une installation neuve.

**Piège évité, propre à l'ordre migrate → seed** : une PREMIÈRE version de la migration
vérifiait « exactement 8 rôles métier » juste après le `DELETE`. Elle échouait
systématiquement sur une base neuve, car `migrate` s'exécute **avant** `seed`
(AGENTS.md) — les huit rôles eux-mêmes (créés par le seed `0009`) n'existent pas encore
à l'instant où la migration tourne. L'invariant « 8 rôles, sans `parent_id` » est donc
vérifié dans le seed `0012` (invariant (f), qui s'exécute après que tout existe), pas
dans la migration — qui ne garantit plus que « les quatre variantes ont disparu, si elles
existaient ».

## DEC-P4-77 — `ES-RBAC-77-76` : la dérive documentaire est résolue

**Constat** : `plan-chantiers.md` et `plan-conformite.md` citent 76 permissions pour
`super_admin` ; `etat-systeme.md` en cite 77. Les deux documents décrivaient des versions
différentes du seed `0007` au moment où ils ont été écrits.

**Décision** : compte DIRECT des tuples du seed `0007_rbac_operateur.sql` actuel = **77**.
C'est le chiffre qui fait foi. Le seed `0012` vérifie désormais `v_racine = 77` exactement
(invariant (e), resserré depuis `< 70`) — toute dérive future (ajout/retrait silencieux
d'une permission du socle) fait échouer le seed au lieu de passer inaperçue. Les documents
historiques (`plan-chantiers.md`, `plan-conformite.md`) ne sont PAS réécrits : ils
décrivent un état passé correctement cité à l'époque, pas l'état actuel.

## DEC-P4-cumul — RG-Q5-CUMUL : séparation des tâches, portée précise

**Décision de principe** (plan-rg-decisions.md §5.4) : un compte ne doit pas cumuler
`credits.creer`/`evaluer` (instruction) avec `credits.decider`/`octroyer`,
`caisse.encaisser` ou `comptabilite.executer` (décision/exécution). Implémenté dans
`apps/api/src/roles/service.ts` (`assertNoCreditCycleCumulation`), appelé par
`portal/service.ts` à la création et à la modification des rôles d'un compte — **pas**
dans l'éditeur RBAC (`roles.controller.ts`/`setPermissions`), comme le demandait
explicitement plan-rg-decisions.md §5.9.

**Portée volontairement plus étroite que la lecture littérale de §5.4** (« deux
permissions quelconques de la liste de six ») :

- **`dg` est exempté.** Il cumule tout le cycle PAR CONSTRUCTION (décision de phase 1,
  seed `0012` : « DG : opérateur entier, seul porteur de l'éditeur RBAC »). Appliquer la
  règle à `dg` le rendrait inutilisable (un compte `dg` seul violerait la règle par
  lui-même).
- **`chef_agence` cumule déjà `credits.decider` et `caisse.encaisser`** dans la matrice
  livrée et testée depuis la phase 1 (un chef d'agence peut aussi faire fonction de
  caissier dans une petite agence). Resserrer la règle à ce cas casserait un comportement
  déjà décidé et testé, sans décision produit nouvelle pour les séparer — **laissé en
  l'état, signalé ici comme question ouverte** plutôt que tranché unilatéralement.
- La règle cible donc précisément le risque qu'actors.md §8.2 documente sans ambiguïté :
  la même personne qui MONTE un dossier (`creer`/`evaluer`) ne doit pas pouvoir, en plus,
  le DÉCIDER, le DÉCAISSER ou le COMPTABILISER.

**Testé** : `apps/api/src/portal/service.test.ts` (« refuse le cumul instruction +
décision du cycle de crédit »), avec un test de non-régression confirmant que chaque rôle
seul reste autorisé (la règle porte sur le cumul, pas sur la permission elle-même).

## DEC-P4-elevation — fin-C2 : élévation vers l'autorité RBAC

**Constat** : `utilisateurs.configurer` (qui gouverne `POST /portal/users` et
`PATCH /portal/users/:id/roles`) est porté par `dg` **et** `chef_agence` (phase 1). Rien
n'empêchait un `chef_agence` de créer un compte et de lui attribuer le rôle `dg` — en lui
donnant, par ce détour, `roles.configurer` que le `chef_agence` lui-même ne possède pas.

**Décision** : `apps/api/src/portal/service.ts` (`assertNoRbacGovernanceElevation`) —
un compte qui ne porte pas lui-même `roles.configurer` ne peut pas en attribuer un qui le
donne. Appelé systématiquement (y compris quand le rôle demandé est `dg`, c'est
exactement le cas à intercepter), indépendamment de l'exemption `dg`/`super_admin`/
`system` du contrôle de cumul ci-dessus (qui, elle, ne s'applique qu'à
`assertNoCreditCycleCumulation`).

**Portée volontairement limitée à ce cas précis** (celui nommé par
plan-finalisation.md C2 : « un caissier ne peut pas créer un compte avec
`roles.configurer` »), et PAS à une égalité stricte des permissions (« un
sous-utilisateur ne peut pas recevoir plus que son créateur », lecture littérale de C2).
**Essayé et abandonné** : une IMF à huit rôles larges x permissions fines (RG-Q5) repose
sur des rôles SPÉCIALISÉS, pas hiérarchiques — `chef_agence` doit pouvoir créer un
`caissier` qui détient `caisse.ouvrir`/`epargne.creer` sans que `chef_agence` les
détienne lui-même ; `dg` doit pouvoir créer un `comptable` sans détenir
`comptabilite.executer`/`configurer`. Une égalité stricte aurait cassé ces deux usages
déjà décidés et testés (phase 1) — resserrer sur le seul cas `roles.configurer` couvre le
risque réel (élévation vers l'autorité RBAC) sans casser la spécialisation des rôles.

## DEC-P4-fin-D1b — Garde d'élévation de privilège dans le circuit crédit

**Constat** : `fin-D1` notait « garde d'élévation de privilège absente du circuit » —
`decideApplication` vérifiait déjà que `decidedBy ≠ approvedBy` (US-C-20), mais rien
n'empêchait l'évaluateur du dossier (`credits.evaluer`) d'être AUSSI le second validateur
indépendant (`approvedBy`) de sa propre évaluation.

**Décision** : `apps/api/src/credits/service.ts` (`decideApplication`) — refuse si
`approvedBy` est l'évaluateur enregistré (`loan_evaluations.evaluator_id`, déjà posé par
`evaluateApplication`). **`decidedBy` n'est volontairement PAS vérifié** : US-C-20
n'exige qu'UN second validateur distinct, déjà garanti par la vérification
`decidedBy ≠ approvedBy` existante ; resserrer sur `decidedBy` aussi aurait cassé le
parcours déjà testé (`db/credits.test.ts`, `db/credits-circuit.test.ts`) où l'évaluateur
reste le décideur principal et seul le second regard (`approvedBy`, avec son propre OTP)
change. C'est ce second regard qui doit être réellement indépendant de l'évaluation.

**Diagnostic de session** : un essai initial (bloquant aussi sur `decidedBy`) a d'abord
semblé provoquer un faux positif sur des tests existants lors d'une exécution complète de
la suite — après investigation, la cause réelle était un artefact de ce poste de travail
(édition du fichier source pendant qu'une exécution de test en arrière-plan le lisait
encore), pas un défaut de la garde elle-même : une exécution isolée propre, puis une
exécution complète propre (sans édition concurrente), confirment que la garde resserrée
sur `approvedBy` seul passe les 379 tests.

## DEC-P4-subusers — Sous-utilisateurs (fin-C1 à C4)

**Décision** : `users.manager_id` (migration `0104_users_manager.sql`), auto-référence
avec anti-cycle et profondeur maximale (6 niveaux) imposés **en base** par un trigger
(`app_users_manager_guard`, `BEFORE INSERT OR UPDATE OF manager_id`) — pas seulement une
CTE récursive côté lecture comme pour `roles.parent_id` : le produit exige explicitement
que le cycle soit refusé, pas seulement ignoré. `app_user_team(manager_id)` (SECURITY
DEFINER, même principe que `app_user_permissions`) renvoie l'équipe directe et indirecte.

**Service** (`apps/api/src/portal/service.ts`) : `setUserManager` (rattache/détache,
relaie le message du trigger en 409 plutôt qu'une erreur Postgres brute — piège noté
ci-dessous), `listTeam`, `reassignTeam` (réaffectation en lot). `setUserStatus` refuse
désormais de désactiver un compte tant que des sous-utilisateurs ACTIFS lui sont
rattachés (fin-C4), et révoque les sessions actives du compte désactivé
(`revokeAllUserSessions`) — fonction qui existait déjà (US-P-12) mais que **rien
n'appelait**, malgré un commentaire affirmant le contraire : la désactivation d'un compte
ne coupait pas ses sessions en cours.

**Piège Drizzle rencontré** : l'erreur du trigger SQL (anti-cycle/profondeur) n'apparaît
PAS dans `err.message` d'une erreur levée par Drizzle (`DrizzleQueryError`), qui ne
contient que le texte de la requête SQL échouée. Le message Postgres original est dans
`err.cause.message` — Drizzle enveloppe systématiquement l'erreur du driver `pg` dans
`cause`. Tout code qui inspecte le message d'une erreur Drizzle pour la traduire en
réponse HTTP doit regarder `cause`, pas `message`.

**API** (`apps/api/src/portal/portal.controller.ts`) : `PATCH /portal/users/:id/manager`,
`GET /portal/users/:id/team`, `POST /portal/users/reassign` — toutes sous
`utilisateurs.configurer` (même gate que les autres écritures sur un compte).

**Hors périmètre de cette passe, documenté** : l'écran d'équipe (fin-C3, « vue
arbre/organigramme », filtrage par agence, réaffectation en lot depuis l'UI) n'a pas de
contrepartie dans `apps/web` — seule l'API existe (`listTeam`/`reassignTeam`), testée. Un
écran dédié est un chantier d'interface à part, pas une correction technique ponctuelle ;
le même raisonnement que fin-A1 en phase 1 (écran manquant ≠ anomalie de calcul).

## DEC-P4-matrix-test — `rbac-matrix.test.ts`, et un effet de bord trouvé en l'écrivant

**Décision** : `apps/api/src/roles/rbac-matrix.test.ts` verrouille la matrice des huit
rôles par de VRAIS appels `gatePermission`/`requirePermission` sur des comptes portant les
rôles RÉELS (seedés), pas des rôles de test ad hoc — contrairement au reste du dépôt.
Pour rester correct quel que soit l'ordre d'exécution des fichiers (`fileParallelism:
false` sérialise, mais ne garantit aucun ORDRE), il rejoue les seeds (idempotents,
`scripts/seed.mjs`) dans son `beforeAll` avant de lire la matrice.

**Effet de bord découvert en l'écrivant** : `groups.test.ts` et `roles/service.test.ts`
réécrivent temporairement les permissions des rôles SEED `agent_groups` et `chef_agence`
(via `createTestRole`/`createRole` avec un périmètre volontairement restreint pour tester
un refus) et ne les restaurent jamais explicitement — seul un `yarn seed` rejoué répare
l'état. C'est la raison structurelle pour laquelle `rbac-matrix.test.ts` rejoue les seeds
lui-même plutôt que de supposer la matrice intacte.

**Collision trouvée et corrigée** : `cash/registers.test.ts`, `groups.test.ts`,
`roles/service.test.ts` et `structures/service.test.ts` réutilisaient les codes
`dg_cash`/`dg_groups`/`dg_roles`/`dg_structures` pour des rôles de test À PÉRIMÈTRE
VOLONTAIRE (convention historique, avant qu'ils ne désignent de vrais rôles produit).
Depuis leur suppression (DEC-P4-roles), rejouer le seed pendant qu'un de ces rôles de
test existe encore en base déclenche l'invariant qui vérifie leur absence — un faux
« la migration 0103 n'a pas tourné ». Corrigé en renommant ces quatre codes de test vers
la convention déjà établie dans le dépôt pour les rôles ad hoc (`jrole_*`, voir
`access2.test.ts`) : `jrole_cash_dg`, `jrole_groups_dg`, `jrole_roles_dg`,
`jrole_structures_dg`.

## DEC-P4-ch5 — Alignement du client web (`/bo/roles`)

**Constat vérifié** : le menu web (`apps/web/src/lib/menu.ts`) et le menu serveur
(`apps/api/src/me/me.controller.ts`, `MENU_DEFINITION`) étaient déjà identiques (mêmes
modules, libellés, routes, groupes, dans le même ordre) — `CH-5-MENU` était déjà
satisfait, aucune correction nécessaire. Pas de garde automatisée inter-workspaces contre
une dérive future (API et web sont deux projets TypeScript séparés, sans configuration de
résolution de module entre eux) — limitation documentée, pas bloquante.

**Corrigé** (`CH-5-PAGE`) : `apps/web/src/app/bo/roles/page.tsx` affichait TOUJOURS les
actions d'écriture (créer un rôle, éditer les permissions, ajouter une délégation,
supprimer un rôle), quelle que soit la permission du compte connecté — seul le 403
serveur arrêtait un utilisateur sans droit. Conditionnées désormais sur
`permissions` (`useSession()`), au même pattern que `apps/web/src/app/bo/utilisateurs
/page.tsx` (`canConfigure`) : `roles.creer` pour la création, `roles.configurer` pour
l'éditeur de permissions et les délégations, `roles.supprimer` pour la suppression (en
plus des conditions déjà existantes : rôle template ou avec membres).

## ES-PRISMA-RLS (phase 2 → 4) — infrastructure construite, migration reportée

Voir [security.md](security.md) §9 pour le détail technique. En résumé : le client Prisma
RLS-strict (`getScopedPrisma()`, `apps/api/src/db/scoped-pool.ts` +
`apps/api/src/db/prisma-client.ts`) est construit, avec :

- `scoped-pool.ts` réécrit pour lire le `PoolClient` de la transaction HTTP courante
  (`requestContext`, extrait dans son propre module `request-context.ts` pour éviter un
  cycle d'import) plutôt qu'une variable globale (le code mort découvert en phase 2 était
  en plus NON sûr pour des requêtes concurrentes — une seule variable de module partagée
  entre toutes les requêtes) ;
- `release()` neutralisé par un Proxy sur le `PoolClient` retourné à Prisma (méthodes
  renvoyées liées à l'objet réel pour ne pas corrompre l'état interne du client `pg`) —
  Prisma ne peut donc pas rendre au pool, en cours de requête, la connexion que
  `tenantMiddleware` relâchera lui-même en fin de requête ;
- `prisma.$transaction()` bloqué explicitement sur ce client (message clair plutôt
  qu'une erreur SQL opaque).

**Essayé, puis retiré** : rerouter `getPrisma()` lui-même vers ce client dès qu'une
transaction HTTP est ouverte a cassé 65 tests — plusieurs appelants lancent une requête
Prisma en « fire-and-forget » après la réponse HTTP (ex. `notifyNewUser(...).catch(...)`
dans `portal/service.ts`, volontairement non attendue pour ne jamais faire échouer la
réponse sur un SMTP injoignable). Le client RLS-strict exige la connexion encore ouverte ;
une requête exécutée après coup échoue. `getPrisma()` garde donc son comportement
historique (`decisions-phase2.md` DEC-P0, inchangé) ; la migration vers le client
RLS-strict se fera appelant par appelant, en utilisant `getScopedPrisma()` directement
après avoir vérifié l'absence de ce motif différé — inventaire non fait dans cette passe
(environ 180 usages Prisma estimés en phase 2, 12 fichiers source réels).

## Constats : items déjà résolus (documentation périmée)

- **`CH-5-MENU`** — déjà résolu (voir DEC-P4-ch5 ci-dessus).
- **`PLAN-SEC-prisma-hors-rls` (chiffrage)** — le compte réel est 12 fichiers source
  utilisant `getPrisma()` (hors tests, hors documentation), pas « 14 fichiers » ni
  « environ 180 usages » comme l'estimait `plan-erp-global.md` §5 point 14 — à corriger
  dans ce document si un futur inventaire fin confirme ce chiffre plus précis.

## Hors périmètre de cette phase, documenté

- **`RG-Q5-CUMUL` sur `chef_agence`** (cumul `credits.decider` + `caisse.encaisser`) :
  question ouverte, pas tranchée — voir DEC-P4-cumul.
- **Écran d'équipe web** (fin-C3) : API prête et testée, pas d'écran — voir
  DEC-P4-subusers.
- **Migration complète `getPrisma()` → `getScopedPrisma()`** : infrastructure prête,
  migration appelant par appelant non commencée — voir ES-PRISMA-RLS ci-dessus.
- **`actors.md`/`security.md`** : corrigés par des sections d'addenda (§10 et §9
  respectivement) documentant l'état réel après cette phase, pas une réécriture complète
  des sections aspirationnelles antérieures (multi-niveaux plateforme, groupes
  d'utilisateurs) qui ne correspondent à aucun code existant depuis ADR-007.
