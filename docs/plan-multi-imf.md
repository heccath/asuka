# Plan de réalisation : une base PostgreSQL par IMF

- **Décision** : [ADR-008](adr/ADR-008.md) (acceptée le 28/11/2026)
- **Date du plan** : 28/11/2026
- **Périmètre** : 3 à 5 IMF au démarrage ; une base par IMF ; plan de contrôle réduit au registre `asuka_control`.
- **Hors périmètre** : console `/pf`, facturation automatisée des IMF, supervision interactive (phase ultérieure).

Ce document détaille chaque phase de l'ADR-008 : points du code touchés, tâches, tests, critères d'acceptation, retour arrière et risques. Il décrit un état cible ; les commandes et noms de fichiers marqués « à créer » n'existent pas encore, **sauf les phases 0 à 2, réalisées le 28/11/2026** (voir la note ci-dessous).

> **28/11/2026 — Phases 0 à 2 réalisées.** Décisions dans
> [decisions-phase2.md](decisions-phase2.md) : la phase 0 (Drizzle/Prisma) a
> conclu à **ne pas modifier Prisma maintenant** — le branchement RLS de
> Prisma est orthogonal au multi-IMF et a été reporté en phase 4 sous
> `ES-PRISMA-RLS`, après la découverte que `scoped-pool.ts` existe mais n'est
> branché nulle part et serait dangereux à brancher sans neutraliser
> `release()`. Les phases 1 (runner, registre) et 2 (modèle, création,
> suppression) sont livrées et testées : voir
> `packages/database/scripts/{migrate,control-migrate,template,
create-establishment,drop-establishment}.mjs` et
> `packages/database/test/{migrate-runner,create-establishment}.test.mjs`
> (13 tests).
>
> **28/11/2026 — Phase 3 (pools, jobs, connexions) également réalisée**,
> regroupée avec la phase 4 de ce document (le claim `est` qu'elle introduit
> dans le jeton est exactement ce dont la phase 3 avait besoin) — voir
> [decisions-phase3.md](decisions-phase3.md) et la note de phase 3 dans
> [plan-erp-global.md](plan-erp-global.md). Découverte notable : corriger
> uniquement Drizzle (`getDb()`) ne suffisait pas — `auth/service.ts` dépend
> presque entièrement de Prisma (login, reset, invitation, impersonation),
> donc `getPrisma()` a aussi dû devenir résolu par IMF (`prismaFor`), sans
> toucher à son absence de RLS (toujours hors périmètre, `ES-PRISMA-RLS`).
> Testé par un test d'isolation dédié (deux IMF, même identifiant de
> connexion → deux comptes et jetons distincts). La phase 5 (exploitation :
> sauvegarde, audit par base, runbook, canari) reste à faire telle que
> décrite plus bas.

---

## 0. État de départ (vérifié dans le code)

