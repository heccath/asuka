# Décisions de la phase 9 — plan ERP global

Document de décision pour la **phase 9** de [plan-erp-global.md](plan-erp-global.md)
(« Qualité, exploitation et mise en production »). Même format que les
documents des phases précédentes.

Date : 29/11/2026.

## Méthode et portée

Cette phase mélange des tâches **vérifiables en code** (tests, pagination,
index, accessibilité, documentation) et des tâches qui relèvent
d'**infrastructure de production réelle** (sauvegarde/restauration testée,
canari 48 h sur l'IMF pilote, passage en production, SLO/alertes sur une
plateforme de supervision). Ces dernières ne peuvent pas être exécutées
depuis cette session — elles exigent un accès à une infrastructure de
production, une fenêtre de 48 h réelle, et des autorisations qu'une session
de développement n'a pas et ne doit pas s'octroyer elle-même. Elles sont
auditées et documentées ci-dessous, pas simulées.

## DEC-P9-tests-web — 25 tests web cassés depuis au moins la phase 1, jamais corrigés

**Constat** : `yarn workspace @repo/web test` échouait sur 25 tests (5
fichiers) — `window.localStorage` était `undefined`. Cause réelle,
trouvée en reproduisant l'erreur directement (pas supposée) : Node ≥ 22
expose un `globalThis.localStorage` expérimental (actif par défaut sur ce
poste, confirmé par le message `ExperimentalWarning: localStorage is not
available because --localstorage-file was not provided`), qui MASQUE le
`Storage` fourni par jsdom sur `window` — tout code appelant
`window.localStorage.setItem/getItem/removeItem` tombait sur ce store
expérimental désactivé plutôt que sur celui de jsdom.

**Décision** : `apps/web/vitest.config.ts` passe `--no-experimental-
webstorage` aux workers Node — mais **seulement si la version de Node le
permet** (`process.versions.node` ≥ 22) : ce flag n'existe pas sous Node 20
(la version épinglée en CI, `.github/workflows/ci.yml`) et un flag CLI
inconnu ferait échouer le process Node immédiatement plutôt que simplement
l'ignorer. Une URL explicite (`environmentOptions.jsdom.url`) est posée en
complément : sans elle, jsdom traite le document comme une origine opaque,
où le Storage standard peut aussi se comporter de façon surprenante.
**Tests web désormais dans `quality` (CI)** — jamais exécutés en continu
avant cette phase.

## DEC-P9-e2e-jamais-execute — Les tests E2E Playwright n'avaient jamais tourné depuis la migration RBAC

**Constat, le plus révélateur de cette phase** : `yarn e2e` n'était appelé
NULLE PART en CI, et manifestement pas non plus relancé manuellement depuis
la migration `0103` (matrice RBAC à 8 rôles) — exécuter réellement la suite
pour la première fois a immédiatement révélé plusieurs régressions
silencieuses, en place depuis longtemps sans qu'aucun gate ne les détecte :

1. **Fixture e2e désalignée avec la matrice RBAC actuelle**
   (`e2e/tests/support.ts`) : l'agent de test portait `agent_portail`, qui
   ne donne plus `credits.decider`/`credits.octroyer` depuis la migration
   0103 (déplacés vers `agent_d1`) ; les caissiers de test portaient le
   même rôle, qui ne donne AUCUN `caisse.*` (porté par `caissier`).
   Corrigé : chaque utilisateur du fixture peut désormais porter PLUSIEURS
   rôles (`roles: string[]`), l'agent combine `agent_portail` + `agent_d1`,
   les caissiers portent `caissier`.
2. **Ordre de purge en échec** : `cleanupOperator` supprimait
   `loan_applications` AVANT `contracts`, alors que
   `contracts.application_id` référence `loan_applications.id` — toute
   demande de crédit menée jusqu'au bout cassait le nettoyage de fin de
   suite. Corrigé : contrats purgés avant les demandes d'origine.
3. **`client_consents` (phase 6) jamais ajoutée au nettoyage** : purger un
   client qui avait donné son consentement (inscription en ligne, demande
   de crédit) échouait sur la contrainte de clé étrangère. Corrigé.
4. **`discrepancy_procedures.resolved_by`/`.created_by` pas en CASCADE** :
   une procédure d'écart laissée par un run précédent interrompu bloquait
   la suppression des utilisateurs e2e du run suivant (même e-mail, `users`
   n'a aucune contrainte d'unicité sur l'e-mail). Corrigé par une purge
   explicite par e-mail avant la suppression des utilisateurs.
5. **Assertion UI périmée** : quatre tests vérifiaient un `<h1>` littéral
   `"Tableau de bord"` sur `/bo` — or ce titre est, depuis une phase
   antérieure, un vœu dépendant de l'heure (« Bonjour, Prénom » / «
   Bonsoir, Prénom », `apps/web/src/app/bo/page.tsx`). Jamais remarqué car
   la suite n'avait jamais tourné. Corrigé : les quatre assertions
   vérifient désormais le fil d'Ariane (stable, indépendant de l'heure)
   plutôt que le titre de page.
