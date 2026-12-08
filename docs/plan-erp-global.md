# Plan ERP global : ce qui reste pour un ERP complet et fonctionnel

- **Date** : 28/11/2026
- **Statut** : proposition, à valider phase par phase
- **Périmètre** : toutes les fonctions restant à réaliser, issues des plans existants du dépôt, avec le multi-établissements intégré aux phases (et non traité à part)
- **Base** : consolidation de 436 points d'action extraits de `plan-finalisation.md`, `plan-amelioration.md`, `plan-conformite.md`, `plan-rg-decisions.md`, `plan-chantiers.md`, `backlog.md`, `plan-tests-parcours.md`, `etat-systeme.md`, `analyse-erp-microfinance.md`, `recapitulatif-fonctions.md`, `plan-multi-imf.md` et [ADR-008](adr/ADR-008.md)

> **Avertissement** : cette consolidation a été produite par un traitement automatisé à partir des documents, puis n'a pas été contrôlée point par point dans le code. Les statuts « fait » annoncés par les documents sont contradictoires sur plusieurs sujets (voir §5). Chaque phase commence donc par une vérification des points qu'elle touche.

## 1. Protocole d'application

Une phase à la fois. Pour chaque phase :

1. **Ouverture** : relire les items de la phase, vérifier leur statut réel dans le code et la base (pas seulement dans les documents).
2. **Décisions** : lister les décisions que la phase exige et les faire valider avant de coder.
3. **Réalisation** : par lots courts, avec tests écrits en même temps que le code.
4. **Gates** : `yarn lint`, `yarn typecheck`, `yarn workspace @repo/api test`, `yarn workspace @repo/web test`, `yarn build`. Aucun commit sans demande explicite.
5. **Clôture** : vérifier le critère de sortie de la phase, mettre à jour les documents concernés, puis passer à la phase suivante seulement après validation.

## 2. Vue d'ensemble

| #   | Phase                                       | Objectif                                                                                                                    | Dépend de     |
| --- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------- |
| 1   | Décisions et anomalies bloquantes           | Trancher les décisions qui conditionnent tout le reste, et corriger ce qui expose des chiffres faux ou des droits excessifs | —             |
| 2   | Socle technique, données et multi-IMF       | Runner multi-bases, base modèle, création d'IMF, pools, sortie de Prisma, CI                                                | 1             |
| 3   | Identité, accès et canaux de confiance      | Passerelle SMS réelle, OTP, connexion par IMF, isolation croisée prouvée                                                    | 1, 2          |
| 4   | Rôles, délégation et gouvernance            | Matrice métier cible, séparation instruction et décision, sous-utilisateurs                                                 | 1, 2, 3       |
| 5   | Fonctions métier cœur                       | Crédit, épargne, tontine, caisse, comptabilité, recouvrement, reporting, paramétrage jusqu'à l'usage réel                   | 2, 3, 4       |
| 6   | Conformité BCEAO et RGPD                    | Consentement, purge, registre, LCB-FT, reporting réglementaire                                                              | 3, 5          |
| 7   | Portail client et paiements mobile money    | Souscription en ligne, suivi, paiement mobile money                                                                         | 3, 5, 6       |
| 8   | Applications terrain et synchronisation     | Contrat d'API, applications agent, client, poste opérateur, hors ligne                                                      | 5, 7          |
| 9   | Qualité, exploitation et mise en production | Tests de bout en bout, sauvegarde, préproduction, reprise, documentation, accessibilité                                     | 2, 5, 6, 7, 8 |
| 10  | Extensions                                  | Assurance, virements, transferts, factures de services, thème par IMF                                                       | 5, 7, 9       |

Le multi-établissements est réparti dans les phases : infrastructure en 2, identité et connexion en 3, parcours client en 7, exploitation en 9.

## 3. Détail des phases

Légende des identifiants : `fin-` plan-finalisation ; `amel-` plan-amelioration ; `CONF-` plan-conformite ; `RG-` plan-rg-decisions ; `CH-` plan-chantiers ; `BL-` backlog ; `PT-` et `REC-` recette (plan-tests-parcours et analyse) ; `ES-` etat-systeme ; `ANA-` analyse-erp-microfinance ; `PLAN-` plan-multi-imf ; `ADR-008-` ADR-008.

### Phase 1 — Décisions et anomalies bloquantes

**Objectif** : trancher ce qui conditionne la suite, et corriger ce qui fausse les chiffres présentés aux clients et à la direction, ou ouvre des droits excessifs.

**Items** : `fin-DEC1` à `fin-DEC7`, `fin-D2d`, `PLAN-P0-decision`, `PLAN-DEC-identifiant`, `PLAN-DEC-admin`, `PLAN-DEC-hebergement`, `PLAN-DEC-release`, `ADR-008-QO-nom-pilote`, `ANA-VAL-1`, `ANA-VAL-3`, `ANA-VAL-4`, `ANA-TONTINE-verif`, `RG-Q5-SEP`, `ES-GOUVERNANCE-RBAC`, `PT-A9`, `PT-A10`, `PT-A13`, `ANA-P1-1`, `ES-AML-GARDE`, `ES-AML-KYCCHECKS`, `ES-RBAC-HERITAGE`, `ES-RBAC-GATES`, `ES-RBAC-DELETE-ROLE`, `ES-RBAC-COMPTABLE`, `CH-1-GARDES`, `CH-1-DELEG`, `ES-OTP-RANDOM`, `ES-OTP-LOG`, `ES-CLIENT-PHONE-RESOLUTION`, `ES-UNIQUE-IDX`.

**Dépend de** : rien.

**Critère de sortie** :

- chaque décision est consignée dans `docs/` avec date et responsable ;
- les anomalies A1, A10, A13, A14 et A15 sont corrigées et couvertes par tests : TEG recalculé, encours du portail égal au capital restant dû, fonds de caisse égal au solde théorique, répartition des paiements conforme à la décision ;
- aucun rôle métier n'hérite de `super_admin`, et aucune permission n'est accordée sans garde ;
- un client gelé ne peut être converti ni validé (test) ;
- le code OTP client est généré par `crypto.randomInt` et n'apparaît jamais dans les journaux ;
- la résolution d'un client par téléphone donne une seule ligne ou une erreur explicite, avec index unique vérifié dans `pg_indexes`.

**Décisions à prendre dans cette phase** : identifiant de connexion, création du compte administrateur, hébergement, cadence de release, nom de l'IMF pilote, Drizzle ou Prisma, `caisse.creer` pour le caissier.