| Sujet                  | Constat                                                                                                                                                                                     | Référence                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Pool applicatif unique | Un seul `Pool` construit à partir de `APP_DATABASE_URL`, `max: 10`, `timezone=UTC`. Importé par 11 fichiers.                                                                                | `apps/api/src/db/client.ts`                                          |
| Middleware de requête  | Une transaction par requête ; pose `app_set_current_structure`, `app_set_current_user`, `app_set_current_impersonator` ; reçoit le pool en paramètre.                                       | `apps/api/src/middleware/tenant.ts`                                  |
| Contexte de requête    | Le client de la transaction est porté par `requestContext` (AsyncLocalStorage).                                                                                                             | `apps/api/src/db/context.ts`                                         |
| Deux chemins d'accès   | Drizzle utilise le client du middleware (RLS appliqué). Prisma utilise le même pool mais **ses propres connexions** : le code indique explicitement qu'une requête Prisma n'est pas scopée. | `apps/api/src/db/prisma-client.ts`, `apps/api/src/db/scoped-pool.ts` |
| Usage de Prisma        | Environ 180 occurrences de `getPrisma`/`prisma.` dans 14 fichiers (ex. `credits/service.ts` 33, `auth/service.ts` 27, `accounting/service.ts` 29, `repayments/service.ts` 24).              | grep `apps/api/src`                                                  |
| Schéma Prisma          | Présent dans `apps/api/prisma/schema.prisma`, dépendances `@prisma/client` ^5.22 et `@prisma/adapter-pg`. `AGENTS.md` indique Drizzle seul.                                                 | `apps/api/package.json`                                              |
| Claim `tid`            | Déjà retiré du jeton ; un commentaire d'`auth.controller.ts` (ligne 117) le mentionne encore.                                                                                               | `apps/api/src/auth/tokens.ts:51`                                     |
| Runner de migrations   | Applique les fichiers `migrations/*.sql` triés, une base à la fois, une transaction par fichier, table `schema_migrations`.                                                                 | `packages/database/scripts/migrate.mjs`                              |
| Seeds                  | Un seul fichier de seed cible `DATABASE_URL`.                                                                                                                                               | `packages/database/scripts/seed.mjs`, `packages/database/seeds/`     |
| Audit single-operator  | Vérifie l'absence de `tenant_id`, de session tenant et de rôle plateforme. **Reste valable par base** : chaque base aura une seule ligne `operator`.                                        | `packages/database/scripts/single-operator-audit.mjs`                |
| Sauvegarde             | Une documentation existe.                                                                                                                                                                   | `docs/backup-disaster-recovery.md`                                   |

**Conséquence principale** : tant que Prisma et les jobs planifiés passent par le pool global, le modèle C ne peut pas être garanti. La phase 0 doit donc traiter ce point avant tout code.

---

## 1. Invariants à respecter pendant toute la réalisation

1. **Une requête ne touche qu'une seule base**, celle de l'IMF identifiée par le jeton.
2. **Aucune connexion partagée entre IMF** : chaque IMF a son pool ou un pool dédié à sa base.
3. **Aucune table métier ne porte de colonne d'établissement.** L'audit `single-operator-audit.mjs` doit rester vert sur chaque base.
4. **Le registre `asuka_control` ne contient aucune donnée métier.** Il ne fait que le lien slug → base.
5. **Le RLS par structure reste actif** dans chaque base et est testé par base.
6. **Les migrations s'appliquent à toutes les bases ou à aucune** pour une même version ; une base peut être en retard, jamais en avance.
7. **Les jobs planifiés** s'exécutent par base, jamais sur un pool global.
8. **Un jeton sans IMF valide est refusé** (401), sans indiquer si l'IMF existe.

---

## Phase 0 — Décisions préalables

**Objectif** : lever les deux inconnues qui conditionnent la conception : Drizzle ou Prisma, et l'usage de Prisma dans les services.

### Tâches

1. Inventaire précis : lister les 14 fichiers qui utilisent Prisma, en précisant ce qui est lu, écrit, et si la requête est scopée par structure aujourd'hui (elle ne l'est pas, selon le commentaire de `prisma-client.ts`).
2. Vérifier que `schema.prisma` et `schema.ts` (Drizzle) décrivent les mêmes tables et colonnes (script de comparaison à écrire).
3. Choisir une des options :
   - **Option P1 — Drizzle seul** : migrer les services Prisma vers Drizzle, supprimer `prisma-client.ts`, `scoped-pool.ts` et le schéma Prisma. Coût : important (environ 180 usages), mais supprime la double source de vérité et le risque de contournement du RLS.
   - **Option P2 — Prisma pour les lectures de référence seulement** : Prisma reste hors scopage, mais est branché sur le pool de l'IMF courante. Impose de créer un client Prisma par IMF.
   - **Option P3 — Prisma partout, sans RLS** : déconseillé, incompatible avec la garantie d'isolation.
4. Décider du sort de `scoped-pool.ts` (probablement supprimé dans P1).

### Critères d'acceptation