6. **`loginHttp` (fixture) ne retentait que sur 429** : un échec réseau
   (`fetch failed`/`ECONNRESET` — observé lors de redémarrages du serveur
   de dev en mode `--watch`) n'était jamais rejoué. Ajout d'un retry sur
   l'échec réseau lui-même, pas seulement sur le code HTTP 429.

**Nouveau test E2E** (critère de sortie explicite — « création déléguée,
non-élévation ») : aucun des 8 rôles métier seedés ne combine
`utilisateurs.configurer` sans `roles.configurer` (seuls `dg`/`super_admin`
créent des comptes, et les deux ont déjà `roles.configurer`) — le garde-fou
d'élévation (`assertNoRbacGovernanceElevation`, phase 4) n'était donc
exercé par AUCUN scénario e2e réaliste. Le nouveau test construit le cas
réel qu'il doit couvrir : un rôle personnalisé, créé via l'éditeur RBAC,
qui donne `utilisateurs.configurer` sans donner `roles.configurer` —
confirme le refus (403, message explicite) ET confirme la non-régression
(un rôle qui ne touche pas à `roles.configurer` reste assignable
normalement, RG-Q5 — rôles spécialisés, pas hiérarchiques).

**État après correction** : `journey-api` (parcours API, sans navigateur)
— 6/6, vérifié à plusieurs reprises de façon stable. `web-shell` (parcours
navigateur Chromium) — chaque échec INDIVIDUEL reproduit en isolation a été
diagnostiqué et corrigé (les 6 points ci-dessus) ; la suite COMPLÈTE
(~20 tests, ~9 minutes), relancée plusieurs fois dans cet environnement de
développement, montre un nombre et une identité de tests en échec qui
VARIENT d'une exécution à l'autre une fois les bugs reproductibles
corrigés — signature d'une instabilité d'environnement (le journal du
serveur web affiche des « Fast Refresh had to perform a full reload »
pendant la suite, cohérent avec une recompilation du serveur de
développement en mode `--watch` sous charge Playwright soutenue) plutôt
qu'un nouveau bug de logique. **Non éliminée dans cette session** — le
correctif le plus robuste serait de faire tourner le job E2E de CI contre
des builds de production (comme le fait déjà le smoke-test du job
`db-integration`) plutôt que contre les serveurs de développement en mode
watch, changement non entrepris ici pour ne pas introduire une
réécriture de `playwright.config.ts` non vérifiable dans le temps restant.
Le job `e2e` a tout de même été ajouté à CI (ci-dessous) : un environnement
CI frais, sans les minutes d'exécutions répétées qui ont dégradé cet
environnement local pendant le diagnostic, est un candidat raisonnable
pour une meilleure stabilité — à confirmer lors d'une exécution réelle.

## DEC-P9-pagination-index — Listes non bornées et index manquants

**Constat** : aucune liste du back-office (clients, prospects, contrats,
impayés, opérations de caisse) ne paginait — chaque écran chargeait la
table entière en un seul appel. Côté base, `clients`, `contracts`,
`installments` et `repayments` n'avaient aucun index sur les colonnes
réellement filtrées/triées par ces listes (`status`, `created_at`,
`client_id`, `structure_id`, `due_date`).