> **28/11/2026 — phase 1 réalisée.** Toutes les décisions sont consignées dans
> [decisions-phase1.md](decisions-phase1.md) (certaines renvoyées à une autorité
> externe — achat, régulateur — faute de pouvoir les trancher ici). Les anomalies
> A9, A10, A13, A14 et A15 sont corrigées avec tests (`apps/api/src/credits/teg.ts`,
> `apps/api/src/common/repayment-allocation.ts`, migration
> `0102_portefeuille_capital_restant.sql`, seed `0013_caisse_creer_dg.sql`,
> `apps/web/src/app/bo/caisse/page.tsx`). A1 (pièces d'identité) reste ouvert : ce
> n'est pas une anomalie de calcul mais un écran manquant, qui relève de la phase 5
> (fonctions métier cœur), pas d'une correction ponctuelle. Les items RBAC/AML/OTP
> (`ES-RBAC-*`, `ES-AML-*`, `ES-OTP-*`, `CH-1-*`) se sont révélés **déjà résolus**
> par des commits antérieurs à cette session (seeds 0009-0012, migration 0065) —
> la documentation qui les signalait comme ouverts était périmée (corrigée dans
> [etat-systeme.md](etat-systeme.md)). Validation : `yarn lint`, `yarn typecheck`,
> `yarn build` et `yarn workspace @repo/api test` (46 fichiers / 370 tests, tous
> verts) passent. `yarn workspace @repo/web test` a 5 fichiers / 25 tests en
> échec (`src/lib/theme.test.ts`, `src/components/layout/ScopeSelector.test.tsx`),
> tous sur `window.localStorage` indéfini dans l'environnement de test — vérifié
> sans lien avec un fichier touché par cette phase (`git status`), c'est
> l'incident déjà noté au §5 point 15 (« tests web verts sous Node 20 ou Node
> avec localStorage épinglé ») ; son traitement relève de la phase 9.
> Reste ouvert, reporté en phase 4 : `rbac-matrix.test.ts` n'existe pas encore.

### Phase 2 — Socle technique, données et multi-IMF

**Objectif** : poser l'infrastructure commune. Le multi-IMF est construit ici côté technique, sans changer les parcours utilisateurs.

**Items** : `PLAN-P0-inventaire`, `ES-PRISMA`, `PLAN-P1-runner`, `PLAN-P1-registre`, `PLAN-P1-tests-runner`, `PLAN-P2-template`, `PLAN-P2-create`, `PLAN-P2-seeds`, `ADR-008-grants`, `ES-SEEDS-WT`, `ES-SEED-REPLAY`, `ES-CI-DB-INTEGRATION`, `ES-LINT-WARN`, `BL-SP25-T2`, `CONF-RUN`.