- Document de décision signé (ajout à l'ADR-008 : section « Décision Drizzle / Prisma »).
- Liste des fichiers à modifier pour la phase 3, établie à partir de l'option retenue.

### Retour arrière

Aucun code modifié à cette phase.

### Risques

- Sous-estimer la migration Prisma → Drizzle. Mitigation : estimation par fichier avant la phase 3.

---

## Phase 1 — Runner multi-cibles et registre `asuka_control`

**Objectif** : pouvoir appliquer les migrations à une liste de bases, sans changer le comportement pour une base seule.

### Fichiers

- Modifier : `packages/database/scripts/migrate.mjs`.
- Créer : `packages/database/scripts/lib/targets.mjs` (lecture du registre, filtrage par slug, verrou).
- Créer : `packages/database/migrations-control/0001_control.sql` (tables `establishments`, `migration_runs`), appliqué à la base `asuka_control` par un script dédié.
- Créer : `packages/database/scripts/control-migrate.mjs` (applique les migrations de `asuka_control`).
- Créer : tests du runner dans `packages/database/test/` (à créer).

### Schéma du registre

```sql
CREATE TABLE establishments (
  slug            text PRIMARY KEY CHECK (slug ~ '^[a-z0-9-]{3,32}$'),
  database_name  text NOT NULL UNIQUE,
  display_name    text NOT NULL,
  status          text NOT NULL CHECK (status IN ('essai','actif','suspendu','ferme')),
  schema_version  text,                -- dernière migration appliquée
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE migration_runs (
  id              bigserial PRIMARY KEY,
  slug            text NOT NULL REFERENCES establishments(slug),
  migration       text NOT NULL,
  result          text NOT NULL CHECK (result IN ('ok','ko')),
  error           text,
  started_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz
);
```

Le registre ne contient que des identifiants et des états : aucune donnée d'IMF.

### Interface du runner (cible)

```powershell
# une base
node packages/database/scripts/migrate.mjs --establishment imf-pilote
# plusieurs bases
node packages/database/scripts/migrate.mjs --establishment imf-pilote --establishment imf-2
# toutes les bases actives
node packages/database/scripts/migrate.mjs --all
# base seule (comportement actuel, à conserver)
node packages/database/scripts/migrate.mjs
```

### Tâches

1. Extraire la logique actuelle (lecture des fichiers, `schema_migrations`, transaction par fichier) dans une fonction réutilisable prenant une URL de base.
2. Lire le registre via `ASUKA_CONTROL_URL` ; refuser toute cible absente du registre.
3. Verrou par base : `pg_try_advisory_lock(hashtext('asuka-migrate:' || slug))` ; si le verrou est pris, la base est ignorée et signalée.
4. Par base : appliquer les fichiers manquants ; en cas d'échec, enregistrer `ko` dans `migration_runs`, arrêter cette base, et continuer les autres si `--continue-on-error` est passé (par défaut : arrêt de tout le lot).
5. Mettre à jour `establishments.schema_version` après chaque base réussie.
6. Garde-fou : `--reset` reste protégé par `RESET_CONFIRM` et est refusé si le slug est en statut `actif`.
7. Garde `requireExplicitDatabase` maintenue pour chaque URL de base.

### Tests

- Base de test `asuka_test_mig_a` et `asuka_test_mig_b` (noms en `_test` pour le guard existant).
- Cas : migration appliquée sur deux bases ; échec sur une base, l'autre reste correcte ; verrou déjà pris ; slug inconnu refusé ; `--reset` refusé sur un statut `actif`.
- Régression : le mode base seule produit exactement les mêmes tables qu'avant.

### Critères d'acceptation

- `yarn workspace @repo/database test` (à créer) passe.
- Une migration de test est jouée sur deux bases et enregistrée dans `migration_runs`.
- `yarn lint` et `yarn typecheck` passent pour `packages/database`.

### Retour arrière

Le mode base seule reste le chemin par défaut tant que la phase 2 n'est pas livrée. Revert du commit si le runner régresse.

### Risques

- Migration partielle d'un lot. Mitigation : arrêt au premier échec, relance ciblée par slug, `migration_runs` pour diagnostiquer.
- Verrou orphelin après crash. Mitigation : les verrous consultatifs de session sont libérés à la fin de la connexion.

---

## Phase 2 — Base modèle, création d'une IMF, seeds par IMF

**Objectif** : créer une nouvelle IMF en une commande, avec son schéma à jour, son administrateur et ses données de référence.

### Fichiers

- Créer : `packages/database/scripts/create-establishment.mjs`.
- Modifier : `packages/database/scripts/seed.mjs` (paramètre `--establishment` au lieu de `DATABASE_URL` seule).
- Créer : `packages/database/scripts/template.mjs` (reconstruit `asuka_template` depuis les migrations).

### Procédure de création (cible)

```powershell
node packages/database/scripts/create-establishment.mjs --slug imf-2 --name "IMF Deux"
```

Le script :

1. Vérifie que le slug est libre dans `establishments`.
2. Vérifie que `asuka_template` est à jour (version = dernière migration du dossier) ; sinon, refuse et demande `template.mjs`.
3. Exécute `CREATE DATABASE asuka_imf_imf_2 TEMPLATE asuka_template` (échoue si une session est ouverte sur le modèle : le script ferme les connexions du modèle avant, puis les interdit via `ALTER DATABASE ... ALLOW_CONNECTIONS false`).
4. Rejoue les grants et `ALTER DEFAULT PRIVILEGES` pour le rôle `asuka_app` dans la nouvelle base (les rôles sont globaux au serveur).
5. Joue les seeds de référence (SYSCOHADA, RBAC, intégrations) dans la nouvelle base.
6. Crée l'enregistrement `operator` (une seule ligne) et le compte administrateur (invitation par e-mail ou mot de passe temporaire selon la décision de la phase 4).
7. Inscrit l'IMF dans `establishments` avec le statut `essai`.
8. Lance `single-operator-audit.mjs` sur la nouvelle base ; en cas d'échec, marque l'IMF `ko` et ne l'active pas.

### Tâches

1. Découper `seed.mjs` en modules : référence (commune à toutes les bases), RBAC, données de démonstration (réservées aux bases de test).
2. Écrire `template.mjs` : crée ou met à jour `asuka_template` en rejouant toutes les migrations.
3. Écrire `create-establishment.mjs` avec les étapes ci-dessus, chacune journalisée.
4. Ajouter un script `drop-establishment.mjs` réservé aux bases de test (suppression interdite pour une base en production).

### Tests

- Création de deux IMF de test (`imf-test-a`, `imf-test-b`) ; vérification des invariants sur chaque base : une ligne `operator`, zéro `tenant_id`, 54 tables avec RLS, audit single-operator vert.
- Refus de création si le modèle est en retard.
- Refus d'un slug déjà utilisé.

### Critères d'acceptation

- Deux IMF créées et migrées sans intervention manuelle.
- `establishments` contient les deux lignes ; `migration_runs` les trace.

### Retour arrière

Supprimer les deux bases de test et les lignes du registre. Le modèle n'est pas modifié par la création.

### Risques

- Modèle en retard par rapport aux migrations. Mitigation : vérification de version bloquante.
- Grants manquants dans une base copiée. Mitigation : rejeu des grants et test d'accès avec `asuka_app` dans la procédure.

---

## Phase 3 — Résolution de la base et pools par IMF

**Objectif** : chaque requête s'exécute sur la base de l'IMF de son jeton, et aucun chemin de code ne peut atteindre une autre base.

C'est la phase la plus sensible. Elle dépend directement de la décision Drizzle / Prisma de la phase 0.

### Fichiers touchés (liste indicative, à confirmer en phase 0)

| Fichier                                                                                                                                                         | Changement                                                                                                                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/db/client.ts`                                                                                                                                     | Remplacer le pool unique par un registre de pools : `getPool(slug)`, création à la demande, limite `max` par pool, pool fermé après inactivité. |
| `apps/api/src/db/context.ts`                                                                                                                                    | Le contexte porte le slug et le client de la transaction.                                                                                       |
| `apps/api/src/middleware/tenant.ts`                                                                                                                             | Lire le claim `est`, obtenir le pool, ouvrir la transaction sur ce pool. Refuser (401) si le slug est inconnu ou inactif.                       |
| `apps/api/src/auth/tokens.ts`                                                                                                                                   | Ajouter le claim `est` (slug de l'IMF) ; supprimer le commentaire obsolète sur `tid`.                                                           |
| `apps/api/src/db/prisma-client.ts`, `scoped-pool.ts`                                                                                                            | Supprimés (P1) ou recâblés par base (P2).                                                                                                       |
| `apps/api/src/scheduler/scheduler.service.ts`, `maintenance/maintenance.service.ts`, `savings/interest.ts`, `health/health.controller.ts`, `metrics/metrics.ts` | Itérer sur les IMF actives pour les jobs ; santé et métriques étiquetées par IMF.                                                               |
| `apps/api/src/client-portal/*`                                                                                                                                  | Jeton client porte aussi le slug.                                                                                                               |

### Résolution du pool

1. Le middleware lit le jeton, extrait `est`.
2. Il consulte le registre `establishments` (cache mémoire court, 60 s) pour obtenir `database_name` et `status`.
3. Il prend le pool correspondant dans le registre de pools.
4. Il ouvre la transaction, pose les variables de session comme aujourd'hui.

Le registre est lu depuis une connexion dédiée au plan de contrôle, distincte des pools d'IMF.

### Jobs planifiés

Chaque job (arriérés, provisions, intérêts d'épargne, campagnes, rapports, moratoires, purge) :

1. Récupère la liste des IMF `actif`.
2. Pour chaque IMF, ouvre une transaction sur son pool, pose son contexte système, exécute le job.
3. Journalise le résultat par IMF. Une erreur sur une IMF n'arrête pas les autres.

### Tests

- Isolation croisée : un jeton de l'IMF A ne lit ni n'écrit dans l'IMF B, même avec un en-tête `x-structure` forgé.
- Jeton sans `est`, ou avec un slug inconnu : 401.
- Jeton d'une IMF suspendue : 403.
- Jobs : deux IMF avec des données distinctes ; chaque job ne modifie que la base de l'IMF concernée.
- Régression : la suite API existante passe avec une seule IMF de test (le comportement de référence).
- Un test de garde : aucun fichier de `apps/api/src` n'importe le pool directement hors de `db/client.ts` (lint règle ou test statique).

### Critères d'acceptation

- Les tests d'isolation croisée passent avec deux IMF de test.
- `yarn workspace @repo/api test` passe.
- Aucun chemin Prisma ne reste sans pool d'IMF (si P1, plus aucun usage).

### Retour arrière

Garder le pool unique derrière un drapeau de configuration (`MULTI_IMF=false`) pendant la transition, puis le supprimer une fois la phase 4 validée.

### Risques

- Un service qui oublie le contexte d'IMF. Mitigation : test statique et revue de toutes les occurrences `db`/`prisma`.
- Épuisement des connexions : `max` par pool dimensionné (ex. 5 par IMF pour 5 IMF), plafond global surveillé.
- Latence du registre. Mitigation : cache de 60 s, invalidation à la mise à jour d'une IMF.

---

## Phase 4 — Authentification, invitations et connexion par IMF

**Objectif** : l'utilisateur indique son IMF à la connexion ; toutes les opérations d'authentification se font dans la base de cette IMF.

### Choix à faire (questions ouvertes de l'ADR-008)

- **Identifiant de connexion** : champ « Établissement » sur la page de connexion (le plus simple), sous-domaine (`imf-2.asuka.app`), ou URL dédiée. Recommandation pour 3 à 5 IMF : champ « Établissement » plus sous-domaine ultérieurement.
- **Création du compte administrateur** : invitation par e-mail (chemin existant `/invite`) ou mot de passe temporaire.

### Fichiers

- `apps/api/src/auth/service.ts` (27 usages Prisma), `auth/otp.ts`, `auth/reset.test.ts`, `auth/tokens.ts`.
- `apps/web/src/app/login/page.tsx`, `apps/web/src/components/auth/AuthGate.tsx`, `apps/web/src/app/invite/*`.
- `apps/api/src/client-portal/*` (connexion OTP client).

### Tâches

1. La connexion reçoit `est` ; l'API résout la base, puis cherche l'utilisateur dans cette base.
2. Les OTP, jetons de réinitialisation et invitations vivent dans la base de l'IMF (pas de table partagée).
3. Limitation de tentatives de connexion par couple (IMF, identifiant), pour éviter l'énumération d'utilisateurs entre IMF.
4. Le message d'erreur ne révèle pas si l'IMF existe (« identifiants invalides » dans tous les cas, sauf IMF suspendue).
5. Web : champ « Établissement » sur `/login`, mémorisé en stockage local (non sensible) ; `AuthGate` transmet le slug.
6. Impersonation : reste dans la base de l'IMF ; le jeton d'impersonation porte le même `est`.

### Tests

- Connexion réussie dans chaque IMF avec le même identifiant (deux comptes distincts).
- Même identifiant, mauvais slug : échec sans fuite d'information.
- Invitation créée dans l'IMF A, acceptée dans l'IMF A, impossible dans l'IMF B.
- Portail client : OTP reçu et validé dans la bonne IMF.
- Tests e2e (`e2e/tests/support.ts`) : adaptés pour cibler une IMF de test.

### Critères d'acceptation

- Parcours complet de connexion, invitation et réinitialisation dans deux IMF de test.
- Aucune requête d'authentification ne touche le registre autrement qu'en lecture.

### Retour arrière

Le champ slug est optionnel tant que la phase 5 n'est pas livrée : sans slug, l'IMF par défaut est celle de la première base (transition).

### Risques

- Énumération d'utilisateurs entre IMF. Mitigation : limitation de débit et message neutre.
- Oubli d'un chemin d'authentification (ex. portail client). Mitigation : liste de contrôle des routes publiques, test sur chacune.

---

## Phase 5 — Exploitation : sauvegarde, audit, runbook, canari

**Objectif** : exploiter N bases de façon répétable, avec sauvegarde et restauration testées.

### Tâches

1. **Sauvegarde par base** : `pg_dump -Fc` par IMF, planifié, rotation 14 jours par défaut, destination hors serveur. Mise à jour de `docs/backup-disaster-recovery.md`.
2. **Restauration testée** : une fois par mois, restauration d'une IMF dans `asuka_restore_test`, audit single-operator et smoke test.
3. **Audit de schéma par base** : `single-operator-audit.mjs` exécuté sur chaque base, en boucle ; résultats écrits dans `migration_runs` ou un rapport.
4. **Runbook de migration par vagues** (`docs/runbook-migration-multi-imf.md`, à créer) :
   - sauvegarde de toutes les bases ;
   - migration du canari (une IMF pilote) ;
   - vérifications : audit, smoke test, comptes de référence ;
   - migration des autres IMF par lots de 2 ;
   - arrêt au premier échec, relance ciblée.
5. **Canari** : l'IMF pilote reçoit chaque release en premier, pendant au moins 48 h.
6. **Supervision** : logs et métriques étiquetés par `est` ; alerte si une IMF a une version de schéma en retard de plus d'une release.
7. **Mise à jour de la documentation** : `docs/multi-tenant.md` (réécrit pour l'architecture par base), `docs/database-schema.md`, `docs/architecture.md`, `AGENTS.md` (commandes multi-IMF et règles de connexion).

### Critères d'acceptation

- Une restauration réussie et vérifiée pour une IMF.
- Runbook validé par une simulation complète avec trois IMF de test.

### Retour arrière

Restauration de la sauvegarde de la base concernée. Une base restaurée reste en statut `suspendu` jusqu'à vérification.

---

## Phase 6 — Reprise de l'existant (transversal, à placer après la phase 3)

La base de développement actuelle (`asuka`) devient la base de l'IMF pilote, sans transformation de données :

1. Renommer la base en `asuka_imf_pilote` ou la conserver et l'enregistrer telle quelle (décision de la phase 0).
2. Ajouter la ligne au registre avec le statut `actif`.
3. Mettre à jour `scripts/start-recette.ps1` (variables d'environnement par IMF) et les tests e2e.

---

## Dépendances entre phases

```
Phase 0 (décisions Drizzle/Prisma)
   │
   ├── Phase 1 (runner + registre)
   │       │
   │       └── Phase 2 (modèle + création)
   │               │
   │               └── Phase 3 (résolution + pools + jobs)
   │                       │
   │                       └── Phase 4 (auth par IMF)
   │                               │
   │                               └── Phase 5 (exploitation)
   │
   └── Phase 6 (reprise de l'existant), après la phase 3
```

Aucune phase ne démarre avant la validation de la précédente.

---

## Risques transverses

| Risque                                                          | Probabilité    | Impact   | Mitigation                                           |
| --------------------------------------------------------------- | -------------- | -------- | ---------------------------------------------------- |
| Service qui contourne le contexte d'IMF (Prisma ou pool direct) | Élevée sans P1 | Critique | Phase 0 ; test statique ; revue                      |
| Jobs planifiés qui ne tournent que sur une base                 | Moyenne        | Élevé    | Boucle par IMF, journalisation par IMF               |
| Épuisement des connexions avec N pools                          | Moyenne        | Moyen    | `max` par pool, plafond global, supervision          |
| Modèle en retard                                                | Moyenne        | Moyen    | Vérification de version bloquante                    |
| Migration partielle d'un lot                                    | Moyenne        | Élevé    | Arrêt par base, relance ciblée, sauvegarde préalable |
| Droits PostgreSQL non rejoués dans une base copiée              | Moyenne        | Élevé    | Rejeu dans la procédure ; test d'accès `asuka_app`   |
| Énumération d'utilisateurs entre IMF                            | Faible         | Moyen    | Message neutre, limitation de débit                  |
| Régression de la suite de tests existante                       | Élevée         | Moyen    | Mode base seule conservé jusqu'à la phase 3          |

---

## Critères d'acceptation globaux

1. Trois IMF de test créées, migrées et connectées, chacune avec son administrateur.
2. Les tests d'isolation croisée passent sur les trois.
3. Une migration appliquée par vagues à trois IMF, avec relance ciblée réussie après un échec simulé.
4. Une restauration d'IMF vérifiée.
5. `yarn lint`, `yarn typecheck`, `yarn build`, `yarn workspace @repo/api test`, `yarn workspace @repo/web test` passent.
6. `docs/multi-tenant.md` décrit l'architecture réelle, et `AGENTS.md` indique les nouvelles commandes.

---

## Décisions à prendre (avant la phase 0)

> **28/11/2026 — tranchées** dans [decisions-phase1.md](decisions-phase1.md) §4
> et [decisions-phase2.md](decisions-phase2.md), sauf la 4 (renvoyée).

1. ~~Drizzle seul (P1) ou Prisma conservé pour certaines lectures (P2).~~ → **DEC-P0** : ni l'un ni l'autre maintenant — Prisma non modifié, hardening RLS reporté en phase 4.
2. ~~Identifiant de connexion : champ « Établissement » ou sous-domaine.~~ → champ « Établissement ».
3. ~~Création du compte administrateur : invitation ou mot de passe temporaire.~~ → invitation par e-mail.
4. Hébergement : un serveur PostgreSQL partagé pour les 3 à 5 IMF, ou un serveur par IMF. → **renvoyée** (direction technique, selon le budget).
5. ~~Sort de la base de développement actuelle (renommage ou conservation).~~ → traité en phase 6 (reprise), pas encore atteinte.
6. ~~Fréquence de release et durée du canari.~~ → release manuelle, canari 48 h minimum.
