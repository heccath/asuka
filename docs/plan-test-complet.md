# Plan de test complet — Asuka

> Campagne de recette couvrant toutes les fonctionnalités et situations
> identifiables dans le code réel, simulée comme si l'opérateur exploitait
> **2 IMF indépendantes, 50 clients chacune**. Document construit par
> cartographie exhaustive du code (contrôleurs, services, migrations, tests
> automatisés, pages web) — chaque ligne cite ses fichiers sources plutôt que
> de supposer un comportement. Même convention documentaire que
> [decisions-phase1.md](decisions-phase1.md) → [decisions-phase10.md](decisions-phase10.md)
> et [plan-tests-parcours.md](plan-tests-parcours.md).

Date : 29/11/2026.

## 1. Objet, méthode et portée

Ce document remplace et étend [plan-tests-parcours.md](plan-tests-parcours.md)
(campagne précédente, partielle : recouvrement/contentieux jamais testés,
groupe/moratoire/rééchelonnement/transferts non couverts). Il couvre les 10
phases de [plan-erp-global.md](plan-erp-global.md), c'est-à-dire l'intégralité
du périmètre livré.

**Méthode** : pour chaque domaine, trois catégories de scénarios —
**nominaux** (parcours métier complet), **limites** (bornes, valeurs
dégénérées, concurrence, volume), **négatifs/sécurité** (permissions, RLS,
isolation) — plus la **couverture automatisée déjà existante** (pour ne pas
refaire manuellement ce que `yarn workspace @repo/api test` vérifie déjà à
chaque run) et les **lacunes déjà documentées** (pour ne pas les re-découvrir
comme des anomalies nouvelles).

**Ce que ce plan ne remplace pas** : les suites automatisées
(`yarn workspace @repo/api test` — 50 fichiers / 430 tests ;
`yarn workspace @repo/web test` — 30 fichiers / 119 tests) doivent être
vertes **avant** de commencer la campagne manuelle. Ce plan porte sur ce que
l'automatisé ne couvre pas ou mal : l'UI réelle dans un navigateur, les
parcours croisés entre domaines, le volume réaliste (2×50 clients), et la
validation visuelle (branding, accessibilité, cohérence des écrans).

## 2. Cadrage indispensable : comment simuler « 2 IMF » aujourd'hui

**Ce point doit être tranché avant de commencer** — deux parties du code
donnent des réponses différentes selon la fraîcheur de ce qu'elles ont lu, et
la contradiction doit être résolue ici plutôt que découverte en cours de
campagne.

### 2.1 Constat vérifié dans le code (pas dans la documentation seule)

- [ADR-008](adr/ADR-008.md) et [plan-multi-imf.md](plan-multi-imf.md) décrivent
  une architecture cible « une base PostgreSQL par IMF + registre de
  contrôle ». Le **code réel** confirme que les **phases 0 à 4 sont
  implémentées** : `apps/api/src/db/establishments.ts`,
  `apps/api/src/db/establishment-context.ts`,
  `apps/api/src/middleware/establishment.ts`, le claim JWT `est`
  (`auth/tokens.ts`), les scripts `packages/database/scripts/{template,
control-migrate,create-establishment}.mjs`, et un test d'isolation dédié
  (`apps/api/src/multi-imf/isolation.test.ts`) qui vérifie qu'un même e-mail
  dans 2 bases IMF donne 2 comptes et 2 jetons distincts.
- **Seule la phase 4 côté UI web et la phase 5 (exploitation) manquent
  réellement** : `apps/web/src/app/login/page.tsx` n'a **aucun champ
  « Établissement »** — un testeur humain ne peut pas choisir son IMF dans le
  navigateur aujourd'hui. Et aucun script ne fait passer une IMF du statut
  `essai` (posé à la création) à `actif` (seul statut accepté par
  `getPool()`) — il faut un `UPDATE` SQL manuel sur `asuka_control`.
- En mode **mono-IMF** (sans `ASUKA_CONTROL_URL` posée — c'est l'état par
  défaut documenté dans `AGENTS.md`), rien de tout cela n'existe : l'API sert
  une seule base `asuka`, modèle « opérateur unique » (ADR-007).

### 2.2 Deux stratégies, à utiliser ensemble

|                                        | **Stratégie A — deux déploiements séparés**                                                                                                                                   | **Stratégie B — vraie architecture multi-base**                                                                                                             |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Principe                               | 2 instances de l'app (ou 2 bases `asuka`/`asuka2` avec `DATABASE_URL` basculée), chacune en mode mono-IMF historique                                                          | 1 seule API, `ASUKA_CONTROL_URL` posée, 2 bases créées via `create-establishment.mjs --slug imf-a` / `--slug imf-b`                                         |
| Testable au navigateur dès aujourd'hui | **Oui**, intégralement — c'est juste « lancer l'app deux fois »                                                                                                               | **Non pour le navigateur** (pas de champ Établissement sur `/login`) — uniquement testable en API directe (Postman/curl) en passant `est` dans le corps     |
| Ce qu'elle valide                      | Le produit tel qu'un opérateur l'utilise réellement aujourd'hui (campagne fonctionnelle complète)                                                                             | Le **mécanisme technique réel** d'isolation par base (claim JWT `est`, résolution de pool, RLS+isolation physique) — ADR-008                                |
| Recommandation                         | **À utiliser pour toute la campagne fonctionnelle (§5)** : c'est le seul chemin qui permet de dérouler les 15 domaines dans le navigateur avec 2 IMF réellement indépendantes | **À utiliser en complément, en API directe, uniquement pour §5.15** (sécurité/isolation) — qui teste le mécanisme ADR-008 lui-même, pas les parcours métier |

### 2.3 Décision retenue pour cette campagne

1. **Campagne fonctionnelle complète (§5.1 à §5.14)** : exécutée **deux
   fois**, une fois par IMF, chacune étant une base/instance séparée au sens
   de la stratégie A (par exemple `asuka_imf1` et `asuka_imf2`, chacune avec
   son propre `DATABASE_URL`/`APP_DATABASE_URL`, ou deux ports d'API
   distincts pointant chacun sur sa base). Chaque IMF a sa propre fiche
   opérateur, ses structures, ses 50 clients, ses utilisateurs.
2. **Validation technique de l'isolation ADR-008 (§5.15)** : exécutée une
   fois, en API directe, avec `ASUKA_CONTROL_URL` posée et 2 IMF créées via
   `create-establishment.mjs` — complète (ne remplace pas) le test
   automatisé `isolation.test.ts`.
3. Cette décision — comme toutes les décisions de portée des phases
   précédentes — doit être confirmée avec l'équipe produit avant de lancer la
   campagne si une préférence différente existe.

## 3. Préparation des données de test (50 clients × 2 IMF)

### 3.1 Amorçage de chaque IMF

Avant tout parcours métier (constat identique à
[plan-tests-parcours.md](plan-tests-parcours.md) §1.1 : une base vierge ne
sert à rien) :

1. Fiche opérateur (`/bo/parametrage`) : nom légal, pays, devise, **logo et
   couleur primaire distincts par IMF** (sert aussi de test visuel au
   branding, §5.9).