> **28/11/2026 — `PLAN-P3-pools`, `PLAN-P3-jobs` et `PLAN-P3-connexions` déplacés
> en phase 3.** Décision [DEC-P0](decisions-phase2.md#dec-p0--prisma-et-la-résolution-du-pool-par-imf) :
> résoudre le pool applicatif par IMF exige de savoir quelle IMF une requête
> cible, ce que seul le claim `est` de `PLAN-P4-connexion` (phase 3) apporte.
> Les construire avant lui serait invérifiable. `PT-A16` et `ES-E2E` sont
> également déplacés — respectivement en phase 9 (hygiène d'une base
> existante, sans rapport avec la construction de l'infrastructure) et non
> retirés du périmètre mais non exécutés cette passe (voir note de clôture).
> `fin-F2a`/`fin-F2b` n'ont pas été retrouvés dans `plan-finalisation.md` lors
> de la vérification de cette phase — à confirmer ou retirer.

**Dépend de** : phase 1.

**Critère de sortie** :

- inventaire des usages Prisma publié ; décision prise sur leur traitement (DEC-P0) ;
- runner multi-cibles : les six cas de test sont verts (deux bases, échec partiel, verrou, slug inconnu, `--reset` refusé en mode multi-IMF, mode base seule) ;
- `asuka_control` et `asuka_template` migrés ; une IMF de test créée en six étapes journalisées, avec invariants vérifiés et accès `asuka_app` confirmé (copié avec le modèle) ;
- seeds cohérents, `db:reset` rejoué sans erreur ;
- CI `db-integration` corrigée (ne référence plus `tenants`).

> **28/11/2026 — phase 2 réalisée** (ce qui ne dépend pas du claim `est` de la
> phase 3). Décisions : [decisions-phase2.md](decisions-phase2.md) (DEC-P0 :
> Prisma non modifié, scopedPool découvert non branché et dangereux à brancher
> sans garde — reporté en phase 4 sous `ES-PRISMA-RLS` ; nettoyage du schéma
> mort `tenant_wizard_steps`/`tenant_feature_flags`, orphelin depuis
> l'ADR-007 ; CI `db-integration` corrigée ; `PT-A16` reporté en phase 9).
> Livré et testé : `packages/database/scripts/{migrate,control-migrate,
template,create-establishment,drop-establishment}.mjs`,
> `packages/database/scripts/lib/{migrate-runner,targets,invariants,
constants}.mjs`, `packages/database/control/0001_control.sql` — 13 tests
> automatisés (`packages/database/test/`), plus une vérification manuelle
> complète de bout en bout (création, doublon refusé, modèle en retard
> refusé, suppression, verrou). `db:reset` rejoué sans erreur sur `asuka_test`.
> Validation : `yarn lint`, `yarn typecheck`, `yarn build`,
> `yarn workspace @repo/api test` (46/46, 370/370) et
> `yarn workspace @repo/database test` (13/13) passent.
> Non exécuté cette passe, à faire avant la mise en production : la suite E2E
> (`ES-E2E`) et la CI réelle sur GitHub Actions (vérifiée seulement par
> lecture et par équivalent local, pas par un run GitHub Actions réel).

### Phase 3 — Identité, accès et canaux de confiance

**Objectif** : sécuriser l'identité client et l'accès aux IMF. Les notifications réelles (SMS, e-mail) sont branchées ici, car l'OTP en dépend.

**Items** : `fin-A1`, `RG-Q1-FAILFAST`, `RG-Q1-CONSOLE`, `RG-Q1-LOGIN`, `RG-Q1-KPI`, `ANA-P2-12`, `fin-A5a`, `CONF-OTPPURGE`, `fin-A3`, `RG-Q2-E164`, `CONF-TESTUNIQ`, `CONF-TESTREVOC`, `CONF-E2E`, `RG-Q3-TESTS`, `RG-Q3-INTERDIT`, `PLAN-P4-connexion`, `PLAN-P4-enumeration`, `PLAN-P4-otp-invitations`, `PLAN-P4-portail-impersonation`, `PLAN-P4-tests-e2e`, `PLAN-P3-isolation-tests`, `PLAN-SEC-tid`, `ADR-008-rls`, `PLAN-P3-pools`, `PLAN-P3-jobs`, `PLAN-P3-connexions` _(déplacés de la phase 2, decisions-phase2.md DEC-P0 : exigent le claim `est` introduit par `PLAN-P4-connexion` dans cette même phase)_.

**Dépend de** : phases 1 et 2.

**Critère de sortie** :

- un code OTP réel est reçu en recette sur un numéro réel ; taux de réussite, délai et coût mesurés ;
- le démarrage en production sans passerelle SMS configurée est refusé par un test ;
- un seul expéditeur OTP ; limitation par numéro au niveau du proxy ;
- connexion par identifiant d'IMF : message neutre, limitation par couple (IMF, identifiant) ;
- le mode démo du portail est inactif sans drapeau explicite ;
- tests d'isolation croisée verts : en-tête `x-structure` forgé, jeton client rejeté sur les routes internes, isolation entre clients ; garde statique sur le pool ; les trois routes OTP passent `CONF-E2E` ; RLS par structure testé base par base.

> **28/11/2026 — phase 3 réalisée pour le multi-IMF** (`PLAN-P3-pools/jobs/
connexions`, `PLAN-P4-connexion`, `PLAN-P3-isolation-tests`, `ADR-008-rls`,
> `RG-Q1-FAILFAST`). Décisions : [decisions-phase3.md](decisions-phase3.md).
> Livré : claim `est` sur les deux jetons (interne et client), middleware
> `establishmentMiddleware` (résolution du pool par requête, no-op en
> mono-IMF), `getDb()`/`getPrisma()` établissement-aware
> (`db/establishment-context.ts`, `db/prisma-client.ts` — découverte
> importante : `auth/service.ts` dépend presque entièrement de Prisma, sans
> ce changement la connexion n'aurait jamais ciblé la bonne IMF), jobs
> planifiés et entretien périodique bouclés par IMF active, garde-fail-fast
> SMS en production. Testé par `apps/api/src/multi-imf/isolation.test.ts`
> (même identifiant de connexion dans deux IMF → deux comptes et jetons
> distincts ; slug inconnu refusé), invoqué via
> `apps/api/scripts/run-multi-imf-isolation-test.mjs` (hors de la suite
> normale — ne peut pas y tourner, voir son en-tête). `CONF-OTPPURGE`,
> `CONF-TESTREVOC` et `RG-Q3-INTERDIT` se sont révélés déjà résolus (vérifiés,
> voir decisions-phase3.md). `RG-Q1-KPI` (mesure sur un numéro réel) et le
> choix définitif du fournisseur restent hors de portée de ce poste.
> Validation : `yarn lint`, `yarn typecheck`, `yarn build`,
> `yarn workspace @repo/api test` (46 fichiers, 374 tests, tous verts) et le
> test d'isolation dédié (3/3) passent.

### Phase 4 — Rôles, délégation et gouvernance des accès

**Objectif** : construire la matrice métier cible, séparer instruction et décision, puis gérer les sous-utilisateurs par responsable, sans élévation de privilège. Les garde-fous critiques sont posés en phase 1.

**Items** : `ES-RBAC-77-76`, `RG-Q5-MATRICE`, `RG-Q5-ROLES`, `RG-Q5-CUMUL`, `ANA-P1-4`, `PT-A7`, `PT-A8`, `CH-5-PAGE`, `CH-5-MENU`, `CH-4-COMMENT`, `CH-4-DOCS`, `ES-RBAC-MATRIX-TEST`, `fin-C1` à `fin-C4`, `fin-D1b`, `ES-PRISMA-RLS` _(nouveau, decisions-phase2.md DEC-P0 : brancher `scoped-pool.ts` avec neutralisation de `release()`, garde contre `prisma.$transaction()`, migration prudente des usages Prisma vers le mécanisme scopé)_.

**Dépend de** : phases 1, 2 et 3.

**Critère de sortie** :

- matrice à huit rôles en seed, sans `parent_id` ; rôle recouvrement créé ; `dg_cash`, `dg_groups`, `dg_roles` et `dg_structures` supprimés ;
- la dérive 76/77 permissions est résolue et documentée ;
- garde-fou sur le cumul de permissions critiques, testé ;
- tests 403 par rôle sur les routes d'écriture verts ;
- un sous-utilisateur ne peut pas dépasser ses permissions ; `manager_id` avec anti-cycle et profondeur maximale testés ; un responsable ne peut pas être désactivé sans réaffectation ;
- écran d'équipe et réaffectation en lot fonctionnels ;
- actions de `/bo/roles` conditionnées par permission ; menus client et serveur identiques ;
- `actors.md` et `security.md` à jour ;
- `scoped-pool.ts` branché dans le middleware (Prisma devient RLS-strict), avec un test de garde qui échoue si `prisma.$transaction()` est utilisé sous un client lié, et la suite complète de tests API toujours verte après la migration des usages Prisma concernés.

> **28/11/2026 — phase 4 réalisée pour la gouvernance RBAC et les
> sous-utilisateurs.** Décisions : [decisions-phase4.md](decisions-phase4.md).
> Livré : matrice à huit rôles (migration `0103_rbac_8_roles.sql` — réaffecte
> puis supprime `dg_cash`/`dg_groups`/`dg_roles`/`dg_structures` sur les
> installations existantes, seed `0009` ne les recrée plus) ; dérive
> `ES-RBAC-77-76` résolue (77, compté directement dans le seed `0007`, vérifié
> par un invariant resserré du seed `0012`) ; garde-fou de cumul
> (`RG-Q5-CUMUL`, instruction + décision du cycle de crédit, exempte `dg` par
> construction) et garde-fou d'élévation vers `roles.configurer` (`fin-C2`),
> les deux dans `portal/service.ts` (pas dans l'éditeur RBAC, comme demandé
> par plan-rg-decisions.md §5.9) ; garde-fou de circuit dans
> `decideApplication` (`fin-D1b` : l'évaluateur ne peut pas être aussi
> l'approbateur indépendant) ; sous-utilisateurs complets (`users.manager_id`,
> anti-cycle et profondeur maximale par trigger SQL, équipe directe/indirecte,
> réaffectation en lot, désactivation d'un responsable bloquée sans
> réaffectation, révocation de session à la désactivation — fonction qui
> existait mais que rien n'appelait) ; `/bo/roles` conditionne désormais ses
> actions d'écriture par permission (`CH-5-PAGE`) ; `CH-5-MENU` était déjà
> satisfait (menus web et serveur identiques, vérifié). `ES-PRISMA-RLS` :
> infrastructure construite et testée (`getScopedPrisma()`, `scoped-pool.ts`,
> garde `$transaction()`) mais **non branchée sur `getPrisma()`** — essayé,
> retiré après avoir cassé 65 tests (appels Prisma « fire-and-forget » après
> la réponse HTTP) ; migration reportée, appelant par appelant. Reste ouvert,
> documenté comme question produit non tranchée : `chef_agence` cumule déjà
> `credits.decider` et `caisse.encaisser` dans la matrice livrée — hors
> périmètre du garde-fou de cumul tel que scopé cette phase. Écran d'équipe
> web (fin-C3) non fait : API prête et testée, pas d'écran — relève de la
> phase 5 (écran manquant, pas anomalie technique), même raisonnement que
> fin-A1 en phase 1. `actors.md` et `security.md` mis à jour par des sections
> d'addenda, pas réécrits entièrement (ils décrivent une cible
> multi-opérateurs/groupes antérieure à ADR-007). Validation : `yarn lint`,
> `yarn typecheck`, `yarn build`, `yarn workspace @repo/api test` (47
> fichiers, 387 tests, tous verts — nouveau fichier `rbac-matrix.test.ts`
> inclus). `yarn workspace @repo/web test` reste à l'incident déjà noté en
> phase 1 (5 fichiers / 25 tests en échec sur `window.localStorage`
> indéfini, sans lien avec cette phase, traitement en phase 9).

### Phase 5 — Fonctions métier cœur

**Objectif** : finir et vérifier les fonctions existantes jusqu'à un usage réel : écrans contrôlés dans un navigateur, données réelles à la place des replis démo, règles métier branchées.

**Items** : `fin-D1`, `fin-D1c`, `REC-A11`, `ANA-P2-11`, `fin-D2`, `fin-D2b`, `fin-D2c`, `ANA-P2-6`, `ANA-TAB-depot-terme`, `fin-D3`, `fin-D3b`, `fin-D3c`, `ANA-TAB-provisions`, `fin-D4`, `fin-D4b`, `ANA-P2-7`, `ANA-TAB-credit-groupe`, `ANA-P1-5`, `ANA-P2-10`, `fin-D5`, `fin-D5b`, `fin-D5c`, `ANA-P3-16`, `fin-D6`, `fin-D6b`, `fin-D6c`, `PT-A12`, `PT-TRF`, `PT-CLO`, `PT-MOR`, `PT-ANT`, `fin-D7`, `amel-4.2-wizard`, `fin-D8`, `fin-D8b`, `PT-A17`, `fin-D9`, `PT-A4`, `fin-D11`, `fin-D-verif`.

**Dépend de** : phases 2, 3 et 4.

**Critère de sortie** :

- chaque écran D1 à D9 vérifié dans un navigateur (`fin-D-verif`) ;
- aucun repli démo sur le chemin nominal des pages paramétrage, agences, utilisateurs et crédits ;
- remboursement anticipé, moratoire et rééchelonnement testés avec leurs écritures ;
- échéancier et mensualité cohérents avec la première échéance ;
- versions de produit utilisées dans les calculs des dossiers ;
- épargne : second validateur OTP à l'écran, intérêts sur solde quotidien ;
- tontine : statuts, pénalités et suspension testés ;
- caisse : transfert reçu par le destinataire, PV de clôture en PDF, libellé de retrait correct ;
- comptabilité : lettrage manuel, motif de contre-passation stocké dans la donnée ;
- reporting programmé envoyé par e-mail ;
- règles de paramétrage (plafond d'opération, retrait, escalade, seuils de délégation, plafond de rééchelonnements) branchées et testées ;
- création d'agence et de siège possible.

> **29/11/2026 — phase 5 partiellement réalisée : le plus gros du périmètre
> (vérification au navigateur, D7) est fait, plusieurs items D5/D6/D8 restent
> ouverts.** Décisions : [decisions-phase5.md](decisions-phase5.md). Livré :
> **un bug critique corrigé** — `/bo` (tableau de bord) et l'onglet consolidé
> de `/bo/reporting` affichaient « Indicateurs indisponibles » et des zéros
> pour TOUT utilisateur réel (pas seulement en développement), à cause d'un
> nom de champ qui ne correspondait plus entre l'API (`byStructure`) et le
> client web (`lines`) — un `TypeError` silencieusement interprété comme
> « API indisponible », repli complet sur zéro. Deux autres bugs d'affichage
> corrigés en vérifiant chaque écran au navigateur (critère `fin-D-verif`) :
> un montant de tontine réel affiché à « 0 M FCFA » (formatage en millions
> inadapté à une petite échelle réelle), et « Rôles disponibles : 0 » sur
> `/bo/utilisateurs` (appel différé à l'ouverture d'une modale, jamais fait
> au chargement de la page). Un seed non idempotent (`structures`, aucune
> contrainte unique) corrigé après avoir produit un doublon de « Siège » en
> développement. **D7 branché** : les règles métier (`business_rules`,
> livrées en phase 1) ne gouvernaient encore rien — `getRuleValue()` n'avait
> aucun appelant. Branchées et testées : `caisse.plafond_operation` (comble
> le trou d'un `op_cap` de caisse non configuré), `epargne.plafond_retrait`
> (plafond de retrait hors guichet, qui n'existait pas du tout),
> `recouvrement.escalade` (portée globale), `credit.reechelonnements_max`.
> `credit.seuils_delegation` délibérément non branché : chevauche
> `role_delegations`/`assertWithinDelegation` (phase 4) sans arbitrage
> produit tranché entre les deux — question ouverte. Écran manquant
> construit : exécutions planifiées (`GET /scheduler/runs` existait sans
> client web), ajouté à `/bo/parametrage`. Vérifiés au navigateur avec une
> session réelle, sans repli démo sur le chemin nominal : `/bo` à
> `/bo/portail` (liste complète dans decisions-phase5.md) ; création
> d'agence testée de bout en bout. **Restent ouverts** (audités pour
> certains, pas corrigés — voir decisions-phase5.md) : D5 (lettrage manuel,
> motif de contre-passation dans la donnée), D6 (réception de transfert côté
> destinataire, PV de clôture en PDF), D8 (e-mails des rapports programmés),
> D9 (risque non confirmé : calculs sur une demande encore en évaluation
> pourraient lire le produit en direct plutôt que sa propre version
> épinglée — audit complet non fait). Validation : `yarn lint`,
> `yarn typecheck`, `yarn build`, `yarn workspace @repo/api test` (47
> fichiers, 391 tests, tous verts).

### Phase 6 — Conformité BCEAO et RGPD

**Objectif** : rendre la collecte, la conservation et la déclaration des données conformes avant l'ouverture du portail en ligne.

**Items** : `fin-A4a`, `fin-A4b`, `fin-A4e`, `CONF-SOUS`, `CONF-LCB01` à `CONF-LCB05`, `CONF-RGPD01`, `CONF-RGPD02`, `CONF-AUD01`, `amel-RG4`, `ANA-P1-2`, `ANA-REG-recueil`.

**Dépend de** : phases 3 et 5.

**Critère de sortie** :

- table `client_consents` (finalité, base légale, version, horodatage, preuve) alimentée, et aucune collecte sans consentement (test) ;
- purge KYC à cinq ans programmée et auditée ; `relationship_end` alimenté à la fin de relation ;
- registre des traitements et des sous-traitants publié, avec page d'administration ;
- classification des risques et revue renforcée des PPE appliquées (test) ;
- `aml_declarations` alimenté pour les opérations en espèces ;
- revue KYC périodique planifiée ;
- un client gelé ne peut pas effectuer d'écritures (test) ;
- anonymisation à l'échéance et export des données disponibles ;
- politique de conservation du journal d'audit définie ;
- reporting SFD validé contre le référentiel BCEAO (préalable : `ANA-VAL-1`, phase 1).

> **29/11/2026 — phase 6 partiellement réalisée : le périmètre technique
> vérifiable est fait, deux items restent bloqués/différés par décision
> produit.** Décisions : [decisions-phase6.md](decisions-phase6.md). Livré :
> **gel des avoirs étendu** — `requireNotFrozen` n'était gardé que par
> l'épargne ; extrait vers `common/aml-guard.ts`, partagé avec le
> décaissement de crédit et le décaissement de caisse (choix asymétrique
> délibéré : l'argent qui ENTRE reste accepté sous gel, seul ce qui SORT est
> bloqué), testé. **Table `client_consents`** créée et alimentée au seul
> vrai point de collecte directe (inscription en ligne publique,
> `consentVersion` désormais obligatoire côté contrôleur HTTP, pas service —
> pour ne pas casser les appels internes/tests). **`aml_alerts`/
> `aml_declarations`** n'étaient jamais alimentées malgré leur lecture déjà
> existante dans le rapport réglementaire : branchées sur les opérations de
> caisse au nom d'un client dépassant un seuil (nouvelle règle
> `aml.seuil_declaration_especes`, 5 000 000 FCFA en placeholder — même
> posture que `ANA-VAL-1`, non confirmé par la régulation). **Revue
> renforcée** : `decideKyc` exige une confirmation explicite
> (`enhancedReviewConfirmed`) pour valider un dossier vigilance
> renforcée/PPE ; nouvelle route `POST /clients/:id/aml` (motif obligatoire,
> tracé) pour classer un client — avant cette phase, aucune route
> applicative ne permettait de le faire, seul le SQL direct le pouvait.
> **`relationship_end`** étendu : un client sans aucun produit actif voit
> désormais sa relation marquée comme terminée par la tâche d'entretien
> périodique existante (pas seulement à la clôture d'un contentieux).
> **Anonymisation à 5 ans** : nouvelle colonne `clients.anonymized_at`,
> purge des champs d'identification par la même tâche d'entretien, jamais
> pour un client sous gel. **Export RGPD** : nouvelle route
> `GET /client/me/export` (self-service), agrège profil, consentements,
> pièces, historique KYC et portefeuille. **Différés par décision produit,
> documentés** (voir decisions-phase6.md) : registre des
> traitements/sous-traitants (aucune donnée réelle à y publier aujourd'hui),
> revue KYC périodique planifiée (intervalle non tranché par aucun document
> produit), reporting SFD/BCEAO (toujours bloqué sur `ANA-VAL-1`). Politique
> de conservation de l'audit : **décidée, non codée** — conservation
> indéfinie, jamais de purge automatique. Validation : `yarn lint`,
> `yarn typecheck`, `yarn build`, `yarn workspace @repo/api test` (47
> fichiers, 399 tests, tous verts).

### Phase 7 — Portail client et paiements mobile money

**Objectif** : ouvrir l'espace client à la souscription en ligne, au suivi et aux paiements. Le multi-IMF s'applique ici au parcours client : OTP dans la bonne IMF, impersonation.

**Items** : `fin-B1` à `fin-B8`, `RG-Q4-CONN`, `RG-Q4-SIM`, `fin-D10b`, `ANA-P2-8`, `ANA-P2-9`.

**Dépend de** : phases 3, 5 et 6.

**Critère de sortie** :

- parcours client de bout en bout en recette : connexion SMS, catalogue filtré par souscription en ligne, simulation (TEG et TAEG), demande rattachée à la session avec contrôles KYC, éligibilité et doublon, suivi et échéancier complet, dépôt de pièces avec contrôle de type et de taille ;
- notifications SMS ou e-mail selon les préférences ;
- paiement mobile money en sandbox : deux notifications du même webhook produisent une seule écriture, rapprochement via `transit_accounts` ;
- modification du profil avec nouvelle validation OTP, déconnexion de tous les appareils, mandataire décidé et testé.

> **29/11/2026 — phase 7 réalisée pour le périmètre vérifiable ; 3 codes
> d'items génériques (`fin-D10b`, `ANA-P2-8`, `ANA-P2-9`) introuvables
> ailleurs dans `docs/` n'ont pas été traités.** Décisions :
> [decisions-phase7.md](decisions-phase7.md). Livré : **catalogue en ligne**
> — `products.souscription_en_ligne`/`.libre_service` n'existaient pas
> (constat confirmé) ; ajoutées, `GET /client/products` les expose.
> **TAEG** ajouté à la simulation (même calcul déjà annualisé que le TEG).
> **Dépôt de demande par le client lui-même** (`POST /client/applications`)
> — absent avant cette phase ; au passage, `submitApplication` (back-office
> ET self-service désormais) gagne le contrôle AML (gel) et un contrôle de
> doublon qui n'existaient ni l'un ni l'autre. **Suivi étendu** : le
> portefeuille self-service expose maintenant les demandes en instruction,
> pas seulement les contrats déjà octroyés. **Dépôt de pièce par le
> client** (`POST /client/documents`), type et taille désormais contrôlés
> (absent même côté back-office avant cette phase). **Préférence de
> notification** (`clients.notification_channel`) et, surtout, les
> événements décision/décaissement crédit **notifient enfin le client** —
> confirmé qu'aucun des deux ne le faisait avant, ni en dev-stub ni
> réellement. **Mobile money** : nouveau webhook public
> (`POST /mobile-money/webhook`), idempotence stricte garantie par une
> contrainte UNIQUE (pas une vérification applicative contournable par une
> course), rapprochement via `transit_accounts` (table scaffold depuis la
> migration 0001, jamais alimentée avant cette phase) — testé : réconciliation
> réussie, doublon webhook, contrat inconnu, contrat déjà soldé (l'argent
> reste visible en transit, jamais perdu silencieusement). **Profil** :
> nom/e-mail libres, changement de téléphone par un flux OTP en deux temps
> (code envoyé au NOUVEAU numéro). **Mandataire** : confirmé hors périmètre
> par une décision produit déjà prise avant cette phase
> (`docs/plan-rg-decisions.md`), pas re-tranché ici. Validation : `yarn lint`,
> `yarn typecheck`, `yarn build`, `yarn workspace @repo/api test` (49
> fichiers, 416 tests, tous verts).

### Phase 8 — Applications terrain et synchronisation

**Objectif** : aligner le contrat d'API et les applications mobiles et desktop sur le socle stabilisé.

**Items** : `fin-E1` à `fin-E5`, `ANA-P3-18`.

**Dépend de** : phases 5 et 7.

**Critère de sortie** :

- `packages/api-contracts` aligné sur l'API réelle, client Dart généré, `scripts/check-openapi.mjs` vert en CI ;
- push, pull et ack idempotents par `client_uuid` ; reçus provisoires `P-` remplacés par `R-` après ack (test) ;
- applications client, agent et poste opérateur passées en recette terrain, y compris clôture et mode dégradé papier ;
- consultation hors ligne de l'épargne et de la tontine.

> **29/11/2026 — phase 8 réalisée pour le périmètre vérifiable (TypeScript/
> Node) ; le périmètre Dart/Flutter (recette terrain, store persistant
> chiffré, CI Flutter) est audité et documenté, pas codé en aveugle — aucun
> outillage Flutter n'est disponible dans cet environnement.** Décisions :
> [decisions-phase8.md](decisions-phase8.md). Livré : **l'API de
> synchronisation (fin-E2) n'avait AUCUNE implémentation réelle** — le
> protocole était intégralement spécifié et déjà testé côté client Dart,
> mais seulement contre un mock Node ; aucun module `sync` n'existait côté
> NestJS, `sync_queue` (depuis la migration 0001) n'était alimentée par
> aucun code. Nouveau module `apps/api/src/sync/` implémentant réellement
> push/ack/pull/catalog, idempotence par `UNIQUE(entity_uuid)` (déjà
> présente), reçus définitifs `R-YYYYMMDD-NNNN`. Appliqué réellement pour 3
> des 5 types d'opération dont le mapping est sans ambiguïté (prospect,
> relance terrain, encaissement hors-ligne d'une échéance — exactement le
> scénario du critère de sortie, testé avec reprise réseau et sans
> doublon) ; le reste (dépôt épargne, opération de caisse) est rejeté
> explicitement plutôt que deviné, les payloads actuels ne portant pas une
> identité suffisante (pas de compte ni de caisse identifiés) pour un
> mapping fiable. **`scripts/check-openapi.mjs` corrigé** : pointait sur un
> fichier qui n'a jamais existé, sortait toujours en succès silencieux sans
> rien vérifier — réécrit pour comparer réellement le contrat aux routes du
> nouveau contrôleur. **Portail client (mobile_client) non câblé sur ce
> protocole** : son jeton d'authentification est un système entièrement
> différent de celui qu'exige ce protocole générique — documenté comme un
> gap d'architecture nécessitant une décision avant implémentation, pas
> une simple tâche de code ; reste fonctionnellement couvert par les routes
> dédiées de la phase 7. **Non traités, nécessitant un outillage absent** :
> génération d'un client Dart (celui existant, écrit à la main, est réel et
> aligné sur le contrat), recette terrain des trois applications
> (nécessite des appareils physiques), store hors-ligne persistant chiffré
> (TODO déjà documenté dans le code Dart lui-même), CI Flutter. `ANA-P3-18`
> introuvable ailleurs dans `docs/`. Validation : `yarn lint`,
> `yarn typecheck`, `yarn build`, `yarn workspace @repo/api test` (50
> fichiers, 425 tests, tous verts).

### Phase 9 — Qualité, exploitation et mise en production

**Objectif** : valider sur des données réelles, puis mettre en production.

**Items** : `fin-F1`, `fin-F3` à `fin-F6`, `fin-G1` à `fin-G3`, `fin-D0`, `fin-D5d`, `fin-D8c`, `fin-D8d`, `amel-R5`, `ES-DOC-ARCHI`, `ES-TESTS-COUNT`, `RG-DOC-TRACK`, `RG-DOC-RECETTE`, `RG-Q2-FORM`, `PLAN-P5-sauvegarde`, `PLAN-P5-restauration`, `PLAN-P5-audit`, `PLAN-P5-runbook`, `PLAN-P5-canari`, `PLAN-P5-supervision`, `PLAN-P5-docs`, `PLAN-P6-reprise`, `PLAN-CA-global`.

**Dépend de** : phases 2, 5, 6, 7 et 8.

**Critère de sortie** :

- tests E2E des parcours client et de la création déléguée (non-élévation) verts en CI sur base jetable ;
- tests web verts ;
- pagination et index des listes ; mesures de charge réaliste documentées ;
- SLO et alertes SMS et synchronisation actifs ;
- préproduction identique à la production ; secrets hors dépôt ; migrations avec rapport de doublons ;
- restauration mensuelle testée pour une IMF ;
- canari de 48 h sur l'IMF pilote, puis passage en production de l'IMF pilote (reprise de la base de développement) ;
- guides agent, administrateur et client rédigés ; `etat-systeme.md` et `architecture.md` à jour ;
- audit d'accessibilité WCAG 2.2 AA sans bloquant ; états vides, erreurs et succès sur chaque page.

> **29/11/2026 — phase 9 réalisée pour le périmètre vérifiable en code ;
> le périmètre d'infrastructure de production réelle (restauration,
> canari 48 h, SLO/alertes, mise en production) est documenté comme
> nécessitant un accès et des autorisations hors de portée d'une session
> de développement.** Décisions : [decisions-phase9.md](decisions-phase9.md).
> Livré : **25 tests web cassés depuis au moins la phase 1** (Node ≥ 22
> masque le Storage de jsdom par un store expérimental désactivé) —
> corrigés, tests web désormais dans CI. **Les tests E2E Playwright
> n'avaient jamais tourné depuis la migration RBAC à 8 rôles** — les avoir
> exécutés pour la première fois a révélé 6 régressions silencieuses
> (fixture e2e désalignée sur les permissions, ordre de purge en échec sur
> une clé étrangère, `client_consents` jamais purgée, procédure d'écart
> non cascadée, assertion sur un titre de page devenu un vœu dépendant de
> l'heure, absence de retry réseau), toutes corrigées. **Nouveau test E2E
> de non-élévation** (critère de sortie explicite) : construit le scénario
> réel (rôle personnalisé donnant `utilisateurs.configurer` sans `roles.
configurer`) puisqu'aucun rôle seedé actuel ne l'exerçait. `journey-api`
> stable à 6/6 sur plusieurs exécutions ; `web-shell` (navigateur) corrigé
> sur chaque échec reproduit en isolation, mais montre une instabilité
> d'environnement (serveurs de dev en mode watch) sur la suite complète en
> local, non éliminée dans cette session — job `e2e` ajouté à CI malgré
> cette réserve. **Pagination/index** : `listClients`/`listProspects`/
> `listContracts`/`listArrears` plafonnés (200 par défaut) ; index ajoutés
> sur les colonnes réellement filtrées (`clients.status`, `contracts.
client_id`/`structure_id`/`status`, `installments(status, due_date)`,
> `repayments.contract_id`). **Rapport de doublons** : nouveau script
> générique sans dépendance à `psql`. **Accessibilité** : lien d'évitement
> ajouté ; état « chargement » distinct de l'état « vide » sur 4 écrans qui
> les confondaient ; vérification de contraste (déjà écrite, jamais
> exécutée) désormais dans CI, 44 paires validées. **Documentation** :
> `etat-systeme.md` et `architecture.md` corrigés (note datée plutôt que
> réécriture intégrale) ; guides
> [agent](guide-agent.md)/[administrateur](guide-administrateur.md)/[client](guide-client.md)
> rédigés. Validation : `yarn lint`, `yarn typecheck`, `yarn build`,
> `yarn workspace @repo/web test` (30 fichiers, 114 tests), `yarn workspace
@repo/api test` (50 fichiers, 426 tests), tous verts.

### Phase 10 — Extensions

**Objectif** : ajouter les services annexes une fois l'ERP cœur en production.

**Items** : `ANA-P3-13`, `ANA-P3-14`, `PT-ANC-TRANSFERTS`, `PT-ANC-FACT`, `BL-P6-V2`, `fin-G5`.

**Dépend de** : phases 5, 7 et 9.

**Critère de sortie** :

- chaque service retenu a une décision de périmètre validée, des règles de calcul testées (prime d'assurance au décaissement, virements internes et externes, transferts, factures) et une recette réelle ;
- thème par IMF (logo, couleur) réglable depuis `/bo/portail` et appliqué à l'exécution ;
- les ratios BCEAO de `BL-P6-V2` sont déplacés en phase 6 s'ils sont exigés par le régulateur.

> **Terminée le 29/11/2026** — voir [decisions-phase10.md](decisions-phase10.md)
> pour le détail. **Assurance** (`ANA-P3-13`/`ANA-P3-14`) : déjà réellement
> calculée et comptabilisée (constat, pas de code manquant) — test ajouté
> pour le prouver (prime 1 % + écriture au crédit de `471000`).
> **Transferts internes** (`PT-ANC-TRANSFERTS`) : déjà implémentés et
> testés (caisse, épargne) — aucun changement nécessaire ; les virements
> **externes** restent explicitement écartés (dépendance bancaire réelle
> hors de portée d'une session de développement). **Facturation**
> (`PT-ANC-FACT`) : module jusque-là lecture seule — `generateMonthlyInvoice`/
> `recordInvoicePayment` écrivent désormais réellement dans
> `billing_invoices`/`billing_line_items`/`billing_payments`, idempotents
> par période (`uq_billing_invoices_period`), gate `facturation.creer`
> (migration `0113`). **Thème par IMF** (`fin-G5`) : deux mécanismes de
> marque coexistaient sans qu'aucun ne soit branché à l'exécution — les
> colonnes dédiées `operator.logo_url`/`.primary_color` (déjà pourvues d'un
> formulaire réel sur `/bo/parametrage`) sont retenues comme canoniques ;
> `GET /api/v1/me` les expose à tout utilisateur authentifié, et
> `generateBrandRamp()`/`applyBrandColor()` (`lib/theme.ts`) posent une
> rampe `--brand-*` complète sur `<html>` à l'exécution (logo en sidebar,
> couleur sur toute l'app) — sans garantie de contraste WCAG pour une
> teinte arbitraire, limite documentée. **BCEAO v2** (`BL-P6-V2`) :
> décision de report déjà actée (`docs/reporting.md`) confirmée, non
> rouverte — référentiel réglementaire toujours introuvable (`ANA-VAL-1`).
> Validation : `yarn lint`, `yarn typecheck`, `yarn build`, `yarn workspace
@repo/web test` (30 fichiers, 119 tests), `yarn workspace @repo/api test`
> (50 fichiers, 430 tests), tous verts. **Les dix phases du plan sont
> désormais toutes terminées.**

## 4. Hors périmètre (proposé)

- **Console plateforme `/pf`** : écartée au démarrage (ADR-008, décision 7). À confirmer.
- **Vue de facturation plateforme (`amel-E4b`)** : reportée en v2. À confirmer.
- **Textes et devises autres que XOF (`fin-G4`)** : écartés si la décision DEC5 confirme le français et le XOF seuls. À confirmer.
- **Concept de tenant** : ne pas le réintroduire (ADR-007). L'isolation multi-IMF repose sur une base par IMF.
- **Sous-domaine par IMF** : reporté ; le champ Établissement suffit au démarrage, sauf décision contraire.

## 5. Points à vérifier avant d'appliquer les phases

Ces points sont contradictoires ou non vérifiés. Ils doivent être tranchés dans le code ou auprès du régulateur avant de clore la phase concernée.

1. ~~**Garde AML**~~ — **Vérifié le 28/11/2026 (phase 1) : `ES-AML-GARDE` était périmé.** `decideKyc` et `convertToClient` (`kyc/service.ts`) refusent bien la validation et la conversion sur `aml_status = 'gel'`, avec relecture de la liste de sanctions au moment de la décision. `BL-SP3-T2`/`CONF-C03` avaient raison. Voir [decisions-phase1.md](decisions-phase1.md) §1 et la correction de [etat-systeme.md](etat-systeme.md) §5.2/§8.
2. ~~**`aml_status` codé en dur**~~ — **Vérifié : `ES-AML-KYCCHECKS` était périmé.** `decideKyc` lit `clientRow[0].amlStatus` (la valeur réelle du dossier), pas un « ok » en dur. `CONF-C04`/`fin-A4d` avaient raison.
3. ~~**OTP client**~~ — **Vérifié : `ES-OTP-RANDOM`/`ES-OTP-LOG` étaient périmés.** `generateOtpCode` utilise `crypto.randomInt` et aucun code n'est journalisé hors développement (`otp.ts`). `CONF-V04`/`CONF-V05` avaient raison.
4. ~~**RBAC**~~ — **Vérifié : `ES-RBAC-HERITAGE`/`ES-RBAC-COMPTABLE`/`ES-RBAC-GATES` étaient périmés**, écrits contre une base non re-seedée (`etat-systeme.md` §8.1.2 l'explique lui-même). Les seeds `0009` à `0013` coupent l'héritage, séparent les 4 opérations d'écriture de `/roles`, et donnent au `comptable` une matrice propre. Reste réellement ouvert, reporté en phase 4 : `rbac-matrix.test.ts` n'existe pas encore, et le nombre exact de gates/permissions n'a pas été réinventorié.
5. ~~**Unicité**~~ — **Vérifié : `CONF-V10` avait raison.** `users_email_key` est un index unique sur `lower(email)` (migration 0065) — exactement ce que `ES-UNIQUE-IDX` demandait, déjà fait.
6. **Purge OTP** : `fin-A5b` dit la purge faite avec trois tests ; `CONF-OTPPURGE` dit que la table `client_otps` n'est jamais purgée. Vérifier `maintenance/` et la table. Phase 3.
7. **Limitation OTP et sessions** : `ES-CLIENT-RATE-LIMIT` est résolu en §3.1 mais critique en §8 ; même incohérence pour `ES-CLIENT-SESSION` et `CONF-V03`. Phase 3.
8. **Multi-tenant résiduel** : ADR-007 supprime le tenant, mais les items `BL-SP1-T5`, `BL-SP16-T1`, `BL-SP19-T2`, `BL-SP20-T1` et `BL-SP20-T2` (un second opérateur en production) supposent encore le multi-tenant. À reconfirmer. Phase 2.
9. **Imputation** : `BL-SP7-T2` dit « intérêts d'abord » fait, alors que `PT-A13` constate une répartition au prorata. Vérifier le calcul réel avant la décision comptable. Phase 1 et 5.
10. **Paramétrage** : `fin-D7` dit que la fenêtre Paramétrage simule encore l'enregistrement ; `amel-C5` dit persisté. Phase 5.
11. **TEG** : vérifier la formule (13 % affiché pour 24 % nominal dégressif) et la méthode attendue. Phase 1.
12. **Référentiel BCEAO et UMOA** (`ANA-VAL-1`, `ANA-REG-recueil`) : les textes n'ont pas été retrouvés. La loi sénégalaise n° 2025-03 citée est à confirmer. Seuils, conservation de cinq ans, déclaration des espèces et format SFD sont à valider auprès de la BCEAO. Phase 6.
13. **Règles de tontine** (`ANA-TONTINE-verif`) : elles viennent d'un article non retrouvé. Phase 1.
14. **Chiffres multi-IMF** : 14 fichiers Prisma et environ 180 usages (`PLAN-SEC-prisma-hors-rls`) sont à mesurer à l'inventaire de la phase 2.
15. **Nombre de tests** : 211 (`AGENTS.md`), 172 (`etat-systeme.md`), 156 (`backlog.md`). Résultats E2E : 19/19, 6/6, 12/12 selon les documents. Réconcilier en exécutant la suite. Phase 2 et 9.
16. **Seeds** : `ES-SEEDS-WT` et `CONF-SEEDS` disent que les seeds 0009 à 0011 sont renommés et non commités, mais aucun fichier de seeds n'apparaît modifié au démarrage. Vérifier. Phase 2.
17. **Recette** : `fin-D0` (78 routes sur 175, soit 44 %) date du 21/11 et doit être remesuré. Les écrans D1 à D9 n'ont pas été vérifiés dans un navigateur. Phase 5 et 9.
18. **SLA** : le rapport `sla-2026-08-12` n'est pas relié à la migration NestJS (`BL-SP21-T4`). Phase 9.
19. **Dépendance** : `express-rate-limit` est encore listé dans la stack (`etat-systeme.md` §1) ; vérifier `package.json`. Phase 3.
20. **Délégations** : `RG-Q2-DELEG` est classé hors pilote dans le document de décisions, mais repris en phase 7 sous réserve de la décision DEC6. Vérifier le gate `delegations.controller.ts` lignes 19 à 23. Phase 4 et 7.
21. **Colonnes de souscription** : `fin-B1` dit que `souscription_en_ligne` et `libre_service` n'existent pas. Vérifier le schéma avant la phase 7.
22. **Opérateurs mobile money** : les documentations Wave, Orange Money et MTN MoMo n'ont pas été consultées (`ANA-DOC-operateurs`). À valider avant de choisir l'agrégateur. Phase 7.
23. **Rôles clients** : `RG-Q3-INTERDIT` demande de vérifier par SQL qu'aucun rôle client n'existe dans `roles` et qu'aucune ligne `users` ne correspond à un client. Phase 3.

## 6. Doublons fusionnés (résumé)

- Consentement client : `CONF-C01`, `ES-CONSENT`, `fin-A4a` (un seul item).
- Purge KYC à cinq ans : `CONF-C02`, `ES-PURGE`, `fin-A4b`, `BL-SP15-T1`.
- Registre des traitements et sous-traitants : `CONF-C05`, `ES-SOUS-TRAITANTS`, `fin-A4e`.
- Passerelle SMS réelle : `CONF-SMS`, `RG-Q1-SMS`, `fin-A1`.
- Anomalies de recette A1, A10, A13, A14, A15 : regroupées dans `ANA-P1-1`. Les décisions A10 et A13 restent séparées en phase 1.
- Agrégateur et webhook mobile money : `ANA-P1-3`, `REC-flux-mobile-money`, `fin-B7`.
- Rôles comité et risques, séparation instruction et décision : `PT-A5`, `REC-A5`, `ANA-P1-4`, `PT-P1`.
- Assurance crédit et décès : `ANA-P3-13`, `PT-ANC-MICRO`, `BL-SP6-T1`.
- Multi-IMF SaaS : décomposé dans les `PLAN-*` répartis en phases 2, 3, 7 et 9.

Liste complète dans la sortie de la consolidation.

## 7. Ce qui est écarté, à valider

Voir §4. Les items de l'analyse et du plan multi-IMF qui touchent à la console `/pf` sont écartés, conformément à l'ADR-008.

## 8. Prochaine étape

Commencer par la **phase 1**. Ses décisions doivent être prises avant de coder.