**Décision** : `listClients`/`listProspects` (kyc/service.ts),
`listContracts` (credits/service.ts) et `listArrears` (collections/
service.ts) acceptent désormais `limit`/`offset` optionnels, plafonnés à
200 par défaut (500 maximum) — un plafond généreux plutôt qu'une
pagination complète à curseur côté écran, qui reste à construire
écran par écran (non entreprise dans cette phase, portée délibérément
bornée à ce qui protège déjà le backend d'un résultat non borné). Index
ajoutés (migration 0112) : `clients(status)`, `clients(created_at)`,
`contracts(client_id)`, `contracts(structure_id)`, `contracts(status)`,
`installments(status, due_date)`, `repayments(contract_id)`.

## DEC-P9-rapport-doublons — Script de rapport de doublons avant migration

**Constat** : un seul script de ce type existait, écrit à la main pour un
seul cas (`audit-client-phones.sql`, RG D2) et dépendant de `psql` — absent
de cet environnement d'exécution.

**Décision** : `packages/database/scripts/check-duplicates.mjs`,
sans dépendance à `psql` (Node + `pg`, déjà une dépendance du dépôt),
généralisable à n'importe quelle colonne (`--table`/`--column`) ou lancé
sans argument pour vérifier d'emblée les colonnes candidates connues
(`clients.phone`, `users.email`, `users.phone`, `contracts.contract_no`,
`products.code`). Lecture seule, sort en code 1 si des doublons existent —
destiné à être lancé AVANT toute migration posant une contrainte UNIQUE,
jamais à l'automatiser (l'arbitrage d'un doublon reste humain).

## DEC-P9-accessibilite — États chargement/vide confondus ; lien d'évitement absent

**Constat** : `clients`, `caisse`, `groupes` et l'onglet KPIs de
`reporting` posaient leur indicateur `liveLoaded` UNIQUEMENT en cas de
succès (jamais en cas d'échec) et ne le transmettaient jamais au composant
`DataTable` — pendant le chargement, l'écran affichait le même message
« aucune donnée » qu'un cas réellement vide, les deux états étant
indiscernables. Aucun lien d'évitement (« aller au contenu ») n'existait,
seul moyen pour un utilisateur clavier de sauter la barre latérale.

**Décision** : `liveLoaded` posé dans un bloc `finally` (succès ET échec)
sur les quatre écrans, et transmis à `DataTable` via sa prop `loading`
déjà existante (le composant gérait déjà ce cas — simplement jamais
alimenté sur ces écrans). Lien d'évitement ajouté dans `AppShell.tsx`
(invisible tant qu'il n'a pas le focus clavier). Vérifié : `check-
contrast.mjs` (déjà présent, jamais exécuté en CI) confirme 44 paires
validées en clair ET en sombre — désormais dans `quality` (CI).
**Non entrepris** : un audit WCAG 2.2 AA complet (focus trap dans les
modales, règles `jsx-a11y` élargies au-delà des 6 déjà actives) — hors de
portée d'une seule phase, les points les plus concrets et vérifiables ont
été traités plutôt que promis en bloc.

## DEC-P9-docs — `etat-systeme.md`/`architecture.md` périmés ; guides absents

**Constat** : `etat-systeme.md` décrivait encore le RGPD/la conservation
comme « absents » (corrigés en phase 6) ; `architecture.md` datait du
sprint 0 (`apps/mobile`/`apps/desktop` en 🚧, API décrite comme Express).
Aucun guide agent/administrateur/client n'existait.

**Décision** : note de correction datée ajoutée à `etat-systeme.md` (même
convention que la correction de phase 1 déjà présente), plutôt qu'une
réécriture ligne à ligne du document entier. Arborescence
d'`architecture.md` corrigée (noms d'applications réels, `offline_sync`
ajouté) avec un avertissement explicite que le reste du document peut
encore dater du même sprint — ne pas prétendre l'avoir intégralement
vérifié. Trois guides créés : [guide-agent.md](guide-agent.md),
[guide-administrateur.md](guide-administrateur.md),
[guide-client.md](guide-client.md) — langage opérationnel, pas technique.

## Hors périmètre de cette phase, documenté (infrastructure réelle requise)

- **Restauration mensuelle testée pour une IMF.** Les scripts existent
  (`scripts/backup/pg-backup.sh`, `pg-restore.sh`, `pg-restore-report.sh`,
  [backup-disaster-recovery.md](backup-disaster-recovery.md)) mais exécuter
  une restauration réelle exige une infrastructure de sauvegarde en
  production, hors de portée de cette session.
- **Canari 48 h sur l'IMF pilote, puis passage en production.** Exige un
  déploiement réel et une fenêtre d'observation de 48 heures RÉELLES —
  une action irréversible à haut risque qu'une session de développement ne
  doit jamais engager de sa propre initiative.
- **SLO et alertes actives (SMS, synchronisation).** `/metrics` (Prometheus)
  existe déjà (vérifié par le smoke-test CI) mais aucune règle d'alerte ni
  plateforme de supervision (Grafana/PagerDuty ou équivalent) n'est
  provisionnée dans ce dépôt — en créer une sans la plateforme réelle en
  face serait fictif.
- **Préproduction identique à la production ; secrets hors dépôt.** Vérifié
  qu'aucun secret réel n'est commité (seuls des placeholders et des valeurs
  de test explicitement documentées comme telles) — mais « préproduction
  identique à la production » est une garantie d'infrastructure, pas de
  code.
- **Mesures de charge réaliste documentées.** Le job `perf` existant
  (budget de build) reste informatif ; un test de charge réaliste contre un
  environnement de production ou pré-production n'a pas été mené depuis
  cette session.

## Validation

`yarn lint`, `yarn typecheck`, `yarn build` passent. `yarn workspace
@repo/web test` : 30 fichiers, 114 tests, tous verts (25 tests cassés
corrigés). `yarn workspace @repo/api test` : 50 fichiers, 426 tests, tous
verts. `yarn workspace @asuka/e2e playwright test --project=journey-api` :
6/6, stable sur plusieurs exécutions. `node scripts/check-contrast.mjs`
(web) : 44 paires validées. `node packages/database/scripts/check-
duplicates.mjs` : aucun doublon. Migration 0112 appliquée sur `asuka`
(dev) et `asuka_test`. CI (`.github/workflows/ci.yml`) : tests web et
vérification de contraste ajoutés au job `quality` ; nouveau job `e2e`
(voir limitation ci-dessus sur sa stabilité en local).