2. Structures : 1 siège (déjà seedé ou à vérifier — anomalie A4 connue :
   l'écran ne permet pas de créer un siège) + 3 à 5 agences avec `parentId`.
3. Produits : au moins 1 crédit individuel, 1 crédit de groupe, 1 épargne,
   1 tontine — actifs, avec paramètres réalistes (taux, bornes, frais).
4. Utilisateurs : au moins un de chaque rôle métier (`agent`, `caissier`,
   `chef_agence`, `dg`, `comptable`, `recouvrement`, `agent_portail`,
   `agent_groups`) répartis sur les agences — **revérifier que la matrice
   RBAC effective de CHAQUE IMF correspond à la matrice attendue** (point de
   vigilance explicite : `docs/etat-systeme.md` documente une régression
   passée où le rôle `comptable` s'est retrouvé sans aucune permission
   effective après un re-seed).
5. Caisses : au moins une par agence, ouverte avec un fonds de départ.

### 3.2 Génération des 50 clients par IMF

**Méthode recommandée : l'assistant d'import CSV** (`/bo/imports`, voir
§5.11) — c'est le moyen le plus réaliste de créer 50 clients d'un coup et
cela teste en même temps une fonctionnalité du périmètre. Préparer un fichier
`first_name;last_name;phone;email` de 50 lignes par IMF, avec :

- des téléphones **valides et uniques**, avec un **préfixe distinct par
  IMF** (ex. `+221 77 1xx xx xx` pour l'IMF 1, `+221 78 2xx xx xx` pour
  l'IMF 2) — **important** : `clients_phone_key` est une contrainte globale,
  pas scopée par IMF/structure dans le modèle actuel ; si les deux IMF sont
  dans la même base de contrôle (stratégie B), un même numéro utilisé dans
  les deux fichiers produirait un faux doublon. En stratégie A (bases
  séparées), ce risque n'existe pas, mais garder des préfixes distincts reste
  une bonne pratique pour ne jamais confondre un client de l'IMF 1 avec celui
  de l'IMF 2 pendant la campagne.
- un mélange réaliste de profils à répartir sur les 50 : quelques noms avec
  accents/apostrophes (« N'Diaye », « Aïssatou »), un email absent sur
  certaines lignes (optionnel), 2-3 lignes volontairement invalides (pour
  exercer l'import partiel, §5.11) à corriger dans un second fichier réduit.
- après import, faire progresser une partie du portefeuille dans le cycle de
  vie complet via l'UI/API (pas seulement `prospect`) : prévoir environ
  15 clients qui iront jusqu'au crédit décaissé, 10 jusqu'à l'épargne, 5 dans
  une tontine, 5 avec un impayé volontairement provoqué (retard de
  remboursement) pour exercer le recouvrement, 2-3 pour le contentieux et la
  radiation, le reste restant prospects/en KYC pour couvrir les statuts
  intermédiaires.

### 3.3 Nommage et traçabilité

Préfixer les données créées pendant la campagne (ex. `REC2026-IMF1-...`) pour
pouvoir les distinguer et les nettoyer ensuite — éviter de reproduire
l'anomalie A16 déjà documentée (catalogue pollué par des données de test
jamais nettoyées).

## 4. Légende des tableaux

Chaque scénario porte un identifiant stable (`<DOMAINE>-<N|L|S><n>` : N =
nominal, L = limite, S = sécurité/négatif) pour le suivi en §9. Colonnes :
**Scénario** (ce qu'on fait), **Résultat attendu**.

---

## 5. Matrice de test par domaine fonctionnel

### 5.1 Authentification, sessions, RBAC

**Fichiers** : `auth/`, `roles/`, `middleware/`, `me/`, `delegations/`.
**Couverture automatisée existante** : `auth.test.ts`, `reset.test.ts`,
`sms-sender.test.ts`, `rbac-matrix.test.ts`, `roles/service.test.ts`,
`portal/service.test.ts`, `me.test.ts` — la mécanique serveur est largement
testée ; ce plan porte sur le parcours UI complet et les routes de
délégation (`delegations/`), **non couvertes par un test automatisé**.

| ID      | Scénario                                                                              | Résultat attendu                                                                                                                                                                                                                                       |
| ------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AUT-N1  | Login simple sans MFA (agent)                                                         | 200, jeton, session créée, audit `auth.login_ok`                                                                                                                                                                                                       |
| AUT-N2  | Login par téléphone saisi dans un format local non E.164                              | Résolution normalisée, login réussi                                                                                                                                                                                                                    |
| AUT-N3  | Login MFA complet (chef_agence) : mot de passe → `requiresOtp` → code → jeton         | Étape 1 sans jeton (`expiresIn=300`), étape 2 jeton émis                                                                                                                                                                                               |
| AUT-N4  | Mot de passe oublié → réinitialisation                                                | Ancien mot de passe ne fonctionne plus après reset                                                                                                                                                                                                     |
| AUT-N5  | Création de compte par invitation → acceptation via `/invite?token=`                  | Mot de passe fixé, toutes sessions antérieures invalidées                                                                                                                                                                                              |
| AUT-N6  | Déconnexion puis réutilisation du jeton                                               | 204 puis 401 sur requête suivante                                                                                                                                                                                                                      |
| AUT-N7  | Impersonation par `super_admin`/`system`, action tracée, puis arrêt                   | Jeton cible `imp=acteur`, audit `impersonated_by`, arrêt propre                                                                                                                                                                                        |
| AUT-N8  | OTP pour action sensible en session (ex. décaissement)                                | Code envoyé au contact de l'utilisateur **courant**                                                                                                                                                                                                    |
| AUT-N9  | `GET /me` pour chacun des 8 rôles métier                                              | Menu strictement conforme aux permissions effectives de chaque rôle                                                                                                                                                                                    |
| AUT-N10 | Changement de structure via `x-structure` dans le périmètre                           | 200, structure courante changée pour la requête                                                                                                                                                                                                        |
| AUT-N11 | Délégation de validation (`PUT /delegations`) puis lecture                            | Délégation visible ; `maxAmount:null` la retire                                                                                                                                                                                                        |
| AUT-N12 | Sous-utilisateur rattaché, équipe consultée, réaffectation en lot avant désactivation | Équipe directe+indirecte correcte ; désactivation bloquée puis débloquée après réaffectation                                                                                                                                                           |
| AUT-L1  | Email avec casse différente au login                                                  | Vérifier la sensibilité à la casse (stockage normalement en minuscules)                                                                                                                                                                                |
| AUT-L2  | 4ᵉ échec (pas verrouillé) puis 5ᵉ échec (verrouillé immédiatement)                    | 423 dès le 5ᵉ appel, pas seulement au suivant                                                                                                                                                                                                          |
| AUT-L3  | Login juste avant/après l'expiration du verrouillage (15 min)                         | 423 puis succès, sans re-verrouillage résiduel                                                                                                                                                                                                         |
| AUT-L4  | OTP vérifié à T+299s puis T+301s (TTL 5 min)                                          | Accepté puis `otp_expired`                                                                                                                                                                                                                             |
| AUT-L5  | 5ᵉ tentative OTP (plafond atteint) même avec le bon code                              | `otp_attempts_exceeded`, code définitivement inutilisable                                                                                                                                                                                              |
| AUT-L6  | Deux `verifyOtp` simultanés avec le même code correct                                 | Vérifier l'absence de double consommation/double login (pas de verrou explicite identifié dans le code)                                                                                                                                                |
| AUT-L7  | Invitation acceptée juste avant/après J+7, puis réutilisation du même token           | Expiré après J+7 ; déjà-utilisé → `invite_invalid` sans préciser lequel                                                                                                                                                                                |
| AUT-L8  | Motif d'impersonation avec guillemets/retours ligne/très long, ou espaces seuls       | Rejeté si vide après trim ; vérifier la limite de longueur colonne                                                                                                                                                                                     |
| AUT-L9  | Auto-impersonation, puis impersonation en cascade (acteur déjà impersonné)            | Auto refusée (22023) ; cascade à vérifier explicitement (sur quel compte porte le contrôle d'autorité SQL)                                                                                                                                             |
| AUT-L10 | `x-structure` forgé vers une structure hors périmètre                                 | 403 'hors périmètre', rien écrit avant le contrôle                                                                                                                                                                                                     |
| AUT-L11 | Délégation `maxAmount` à 0, négatif, ou non numérique                                 | Rejetée (« montant positif »)                                                                                                                                                                                                                          |
| AUT-L12 | Cycle de rattachement manager (A→B→A) et profondeur >6 niveaux                        | 409 du trigger SQL, pas une 500                                                                                                                                                                                                                        |
| AUT-L13 | Désactivation d'un responsable n'ayant que des sous-utilisateurs déjà désactivés      | Acceptée (seuls les actifs comptent)                                                                                                                                                                                                                   |
| AUT-S1  | Login avec identifiant inexistant                                                     | `invalid_credentials` indistinct d'un mauvais mot de passe (anti-énumération, hash dummy)                                                                                                                                                              |
| AUT-S2  | Compte `en_attente` / `inactif` tente de se connecter                                 | 403 `account_pending_approval` / 401 `account_inactive`, messages distincts                                                                                                                                                                            |
| AUT-S3  | `otp/verify` sans jeton ET sans identifiant                                           | 401, aucune fuite sur l'existence d'un OTP en attente                                                                                                                                                                                                  |
| AUT-S4  | Impersonation par un rôle non administrateur                                          | 403 `impersonation_forbidden`, aucune session créée                                                                                                                                                                                                    |
| AUT-S5  | Jeton valide mais session révoquée/inconnue en base                                   | 401 malgré une signature correcte                                                                                                                                                                                                                      |
| AUT-S6  | RBAC : caissier tente une route de comptabilité                                       | 403 explicite citant `comptabilite.executer`                                                                                                                                                                                                           |
| AUT-S7  | Tentative de réécrire/supprimer/renommer `super_admin` ou `system`                    | 403 « rôle racine », matrice intacte avant/après                                                                                                                                                                                                       |
| AUT-S8  | Chef d'agence (sans `roles.configurer`) attribue un rôle qui donne `roles.configurer` | 403 « élévation refusée (fin-C2) », rien écrit                                                                                                                                                                                                         |
| AUT-S9  | Cumul interdit instruction+décision du cycle crédit sur un même compte                | 400 « cumul interdit (RG-Q5-CUMUL) », rejet total — **sauf** `chef_agence` qui cumule déjà `credits.decider`+`caisse.encaisser` dans la matrice livrée : comportement **actuel assumé**, pas un bug (question ouverte documentée, decisions-phase4.md) |
| AUT-S10 | Désactivation d'un responsable avec sous-utilisateurs actifs                          | 409 avec le nombre exact à réaffecter                                                                                                                                                                                                                  |
| AUT-S11 | Deux `PATCH /roles/:id/permissions` concurrents sur le même rôle                      | Vérifier l'absence d'état transitoire vide lu par une requête concurrente                                                                                                                                                                              |
| AUT-S12 | Délégation configurée par un porteur de `roles.lire` seul                             | 403 `roles.configurer` requis                                                                                                                                                                                                                          |

### 5.2 Prospects, KYC, conversion, RGPD, AML

**Fichiers** : `kyc/`, `common/aml-guard.ts`, `maintenance/`. **Couverture
automatisée** : `db/kyc.test.ts`, `maintenance.test.ts`,
`client-portal.test.ts`. Lacune A1 encore **ouverte** : aucun écran
back-office n'ajoute de pièce d'identité — à tester précisément à l'écran.

| ID      | Scénario                                                                                  | Résultat attendu                                                                              |
| ------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| KYC-N1  | Inscription en ligne avec consentement RGPD                                               | 201, `prospect`/`a_valider`, `aml_status='ok'`, consentement tracé                            |
| KYC-N2  | Parcours complet IMF1 : inscription → pièce CNI → décision `valide` → conversion client   | Transitions `prospect`→`prospect_qualifie`→`client`, historique AML réel à chaque étape       |
| KYC-N3  | Ouverture dossier au guichet sans `consentVersion`                                        | Créé malgré l'absence (consentement non requis hors canal en ligne)                           |
| KYC-N4  | Décision `pieces_demandees` puis re-décision `valide` après ajout de la pièce             | Transition correcte sans limite de nombre de décisions                                        |
| KYC-N5  | Classification `vigilance_renforcee` puis validation avec `enhancedReviewConfirmed:true`  | Audit avant/après, validation acceptée uniquement avec confirmation explicite                 |
| KYC-N6  | Classification `ppe` puis levée vers `ok`                                                 | Deux entrées d'audit distinctes, client de nouveau éligible                                   |
| KYC-N7  | Modification identité + changement d'agence                                               | Audit avant/après agence                                                                      |
| KYC-N8  | Export RGPD par le client lui-même (`/client/me/export`, via API — pas d'écran web)       | Toutes sections présentes, scopées à son seul profil                                          |
| KYC-N9  | Entretien périodique : fin de relation posée, puis anonymisation 5 ans plus tard          | `relationship_end` puis champs identité effacés, `anonymized_at` posé                         |
| KYC-N10 | Listes paginées sur 50 dossiers par IMF                                                   | Chaque IMF ne voit que ses dossiers ; pagination correcte                                     |
| KYC-L1  | Téléphone invalide/en doublon sous plusieurs écritures (espaces, +221 vs 00221)           | 400 puis 409 selon le cas, normalisation E.164 vérifiée                                       |
| KYC-L2  | Pièce d'identité : type non autorisé, taille à 5 Mo exact / 5 Mo+1, taille nulle/négative | 422 hors des bornes, accepté pile à la limite                                                 |
| KYC-L3  | Pièce expirée (`validUntil` passé) au moment de la décision `valide`                      | 422 `document_expired` même dossier complet par ailleurs                                      |
| KYC-L4  | Pièce ajoutée APRÈS une décision déjà prise                                               | Vérifier qu'elle reste « à vérifier » sans rejouer la décision (anomalie A1)                  |
| KYC-L5  | Re-décision `valide` sur dossier déjà validé                                              | 409 « KYC déjà validé »                                                                       |
| KYC-L6  | Refus ou classification AML sans motif (vide/espaces)                                     | 400 dans les deux cas                                                                         |
| KYC-L7  | Conversion sur dossier sans agence assignée                                               | Vérifier succès ou blocage en aval (caisse)                                                   |
| KYC-L8  | Noms avec caractères spéciaux/unicode/très longs                                          | Pas de troncature silencieuse ni 500                                                          |
| KYC-L9  | Anonymisation à la date pivot exacte (J-5ans)                                             | Vérifier l'inclusion/exclusion stricte                                                        |
| KYC-L10 | Client gelé au moment exact de l'échéance d'anonymisation                                 | Jamais anonymisé tant que gelé, même indéfiniment                                             |
| KYC-L11 | Entretien périodique relancé deux fois                                                    | Idempotent, 0 nouvelle anonymisation la 2ᵉ fois                                               |
| KYC-S1  | Lecture/création/décision KYC/classification AML sans permission correspondante           | 403 systématique par route                                                                    |
| KYC-S2  | Accès à un dossier d'une autre IMF (ID deviné/copié)                                      | 404 (RLS), jamais les données de l'autre IMF                                                  |
| KYC-S3  | Décision `valide` sur client gelé entre inscription et décision (re-contrôle)             | 409 `aml_gel` même si le statut à l'inscription était `ok`                                    |
| KYC-S4  | Conversion d'un client gelé                                                               | 409 `aml_gel` même KYC validé                                                                 |
| KYC-S5  | Décaissement/retrait sur un client gelé après l'octroi (contrôle transversal)             | 409 via `requireNotFrozen` — vérifier que le gel est gardé partout, pas que à la décision KYC |
| KYC-S6  | Double soumission concurrente de la décision KYC ou de l'inscription (même téléphone)     | Une seule écriture effective, pas de doublon ni de 500                                        |
| KYC-S7  | Inscription publique (`POST /prospects`, sans authentification) en rafale                 | Vérifier l'existence (probablement absente) d'une limite de débit/anti-bot                    |
| KYC-S8  | Motif de refus KYC avec HTML/script/SQL-like                                              | Stocké tel quel, restitué échappé côté UI                                                     |

### 5.3 Crédits (individuel/groupe), produits

**Fichiers** : `credits/`, `groups/`, `products/`, `repayments/`.
**Couverture automatisée très large** : `teg.test.ts`, `db/credits.test.ts`,
`db/credits-circuit.test.ts`, `groups.test.ts`, `products/service.test.ts`,
`products/versions.test.ts`, `repayments/moratorium.test.ts`,
`db/repayments.test.ts`. **Non testé automatiquement** : isolation RLS
multi-structure/multi-IMF sur demandes/contrats/groupes — à couvrir en
priorité manuellement.

| ID      | Scénario                                                                                                                                                                                       | Résultat attendu                                                                                                        |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| CRE-N1  | Simulation → demande individuelle → évaluation → vote comité → décision (2 validateurs, OTP) → octroi → décaissement guichet                                                                   | Cycle complet, écriture comptable, client notifié, frise d'événements complète                                          |
| CRE-N2  | Brouillon modifié plusieurs fois puis soumis                                                                                                                                                   | Modifiable tant que non soumis ; KYC vérifié seulement à la soumission                                                  |
| CRE-N3  | Demande de crédit de groupe (groupe actif, 3+ membres)                                                                                                                                         | Contrat hérite de `group_id` ; retrait impossible tant que l'encours solidaire n'est pas soldé                          |
| CRE-N4  | Remboursement échéance par échéance jusqu'au solde                                                                                                                                             | Contrat passe automatiquement à `solde`                                                                                 |
| CRE-N5  | Remboursement anticipé total via devis (`quoteEarlyRepayment`)                                                                                                                                 | Intérêts imputés d'abord, montant exact solde le contrat                                                                |
| CRE-N6  | Octroi avec garantie obligatoire déclarée au stade demande                                                                                                                                     | Décision refusée sans garantie, octroi copie la garantie vers le contrat                                                |
| CRE-N7  | Moratoire puis réactivation automatique à l'échéance de la grâce                                                                                                                               | Échéances suspendues puis redevenues normales avec `due_date` reporté                                                   |
| CRE-N8  | Rééchelonnement sous le plafond configuré                                                                                                                                                      | Compteur incrémenté, refusé au-delà                                                                                     |
| CRE-N9  | Création produit puis modification versionnée, comparaison v1/v2                                                                                                                               | Snapshot immuable, diff précis des champs modifiés                                                                      |
| CRE-N10 | Vote comité multi-votants, tally exact dans le détail                                                                                                                                          | `{pour, contre, abstention}` correct                                                                                    |
| CRE-L1  | Montant/durée exactement aux bornes produit (min/max inclus) et un cran au-delà                                                                                                                | Passe aux bornes, 422 au-delà                                                                                           |
| CRE-L2  | Montant nul/négatif/NaN, durée non entière/nulle                                                                                                                                               | 400 avant tout accès DB                                                                                                 |
| CRE-L3  | Frais + prime assurance > montant décaissé                                                                                                                                                     | 422 `fees_exceed` avant écriture                                                                                        |
| CRE-L4  | Doublon exact de vote comité (même votant)                                                                                                                                                     | 409 `already_voted` (ancien BUG-2-004, à revérifier)                                                                    |
| CRE-L5  | Deux soumissions quasi simultanées même client+produit                                                                                                                                         | Vérifier l'absence de fenêtre de course (contrôle = SELECT puis INSERT séparés, pas de contrainte UNIQUE DB)            |
| CRE-L6  | Deux décaissements en parallèle sur la même caisse dont le solde ne couvre qu'un seul                                                                                                          | Vérifier l'absence de double décaissement (pas de verrou explicite identifié)                                           |
| CRE-L7  | Rejouer `POST .../grant` deux fois sur la même demande approuvée                                                                                                                               | 409 `already_granted`, pas de 2ᵉ contrat                                                                                |
| CRE-L8  | Retrait de membre ramenant le groupe sous 3, ou ajout au-delà de 20                                                                                                                            | Refusé dans les deux cas                                                                                                |
| CRE-L9  | TEG sur cas dégénérés (net décaissé nul/négatif, échéancier vide)                                                                                                                              | 0 renvoyé, jamais NaN/Infinity                                                                                          |
| CRE-L10 | Montant de délégation strictement au plafond vs plafond+1                                                                                                                                      | Passe / 403 `delegation_exceeded`                                                                                       |
| CRE-S1  | Décision/octroi/décaissement sans la permission correspondante                                                                                                                                 | 403, aucune écriture                                                                                                    |
| CRE-S2  | Évaluateur devenant son propre approbateur, ou `decidedBy=approvedBy`                                                                                                                          | 422 maker-checker / double validation, **à revérifier sur un parcours UI complet**, pas seulement en appel direct       |
| CRE-S3  | OTP invalide/expiré sur décision/décaissement                                                                                                                                                  | Aucune écriture, erreur propagée                                                                                        |
| CRE-S4  | Dépassement de délégation par montant                                                                                                                                                          | 403, aucune décision enregistrée                                                                                        |
| CRE-S5  | Accès à une demande/contrat d'une autre structure/IMF                                                                                                                                          | **Non couvert par un test automatisé** — à tester explicitement : 404 attendu, jamais les données d'une autre structure |
| CRE-S6  | Soumission pour un client gelé AML, ou gel survenant après l'octroi                                                                                                                            | 422/refus à chaque point (soumission ET décaissement)                                                                   |
| CRE-S7  | Membre d'une autre structure/IMF ajouté à un groupe                                                                                                                                            | RLS doit empêcher la lecture du client — **à vérifier en multi-IMF explicitement**                                      |
| CRE-S8  | Statut incohérent pour chaque action (machine à états violée) — évaluer une annulée, voter une approuvée, décider une déjà décidée, octroyer une non approuvée, décaisser un contrat non actif | 409 `invalid_status` systématique — tester **chaque** transition, pas 1-2 cas                                           |

### 5.4 Épargne et tontines

**Fichiers** : `savings/`, `tontines/`, règle `epargne.plafond_retrait`.
**Couverture automatisée** : `savings.test.ts`, `tontines.test.ts` — très
complète côté API ; **aucun test automatisé sur les pages web**
`/bo/epargne` et `/bo/tontines`.

| ID      | Scénario                                                                                     | Résultat attendu                                                                                                                                                 |
| ------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EPT-N1  | Ouverture compte épargne avec dépôt initial ≥ minimum                                        | Compte créé (EP-NNNNNNNN), écriture équilibrée                                                                                                                   |
| EPT-N2  | Dépôt multi-canal (guichet/mobile_money/carte/virement)                                      | Solde crédité, `registerId` requis seulement au guichet                                                                                                          |
| EPT-N3  | Retrait respectant le solde minimum                                                          | Solde et caisse débités du même montant                                                                                                                          |
| EPT-N4  | Transfert entre comptes avec commission                                                      | A débité montant+frais, B crédité du montant seul                                                                                                                |
| EPT-N5  | Blocage puis déblocage d'un montant (garantie)                                               | Retrait refusé pendant le blocage, autorisé après                                                                                                                |
| EPT-N6  | Clôture avec payout du solde restant, puis clôture à solde nul                               | Reversement correct, `closeReason`/`closedAt` renseignés                                                                                                         |
| EPT-N7  | Crédit mensuel des intérêts, relancé deux fois le même mois                                  | Idempotent (0 au 2ᵉ clic)                                                                                                                                        |
| EPT-N8  | Cycle tontine complet (constitution → N membres → sessions → cotisations → levées → clôture) | Chaque levée verse le pot exact, dette 418000 soldée                                                                                                             |
| EPT-N9  | Cotisation en retard avec pénalité                                                           | `late=true`, pénalité en 763000, pot réduit                                                                                                                      |
| EPT-N10 | Défaut de cotisation puis levée à pot réduit                                                 | Levée possible, pot = cotisations payées uniquement                                                                                                              |
| EPT-N11 | Validation d'une opération en attente (double validation caisse)                             | Mouvement appliqué seulement après validation                                                                                                                    |
| EPT-L1  | Montant nul/négatif/non numérique sur toute opération                                        | 400 systématique                                                                                                                                                 |
| EPT-L2  | Retrait à la limite exacte du solde minimum/disponible                                       | Passe pile à la limite, échoue à 1 centime de plus                                                                                                               |
| EPT-L3  | Transfert vers le même compte                                                                | Rejeté avant tout calcul                                                                                                                                         |
| EPT-L4  | Commission de transfert négative/non numérique                                               | Silencieusement ramenée à 0 — **à tester explicitement comme contournement possible**                                                                            |
| EPT-L5  | Clôture bloquée par montant encore bloqué, ou payout dépassant le plafond caisse             | Refus explicite dans les deux cas                                                                                                                                |
| EPT-L6  | Plafond de retrait par opération ET journalier (règle `epargne.plafond_retrait`)             | Rejet net (pas de double validation) à la limite exacte et au-delà, reset à minuit                                                                               |
| EPT-L7  | Intérêts : compte ouvert en cours de mois, taux nul, asOf invalide                           | Prorata correct ; 0 crédit si taux nul ; 400 si date invalide                                                                                                    |
| EPT-L8  | Tontine : bornes `cycleLength`/`penaltyAmount`/`graceDays`, effectif exactement au max       | Acceptés aux bornes, refusés au-delà                                                                                                                             |
| EPT-L9  | Rang de rotation en conflit, hors bornes, ou deux adhésions concurrentes sans rang fourni    | Conflit détecté ; **race condition possible** (pas de contrainte UNIQUE DB sur `(tontineId, rotationOrder)`) à tester explicitement                              |
| EPT-L10 | Levée hors ordre des sessions, ou `winnerId` incohérent avec la rotation                     | Refusé dans les deux cas                                                                                                                                         |
| EPT-L11 | Volumétrie 2 IMF × 50 clients sur `listAccounts`/calendriers                                 | Performance et exactitude à vérifier à cette échelle                                                                                                             |
| EPT-S1  | Ouverture/retrait/opérations sans la permission épargne/tontines correspondante              | 403 systématique, boutons masqués côté UI                                                                                                                        |
| EPT-S2  | Compte/tontine d'une autre IMF consulté ou opéré via son ID                                  | Introuvable/404, jamais de fuite                                                                                                                                 |
| EPT-S3  | Transfert entre un compte de l'IMF A et un compte de l'IMF B                                 | Échoue (l'un des deux comptes introuvable côté RLS)                                                                                                              |
| EPT-S4  | Client gelé ou KYC non validé : ouverture, retrait, adhésion tontine                         | Refus explicite à chaque point d'entrée                                                                                                                          |
| EPT-S5  | Double soumission rapide (double-clic) sur dépôt/retrait/cotisation                          | **Risque réel de double mouvement** — aucune clé d'idempotence client identifiée pour ces routes (contrairement aux intérêts) : à tester et signaler si confirmé |

### 5.5 Caisse

**Fichiers** : `cash/`. **Couverture automatisée** : `registers.test.ts`,
`closures.test.ts` — couvre déjà la double validation et la séparation des
tâches ; **aucune vérification de solde sur les transferts entre caisses**
n'est faite ni testée (lacune confirmée dans le code).

| ID     | Scénario                                                                               | Résultat attendu                                                                                                                             |
| ------ | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| CAI-N1 | Ouverture de journée avec/sans fonds de départ                                         | Caisse `ouverte`, opération `retrait_banque` seulement si `fund>0`                                                                           |
| CAI-N2 | Encaissement/décaissement sous le plafond                                              | `validee` immédiatement, reçu numéroté                                                                                                       |
| CAI-N3 | Opération au-delà du plafond → double validation 2ᵉ personne + OTP                     | Passage à `validee`, auteur ≠ valideur vérifié                                                                                               |
| CAI-N4 | Dépôt / retrait banque                                                                 | Écriture `postBankMovementEntry` dédiée                                                                                                      |
| CAI-N5 | Transfert entre deux caisses de la même structure                                      | Visible dans « Transferts récents », écriture postée                                                                                         |
| CAI-N6 | Clôture sans écart, validée par un superviseur ≠ caissier                              | Pas d'OTP requis, caisse `fermee`, PV généré                                                                                                 |
| CAI-N7 | Clôture avec écart → procédure + OTP + justification                                   | Procédure `regularisee`, PV avec mention de l'écart                                                                                          |
| CAI-N8 | Déclaration AML automatique sur opération ≥ seuil avec client renseigné                | Alerte + déclaration créées en base                                                                                                          |
| CAI-N9 | Parcours croisé crédit → décaissement guichet → remboursement caisse                   | Les deux apparaissent avec les bons `receiptNo`, écritures équilibrées                                                                       |
| CAI-L1 | Montant nul/négatif sur une opération (appel API direct, hors UI)                      | **Aucune validation de positivité côté service** — à tester explicitement, risque réel                                                       |
| CAI-L2 | Montant exactement égal au plafond `opCap`                                             | Passe directement en `validee` (test `>`, pas `>=`)                                                                                          |
| CAI-L3 | Comptage de clôture à quantité 0/décimale, double soumission le même jour              | 400 / 409 selon le cas                                                                                                                       |
| CAI-L4 | Clôture soumise avec opérations encore en attente de double validation                 | 409, à valider d'abord                                                                                                                       |
| CAI-L5 | Transfert vers la même caisse, ou montant supérieur au solde réel de la source         | Rejeté / **accepté sans contrôle** (lacune confirmée — pas de vérification de solde dans `transferBetweenRegisters`)                         |
| CAI-L6 | Opération dépassant `cashCap` de la caisse destination                                 | **Jamais vérifié** (colonne purement déclarative) — à confirmer                                                                              |
| CAI-L7 | Volume : opérations avant clôture avec 50 clients × plusieurs mouvements               | Performance du journal (sans pagination), exactitude du calcul théorique                                                                     |
| CAI-L8 | Filtre de dates sur l'historique des clôtures avec une valeur manifestement invalide   | **Regex de validation cassée** (`/^d{4}-d{2}-d{2}$/` sans backslash) — vérifier qu'une valeur invalide n'est PAS rejetée, signaler comme bug |
| CAI-S1 | Opération sur caisse fermée                                                            | 409 « ouvrez la journée »                                                                                                                    |
| CAI-S2 | Décaissement sur client gelé (encaissement reste accepté — asymétrie volontaire)       | Bloqué / accepté respectivement                                                                                                              |
| CAI-S3 | Double validation avec auteur=contrepartie, ou valideur=auteur/contrepartie déjà posée | 403 dans les deux cas                                                                                                                        |
| CAI-S4 | Clôture validée par son propre auteur                                                  | 403 séparation des tâches                                                                                                                    |
| CAI-S5 | Validation de clôture avec écart sans OTP                                              | 400                                                                                                                                          |
| CAI-S6 | Chaque route sans son gate (`caisse.lire/.ouvrir/.encaisser/.transferer/.creer`)       | 403 — tester les 5 combinaisons                                                                                                              |
| CAI-S7 | Création de caisse pour une structure hors périmètre (test croisé 2-IMF explicite)     | 400 « hors de votre périmètre »                                                                                                              |
| CAI-S8 | Accès croisé entre les deux IMF sur registre/opérations/clôtures/transferts            | Isolation stricte, jamais les données de l'autre IMF                                                                                         |

### 5.6 Comptabilité (SYSCOHADA)

**Fichiers** : `accounting/`. **Couverture automatisée très large** :
`db/accounting.test.ts`, `db/accounting-flow.test.ts`, `db/closing.test.ts`.
Point de vigilance transverse : la matrice RBAC du rôle `comptable` doit être
revérifiée sur **la base vivante de chaque IMF** (régression déjà vue
historiquement).

| ID      | Scénario                                                                                           | Résultat attendu                                                                                             |
| ------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| CPT-N1  | Décaissement crédit → écriture équilibrée visible au journal/balance/grand livre                   | Débit(411)=Crédit(caisse+763+416+471 selon le cas)                                                           |
| CPT-N2  | Remboursement total puis partiel (intérêts d'abord, DEC-A13)                                       | Ventilation capital/intérêts/frais correcte                                                                  |
| CPT-N3  | Dépôt/retrait d'épargne, cotisation/levée de tontine                                               | Écritures équilibrées, grand livre cohérent                                                                  |
| CPT-N4  | Saisie manuelle équilibrée → validation → apparition en balance                                    | Brouillon hors balance, validée l'alimente                                                                   |
| CPT-N5  | Contre-passation d'une écriture validée                                                            | Pièce miroir, balance reste équilibrée                                                                       |
| CPT-N6  | Export FEC sur une période                                                                         | CSV, uniquement écritures `validee`                                                                          |
| CPT-N7  | Compte bancaire créé, relevé importé, rapprochement auto puis justification des écarts, validation | Lettrage ±7j, validation refusée tant qu'un écart n'est pas justifié                                         |
| CPT-N8  | Clôture mensuelle séquentielle (janvier puis février)                                              | Février refusé sans provisions de février validées                                                           |
| CPT-N9  | Réouverture motivée d'une période clôturée puis re-clôture                                         | Statut `cloturee`→`rouverte`→`cloturee`                                                                      |
| CPT-N10 | Clôture annuelle complète avec à-nouveaux                                                          | Pièce équilibrée, exercice verrouillé, N+1 ouvert                                                            |
| CPT-N11 | Immobilisation : création, amortissements successifs, cession                                      | Dotations cohérentes, perte/gain de cession selon VNC                                                        |
| CPT-N12 | Provisions : calcul mensuel par catégorie puis ajustement justifié                                 | 4 lignes cohérentes avec l'ancienneté                                                                        |
| CPT-L1  | Ligne nulle/négative/mixte en saisie manuelle                                                      | Refusé en 400 avant tout postage                                                                             |
| CPT-L2  | Déséquilibre à 0.001 (passe) vs 0.01 (refusé)                                                      | Tolérance exacte vérifiée                                                                                    |
| CPT-L3  | Idempotence du postage automatique sous double soumission/retry                                    | Même pièce renvoyée, jamais dupliquée                                                                        |
| CPT-L4  | Écriture sur le dernier jour clôturé vs le 1er jour suivant ouvert                                 | Refusé / accepté                                                                                             |
| CPT-L5  | Compte SYSCOHADA référencé inexistant                                                              | 404, aucune pièce partielle (atomicité)                                                                      |
| CPT-L6  | Import de relevé avec lignes invalides/doublons/volume important                                   | Lignes ignorées silencieusement, performance à mesurer                                                       |
| CPT-L7  | Clôture annuelle avec un mois manquant ou en `rouverte` jamais re-clôturé                          | Refusée pour le mois manquant ; **vérifier le cas `rouverte`** (accepté par le code — à valider comme voulu) |
| CPT-L8  | Amortissement en fin de vie, bascule de coefficient dégressif (48/72 mois)                         | Dotation résiduelle bornée à la VNC, pas de VNC négative                                                     |
| CPT-L9  | Cession avec valeur nulle/supérieure à l'acquisition/négative, ou double cession                   | Perte/gain cohérent ; **négatif non contrôlé explicitement** — à tester                                      |
| CPT-L10 | Provisions aux frontières d'ancienneté exactes (0/1/30/31/90/91 jours)                             | Catégorisation exacte, jour J reste « saine »                                                                |
| CPT-L11 | Volume 2 IMF × 50 clients : numérotation de pièce sous charge concurrente                          | Pas de doublon de numéro (SELECT MAX non verrouillé — **à tester en conditions de concurrence réelle**)      |
| CPT-S1  | Accès sans `comptabilite.lire`, ou écriture sans `creer`/`modifier`/`exporter`                     | 403 distinct par gate                                                                                        |
| CPT-S2  | Double soumission concurrente de la même saisie/validation/contre-passation                        | Une seule effective                                                                                          |
| CPT-S3  | Comptable d'une agence consultant/forçant le journal d'une autre agence (`structureId` en query)   | **À clarifier/tester précisément** — le filtre n'est appliqué que si `structureId` est explicitement passé   |
| CPT-S4  | Validation d'une écriture créée par un utilisateur d'une autre structure                           | **À tester** — pas de filtre explicite dans `validateManualEntry`, dépend entièrement de la RLS              |
| CPT-S5  | Clôture/réouverture annuelle par un simple comptable (pas de distinction hiérarchique visible)     | À documenter comme lacune potentielle si confirmé                                                            |

### 5.7 Recouvrement, contentieux, radiation

**Fichiers** : `collections/`. **Aucun test API automatisé** sur
`litigation.ts` (openLitigationCase, rééchelonnement, réalisation de
garantie, radiation, clôtures) — seul `arrears.test.ts` couvre le scan des
impayés. **Ce domaine n'a jamais été testé en recette** (confirmé par
`plan-tests-parcours.md` : « P6 ... ⏭ non testé »). **Priorité haute.**

| ID     | Scénario                                                                                  | Résultat attendu                                                                                       |
| ------ | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| REC-N1 | Cycle complet d'un impayé jusqu'à mise en demeure (scan → 6 relances)                     | Chaque relance avance le plan ; dernière étape → `compromise`                                          |
| REC-N2 | Passage en contentieux (impayé ≥J+30) puis réalisation de garantie                        | Dossier créé, écriture D531/C411, surplus tracé, garantie `realisee`                                   |
| REC-N3 | Rééchelonnement avec apport puis approbation                                              | Nouvel échéancier `reechelonne`, anciennes échéances `suspendue`                                       |
| REC-N4 | Radiation complète avec double validation + OTP, puis recouvrement post-radiation         | Contrat `radie`, écriture D651/C411 puis D531/C771 au recouvrement                                     |
| REC-N5 | Fin de cycle : solder le contrat, le clôturer, clôturer la relation client                | Garanties libérées, `relationshipEnd` posé                                                             |
| REC-N6 | Consultation des KPIs recouvrement (PAR30/PAR90)                                          | Cohérents avec la file des impayés — **vérifier si un écran les affiche** (absent de la page actuelle) |
| REC-N7 | Multi-IMF : cycle complet exécuté séparément dans chaque IMF                              | Aucune fuite de données entre portefeuilles                                                            |
| REC-L1 | Montant de radiation = 0/négatif/supérieur au solde (même minime)                         | Refusé dans tous les cas                                                                               |
| REC-L2 | Motif de radiation/rééchelonnement trop court ou espaces seuls                            | 400                                                                                                    |
| REC-L3 | Deuxième rééchelonnement après une approbation (quota=1) vs après un refus                | Refusé / accepté respectivement                                                                        |
| REC-L4 | Réalisation de garantie avec produit de vente = 0 vs négatif                              | Accepté sans écriture / refusé                                                                         |
| REC-L5 | Ouverture contentieux sans impayé ≥J+30, ou sur contrat déjà en contentieux/radié/clôturé | Refusé avec message explicite                                                                          |
| REC-L6 | Clôture de contrat avec résidu d'arrondi (<0.001) vs 1 FCFA                               | Permise / bloquée                                                                                      |
| REC-L7 | Doublon de relance le même jour sur le même impayé                                        | Le plan avance une 2ᵉ fois — **comportement à confirmer voulu ou à signaler**                          |
| REC-L8 | Relance sur impayé déjà `compromise`/`regularise`                                         | **Aucun contrôle visible** — à tester comme anomalie potentielle                                       |
| REC-L9 | Volume : scan sur 50 clients × plusieurs contrats × 2 IMF                                 | Pagination (200/500), performance, cloisonnement strict                                                |
| REC-S1 | Accès sans `recouvrement.lire`/`.executer`                                                | 403 sur toutes les routes du domaine                                                                   |
| REC-S2 | RLS structure : agence A consulte/agit sur l'agence B de la même IMF                      | Invisible/absent de la liste                                                                           |
| REC-S3 | Cloisonnement multi-IMF (arrearId/caseId/writeoffId d'une autre IMF deviné)               | 404, jamais de fuite                                                                                   |
| REC-S4 | Radiation : approbateurs identiques, ou 1er approbateur retente en second                 | 400 dans les deux cas                                                                                  |
| REC-S5 | Radiation : OTP invalide/vide/second approbateur sans droit                               | Rejeté avant toute écriture                                                                            |
| REC-S6 | Radiation : `approve`/`reject` rejoués sur une radiation déjà traitée                     | 400, pas de double écriture comptable                                                                  |
| REC-S7 | Clôture de contrat avec solde réel non nul (tentative de contournement)                   | 400 explicite                                                                                          |

### 5.8 Portail client self-service & mobile money

**Fichiers** : `client-portal/`, `mobile-money/`. **Couverture automatisée
très complète** (`client-portal.test.ts`, `mobile-money/service.test.ts`).
**Lacune majeure UI** : seules les pages login/portefeuille/simulateur
existent — catalogue, demande de crédit en ligne, upload de pièce,
modification de profil, changement de téléphone, export RGPD sont des routes
API testées mais **sans aucun écran web** — à tester en API directe
(Postman/curl), pas dans le navigateur.

| ID      | Scénario                                                                                              | Résultat attendu                                                                                                                   |
| ------- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| PCL-N1  | Connexion OTP bout en bout                                                                            | Jeton stocké, portefeuille réel affiché                                                                                            |
| PCL-N2  | Portefeuille : encours = capital restant dû (pas le montant initial)                                  | Vérifié sur un contrat partiellement remboursé                                                                                     |
| PCL-N3  | Échéancier : prochaine échéance et liste triée excluant les payées                                    | Tri et filtre corrects                                                                                                             |
| PCL-N4  | Demande de crédit en ligne (API) sur produit `souscription_en_ligne`                                  | 201, apparaît dans le portefeuille                                                                                                 |
| PCL-N5  | Upload de pièce (API)                                                                                 | Enregistrée pour le bon client                                                                                                     |
| PCL-N6  | Modification profil (nom/email) sans OTP                                                              | Seuls les champs transmis changent                                                                                                 |
| PCL-N7  | Changement de téléphone en 2 étapes (OTP sur le NOUVEAU numéro)                                       | Ancien numéro ne reçoit jamais le code                                                                                             |
| PCL-N8  | Export RGPD (API)                                                                                     | Toutes sections présentes, scopées                                                                                                 |
| PCL-N9  | Déconnexion simple puis « tous mes appareils »                                                        | Révocation sélective puis totale                                                                                                   |
| PCL-N10 | Webhook mobile money nominal rapproché                                                                | Échéance `payee`, transit soldé                                                                                                    |
| PCL-L1  | Numéro sous plusieurs écritures (espaces, +221/00221)                                                 | Résolution identique au même client                                                                                                |
| PCL-L2  | Numéro ambigu (deux fiches actives)                                                                   | Connexion refusée explicitement (jamais résolue au hasard)                                                                         |
| PCL-L3  | Montant/durée aux bornes produit (demande en ligne)                                                   | Identique au guichet (CRE-L1)                                                                                                      |
| PCL-L4  | Doublon de demande sur le même produit vs produit différent                                           | 409 / accepté                                                                                                                      |
| PCL-L5  | Upload : tailles/types aux limites exactes                                                            | Identique à KYC-L2                                                                                                                 |
| PCL-L6  | OTP à la limite de validité, plafond de tentatives/demandes à la limite exacte                        | Comportements aux bornes vérifiés                                                                                                  |
| PCL-L7  | Refresh à la limite de la session absolue (8h)                                                        | Refusé après, accepté juste avant                                                                                                  |
| PCL-L8  | Numéro cible déjà pris, ou deux demandes concurrentes visant le même numéro                           | 409 à la demande ; une seule confirmation réussit                                                                                  |
| PCL-L9  | Webhook : montant aux limites (0/négatif/NaN), contrat dans un statut non remboursable                | Refusé / reste `recu` en transit, jamais perdu                                                                                     |
| PCL-S1  | Jeton client falsifié (claim `cid` modifié)                                                           | 401 (signature invalide)                                                                                                           |
| PCL-S2  | Double soumission concurrente de la même demande                                                      | Une seule `soumise` créée                                                                                                          |
| PCL-S3  | Double webhook mobile money strictement simultané (même `provider`+`providerTransactionId`)           | Une seule ligne, idempotence garantie par contrainte UNIQUE                                                                        |
| PCL-S4  | Accès client inter-IMF via jeton de l'IMF A                                                           | Routes authentifiées scopées à l'IMF du jeton                                                                                      |
| PCL-S5  | Webhook mobile money sans authentification applicative (route publique, pas de secret/HMAC identifié) | **À signaler comme lacune potentielle de sécurité** — un appelant connaissant un `contractNo` peut injecter un paiement arbitraire |
| PCL-S6  | Brute-force du code OTP au-delà du plafond, y compris en redemandant un code entre les tentatives     | 429 dès le plafond, compteur non remis à zéro par une nouvelle demande                                                             |

### 5.9 Paramétrage opérateur, structures, utilisateurs, rôles, branding, intégrations

**Fichiers** : `portal/`, `tenant-settings/`, `structures/`, `integrations/`,
`roles/`, `lib/theme.ts`. **Couverture automatisée très large**
(`portal/service.test.ts`, `structures/service.test.ts`,
`integrations/service.test.ts`, `roles/service.test.ts`,
`rbac-matrix.test.ts`).

**Décision de branding (DEC-P10-theme, rappel)** : les colonnes dédiées
`operator.logo_url`/`.primary_color` (formulaire réel `/bo/parametrage`) sont
**canoniques**. Le champ JSONB `operator.config.branding`
(`PATCH /api/v1/portal/branding`) existe et est testé mais **n'a aucun effet
visuel** — ne pas être trompé par cette route si elle est explorée.

| ID      | Scénario                                                                                 | Résultat attendu                                                                                           |
| ------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| PAR-N1  | Fiche opérateur IMF1 et IMF2 avec logo/couleur distincts                                 | Chaque Sidebar affiche son propre logo et sa propre teinte                                                 |
| PAR-N2  | Structure siège puis agences, puis point de service rattaché                             | Hiérarchie correcte, visibilité par périmètre                                                              |
| PAR-N3  | Répartir 50 utilisateurs sur les agences créées                                          | Comptes actifs rattachés, visibles filtrés par structure                                                   |
| PAR-N4  | Création par invitation (sans mot de passe)                                              | Compte actif (admin créateur), email envoyé, lien fonctionnel                                              |
| PAR-N5  | Création par un non-admin → double validation (approve/reject)                           | `en_attente` puis décision par un tiers ≠ créateur                                                         |
| PAR-N6  | Changement d'agence d'un utilisateur                                                     | Tracé en audit                                                                                             |
| PAR-N7  | Désactiver/réactiver un utilisateur sans subordonné                                      | Sessions révoquées à la désactivation                                                                      |
| PAR-N8  | Sous-utilisateur rattaché, équipe consultée, réaffectation en lot                        | Équipe correcte, désactivation bloquée puis débloquée                                                      |
| PAR-N9  | Rôle personnalisé créé avec matrice fine                                                 | Visible, attribuable                                                                                       |
| PAR-N10 | Activer un feature flag sur une IMF et pas l'autre                                       | Flags indépendants par instance                                                                            |
| PAR-N11 | Intégration sandbox → test → production → suspension → reconfiguration                   | Statuts progressent correctement, secrets jamais exposés                                                   |
| PAR-N12 | Bascule thème clair/sombre persistante                                                   | Pas de flash, couleur de marque conservée                                                                  |
| PAR-N13 | Écran Sauvegardes en session réelle (hors démo)                                          | Affiche l'état réel (lecture seule)                                                                        |
| PAR-L1  | Couleur de marque invalide, absente, ou extrême (très claire/très saturée)               | Rampe refusée proprement / retour au vert par défaut ; **contraste à juger à l'œil, aucune garantie WCAG** |
| PAR-L2  | Structure sans `name`/`type`, ou `parentId` omis                                         | 400 / héritage implicite de la structure courante — à valider comme voulu                                  |
| PAR-L3  | Fermeture d'agence sans motif ou motif vide                                              | 400                                                                                                        |
| PAR-L4  | Doublon de code rôle avec casse différente                                               | 409, pas de doublon fonctionnel                                                                            |
| PAR-L5  | Doublon email/téléphone à des formats différents                                         | 409 propre, pas de 500                                                                                     |
| PAR-L6  | Aucun rôle sélectionné, ou rôle inconnu dans la liste                                    | 400, aucune écriture partielle                                                                             |
| PAR-L7  | Rattachement manager en cycle ou profondeur excessive                                    | 409 du trigger, pas une 500                                                                                |
| PAR-L8  | Volume : 50-100 comptes par IMF, temps de réponse de `/bo/utilisateurs`                  | **Requête N+1 identifiée** (une requête rôles+structure par utilisateur) — mesurer explicitement           |
| PAR-L9  | Activation production d'une intégration sans nouveau test après reconfiguration          | 409 tant qu'un nouveau test sandbox n'est pas rejoué                                                       |
| PAR-S1  | Accès sans jeton / sans `parametrage.lire` / sans `.configurer` sur chaque route         | 401/403 selon le cas                                                                                       |
| PAR-S2  | Caissier/agent sans `utilisateurs.configurer` tente création/désactivation/réaffectation | 403 sur toutes ces routes                                                                                  |
| PAR-S3  | Élévation RBAC (identique à AUT-S8), cumul interdit (identique à AUT-S9)                 | Mêmes contrôles, à revérifier via l'écran Utilisateurs                                                     |
| PAR-S4  | Modification/suppression des rôles racine par n'importe quel acteur                      | 403 absolu, indépendant de la permission détenue                                                           |
| PAR-S5  | Rattachement hors périmètre RLS (agence A → agence B)                                    | 400 « hors périmètre », même si l'ID existe réellement                                                     |
| PAR-S6  | Fuite de secrets d'intégration dans les réponses API                                     | Aucune valeur secrète, ni chiffrée ni en clair                                                             |
| PAR-S7  | Configuration directe en production en contournant l'UI                                  | 400 côté API, indépendamment de ce que l'UI propose                                                        |
| PAR-S8  | Bypass du masquage UI (`canConfigure=false`) en appelant directement les routes          | 403 côté API — le masquage UI n'est jamais le seul rempart                                                 |

### 5.10 Facturation plateforme & règles métier configurables

**Fichiers** : `billing/`, `rules/`. **Couverture automatisée très large**
(`billing/service.test.ts` 8 tests, `rules/rules.test.ts` 10 tests) — le
plan manuel doit se concentrer sur l'UI (absente pour générer une
facture/règlement) et les parcours croisés (une règle créée influence-t-elle
immédiatement un calcul affiché ailleurs).

| ID     | Scénario                                                                                                    | Résultat attendu                                                                                             |
| ------ | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| FAC-N1 | Génération de la facture du mois précédent sans règle active (API, pas de bouton web)                       | Montant = abonnement par défaut + consommation SMS réelle                                                    |
| FAC-N2 | Règle `facturation.abonnement_mensuel` modifiée puis facture générée                                        | Ligne « abonnement » reflète le nouveau montant                                                              |
| FAC-N3 | Génération deux fois sur le même mois (idempotence)                                                         | Même facture renvoyée, aucune duplication                                                                    |
| FAC-N4 | Règlement partiel puis solde total (API)                                                                    | Statut `partielle` puis `payee`, 2 lignes de paiement                                                        |
| FAC-N5 | Consultation du détail facture et de la consommation (UI, onglets Factures/Consommation)                    | Lignes/règlements corrects, consommation live cohérente                                                      |
| FAC-N6 | Règle créée en portée produit puis agence, résolution par priorité (agence > produit > global)              | Résolution correcte selon le contexte                                                                        |
| FAC-N7 | Cycle de vie d'une règle : brouillon → activation → modification → désactivation → suppression → historique | Chaque transition historisée, clé/portée réutilisable après suppression                                      |
| FAC-N8 | Chaque règle du catalogue (7 clés) configurée à ses portées acceptées                                       | Portées non supportées refusées                                                                              |
| FAC-L1 | Règlement = solde exact (passe, `payee`) vs +0.01 (refusé)                                                  | Bornes exactes vérifiées                                                                                     |
| FAC-L2 | `period` mal formatée (`2026/06`, `2026-13`, vide)                                                          | 400 avec message distinct selon le cas                                                                       |
| FAC-L3 | Génération concurrente de la même période                                                                   | Un seul INSERT réussit grâce à `uq_billing_invoices_period`                                                  |
| FAC-L4 | Valeurs de règle aux bornes exactes (ex. `credit.reechelonnements_max`=0/10/11)                             | Acceptées aux bornes, refusées au-delà                                                                       |
| FAC-L5 | Doublon exact clé+portée, y compris après suppression logique puis recréation                               | 409 puis réussite après suppression                                                                          |
| FAC-L6 | Plage de validité inversée ou règle hors de sa plage                                                        | Refusée à la création / ignorée par `resolveRule`                                                            |
| FAC-S1 | Lecture/écriture facturation ou règles sans la permission correspondante                                    | 403 systématique                                                                                             |
| FAC-S2 | Double soumission d'un règlement identique (clic multiple)                                                  | **Aucune protection d'idempotence identifiée** — risque réel de double comptabilisation à tester et signaler |
| FAC-S3 | Règle scopée à l'agence A lue depuis une session de l'agence B                                              | Jamais la valeur spécifique à A tant que le contexte n'est pas A                                             |

### 5.11 Notifications, campagnes, imports

**Fichiers** : `notifications/`, `campaigns/`, `imports/`. **Couverture
automatisée large** (`campaigns/service.test.ts`, `imports/service.test.ts`,
`imports/preview.test.ts`). **Aucune passerelle SMS/WhatsApp réelle** pour ce
moteur (différent du circuit OTP d'auth) — toute campagne SMS/WhatsApp sera
journalisée en console, jamais livrée, en recette.

| ID     | Scénario                                                                                                             | Résultat attendu                                                                                                                        |
| ------ | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| NOT-N1 | Import initial de 50 clients (CSV complet) par IMF                                                                   | `termine`, 50 clients créés, rattachés à la structure                                                                                   |
| NOT-N2 | Répétition pour la 2ᵉ IMF (préfixes téléphone distincts)                                                             | Import indépendant, aucune fuite                                                                                                        |
| NOT-N3 | Import partiel documenté puis correction et ré-import                                                                | 1er `partiel` avec erreurs tracées, 2ᵉ `termine`                                                                                        |
| NOT-N4 | Envoi manuel d'une notification SMS/e-mail via template                                                              | Historique/`notification_deliveries` créés                                                                                              |
| NOT-N5 | Campagne « clients en retard » : brouillon → planification → exécution (planificateur)                               | Statut `en_preparation`→`active`→`terminee`, suivi des envois correct                                                                   |
| NOT-N6 | Campagne récurrente hebdomadaire exécutée une première fois                                                          | Reste `active`, `next_run_at` = +7 jours exactement                                                                                     |
| NOT-N7 | Exécution immédiate (« Lancer maintenant ») depuis le BO                                                             | Avertissement avant confirmation, compteurs envoyé/échec/ignoré                                                                         |
| NOT-N8 | Campagne ciblant une liste explicite des 50 clients importés                                                         | Aperçu = 50 (moins gelés/sans contact), envoi limité à cette liste                                                                      |
| NOT-L1 | CSV avec BOM/CRLF Windows (export Excel)                                                                             | Vérifier l'absence de colonne « manquante » due au BOM                                                                                  |
| NOT-L2 | CSV à 10 000 lignes (limite) vs 10 001 (refusé)                                                                      | Limite exacte vérifiée                                                                                                                  |
| NOT-L3 | Fichier vide ou uniquement l'en-tête                                                                                 | 400 explicite, aucun job créé                                                                                                           |
| NOT-L4 | Doublon de téléphone répété 3+ fois dans le même fichier                                                             | Seule la 1ʳᵉ passe, les suivantes toutes signalées                                                                                      |
| NOT-L5 | Caractères spéciaux/unicode dans les noms importés                                                                   | Encodage UTF-8 correct de bout en bout                                                                                                  |
| NOT-L6 | Audience « liste » avec UUID invalides mélangés, ou dépassant `MAX_AUDIENCE=5000`                                    | Rejet total / troncature silencieuse à signaler si confirmée                                                                            |
| NOT-L7 | `minDaysOverdue`/`name`/`endsAt` aux bornes et au-delà                                                               | 400 systématique hors bornes                                                                                                            |
| NOT-L8 | Double soumission d'exécution de campagne (clic rapide répété)                                                       | `SELECT...FOR UPDATE` doit sérialiser, pas de double envoi                                                                              |
| NOT-S1 | Envoi/campagne/import sans la permission correspondante                                                              | 403 par route                                                                                                                           |
| NOT-S2 | Isolation inter-IMF de l'audience de campagne (`resolveAudience` sans filtre structure explicite, repose sur la RLS) | **Aucun client de l'autre IMF visible — à tester activement, une régression RLS serait invisible dans le code**                         |
| NOT-S3 | Isolation de l'historique d'import (`import_jobs` sans colonne `structure_id`, rattaché à `created_by` seul)         | **Point à risque identifié dans le code lui-même** — à vérifier en priorité                                                             |
| NOT-S4 | Unicité du téléphone partagée entre les deux IMF (import du même numéro dans A puis B)                               | **À vérifier avant de préparer les fichiers** — si la contrainte est globale, préférer des préfixes distincts (déjà recommandé en §3.2) |
| NOT-S5 | Double exécution concurrente du planificateur (`runDueCampaigns`)                                                    | Verrou `FOR UPDATE` empêche le double envoi                                                                                             |

### 5.12 Exploitation : maintenance, scheduler, sauvegardes, reporting, health/metrics

**Fichiers** : `maintenance/`, `scheduler/`, `backups/`, `reporting/`,
`metrics/`, `health/`. **Couverture automatisée hétérogène** : maintenance
et scheduler bien testés (6+10 tests), **reporting très insuffisamment
testé** (2 tests pour ~13 fonctions) — à prioriser en manuel.

| ID     | Scénario                                                                                      | Résultat attendu                                                                                     |
| ------ | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| EXP-N1 | Entretien périodique complet sur une IMF (purge OTP/sessions, fin de relation, anonymisation) | Compteurs exacts, lignes récentes intactes                                                           |
| EXP-N2 | Exécution automatique du scan d'impayés quotidien (planificateur)                             | Ligne `scheduled_job_runs`, statut `succes`                                                          |
| EXP-N3 | Consultation de l'historique des tâches planifiées (`GET /scheduler/runs`)                    | Liste correcte, triée, bornée                                                                        |
| EXP-N4 | Consultation de la supervision des sauvegardes (session réelle, hors démo)                    | État réel, RPO/RTO, alertes cohérentes                                                               |
| EXP-N5 | Création puis exécution immédiate d'un rapport programmé                                      | Snapshot archivé, visible dans les exécutions                                                        |
| EXP-N6 | Téléchargement d'une exécution archivée, puis export CSV à la volée                           | CSV identique au snapshot, nommage correct                                                           |
| EXP-N7 | Consultation des KPIs et du consolidé siège                                                   | Cohérents entre eux                                                                                  |
| EXP-N8 | Health-check applicatif et base ; scrape Prometheus                                           | Formats corrects, 503 si base injoignable                                                            |
| EXP-L1 | Entretien aux bornes exactes (24h/90j/5ans)                                                   | Comportement inclusif/exclusif vérifié                                                               |
| EXP-L2 | Scheduler : tâche échouée puis retentée ; jour 29/30/31 pour une tâche mensuelle              | Retentée au tick suivant ; plafonné à 28                                                             |
| EXP-L3 | Scheduler : deux instances concurrentes sur la même tâche                                     | Verrou consultatif empêche le double run                                                             |
| EXP-L4 | Scheduler multi-IMF : une IMF en échec n'affecte pas les autres                               | Marqueur d'erreur, boucle continue                                                                   |
| EXP-L5 | Backups : répertoire absent/vide/malformé                                                     | Alertes distinctes selon le cas                                                                      |
| EXP-L6 | RPO/RTO exactement à la cible (15/240 min)                                                    | `ok`, pas en alerte                                                                                  |
| EXP-L7 | Rapports programmés : `periodicity='a_la_demande'` jamais sélectionnée par le planificateur   | Vérifié explicitement                                                                                |
| EXP-L8 | Téléchargement d'un run antérieur à l'archivage des snapshots                                 | 409, pas un CSV vide                                                                                 |
| EXP-S1 | Accès sans `parametrage.lire`/`reporting.lire`/`.configurer`/`.exporter`                      | 403 par gate, distinct par action                                                                    |
| EXP-S2 | Isolation multi-IMF sur reporting/définitions de rapport (id deviné d'une autre IMF)          | 404, jamais de fuite — **à vérifier explicitement, pas de filtre explicite par structure identifié** |
| EXP-S3 | Double soumission : exécution concurrente de la même définition de rapport                    | **Aucun verrou identifié** (contrairement au scheduler) — risque de runs incohérents à tester        |
| EXP-S4 | Accès à `/metrics` sans jeton quand `METRICS_TOKEN` est configuré                             | 401, aucune métrique exposée                                                                         |

### 5.13 Synchronisation offline & applications mobiles/desktop

**Fichiers** : `sync/`, `packages/offline_sync/`, `apps/mobile_agent`,
`apps/mobile_client`, `apps/desktop_operator`. **Les applications Flutter
elles-mêmes ne peuvent pas être testées depuis cette session** (aucun
toolchain Flutter/Dart disponible) — ces lignes sont à exécuter sur un poste
équipé du SDK Flutter, séparément de la campagne principale.

| ID     | Scénario                                                                         | Résultat attendu                                                                                                                                   |
| ------ | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| SYN-N1 | Agent crée un prospect hors-ligne puis synchronise (API directe, simulant l'app) | Client créé une seule fois, reçu `R-YYYYMMDD-NNNN`                                                                                                 |
| SYN-N2 | Relance terrain hors-ligne sur un client à plusieurs impayés                     | Rattachée au dernier impayé **actif**                                                                                                              |
| SYN-N3 | Encaissement hors-ligne d'une échéance, lot renvoyé deux fois (reprise réseau)   | Aucun doublon, même reçu renvoyé                                                                                                                   |
| SYN-N4 | Pull des catalogues + reçus en attente au démarrage, puis `ack`                  | Catalogue complet, reçus acquittés disparaissent ensuite                                                                                           |
| SYN-N5 | Second pull en delta après création d'une nouvelle référence                     | Seule la nouveauté apparaît                                                                                                                        |
| SYN-L1 | Lot de 101 opérations                                                            | 422 « 100 maximum »                                                                                                                                |
| SYN-L2 | Montant nul/négatif sur encaissement hors-ligne                                  | Rejet VALIDATION                                                                                                                                   |
| SYN-L3 | Doublon exact de `client_uuid` envoyé par deux appareils différents              | Contrainte UNIQUE **globale, pas scopée par device** — à tester explicitement                                                                      |
| SYN-L4 | Même lot poussé deux fois quasi simultanément (course)                           | La seconde reçoit `PROCESSING`, jamais un résultat deviné                                                                                          |
| SYN-L5 | `reference_contrat` inexistant (faute de frappe terrain)                         | Message exploitable, pas un code brut                                                                                                              |
| SYN-S1 | Push sans jeton d'authentification                                               | 401, aucune ligne créée                                                                                                                            |
| SYN-S2 | Jeton du portail client (`cid`+`jti`) utilisé sur `/sync/push`                   | Rejet propre (gap d'architecture documenté, pas câblé)                                                                                             |
| SYN-S3 | Agent de l'IMF A synchronise une opération visant un client/contrat de l'IMF B   | `NOT_FOUND`/`NO_ARREAR`, jamais de fuite — **scénario critique de la campagne 2 IMF**                                                              |
| SYN-S4 | Agent sans droit métier (ex. sans `credits.creer`) synchronise un encaissement   | **Vérifier si une permission fine est réellement contrôlée** au-delà de la présence d'un jeton interne valide                                      |
| SYN-S5 | `device_id` arbitraire fourni au pull                                            | **À tester** — aucun lien vérifié entre `device_id` et l'utilisateur/structure authentifié, fuite potentielle de reçus entre agents d'une même IMF |

### 5.14 Audit transverse des pages web `/bo` (UI)

**Fichiers** : les 26 pages `/bo/*`, `DataTable.tsx`, `ListToolbar.tsx`,
`AppShell.tsx`, `AuthGate.tsx`. **Aucun test automatisé sur `DataTable.tsx`**
malgré son usage sur 18 des 26 pages.

| ID          | Scénario                                                                                                                                                                                                                                                                                                                                                             | Résultat attendu                                                                 |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| WEB-N1..N26 | Ouvrir chacune des 26 pages `/bo/*` (dashboard, agences, caisse, campagnes, clients, clients/[id], comptabilité, crédits, demandes, épargne, facturation, groupes, imports, intégrations, notifications, paramétrage, portail, profil, prospects, recouvrement, remboursements, reporting, rôles, sauvegardes, tontines, utilisateurs) en session réelle (hors démo) | Données réelles de l'IMF courante affichées, aucune fuite de l'autre IMF         |
| WEB-L1      | Volume 50 clients sans pagination UI (`fetchClients()` charge tout en un appel)                                                                                                                                                                                                                                                                                      | Temps de rendu correct, tri client sur 50 lignes exact, recherche réactive       |
| WEB-L2      | Volume au-delà du plafond backend (500) sur une liste à fort volume                                                                                                                                                                                                                                                                                                  | Troncature cohérente, pas perçue comme un bug                                    |
| WEB-L3      | Tri sur colonne non sortable, tri avec valeurs nulles, tri mixte texte/nombre                                                                                                                                                                                                                                                                                        | Pas de réaction / nulls en fin de liste / `localeCompare('fr')` stable           |
| WEB-L4      | Recherche avec accents/apostrophes, ou vide/espaces                                                                                                                                                                                                                                                                                                                  | Filtrage correct sans erreur                                                     |
| WEB-L5      | Bascule desktop/mobile en cours de session (resize sous 640px)                                                                                                                                                                                                                                                                                                       | Bascule propre, pas d'`onRowClick` fantôme                                       |
| WEB-L6      | Bandeau démo + pastille API simultanés mais potentiellement contradictoires                                                                                                                                                                                                                                                                                          | Vérifier la cohérence des deux signaux                                           |
| WEB-L7      | Deux IMF avec couleurs de marque différentes, connexions alternées                                                                                                                                                                                                                                                                                                   | `applyBrandColor()` et logo changent sans résidu visuel de l'opérateur précédent |
| WEB-S1      | Accès direct par URL à une page sans permission module (pas seulement absence du lien menu)                                                                                                                                                                                                                                                                          | La page elle-même doit refuser/vider, pas se fier au seul masquage du menu       |
| WEB-S2      | Agent d'agence A ouvre une liste : aucune ligne d'agence B ni de l'IMF 2                                                                                                                                                                                                                                                                                             | RLS appliquée côté API, jamais un filtrage côté client seul                      |
| WEB-S3      | Session expirée en cours de navigation (pas seulement au chargement initial)                                                                                                                                                                                                                                                                                         | 401 → déconnexion/redirection, pas une liste vide trompeuse                      |
| WEB-S4      | Impersonation active pendant la navigation sur les pages de liste                                                                                                                                                                                                                                                                                                    | Bandeau toujours visible, permissions = celles du compte imité                   |
| WEB-S5      | Vérifier l'absence de tout chemin UI permettant de basculer en session démo alors qu'authentifié réel                                                                                                                                                                                                                                                                | Aucun mélange de données réelles/fictives possible                               |

> Les lignes WEB-N1 à N26 ne sont pas détaillées une par une au-delà de ce
> tableau : chaque page renvoie, pour sa logique métier propre, vers la
> section du domaine correspondant (ex. `/bo/credits` → §5.3).

### 5.15 Sécurité transverse & isolation multi-IMF réelle (ADR-008)

**À exécuter en API directe** (Postman/curl), avec `ASUKA_CONTROL_URL` posée
et 2 IMF créées via les scripts — complète le test automatisé
`isolation.test.ts` (qui ne couvre que le login). Voir §2 pour le cadrage.

| ID     | Scénario                                                                                                         | Résultat attendu                                                                                                                         |
| ------ | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| SEC-N1 | Créer 2 IMF de test via `template.mjs` → `control-migrate.mjs` → `create-establishment.mjs --slug imf-a`/`imf-b` | 2 bases créées, migrées, invariants opérateur vérifiés, inscrites dans `establishments` (statut `essai`)                                 |
| SEC-N2 | Passer chaque IMF en statut `actif` (`UPDATE` SQL manuel — **aucun script dédié n'existe**, lacune confirmée)    | IMF utilisable (`getPool` l'accepte)                                                                                                     |
| SEC-N3 | Connexion avec le même e-mail dans les deux IMF (`est='imf-a'` puis `est='imf-b'`)                               | Deux jetons distincts, deux `user.id` distincts                                                                                          |
| SEC-L1 | (aucun scénario limite identifié pour ce domaine au-delà des cas négatifs ci-dessous)                            | —                                                                                                                                        |
| SEC-S1 | Jeton de l'IMF A utilisé pour tenter d'atteindre une ressource de l'IMF B (ID deviné)                            | Échec — `getPool('imf-a')` ne peut physiquement pas atteindre la base B                                                                  |
| SEC-S2 | `req.body.est='imf-b'` envoyé alors que le jeton porte `est='imf-a'` sur une route authentifiée                  | Le slug du jeton prévaut toujours ; `bodyEst` ignoré — **à vérifier par un test explicite, absent de `isolation.test.ts`**               |
| SEC-S3 | Même e-mail dans les deux bases, mot de passe de A utilisé avec `est='imf-b'`                                    | Échec de connexion (comptes distincts par base)                                                                                          |
| SEC-S4 | Slug totalement inconnu                                                                                          | 401 `unknown_establishment`                                                                                                              |
| SEC-S5 | IMF au statut `suspendu`/`ferme`                                                                                 | 403 `inactive_establishment` — **non couvert par un test automatisé, uniquement par le code**                                            |
| SEC-S6 | IMF fraîchement créée en statut `essai`                                                                          | 403 pour **toute** requête, y compris la création du compte admin — confirme la lacune SEC-N2                                            |
| SEC-S7 | Jobs planifiés (arriérés, intérêts, provisions) avec 2 IMF actives                                               | Chaque IMF traitée indépendamment, une IMF en échec n'arrête pas l'autre (recouper avec EXP-L4)                                          |
| SEC-S8 | Chemin Prisma (hors RLS, ~180 usages) isolé uniquement par la résolution de pool                                 | Un appel authentifié IMF A ne doit jamais toucher la base de B, même sans filet RLS — **à tester spécifiquement, pas seulement supposé** |

---

## 6. Scénarios transverses spécifiques à la campagne « 2 IMF × 50 clients »

Ces scénarios ne rentrent dans aucun domaine seul — ils exercent plusieurs
modules ensemble, à l'échelle visée par la campagne.

1. **Parcours client complet bout en bout, répété sur les deux IMF** :
   inscription en ligne → KYC → conversion → demande de crédit → évaluation →
   comité → décision → octroi → décaissement → 3 remboursements (dont un
   partiel et un en retard) → passage en recouvrement → rééchelonnement →
   solde → clôture du contrat. À exécuter sur au moins 3 clients par IMF
   (6 au total), avec des rôles/utilisateurs différents à chaque étape.
2. **Volume réaliste** : avec 50 clients par IMF, mesurer les temps de
   réponse des écrans sans pagination identifiés (§5.14 WEB-L1, §5.9 PAR-L8,
   §5.5 CAI-L7) — noter tout dépassement perceptible (>2s) comme constat de
   performance, pas comme un bug bloquant sauf accord contraire.
3. **Isolation croisée complète** : pour chaque paire (domaine, type
   d'objet) où un ID d'un objet de l'IMF 1 est injecté dans une requête de
   l'IMF 2 (clients, contrats, comptes épargne, tontines, impayés, dossiers
   contentieux, radiations, campagnes, imports, rapports programmés,
   caisses) — consolider un tableau unique « objet → résultat observé »
   plutôt que de le refaire dispersé par domaine, pour détecter une
   régression RLS qui toucherait plusieurs modules d'un coup.
4. **Branding et identité visuelle** : vérifier qu'à aucun moment de la
   campagne (changement de compte, impersonation, retour démo) un résidu
   visuel (logo, couleur) d'une IMF persiste sur l'autre.
5. **Clôture de journée croisée** : le même jour calendaire, clôturer les
   caisses des deux IMF en parallèle (si testé en stratégie A avec deux
   fenêtres de navigateur) — vérifier qu'aucune donnée de clôture ne se
   mélange (numérotation de pièce, PV, journal).
6. **Import en masse simultané** : lancer l'import des 50 clients des deux
   IMF à des instants proches — vérifier qu'aucun job de l'IMF 1 n'apparaît
   dans l'historique d'imports de l'IMF 2 (recoupe NOT-S3).

## 7. Anomalies et limitations déjà connues — à ne pas re-découvrir

Liste consolidée (source exacte entre crochets) des anomalies encore
**ouvertes** et des portées **explicitement écartées** par les dix phases
précédentes. Si un de ces points est observé pendant la campagne, le noter
comme **confirmation**, pas comme une anomalie nouvelle.

**Anomalies encore ouvertes (plan-tests-parcours.md §5.2)** :

- A1 (**bloquant**) — aucun écran n'ajoute une pièce d'identité au client.
- A4 (gêne) — impossible de créer un siège depuis l'écran Agences.
- A5 (incohérence) — les profils `comite`/`risques` de la recette n'existent
  pas dans les seeds.
- A8 (gêne) — message « en attente d'approbation » alors que le compte est
  `actif`.
- A11 (gêne) — mensualité affichée = moyenne, pas la 1ʳᵉ échéance réelle.
- A12 (incohérence) — « Retrait en banque » peut s'afficher comme
  « Encaissement/Échéance » dans l'historique.
- A16 (gêne) — catalogue/rôles pollués par des données de test.
- A17 (gêne) — « Indicateurs indisponibles » sur une base sans structure.

**Portées explicitement écartées (toutes phases confirmées en phase 10)** :

- Virements externes (banque, interbancaire, SWIFT/GIM-UEMOA) — nécessitent
  un partenaire bancaire réel.
- Ratios prudentiels BCEAO v2 — référentiel réglementaire introuvable
  (ANA-VAL-1).
- Console plateforme `/pf` — écartée (ADR-008).
- Multi-devise/multi-langue hors XOF/français.
- Référentiel BCEAO/UMOA exact (seuils, conservation 5 ans, déclaration
  espèces, format SFD) — jamais confirmé par la BCEAO.
- Choix contractuel définitif du fournisseur SMS/mobile money — provisoire.
- Mandataire (délégation à un tiers) sur le portail client — décision
  produit actée : pas de mandataire.
- Dépôt mobile money « dans l'autre sens » (vers l'épargne) — non construit.
- Upload du fichier réel (octet-stream) pour les pièces client — hors
  périmètre applicatif, seules les métadonnées sont contrôlées.
- Sync offline : `savings_txn`/`cash_op`/remboursement épargne/tontine —
  rejetés `NOT_IMPLEMENTED`, saisie back-office requise en recette.
- Store client Dart en mémoire (perdu au redémarrage), apps Flutter non
  testables depuis cette session.
- Restauration mensuelle réelle, canari 48h, SLO/alertes actifs — hors de
  portée d'une session de développement.
- `generateBrandRamp()` : aucune garantie de contraste WCAG pour une couleur
  arbitraire — limite acceptée, pas un bug.
- Envoi automatique par e-mail des rapports programmés — stocké mais non
  envoyé.
- `femaleShare`/`ruralShare` du rapport social — codés en dur à 0, pas
  calculés.

**Questions ouvertes non techniques** (renvoyées à la direction/régulateur,
ne pas chercher à les « faire passer » en recette) : seuil AML
`aml.seuil_declaration_especes` (placeholder 5M FCFA), méthode de calcul TEG
non validée par la BCEAO, politique de pénalités tontine, choix de
l'opérateur mobile money (Wave/Orange/MTN), hébergement (serveur partagé ou
dédié par IMF), cumul `chef_agence` du cycle crédit (RG-Q5-CUMUL, assumé).

## 8. Plan d'exécution recommandé

| Étape | Contenu                                                                                                                                                                   | Pré-requis                                |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| E0    | Vérifier `yarn lint`, `yarn typecheck`, `yarn build`, les deux suites de tests automatisés au vert                                                                        | —                                         |
| E1    | Amorçage IMF 1 puis IMF 2 (§3.1)                                                                                                                                          | E0                                        |
| E2    | Import des 50 clients par IMF (§3.2), vérification croisée immédiate (aucune fuite)                                                                                       | E1                                        |
| E3    | §5.1 Auth/RBAC, §5.9 Paramétrage (dont branding) — sur les deux IMF                                                                                                       | E2                                        |
| E4    | §5.2 KYC, §5.3 Crédits, §5.4 Épargne/Tontines, §5.5 Caisse, §5.6 Comptabilité — parcours croisés (§6.1) sur 3 clients par IMF, puis scénarios limites/négatifs en largeur | E3                                        |
| E5    | §5.7 Recouvrement (priorité haute, jamais testé)                                                                                                                          | E4 (nécessite des impayés réels)          |
| E6    | §5.8 Portail client, §5.10 Facturation, §5.11 Notifications/Campagnes/Imports                                                                                             | E4                                        |
| E7    | §5.12 Exploitation, §5.13 Sync (partie API), §5.14 Audit UI transverse                                                                                                    | En parallèle de E4-E6                     |
| E8    | §5.15 Sécurité/isolation ADR-008 (API directe, environnement dédié)                                                                                                       | Indépendant, peut démarrer dès E0         |
| E9    | §6 Scénarios transverses 2 IMF, consolidation des résultats                                                                                                               | E4 à E8 terminés                          |
| E10   | Sync offline Flutter (§5.13, hors session) — à planifier sur un poste avec SDK Flutter                                                                                    | Séparé, hors calendrier de cette campagne |

## 9. Grille de résultat et critères de sortie

Légende (identique à `plan-tests-parcours.md`) : ✅ conforme · ⚠️ écart
mineur · ❌ bloquant · ⏭ non testé.

Pour chaque ID de scénario (§5, format `<DOMAINE>-<N|L|S><n>`), consigner :
IMF testée (1/2/les deux), résultat, référence d'anomalie si ouverte
(nouveau numéro `B<n>` à la suite de la numérotation existante de
`plan-tests-parcours.md`), lien vers le ticket/commit de correction le cas
échéant.

**Critère de sortie de la campagne** :

- Tous les scénarios **nominaux** (N) des 15 domaines fonctionnels : ✅ sur
  les deux IMF.
- Tous les scénarios **négatifs/sécurité** (S) impliquant une permission ou
  une isolation de données : ✅ sans exception (aucun ⚠️ toléré sur ces
  lignes — une fuite de données entre IMF ou entre rôles est toujours
  bloquante par nature).
- Les scénarios **limites** (L) : un ⚠️ est acceptable s'il correspond à une
  lacune déjà documentée en §7 ; toute limite non documentée qui échoue de
  façon inattendue devient une anomalie à consigner.
- §5.15 (isolation ADR-008) et §6.3 (isolation croisée consolidée) : ✅ sans
  exception, gate de sortie indépendant du reste.

## 10. Résultats exécutés (campagne du 29/11/2026)

Exécution réelle contre les deux IMF (§2.3 stratégie A) — IMF1 « Teranga
Finance » (`:3004`/`:4004`, base `asuka`) et IMF2 « Soleil Microfinance »
(`:3006`/`:4006`, base `asuka_imf2`), 50 clients importés dans chacune
(§3.2, §6 confirmés étanches).

### 10.1 E0 — Gates

✅ `yarn lint`, `yarn typecheck`, `yarn build`, `yarn workspace @repo/api
test` (50 fichiers / 430 tests), `yarn workspace @repo/web test` (30
fichiers / 119 tests).

### 10.2 E1 — Amorçage

✅ Fiche opérateur, structures, produits (crédit individuel/groupe,
épargne, tontine), 8 rôles métier + super_admin, caisses ouvertes — sur les
deux IMF (détail en §3.1).

### 10.3 E2 — Import 50 clients × 2 IMF

✅ Aperçu (50 valides / 2 erreurs volontaires détectées) puis import réel
(`status: partiel`, `importedRows: 50`) sur les deux IMF. ✅ Vérification
croisée : IMF1 (préfixe `+221771…`, Agence Dakar Médina) et IMF2 (préfixe
`+221782…`, Agence Thiès Centre) strictement étanches.

**❌ B19 — super_admin : changer le périmètre de consultation casse la
session (nouvelle anomalie, bloquant).** En session réelle sur `/bo/*`
(IMF1), faire passer le sélecteur « Périmètre de consultation » de « Toutes
les agences » à une agence précise pendant que le compte connecté est
`super_admin` fait échouer `GET /api/v1/me` en boucle (403), et `AuthGate`
bascule silencieusement en repli démo (aucun message d'erreur visible,
juste les données fictives `Mamadou Ndiaye`). Hypothèse la plus probable :
`app_visible_structures()` ne retourne aucune ligne pour `super_admin` une
fois une structure explicitement posée via `x-structure` (le contournement
« session sans structure posée = non restreinte » ne s'applique qu'à
_l'absence_ d'en-tête, pas à une valeur explicite), ce qui fait échouer
jusqu'à l'appel `app_me_get` lui-même. Contourné pour l'import en appelant
l'API directement (`structureId` en paramètre de corps, indépendant du
RLS). **À corriger** : soit `app_visible_structures()` doit inclure la
structure choisie pour un acteur sans structure propre, soit le sélecteur
de périmètre doit être masqué/désactivé pour `super_admin`/`system`. Et
dans tous les cas, l'échec de `/me` ne doit jamais retomber sur un mode
démo silencieux — c'est un bug de robustesse distinct (AuthGate confond
« API injoignable » et « 403 authentifié »).

### 10.4 E3 — Auth/RBAC (§5.1) + Paramétrage (§5.9), exécution automatisée (API)

30/31 scénarios exécutés passent. Détail par ID (voir §5.1/§5.9/§5.10 pour
le libellé complet) :

| ID                       | Résultat | Constat                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AUT-S1                   | ✅       | Identifiant inconnu et mauvais mot de passe renvoient exactement la même réponse 401 (anti-énumération confirmée).                                                                                                                                                                                                                                                                                 |
| AUT-L2                   | ✅       | 4 échecs → 401 ; 5ᵉ échec → 423 immédiat ; tentative avec le bon mot de passe pendant le verrou → 423 (pas de fuite d'information).                                                                                                                                                                                                                                                                |
| AUT-N6                   | ✅       | Logout → 204 ; réutilisation du même jeton ensuite → 401.                                                                                                                                                                                                                                                                                                                                          |
| AUT-S3                   | ⚠️       | Observé 429 (limiteur de débit générique, pas le 401 attendu) — le test a été exécuté juste après une rafale de 7+ appels d'authentification (verrouillage) sur la même IP en quelques secondes ; confirme que le limiteur générique est bien actif, mais n'isole pas la vérification 401 elle-même. À refaire isolément pour un verdict propre sur ce point précis (pas une anomalie du produit). |
| AUT-S6a/b/c              | ✅       | `caissier`/`agent` refusés sur `comptabilite.lire` (403) ; `caissier` refusé sur `POST /roles` (403).                                                                                                                                                                                                                                                                                              |
| AUT-S8                   | ✅       | `chef_agence` (sans `roles.configurer`) tente de créer un compte `dg` → 403 « Élévation de privilège refusée (fin-C2) », message exact conforme à la décision.                                                                                                                                                                                                                                     |
| AUT-S9                   | ✅       | Création d'un compte cumulant `agent`+`caissier` → 400 « Cumul interdit (RG-Q5-CUMUL) », message exact.                                                                                                                                                                                                                                                                                            |
| AUT-N11                  | ✅       | Délégation `chef_agence`/`credits.decider`/500000 créée puis relue correctement.                                                                                                                                                                                                                                                                                                                   |
| AUT-L11                  | ✅       | Délégation `maxAmount=-100` → 400.                                                                                                                                                                                                                                                                                                                                                                 |
| AUT-N12                  | ✅       | Rattachement caissier→chef_agence, équipe correcte, désactivation de `chef_agence` bloquée (409, sous-utilisateur actif) tant qu'il reste un sous-utilisateur actif rattaché.                                                                                                                                                                                                                      |
| PAR-N10                  | ✅       | Flag `mobile_money` activé sur IMF1 uniquement ; confirmé toujours inactif sur IMF2 — indépendance totale entre les deux instances.                                                                                                                                                                                                                                                                |
| FAC-N6 (règle)           | ✅       | Règle `caisse.plafond_operation` créée en portée agence (IMF1, Dakar Médina, 300 000 XOF), résolution confirme la bonne valeur et `source: "agence"`.                                                                                                                                                                                                                                              |
| FAC-L14 (règle invalide) | ✅       | Montant négatif → 400 explicite.                                                                                                                                                                                                                                                                                                                                                                   |
| PAR-N11                  | ✅       | Intégration configurée en sandbox (provider `BANK_WS`) → 201.                                                                                                                                                                                                                                                                                                                                      |
| PAR-S7                   | ✅       | Configuration directe en production → 400 explicite, indépendamment du providerCode.                                                                                                                                                                                                                                                                                                               |
| PAR-S6                   | ✅       | Secret (`test-key-123`) absent de la réponse `GET /integrations` — aucune fuite.                                                                                                                                                                                                                                                                                                                   |

**Non exécuté dans cette passe** (à couvrir dans une session ultérieure) :
AUT-N1-5/7-10 (parcours UI complets login/MFA/invitation/impersonation —
nécessitent un navigateur ou un canal OTP observable), AUT-L1/3-10/12-13,
le reste de §5.1 côté sécurité (AUT-S2/4/5/7/10-12), tout §5.9 restant
(structures, utilisateurs UI, intégrations suspend/reconfigure, branding
déjà couvert en §10.2), et §5.10 au-delà des deux cas règles ci-dessus
(cycle de vie complet d'une règle, facturation génération/règlement).

### 10.5 E4 — Parcours transverse KYC → Crédit → Épargne → Tontine →

Caisse → Comptabilité (§5.2–5.6), exécution automatisée (API), IMF1 puis
IMF2

Exécuté sur 3 clients par IMF (Awa, Ibrahima, Fatou — déjà identifiés en
§10.3), avec, pour chaque IMF, un crédit individuel complet (soumission →
évaluation → vote comité → décision double validation + OTP → octroi →
décaissement OTP → remboursements), une épargne (ouverture, dépôt,
retrait, retrait négatif refusé), une tontine à 3 membres (constitution,
planification, cotisations, levée, levée hors ordre refusée), un contrôle
caisse fermée et un contrôle comptabilité (équilibre général + écriture
manuelle déséquilibrée refusée).

**Deux anomalies produit bloquantes découvertes pendant ce parcours** (en
plus de B19, §10.3) — numérotées à la suite :

**❌ B20 — Éligibilité crédit : le type de pièce exigé
(`assertClientEligible`) n'est produit par aucun parcours réel
(bloquant).** `apps/api/src/credits/service.ts`, `assertClientEligible`,
exige un document `client_documents.document_type = 'piece_identite'`
littéralement pour autoriser la soumission d'une demande de crédit. Or
aucun chemin réel de dépôt de pièce ne produit cette valeur : le
back-office (`POST /clients/:id/docs`, guichet/agent) comme le portail
self-service utilisent les types réels `cni`, `passeport`,
`justificatif_revenus`, `contrat`, `recu`. Conséquence : un client dont le
dossier KYC a été ouvert et validé normalement (pièce `cni` déposée,
décision KYC `valide`) se voit malgré tout refuser toute soumission de
crédit (`client_non_eligible` / message faisant référence à la pièce
d'identité), car `document_type` ne correspond jamais à
`'piece_identite'`. **Masqué par les tests automatisés** :
`credits.test.ts` et `credits-circuit.test.ts` contournent entièrement ce
chemin via une insertion SQL brute directe
(`INSERT INTO client_documents (...) VALUES (..., 'piece_identite', ...)`)
— ce code n'a donc probablement jamais été exercé par un parcours
utilisateur réel, malgré 430/430 tests verts. **Contournement appliqué
pour poursuivre la campagne** (IMF1 et IMF2) : insertion SQL directe d'un
document `piece_identite` pour chaque client testé — documenté ici comme
contournement de test, pas comme correctif. **À corriger** : soit
`assertClientEligible` doit accepter les types de pièce réellement
produits (`cni`/`passeport` au minimum), soit un type `piece_identite`
doit réellement être proposé/mappé au moment du dépôt de pièce.

**❌ B21 — Structures : toute agence créée via l'IHM normale est orpheline
(`parent_id` NULL), ce qui casse la visibilité RLS pour `dg` et tout
acteur Siège (bloquant, sévérité la plus élevée de la campagne).**
`apps/api/src/structures/service.ts`, `createStructure()` :
`parentId = input.parentId ?? app_current_structure() ?? null`. Le
formulaire web « Ajouter une structure » n'envoie jamais `parentId`, et le
seul créateur réaliste (`super_admin`) n'a par construction aucune
structure posée (`app_current_structure()` = NULL) — donc `parentId`
résout systématiquement à `null`. Conséquence : `app_visible_structures()`
(CTE récursive sur `parent_id`, elle-même correcte) ne redescend jamais
jusqu'aux agences pour un acteur Siège comme `dg` ; celui-ci ne peut ni
voir ni agir sur les demandes de crédit, clients, caisse ou épargne au
niveau agence — en particulier **`dg` ne peut pas voter sur une demande de
crédit en comité** (500 côté `POST /credits/applications/:id/vote`,
`INSERT INTO loan_application_events` rejeté silencieusement par la
politique RLS `structure_isolation`, l'erreur Postgres réelle n'étant
jamais journalisée par le logger Nest/Drizzle — seule la requête échouée
est visible). **Reproduit sur les deux IMF** : les 3 agences d'IMF1
(créées lors d'une session antérieure) et les 2 agences d'IMF2 (créées
pendant cette campagne, §10.2/§3.1) avaient toutes `parent_id IS NULL`.
**Corrigé par contournement SQL direct** pour poursuivre la campagne
(`UPDATE structures SET parent_id = <id Siège> WHERE type IN
('agence','point_de_service') AND parent_id IS NULL`, exécuté sur `asuka`
et `asuka_imf2`) ; après correctif, le parcours crédit complet (vote →
décision → octroi → décaissement → remboursement) s'exécute sans erreur
sur IMF1. **À corriger dans le produit** : le formulaire « Ajouter une
structure » doit transmettre `parentId` (sélecteur de structure parente
dans l'IHM), et/ou `createStructure()` ne doit jamais accepter un
`parent_id` NULL pour un type `agence`/`point_de_service` (seul le
`siège` racine peut légitimement n'avoir aucun parent).

**❌ B22 — Un remboursement est accepté sur un contrat de crédit jamais
décaissé (intégrité financière, bloquant).**
`apps/api/src/repayments/service.ts`, `recordRepayment`, n'autorise un
remboursement que si `contract.status` vaut `'actif'` ou `'impaye'`. Or
`apps/api/src/credits/service.ts` fixe `contracts.status = 'actif'` dès
l'**octroi** (`grant`), avant tout décaissement réel — le décaissement est
une opération complètement séparée, tracée uniquement par une ligne dans
`disbursements` (table sans lien de contrainte avec le statut du
contrat). Reproduit sur IMF2 : un contrat octroyé (`grant` → 201,
`status: 'actif'`) dont le décaissement a échoué (`insufficient_funds`,
caisse sous-alimentée) a malgré tout accepté un remboursement de 47 083
XOF (`POST /repayments` → 201, échéance soldée) **alors qu'aucune ligne
`disbursements` n'existait pour ce contrat** (vérifié en base : `SELECT *
FROM disbursements WHERE contract_id = ... ` → 0 ligne). Autrement dit, le
système accepte un encaissement « remboursement » pour de l'argent que
l'institution n'a jamais effectivement remis au client — un trou
d'intégrité comptable potentiellement grave en production (crédits
approuvés mais non décaissés, par ex. faute de fonds de caisse, qui
pourraient néanmoins apparaître comme partiellement remboursés). **À
corriger** : `recordRepayment` doit vérifier qu'un décaissement
`disbursements.status = 'execute'` existe réellement pour le contrat
(ou le contrat doit porter lui-même un statut distinct type `octroye` vs
`decaisse`/`en_cours`), avant d'accepter tout remboursement.

**Autres constats de cette passe, sans impact produit** (ajustements de
fixtures de test, à ne pas re-découvrir) :

- Le compte `caissier` n'a délibérément pas `tontines.executer` (seuls
  `dg`/`agent_groups`/`dg_groups` l'ont selon la matrice RBAC,
  `packages/database/seeds/0012_rbac_matrice_metier.sql`) — cotisations et
  levées de tontine doivent être exécutées par un acteur habilité
  (`dg` utilisé pour cette campagne), pas par le caissier.
- Sur IMF2, le compte unique `chef.agence@asuka.test` (un seul compte par
  rôle métier dans ce jeu de données, pas un compte par agence) était
  rattaché à l'agence Mbour alors que les clients de test (Awa/Ibrahima/
  Fatou) avaient été importés dans l'agence Thiès Centre — RLS a donc
  correctement refusé le vote comité de ce compte sur une demande hors de
  son périmètre (comportement attendu, pas une anomalie). Réassigné à
  Thiès Centre par SQL pour la suite de la campagne.
- Le décaissement initial d'IMF2 a été refusé à bon droit
  (`insufficient_funds`) : la caisse Thiès Centre, nouvellement créée,
  n'avait pas assez de fonds pour un décaissement de 500 000 XOF.
  Approvisionnée via une opération d'encaissement + double validation
  (OTP `operation_caisse`) avant de rejouer le décaissement avec succès —
  confirme que le contrôle de solde de caisse (BUG-2-002) fonctionne
  correctement à l'octroi comme prévu.
- Les lignes `[OTP dev]` pour le purpose `decision_credit` sont
  journalisées avec un destinataire vide (`→  :`), contrairement aux
  autres purposes qui portent l'email/téléphone du destinataire —
  cosmétique (n'empêche pas la lecture du code OTP), à vérifier dans
  `auth/sms-sender.ts` si un canal de notification réel était branché.

**Résultat** : 100 % des scénarios du parcours E4 passent sur IMF1 et IMF2
une fois B21 contourné et les ajustements de fixtures appliqués ; 3
anomalies produit bloquantes documentées (B20, B21, B22) à corriger avant
mise en production, en plus de B19 (§10.3).

### 10.6 E5 — Recouvrement, contentieux, radiation (§5.7), exécution

automatisée (API), domaine jamais testé avant cette campagne

Exécuté sur IMF1 (parcours complet) puis IMF2 (passe allégée de
confirmation d'étanchéité, REC-N7). Données préparées par rétro-datation
SQL ciblée d'échéances existantes (aucune route API ne permet de simuler
le temps qui passe) : deux échéances du contrat d'Awa (IMF1) ramenées à
J-5 et J-35 pour obtenir un impayé « léger » et un impayé ≥ J+30 ; une
échéance du contrat d'Awa (IMF2) ramenée à J-4.

| ID     | Résultat | Constat                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------ | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REC-S1 | ✅       | `caissier` (sans `recouvrement.lire`/`.executer`) refusé (403) sur `/collections/arrears` et `/collections/scan`.                                                                                                                                                                                                                                                                                                                             |
| REC-N1 | ✅       | Cycle complet des 6 relances (sms → appel → lettre → visite → mobilisation_caution → mise_en_demeure) exécuté sans heurt ; l'impayé passe en statut `compromise` après la dernière étape et disparaît de la file active (`maxDays` par défaut).                                                                                                                                                                                               |
| REC-N2 | ✅       | Contentieux ouvert sur l'impayé ≥ J+30 (contrat Awa) ; réouverture sur un contrat déjà en contentieux correctement refusée (400) ; garantie (`caution`, 200 000 XOF) ajoutée au contrat déjà octroyé puis réalisée (`disposalValue` 60 000 XOF) → écriture D531/C411 postée, garantie passée `realisee`.                                                                                                                                      |
| REC-N3 | ✅       | Rééchelonnement demandé (apport 20 000 XOF) sur le même contrat (le statut `contentieux` ne bloque pas la demande, seul le solde compte) puis approuvé → nouvel échéancier généré avec `scheduleType: 'reechelonne'`.                                                                                                                                                                                                                         |
| REC-L3 | ✅       | Second rééchelonnement sur le même contrat après une approbation → 400 « nombre maximal atteint (1 par défaut) », conforme à la quota §9.4.                                                                                                                                                                                                                                                                                                   |
| REC-N4 | ✅       | Contrat dédié (Fatou, produit `TESTD1-CREDIT` pour éviter B25 ci-dessous) : proposition de radiation (250 000 XOF, motif détaillé) → double validation avec OTP réel (purpose `write_off`) → `validee`, écriture D651/C411 postée ; recouvrement post-radiation (10 000 XOF) accepté et tracé (`totalRecovered`).                                                                                                                             |
| REC-L1 | ✅       | Montant de radiation = 0, négatif, ou supérieur au solde dû → 400 dans les trois cas.                                                                                                                                                                                                                                                                                                                                                         |
| REC-L2 | ✅       | Motif de radiation de 2 caractères (« ab ») → 400 « motif obligatoire (min. 3 caractères) ».                                                                                                                                                                                                                                                                                                                                                  |
| REC-S4 | ✅       | Demande d'OTP de radiation avec soi-même comme second approbateur → 400 explicite, avant tout envoi d'OTP.                                                                                                                                                                                                                                                                                                                                    |
| REC-S5 | ✅       | OTP invalide/expiré sur l'approbation → 400 `otp_expired`, aucune écriture posée.                                                                                                                                                                                                                                                                                                                                                             |
| REC-S6 | ✅       | Rejeu de l'approbation sur une radiation déjà `validee` → 400 ; tentative de `reject` sur une radiation déjà validée → 400 également ; aucune double écriture comptable.                                                                                                                                                                                                                                                                      |
| REC-N5 | ✅       | Parcours positif complet sur le contrat remboursé en totalité d'Ibrahima : `close` contrat (solde 0) → `cloture`, puis `close` relation client → `cloture`, client absent de `/clients` ensuite (liste filtrée aux statuts `client`/`prospect_qualifie`, confirmé). Parcours négatif sur Fatou : `close` relation refusé (400 « contrat en cours ») tant qu'un contrat `actif` existe encore sur le client — contrôle US-C-44 confirmé actif. |
| REC-N6 | ✅       | KPIs recouvrement (`encours`, `par30`, `par90`, `avgAgeDays`, `recoveryRate`) cohérents avec la file d'impayés sur les deux IMF. **Toujours absents de l'écran `/bo` actuel** (confirmé en lisant le code web — aucune page ne consomme `GET /collections/kpis`), comme déjà noté en §5.7.                                                                                                                                                    |
| REC-N7 | ✅       | Scan + relance + KPIs exécutés indépendamment sur IMF2 (base `asuka_imf2`) ; aucune donnée d'IMF1 n'apparaît (impayé IMF2 rattaché à « Agence Thiès Centre » uniquement, KPIs propres à IMF2). Étanchéité confirmée (bases Postgres distinctes, donc triviale mais vérifiée empiriquement).                                                                                                                                                   |
| REC-S2 | ✅       | `chef_agence` (Agence Pikine) : 0 impayé visible sur `/collections/arrears` (la donnée réelle est à Dakar Médina, agence sœur) ; `recouvrement` (assigné à Dakar Médina, même agence que l'impayé) : 2 visibles ; `dg` (non restreint) : 2 visibles. Isolation structure correcte **pour la lecture des impayés** — à mettre en contraste avec B23 ci-dessous, où le même mécanisme casse une fonctionnalité légitime.                        |
| REC-L5 | ✅       | Ouverture de contentieux sur un contrat radié (donc sans impayé actif ≥ J+30) → 400 « aucun impayé ≥ J+30 », pas de contournement possible via un contrat déjà clos.                                                                                                                                                                                                                                                                          |
| REC-S3 | ✅       | Identifiant (`caseId`) d'un dossier contentieux IMF1 interrogé contre l'API IMF2 → 404 (bases physiquement distinctes, cloisonnement trivialement vérifié).                                                                                                                                                                                                                                                                                   |

**Non exécuté dans cette passe** : REC-L4 (réalisation de garantie à
produit de vente négatif/nul — logique déjà lue dans le code et cohérente
avec REC-L1, non rejouée en direct par manque de temps), REC-L6 (résidu
d'arrondi à la clôture), REC-L9 (volume 50 clients × plusieurs contrats ×
2 IMF — nécessiterait un scan de portefeuille complet, hors budget de
cette passe), REC-N6 écran UI (déjà noté comme absent en §5.7, pas un
nouveau constat).

**Trois anomalies produit découvertes pendant ce parcours**, numérotées à
la suite de B19-B22 :

**❌ B23 — Radiation : la recherche du second approbateur échoue pour
tout acteur `recouvrement`/`chef_agence` rattaché à une agence précise,
y compris quand la cible est `dg` (bloquant, casse entièrement la
fonctionnalité pour le rôle visé).** `apps/api/src/collections/
litigation.ts`, `listWriteOffApprovers` et `requestWriteOffOtp`,
interrogent la table `users` (RLS `structure_isolation` : `USING
(app_current_structure() IS NULL OR structure_id = ANY
(app_visible_structures()))`). Un compte `recouvrement` ou `chef_agence`
a, par construction métier normale, une agence propre posée
(`app_current_structure()` renvoie sa propre agence, pas NULL) — la
clause ne montre donc que les comptes dont `structure_id` est dans son
propre sous-arbre, ce qui **exclut aussi bien les comptes d'agences
sœurs que les comptes sans agence du tout** (NULL = ANY(...) n'est
jamais vrai en SQL, donc `dg`, qui n'a justement aucune structure posée,
est lui aussi invisible). Reproduit en direct : `GET /collections/
writeoffs/approvers` appelé par `recouvrement@asuka.test` (rattaché à
Agence Dakar Médina) renvoie `{"approvers": []}` — y compris pour `dg`
et pour `chef_agence` d'une autre agence — alors que les deux ont bien
`recouvrement.executer`. Seul un compte **sans structure posée** (comme
`dg` dans cette campagne) peut voir d'autres approbateurs et donc
mener le flux de double validation à bien ; c'est d'ailleurs le seul
moyen qui a permis de terminer REC-N4 ci-dessus. **En configuration
réaliste multi-agences** (chaque `recouvrement`/`chef_agence` rattaché à
sa propre agence, aucun acteur « flottant » sauf peut-être `dg`), la
radiation devient **impossible à valider pour quiconque n'est pas déjà
un acteur non-restreint** — la double validation à deux humains distincts
que la fonctionnalité est censée garantir (US-O-31) ne peut en pratique
être réalisée qu'en dégradant la contrainte (un seul acteur non-restreint
qui demande son propre OTP et se l'envoie à lui... ce qui est justement
ce que REC-S4 interdit). **À corriger** : la recherche d'approbateurs et
la vérification du second approbateur ne doivent pas être soumises au
RLS structure (même logique que pour les listes d'utilisateurs
globales/portail), ou alors le dispositif doit explicitement chercher
au niveau Siège plutôt qu'au niveau agence de l'acteur courant.

**❌ B24 — Une relance peut être rejouée indéfiniment sur un impayé déjà
`compromise`, sans aucun contrôle de séquence (mineur côté sécurité,
mais trahit l'absence du contrôle anticipé par le plan de test).**
`apps/api/src/collections/service.ts`, `executeCollectionAction` :
aucune vérification que `input.actionType` correspond au `next_action`
réel de l'impayé, ni que l'impayé n'est pas déjà `status = 'compromise'`
ou `'regularise'`. Reproduit en direct (REC-L7) : après avoir exécuté les
6 étapes d'escalade dans l'ordre sur un impayé jusqu'à `compromise`, un
7ᵉ appel `POST /collections/actions` avec `actionType: 'sms'` est accepté
(201) sans aucun rejet — l'historique de relances peut donc contenir des
relances incohérentes après la clôture du plan d'escalade, ou une
relance « lettre » exécutée avant « sms »/« appel » sans que rien ne s'y
oppose. Confirme la suspicion déjà notée en §5.7 (REC-L7/L8). **À
corriger** : `executeCollectionAction` doit refuser une action si
`arrears.status IN ('compromise', 'regularise')`, et/ou si `actionType`
ne correspond pas à `arrears.next_action` courant.

**❌ B25 — Une demande de crédit approuvée bloque définitivement tout
nouveau crédit du même client sur le même produit, même après
remboursement intégral, clôture ou radiation du contrat (bloquant,
casse le cycle de prêt renouvelable pourtant central en microfinance).**
`apps/api/src/credits/service.ts` (vérification anti-doublon à la
soumission) : `SELECT count(*) FROM loan_applications WHERE client_id
= ... AND product_id = ... AND status IN ('soumise', 'en_evaluation',
'en_comite', 'approuvee')`. Or **aucun code ne fait jamais sortir une
demande de l'état `approuvee`** une fois la décision prise : `grant()`
(octroi) crée une ligne dans `contracts` mais ne touche jamais
`loan_applications.status`, qui reste `approuvee` pour toujours — même
quand le contrat résultant passe ensuite par `cloture` (remboursé
intégralement) ou `radie`. Reproduit en direct : après avoir soldé et
clôturé le contrat d'Ibrahima (produit `CI-DKR`), une tentative de
nouvelle demande d'Ibrahima sur **ce même produit** échoue avec `409
duplicate_application`, bien que son précédent contrat soit `cloture`
depuis longtemps et qu'aucune demande ne soit réellement « en cours ».
Contournement appliqué pour poursuivre la campagne : utiliser un produit
différent par nouveau contrat de test (`TESTLIT-CREDIT`, `TESTD1-CREDIT`),
ce qui n'est pas une option pour un client réel limité aux produits
réellement commercialisés par son agence. **Sévérité** : pour un
opérateur n'ayant qu'un seul produit de crédit individuel actif (cas
réaliste), **aucun client ne peut jamais obtenir un second crédit** une
fois son premier remboursé — ce qui contredit frontalement le modèle
économique de la microfinance (cycles de prêts renouvelables, montants
croissants à bon historique). **À corriger** : la vérification anti-
doublon doit exclure les demandes dont le contrat résultant est déjà
`cloture`/`radie` (jointure sur `contracts.status`), ou alors
`loan_applications.status` doit être avancé à un état terminal distinct
(ex. `octroyee`/`decaissee`) qui sort du filtre de déduplication dès que
le contrat est généré.

**Résultat** : tous les scénarios exécutés de §5.7 passent (certains via
contournement documenté) sur les deux IMF ; 3 nouvelles anomalies
bloquantes (B23, B24, B25) viennent s'ajouter à B19-B22 — B23 et B25 sont
jugées au moins aussi sévères que B21/B22 et doivent être corrigées avant
toute mise en production, le domaine recouvrement n'ayant par ailleurs
jamais été testé avant cette campagne (confirmé par l'absence totale de
couverture automatisée sur `litigation.ts`).

### 10.7 E6 — Portail client & mobile money (§5.8), Facturation (§5.10),

Notifications/Campagnes/Imports (§5.11), exécution automatisée (API), IMF1
puis vérifications ciblées sur IMF2

**Constat préalable, hors anomalie produit** : la base IMF1 (`asuka`,
environnement de recette ancien) n'était migrée que jusqu'à
`0112_phase9_indexes.sql` — les migrations `0113_phase10_facturation_
creer.sql` (octroi de `facturation.creer` à `comptable`/`dg`) et
`0114_phase10_billing_period_unique.sql` (contrainte d'idempotence sur
`billing_invoices.period`) n'avaient jamais été appliquées, alors que le
code de `billing/service.ts` les suppose déjà en place depuis la phase 10. Appliquées en début de cette étape (`yarn workspace @repo/database
migrate` sur `asuka`) — IMF2, créée plus récemment pendant cette
campagne, les avait déjà. Rappel pour toute recette future : vérifier
`SELECT name FROM schema_migrations ORDER BY applied_at DESC LIMIT 1`
avant de démarrer une campagne, pas seulement `yarn build`/tests.

| ID        | Résultat                               | Constat                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| PCL-N1    | ✅                                     | Connexion OTP bout en bout (demande → code lu en journal dev → vérification → jeton délivré, lié à une session serveur).                                                                                                                                                                                                                                                                                                                                                                                           |
| PCL-S1    | ✅                                     | Jeton avec claim `cid` falsifié (signature cassée par la modification du payload) → 401 sur `/client/me`.                                                                                                                                                                                                                                                                                                                                                                                                          |
| PCL-N2/N3 | ✅                                     | Portefeuille retourne le contrat d'Awa avec son capital restant dû réel (pas le montant initial), conforme à ce qui a été observé en §10.5/10.6.                                                                                                                                                                                                                                                                                                                                                                   |
| PCL-N6    | ✅                                     | Modification du profil (email) sans nouvel OTP — seul le champ transmis change.                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| PCL-N7    | ✅                                     | Changement de téléphone en 2 étapes : code envoyé et vérifié sur le NOUVEAU numéro uniquement, ancien numéro jamais sollicité.                                                                                                                                                                                                                                                                                                                                                                                     |
| PCL-N8    | ✅                                     | Export RGPD retourne les 5 sections attendues (`profile`, `consents`, `documents`, `portfolio`, `kycHistory`).                                                                                                                                                                                                                                                                                                                                                                                                     |
| PCL-N4    | ✅                                     | Demande de crédit en ligne acceptée sur un produit marqué `souscription_en_ligne=true` (`TESTLIT-CREDIT`, basculé pour le test — aucun produit n'était marqué ainsi par défaut sur IMF1).                                                                                                                                                                                                                                                                                                                          |
| PCL-L4    | ✅                                     | Doublon de demande en ligne sur le même produit → 409 (même contrôle que le guichet, CRE-L5).                                                                                                                                                                                                                                                                                                                                                                                                                      |
| PCL-N5    | ✅                                     | Upload de pièce (`cni`) par le client lui-même, enregistré pour le bon client.                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| PCL-S4    | ✅                                     | Jeton client délivré par IMF1 présenté à l'API IMF2 → 401 (bases/secrets de signature distincts, scoping par instance confirmé).                                                                                                                                                                                                                                                                                                                                                                                   |
| PCL-N9    | ✅                                     | Déconnexion simple → jeton immédiatement invalide (401 sur un appel suivant) ; nouvelle connexion puis « déconnexion de tous mes appareils » → `revoked: 1`.                                                                                                                                                                                                                                                                                                                                                       |
| PCL-L1    | ✅                                     | 4 écritures différentes du même numéro (`221771000101`, `00221771000101`, `77 10 00 101`, `771000101`) renvoient toutes la même réponse générique (anti-énumération, pas de distinction visible).                                                                                                                                                                                                                                                                                                                  |
| PCL-N10   | ✅                                     | Webhook mobile money nominal sur le contrat d'Awa (statut `contentieux`) → paiement tracé, reste `recu` en transit (le contrat n'étant pas `actif`/`impaye`, pas de remboursement auto-appliqué) — comportement exactement conforme au commentaire du code.                                                                                                                                                                                                                                                        |
| PCL-S3    | ✅                                     | Rejeu strictement identique du même webhook (`provider`+`providerTransactionId`) → `status: duplicate`, même `paymentId`, aucune seconde ligne — idempotence garantie par la contrainte UNIQUE, confirmée en conditions réelles.                                                                                                                                                                                                                                                                                   |
| PCL-L9    | ✅                                     | Montant 0, négatif, ou non numérique → 400 dans les trois cas ; `contractNo` inconnu → 404 explicite.                                                                                                                                                                                                                                                                                                                                                                                                              |
| PCL-S5    | ✅ (lacune déjà documentée, confirmée) | Webhook appelé sans jeton, sans secret, sans en-tête HMAC d'aucune sorte → 200, paiement accepté. Confirme empiriquement la lacune déjà signalée en §5.8 : quiconque connaît un `contractNo` réel (numéro non secret, visible sur un reçu/contrat) peut injecter un paiement arbitraire sur n'importe quel contrat. **Toujours considéré comme un risque à corriger avant une intégration réelle avec un fournisseur mobile money**, mais pas re-numéroté en anomalie puisque déjà identifié par le plan lui-même. |
| FAC-S1    | ✅                                     | `caissier` (sans permission `facturation.*`) refusé (403) sur `/billing/invoices`.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| FAC-N1    | ✅                                     | Génération de la facture du mois précédent (`dg`, après application des migrations manquantes) → abonnement par défaut, aucune consommation SMS réelle ce mois-ci (campagne de test, pas de volume).                                                                                                                                                                                                                                                                                                               |
| FAC-N3    | ✅                                     | Seconde génération sur le même mois → même `id` de facture renvoyé, aucune duplication (idempotence par période, désormais garantie par la contrainte UNIQUE de la migration 0114 fraîchement appliquée).                                                                                                                                                                                                                                                                                                          |
| FAC-L2    | ✅                                     | `period` = `2026/06` ou `2026-13` → 400 explicite dans les deux cas ; `period` omis → génère le mois par défaut (comportement voulu, pas une erreur).                                                                                                                                                                                                                                                                                                                                                              |
| FAC-N5    | ✅                                     | Détail facture (lignes + montant) cohérent.                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| FAC-N4    | ✅                                     | Règlement partiel (moitié du solde) → statut `partielle` ; règlement du solde exact restant → statut `payee` ; règlement de +0,01 au-delà d'une facture déjà payée → 400.                                                                                                                                                                                                                                                                                                                                          |
| NOT-S1    | ✅                                     | `caissier` refusé (403) sur création de campagne et sur envoi manuel de notification.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| NOT-N4    | ✅                                     | Envoi manuel d'une notification SMS à un client → `notificationId` créé, canal tracé.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| NOT-N5    | ✅                                     | Cycle de vie complet d'une campagne unique : création (`en_preparation`) → aperçu de cible (1 destinataire) → exécution immédiate (`run`) → statut final `terminee`, compteurs envoyé/échec/ignoré corrects. Noter que `run` n'exige pas un passage préalable par `schedule` (une campagne `en_preparation` peut être exécutée directement) — cohérent avec « Lancer maintenant » (NOT-N7) décrit comme un raccourci dans le plan.                                                                                 |
| NOT-N7    | ✅                                     | Exécution immédiate sans planification préalable, compteurs corrects (`envoye: 1, echec: 0, ignore: 0`).                                                                                                                                                                                                                                                                                                                                                                                                           |
| NOT-N6    | ✅                                     | Campagne hebdomadaire planifiée (`scheduledAt` fourni) puis exécutée une première fois → reste `active`, `next_run_at` = exactement +7 jours.                                                                                                                                                                                                                                                                                                                                                                      |
| NOT-L6    | ✅                                     | Audience « liste » avec un identifiant non-UUID mélangé à des UUID valides → rejet total (« au moins un identifiant... » — en réalité tout-ou-rien dès qu'un seul élément n'est pas un UUID valide), pas de troncature silencieuse. Confirme le comportement sain déjà espéré par le plan.                                                                                                                                                                                                                         |
| NOT-S3    | ❌ (anomalie confirmée, voir B27)      | Voir ci-dessous.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

**Non testé dans cette passe** : PCL-L2/L3/L5-L8/S2/S6 (webhooks/OTP aux
bornes exactes, sessions concurrentes — nécessiteraient une
instrumentation plus fine du temps et des tentatives concurrentes
véritables, pas simulables proprement en quelques appels séquentiels),
FAC-N2/N6-N8/L3-L6/S3 (cycle de vie complet d'une règle de facturation,
résolution par portée — déjà testé pour les règles `caisse`/`crédit` en
§10.4, logique identique, non rejoué ici par manque de temps),
NOT-N1-N3/N8/L1-L5/L7-L8/S4-S5 (import CSV déjà exécuté en détail en §3.2
et §10.2 ; campagnes à volume/caractères spéciaux non rejouées).

**Une anomalie produit confirmée** pendant ce parcours :

**❌ B27 — La politique RLS de `import_jobs` est un trompe-l'œil :
nommée `structure_isolation` mais définie `USING (true)` (aucune
restriction réelle) — l'historique complet des imports, toutes agences
confondues, est visible par n'importe quel acteur habilité à lire les
imports (confirmé en direct, fuite d'informations entre agences).**
`packages/database/migrations/` (RLS sur `import_jobs`) : la table ne
porte aucune colonne `structure_id` (seulement `created_by`), et la
policy posée dessus est `USING (true) WITH CHECK (true)` — un nom qui
suggère une isolation qu'elle n'implémente pas. Reproduit en direct :
`chef_agence` (rattaché à l'Agence Pikine) appelle `GET /api/v1/imports`
et voit l'import des 50 clients créé par `admin@asuka.test` et destiné à
l'Agence Dakar Médina — une agence sœur dont ce compte ne devrait rien
voir. L'impact dépasse la seule liste des jobs : `GET /api/v1/imports/
:id` expose le `report` complet (JSONB), qui peut contenir des données à
caractère personnel des lignes en erreur (téléphone, nom) d'un import
fait pour une autre agence. **Sévérité modérée à élevée** : pas une
fuite inter-IMF (bases physiquement séparées, non concernées), mais une
fuite inter-agences réelle au sein d'une même IMF, sur une opération qui
peut porter des PII bruts. **À corriger** : soit ajouter une colonne
`structure_id` à `import_jobs` (renseignée à la création) et faire
porter la policy sur `app_visible_structures()` comme les autres tables
métier, soit, si l'historique des imports est délibérément un
privilège Siège-only, restreindre son accès par permission dédiée plutôt
que par une policy RLS qui prétend filtrer alors qu'elle ne filtre rien.

**Résultat** : la quasi-totalité des scénarios exécutés de §5.8/§5.10/
§5.11 passent, avec un rattrapage d'environnement nécessaire
(migrations 0113/0114 manquantes sur IMF1, sans rapport avec le code
applicatif lui-même) et une nouvelle anomalie confirmée (B27, fuite
inter-agences sur l'historique des imports), portant le total à B19-B27
pour l'ensemble de la campagne à ce stade. Le webhook mobile money sans
authentification (PCL-S5) reste une lacune de sécurité à traiter avant
toute intégration réelle, déjà connue du plan et reconfirmée ici.

### 10.8 E7 — Exploitation (§5.12), Synchronisation offline côté API

(§5.13), audit ciblé des pages web `/bo` (§5.14), exécution automatisée
(API + navigateur), IMF1 puis vérifications ciblées sur IMF2

**Exploitation (§5.12)** — tout exécuté sur IMF1 :

| ID     | Résultat                                      | Constat                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------ | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EXP-N8 | ✅                                            | `GET /health` et `GET /api/v1/health/db` répondent 200 (base connectée, 101 tables) ; `GET /metrics` répond 200 sans jeton — `METRICS_TOKEN` n'est pas configuré dans cet environnement de recette, donc EXP-S4 (401 attendu si configuré) n'est **pas démontrable ici**, pas un échec.                                                                                                                                                                    |
| EXP-N3 | ✅                                            | `GET /scheduler/runs` retourne 20 exécutions historiques et la liste des 6 tâches enregistrées (`recouvrement.scan_impayes`, `comptabilite.provisions_brouillon`, `epargne.interets_mensuels`, `campagnes.relances`, `reporting.programmes`, `contrats.moratoires_echus`) avec leur planification.                                                                                                                                                         |
| EXP-N2 | ⏭                                             | Aucune exécution de `recouvrement.scan_impayes` dans l'historique à ce stade — le scan a été déclenché manuellement par API pendant E5 (§10.6), pas encore observé via un tick réel du planificateur sur cette session (celui-ci tourne à 02h00, hors fenêtre de la campagne). À revérifier après un cycle complet.                                                                                                                                        |
| EXP-S1 | ✅                                            | `caissier` (sans permission) refusé (403) sur `/scheduler/runs`, `/reporting/kpis`, `/backups/status`.                                                                                                                                                                                                                                                                                                                                                     |
| EXP-N4 | ✅                                            | Supervision sauvegardes en session réelle : `configured: false`, aucune sauvegarde enregistrée — état réel affiché tel quel (pas de démo), cohérent avec un environnement de recette sans sauvegarde configurée.                                                                                                                                                                                                                                           |
| EXP-N7 | ✅                                            | KPIs portefeuille et rapport consolidé siège cohérents entre eux (même `encours`).                                                                                                                                                                                                                                                                                                                                                                         |
| EXP-N5 | ✅                                            | Création d'une définition de rapport (`type: kpi`, `periodicity: a_la_demande`) puis exécution immédiate → run archivé avec snapshot.                                                                                                                                                                                                                                                                                                                      |
| EXP-N6 | ✅                                            | Téléchargement du run archivé → CSV non vide (264 octets), correctement typé (`text/csv`).                                                                                                                                                                                                                                                                                                                                                                 |
| EXP-S3 | ⚠️ (risque confirmé, pas un bug de cohérence) | Deux exécutions **concurrentes** de la même définition (`Promise.all`) acceptées toutes les deux (200/200), chacune créant un run distinct et correctement archivé — aucune incohérence de données, mais aucun verrou n'empêche un double-clic de déclencher deux calculs complets en parallèle (coût, pas corruption). Confirme l'absence de verrou déjà pressentie par le plan, à la différence du scheduler qui, lui, en a un (EXP-L3, non rejoué ici). |
| EXP-S2 | ✅                                            | Définition de rapport créée sur IMF1, son `id` rejoué contre `POST /reporting/definitions/:id/run` sur l'API IMF2 → 404 « Définition de rapport introuvable », aucune fuite.                                                                                                                                                                                                                                                                               |
| EXP-L7 | ⏭                                             | Non observable en une seule session (nécessiterait d'attendre un tick réel du planificateur pour confirmer qu'une définition `a_la_demande` n'est jamais sélectionnée automatiquement).                                                                                                                                                                                                                                                                    |

**Synchronisation offline, partie API (§5.13)** — exécuté sur IMF1 (les
applications Flutter elles-mêmes restent hors de portée, comme déjà
noté) :

| ID     | Résultat                          | Constat                                                                                                                                                                                                                 |
| ------ | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SYN-S1 | ✅                                | `POST /sync/push` sans jeton → 401.                                                                                                                                                                                     |
| SYN-L1 | ✅                                | Lot de 101 opérations → 422 « 100 opérations maximum ».                                                                                                                                                                 |
| SYN-L2 | ✅                                | Encaissement hors-ligne à montant négatif → rejeté proprement (`status: rejetee`, erreur `VALIDATION` explicite dans la réponse 200/201 du lot, pas un 500).                                                            |
| SYN-N3 | ✅                                | Rejeu exact du même `client_uuid` (même lot repoussé deux fois) → même résultat/reçu renvoyé tel quel, aucun retraitement (confirmé sur une opération `prospect` réussie, voir ci-dessous).                             |
| SYN-N1 | ❌ (anomalie confirmée, voir B28) | Voir ci-dessous — fonctionne UNIQUEMENT si l'opération précise une `zone` correspondant à l'agence de l'agent ; échoue silencieusement (en 500 masqué) dans le cas réaliste où le formulaire terrain ne la fournit pas. |
| SYN-S4 | ❌ (anomalie confirmée, voir B30) | Voir ci-dessous.                                                                                                                                                                                                        |
| SYN-S5 | ❌ (anomalie confirmée, voir B29) | Voir ci-dessous.                                                                                                                                                                                                        |

**Non testé dans cette passe** : SYN-N2/N4/N5 (relance terrain sur
plusieurs impayés, pull incrémental complet — nécessiteraient un jeu de
données hors-ligne plus riche), SYN-L4/L5 (course sur double push
quasi-simultané, message d'erreur sur référence contrat introuvable —
déjà partiellement observé via SYN-S4 ci-dessous, « Contrat inconnu » est
un message exploitable), SYN-L3 (doublon `client_uuid` envoyé par deux
appareils).

**Trois anomalies produit confirmées** dans ce parcours, numérotées à la
suite de B19-B27 :

**❌ B28 — L'enregistrement hors-ligne d'un prospect (`/sync/push`,
`entity_type: 'prospect'`) échoue pour tout agent de terrain dont
l'agence n'est pas la toute première créée dans l'IMF, avec une erreur
500 opaque qui masque une violation RLS (bloquant, casse le parcours
terrain le plus basique).** `apps/api/src/kyc/service.ts`,
`registerProspect()` : quand ni `structureId` ni `zone` ne sont fournis
(ce qui est le cas de TOUTE opération `prospect` transmise par
`apps/api/src/sync/service.ts`, qui n'envoie jamais ces deux champs),
la résolution de structure retombe sur
`ORDER BY (zone = NULL) DESC, created_at LIMIT 1` — c'est-à-dire
**la toute première agence créée dans l'IMF**, indépendamment de
l'agence réelle de l'agent connecté. Reproduit en direct : `agent_
portail` (rattaché à l'Agence Pikine) pousse un prospect sans `zone` →
l'INSERT tente `structure_id = Agence Dakar Médina` (la plus ancienne)
→ rejeté par la policy RLS `structure_isolation` de `clients`
(confirmé en répliquant l'INSERT sous le rôle `asuka_app` avec le
contexte RLS exact de l'agent — `ERROR: new row violates row-level
security policy`) → l'erreur Postgres réelle n'est, comme pour B21,
jamais journalisée par le logger Nest/Drizzle, et l'appelant ne reçoit
qu'un résultat `rejetee` sans message exploitable (voire un 500 brut
selon le chemin). **Contre-exemple qui fonctionne** : en fournissant
explicitement `zone` (ex. `"Pikine"`) correspondant à l'agence de
l'agent, l'opération réussit normalement (confirmé, reçu `R-...`
délivré). **Sévérité** : dans le protocole de synchronisation documenté
(`offline-sync.md`), le payload `prospect` ne porte ni `zone` ni
`structureId` — ce champ dépend donc entièrement d'une initiative non
garantie de l'app mobile. **À corriger** : `registerProspect` doit
recevoir (ou `sync/service.ts` doit transmettre) la structure propre de
l'agent connecté comme valeur par défaut — jamais « la plus ancienne
agence de l'IMF » — et toute violation RLS doit remonter comme une
erreur explicite (`rejetee` avec message clair), pas un 500 silencieux.

**❌ B29 — Le `device_id` du protocole de synchronisation n'est lié à
aucune identité : n'importe quel acteur interne authentifié peut lire
les reçus d'un AUTRE acteur en devinant/connaissant son `device_id`
(bloquant, fuite de données métier entre agents d'une même IMF).**
`apps/api/src/sync/service.ts`, `pull(deviceId, since)` : les reçus en
attente sont sélectionnés uniquement par
`WHERE device_id = ${deviceId} AND ... acknowledged_at IS NULL`, sans
aucune vérification que ce `device_id` appartient bien à
`req.auth.sub` (le contrôleur lit `x-device-id` tel quel, voir
`sync.controller.ts`). Reproduit en direct : `agent_portail` pousse un
prospect depuis le device `dev-agent-portail-victim` (reçu
`R-20261129-0001` généré) ; **`dg`**, authentifié comme lui-même mais
fournissant l'en-tête `x-device-id: dev-agent-portail-victim` (le
device d'un AUTRE utilisateur), reçoit ce même reçu dans sa propre
réponse `GET /sync/pull` — un reçu métier (preuve de traitement d'une
opération terrain) qui ne lui appartient pas. **Sévérité** : le
`device_id` est une chaîne arbitraire fournie par le client, jamais
enregistrée comme liée à un utilisateur précis à l'inscription de
l'appareil (aucune table de ce type identifiée) — un simple
identifiant prévisible (numéro de série, nom de modèle) suffirait à
récupérer les reçus d'un collègue. **À corriger** : lier chaque
`device_id` à l'utilisateur qui l'a utilisé en premier (ou l'enregistrer
explicitement à l'inscription de l'appareil) et filtrer `pull()` par
`device_id` **ET** `req.auth.sub` conjointement, jamais par le seul
`device_id`.

**❌ B30 — La file de synchronisation hors-ligne contourne entièrement
les permissions RBAC des routes métier équivalentes (bloquant, le plus
sévère des trois — n'importe quel compte interne authentifié peut
enregistrer un remboursement réel sans la permission `caisse.
encaisser`).** `apps/api/src/sync/service.ts` (`applyOperation`) appelle
directement `recordRepayment()` / `executeCollectionAction()` /
`registerProspect()` — les fonctions de service — sans jamais passer
par `gatePermission()`, contrairement à `repayments.controller.ts`
(`POST /repayments` exige `caisse.encaisser`) ou
`collections.controller.ts` (`POST /collections/actions` exige
`recouvrement.executer`). Reproduit en direct, même acteur
(`comptable@asuka.test`, qui ne porte que `caisse.lire`), même contrat
actif (`CT-1795378206645`), même montant (300 XOF) : `POST /repayments`
→ 403 « Permission caisse.encaisser requise » ; **la même opération
soumise via `POST /sync/push` (`entity_type: 'repayment'`) → 201,
`status: traitee`, reçu réellement délivré** — le remboursement est
bel et bien enregistré en base. **Sévérité** : tout compte interne
valide (n'importe quel rôle, y compris ceux sans aucun droit métier sur
la caisse, les crédits ou le recouvrement) peut, via ce seul canal,
encaisser des remboursements, exécuter des relances de recouvrement ou
créer des prospects — la seule barrière restante étant accidentelle
(la portée RLS sur la structure, pas une vérification de permission
intentionnelle). **À corriger en priorité absolue** : chaque branche de
`applyOperation()` doit appeler `gatePermission()` avec le même couple
module/action que la route back-office équivalente
(`caisse.encaisser` pour `repayment`, `recouvrement.executer` pour
`collection_action`, `clients.creer` pour `prospect`) avant d'invoquer
le service métier.

**Audit ciblé des pages web `/bo` (§5.14)** — un sondage ciblé plutôt
qu'un passage exhaustif des 26 pages (hors budget de cette session) :

| ID     | Résultat | Constat                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------ | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WEB-S1 | ✅       | `caissier` (sans `recouvrement.lire`) accède directement par URL à `/bo/recouvrement` (pas de lien menu visible pour ce rôle) : la page elle-même affiche « Permission recouvrement.lire requise » avec des compteurs à zéro et un tableau vide — elle refuse proprement côté page, ne se contente pas de masquer le lien de menu, et ne laisse fuiter aucune donnée. Confirmé en session réelle (navigateur), pas en démo. |

**Non testé dans cette passe** : le reste de WEB-N1-N26 (audit page par
page), WEB-L1-L7 (volumétrie, tri, recherche, responsive, thème), WEB-S2-
S5 (isolation UI inter-agence/IMF au-delà de ce qui est déjà confirmé
côté API dans les sections précédentes, session expirée en cours de
navigation, impersonation, bascule démo) — à couvrir dans une session
dédiée à l'UI, idéalement avec capture d'écran systématique par page.

**Résultat** : Exploitation (§5.12) entièrement conforme aux attentes
(un seul point ⏭ à revérifier après un cycle planificateur réel,
EXP-N2/L7). Synchronisation offline (§5.13) : **trois anomalies
bloquantes nouvelles et sévères** (B28, B29, B30) — B30 en particulier
(contournement total du RBAC via la synchronisation) est jugée la plus
critique de toute la campagne à ce stade, puisqu'elle permet à
n'importe quel compte interne d'exécuter des opérations financières
réelles sans la permission correspondante. Portent le total à B19-B30
pour l'ensemble de la campagne. Audit UI (§5.14) : le seul point
contrôlé (WEB-S1) est conforme.

### 10.9 E8 — Sécurité transverse & isolation multi-IMF réelle, ADR-008

(§5.15), exécution automatisée (API)

**Infrastructure montée spécifiquement pour cette étape** (indépendante
des deux IMF « Stratégie A » `asuka`/`asuka_imf2` utilisées partout
ailleurs dans la campagne) : base modèle `asuka_template` (92
migrations rejouées), registre de contrôle `asuka_control`, deux IMF
réelles créées par script (`imf-a` → base `asuka_imf_imf_a`, `imf-b` →
base `asuka_imf_imf_b`), et une **troisième instance API** démarrée en
mode multi-IMF (`ASUKA_CONTROL_URL`/`ASUKA_BASE_URL` posés, port 4008).
**Cette session tourne donc actuellement avec 3 instances API en
parallèle** (IMF1 `:4004`, IMF2 `:4006`, ADR-008 `:4008`) **plus la paire
gabarit/contrôle** — infrastructure de test ponctuelle pour cette
campagne, à arrêter une fois la recette terminée (pas destinée à
tourner en continu).

| ID     | Résultat                                   | Constat                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------ | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SEC-N1 | ✅                                         | `template.mjs` → `control-migrate.mjs` → `create-establishment.mjs --slug imf-a/imf-b` exécutés dans l'ordre : 2 bases créées par copie du gabarit, invariants vérifiés (`operators:1, super_admin_perms:77, roles_metier:6`), inscrites dans `establishments` au statut `essai`.                                                                                                                                                                                                                                                                                                                                                                                     |
| SEC-S6 | ✅                                         | Avant toute activation : connexion sur `imf-a` (statut `essai`) → 403 `inactive_establishment`, pour la route la plus basique (login) — confirme qu'aucune requête ne passe tant que l'IMF n'est pas `actif`.                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| SEC-N2 | ✅ (lacune confirmée, déjà connue du plan) | Aucun script dédié pour passer une IMF de `essai` à `actif` — fait par `UPDATE establishments SET status='actif'` manuel, exactement comme anticipé par le plan. Point relevé pour mémoire, pas un nouveau numéro d'anomalie puisque déjà nommé comme lacune connue (pas un bug caché).                                                                                                                                                                                                                                                                                                                                                                               |
| SEC-S4 | ✅                                         | Connexion avec un slug totalement inconnu (`imf-inexistant-xyz`) → 401 `unknown_establishment`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| SEC-N3 | ✅                                         | `admin@asuka.test` se connecte à `imf-a` et `imf-b` (une fois actives) → deux jetons, deux `user.id` (`sub`) strictement distincts — deux comptes physiquement différents malgré l'email identique.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| SEC-S1 | ✅                                         | Jeton `imf-a` sur une route réelle à paramètre (`GET /credits/contracts/:id`) avec un UUID deviné → 404 applicatif propre (`Contrat introuvable`), pas une fuite ni une erreur 500 — cohérent avec l'impossibilité physique pour `getPool('imf-a')` d'atteindre la base de `imf-b`.                                                                                                                                                                                                                                                                                                                                                                                   |
| SEC-S2 | ✅                                         | Test décisif : un prospect réel créé dans `imf-b` (« SecTest Imfb ») est visible via `GET /prospects` avec le jeton `imf-b`, mais **invisible** (liste vide) avec le jeton `imf-a` **même en forçant un paramètre de requête `est=imf-b`** — le slug du jeton prévaut toujours, un paramètre falsifié est purement et simplement ignoré.                                                                                                                                                                                                                                                                                                                              |
| SEC-S3 | ✅                                         | Mot de passe d'`admin@asuka.test` changé sur `imf-a` uniquement (flux réel : `forgot-password` → OTP lu en journal → `reset-password`) : le nouveau mot de passe échoue (401) sur `imf-b` ; l'ANCIEN mot de passe reste valide sur `imf-b` — confirme que ce sont deux comptes authentification entièrement distincts, pas un compte partagé avec un slug de façade.                                                                                                                                                                                                                                                                                                  |
| SEC-S7 | ✅                                         | `GET /scheduler/runs` répond indépendamment et correctement pour `imf-a` et `imf-b` (6 tâches enregistrées chacune, propres à leur base).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| SEC-S8 | ✅                                         | Chemin **Prisma** (`credits/service.ts`, `submitApplication` → `loanApplication.create`, documenté dans le code comme NON protégé par RLS) testé explicitement avec de vraies données : une demande de crédit créée via Prisma dans `imf-b` est lisible par le jeton `imf-b` (200) et **invisible** pour le jeton `imf-a` (404 « Demande introuvable ») — confirme que `prismaFor(pool, slug)` (un client Prisma mis en cache PAR IMF, voir `db/prisma-client.ts`) isole correctement par base de données, même si l'isolation PAR STRUCTURE à l'intérieur d'une même IMF ne s'applique pas à ce chemin (limitation documentée et distincte, hors périmètre ADR-008). |

**Aucune nouvelle anomalie** sur ce domaine : l'isolation physique par
base de données (ADR-008) tient sur tous les points testés, y compris
le chemin Prisma qui aurait pu être un angle mort. La seule lacune
confirmée (SEC-N2, absence de script d'activation) était déjà nommée
comme telle par le plan lui-même, pas une découverte de cette session.

**Résultat** : 10/10 scénarios exécutés passent. L'architecture
multi-base réelle (ADR-008) isole correctement les deux IMF testées sur
tous les axes couverts (authentification, données métier via Drizzle/
RLS, données métier via Prisma hors-RLS, planificateur, comptes/mots de
passe). Reste non testé par manque de temps : SEC-L1 (aucun scénario
limite identifié par le plan lui-même, rien à exécuter), et un passage
plus poussé sur un job planifié réellement défaillant sur une IMF sans
affecter l'autre (SEC-S7 complet, recoupement avec EXP-L4 — nécessiterait
de provoquer une vraie panne, non simulée ici).

### 10.10 E9 — Scénarios transverses « 2 IMF » (§6) et consolidation

finale de la campagne

**1. Parcours client complet bout en bout, répété sur les deux IMF.**
Couvert en profondeur sur **IMF1** (E4 §10.5 : KYC → crédit complet →
épargne → tontine → caisse → comptabilité ; E5 §10.6 : relance → 3
issues de sortie distinctes — rééchelonnement sur le contrat d'Awa,
radiation complète sur celui de Fatou, remboursement intégral + clôture
sur celui d'Ibrahima). **IMF2** a reçu le parcours crédit/épargne/
tontine/caisse/comptabilité complet (E4 §10.5) et une passe allégée de
recouvrement (scan + relance + KPIs, E5 §10.6, REC-N7) mais **pas** le
cycle complet rééchelonnement/radiation/clôture — non rejoué par
manque de temps, la mécanique ayant déjà été validée en profondeur sur
IMF1 et le code étant strictement identique entre les deux bases
(même version du logiciel, aucune bifurcation par IMF dans le code
applicatif). Risque résiduel jugé faible.

**2. Volume réaliste (50 clients × 2 IMF).** **Non mesuré** : aucun
relevé de temps de réponse des écrans `/bo` sans pagination (WEB-L1,
PAR-L8, CAI-L7) n'a été fait cette session — l'essentiel du travail
s'est fait en API directe, pas au travers de l'IHM avec son volume
réel. À faire dans une session dédiée à l'audit UI (déjà notée comme
non couverte en §10.8, WEB-N2-N26).

**3. Isolation croisée complète — tableau consolidé.** En complément
des vérifications déjà faites domaine par domaine (PCL-S4 en §10.7,
EXP-S2/SEC-S1/SEC-S2/SEC-S8 en §10.8/10.9, REC-S3 en §10.6), neuf
types d'objets supplémentaires d'IMF1 ont été rejoués directement
contre l'API d'IMF2 (stratégie A, bases physiquement séparées) :

| Objet (IMF1)        | Résultat sur l'API IMF2                           |
| ------------------- | ------------------------------------------------- |
| Client (historique) | 404 (route sans lecture par id direct testée ici) |
| Contrat de crédit   | 404 « Contrat introuvable »                       |
| Compte d'épargne    | 404 « Compte d'épargne introuvable »              |
| Tontine             | 404 « Tontine introuvable »                       |
| Registre de caisse  | 404 (pas de route de lecture par id)              |
| Campagne            | 404 « Campagne introuvable »                      |
| Dossier contentieux | 404 « Dossier contentieux inconnu »               |
| Radiation           | 404 (pas de route de lecture par id)              |
| Job d'import        | 404 « Import introuvable »                        |

Aucune fuite sur aucun des neuf types, cohérent avec l'architecture
« Stratégie A » (bases Postgres distinctes, §2.3) — attendu mais
désormais vérifié explicitement objet par objet plutôt que supposé.

**4. Résidu visuel de branding entre IMF.** Non retesté spécifiquement
cette session (déjà couvert en profondeur lors d'une phase antérieure,
PAR-N1/N12) — aucun changement de compte croisé IMF1 ↔ IMF2 n'a été
effectué dans le même onglet navigateur pendant cette campagne (les
deux IMF ont toujours été pilotées par des processus/onglets séparés),
donc le risque spécifique de résidu visuel n'a pas été réellement
sollicité.

**5. Clôture de journée croisée (même jour, deux IMF en parallèle).**
Non testée en session réelle navigateur (aurait nécessité deux fenêtres
simultanées) ; testée indirectement en API sur IMF2 seule lors de
B21/CAI-S1 (§10.5/§10.6) — la numérotation de pièce (`receiptNo`) et le
journal se sont montrés propres à chaque base dans tous les tests
effectués, aucun indice de mélange, mais le scénario précis « même jour
calendaire, les deux en parallèle » n'a pas été rejoué tel quel.

**6. Import en masse simultané.** Les deux imports de 50 clients ont
été faits l'un après l'autre (E2, §10.3/§10.4), pas à des instants
strictement concomitants, mais suffisamment rapprochés dans la session
pour constituer un test raisonnable de non-interférence — confirmé :
aucune fuite (§10.3), et le point précis « aucun job de l'IMF1
n'apparaît dans l'historique de l'IMF2 » est trivialement vrai ici
(bases physiquement séparées) — à l'inverse, c'est **au sein d'une même
IMF, entre agences**, que la fuite réelle a été trouvée (B27, §10.7).

---

## Consolidation finale de la campagne (E0 → E9)

**12 anomalies produit confirmées** pendant cette campagne (B19 à B30,
numérotées à la suite de `plan-tests-parcours.md`), par ordre de
sévérité décroissante telle qu'évaluée pendant l'exécution :

| #            | Domaine                        | Résumé                                                                                                                                  | Sévérité          |
| ------------ | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| B30          | Sync offline (§10.8)           | `/sync/push` contourne entièrement le RBAC — n'importe quel compte interne peut encaisser un remboursement réel sans `caisse.encaisser` | **Critique**      |
| B21          | Structures (§10.5)             | Toute agence créée via l'IHM est orpheline (`parent_id` NULL), casse la visibilité RLS pour `dg`/Siège                                  | **Critique**      |
| B25          | Crédits (§10.6)                | Un client ne peut plus jamais réemprunter sur le même produit une fois sa 1ʳᵉ demande approuvée, même après clôture                     | **Critique**      |
| B23          | Recouvrement (§10.6)           | Le second approbateur d'une radiation est introuvable pour tout acteur agence-scopé, y compris `dg`                                     | **Critique**      |
| B22          | Crédits/Remboursements (§10.5) | Un remboursement est accepté sur un contrat jamais décaissé                                                                             | Élevée            |
| B20          | KYC/Crédits (§10.5)            | Le type de pièce exigé à l'éligibilité (`piece_identite`) n'est produit par aucun parcours réel                                         | Élevée            |
| B28          | Sync offline (§10.8)           | Création de prospect hors-ligne échoue (500 masqué) pour tout agent hors de la 1ʳᵉ agence de l'IMF                                      | Élevée            |
| B29          | Sync offline (§10.8)           | `device_id` non lié à l'utilisateur : fuite de reçus entre agents d'une même IMF                                                        | Élevée            |
| B27          | Imports (§10.7)                | Policy RLS `structure_isolation` sur `import_jobs` = `USING (true)` : fuite inter-agences de l'historique des imports                   | Modérée à élevée  |
| B19          | Paramétrage/Auth (§10.3)       | `super_admin` : poser un périmètre dans le sélecteur casse la session (repli démo silencieux)                                           | Modérée           |
| B24          | Recouvrement (§10.6)           | Une relance peut être rejouée sans contrôle après la fin du cycle d'escalade                                                            | Mineure           |
| B26 (FAC-S2) | Facturation (§10.7)            | Un règlement de facture identique peut être double-soumis sans protection d'idempotence                                                 | Mineure à modérée |

(FAC-S2 n'avait pas reçu de numéro `B` dédié au moment de sa découverte
en §10.7 — renommé ici **B26** pour compléter la numérotation continue
de la campagne ; aucun changement de fond, seulement de référence.)

**Critères de sortie (§9) — évaluation finale** :

- Scénarios **nominaux** ✅ sur les deux IMF : globalement atteint, à
  l'exception des parcours non rejoués faute de temps sur IMF2 (cycle
  recouvrement complet, point 1 ci-dessus) et de l'audit UI volumétrique
  (point 2, WEB-N*).
- Scénarios **sécurité/isolation** ✅ sans exception : **non atteint**
  au sens strict — B27 est une fuite d'information confirmée (inter-
  agences, pas inter-IMF) et B29 une fuite de reçus entre agents. Les
  deux doivent être corrigées avant toute mise en production, mais
  aucune fuite **inter-IMF** n'a été trouvée nulle part dans toute la
  campagne (confirmé à nouveau et de façon consolidée au point 3
  ci-dessus) — l'isolation entre opérateurs, elle, est solide.
- §5.15/§6.3 (isolation ADR-008) : ✅ sans exception — seul domaine
  entièrement propre de la campagne (§10.9).
- Scénarios **limites** : plusieurs anomalies documentées comme
  attendues (§7) confirmées sans surprise ; quelques limites non
  rejouées faute de temps, listées domaine par domaine dans chaque
  sous-section de résultats.

**Recommandation** : ne pas mettre en production avant correction d'au
moins B30, B21, B25, B23 et B22 (impact financier ou blocage total
d'une fonctionnalité cœur de métier) ; B20, B28, B29 bloquent des
parcours réels (KYC→crédit, agent de terrain) et doivent suivre de
près ; B19, B24, B26, B27 sont des correctifs de qualité/sécurité
importants mais non bloquants pour un déploiement pilote restreint et
supervisé.
