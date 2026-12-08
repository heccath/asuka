# Décisions de la phase 8 — plan ERP global

Document de décision pour la **phase 8** de [plan-erp-global.md](plan-erp-global.md)
(« Applications terrain et synchronisation »). Même format que les
documents des phases précédentes.

Date : 29/11/2026.

## Méthode

Les codes `fin-E1` à `fin-E5` ne sont pas élaborés dans `docs/plan-erp-
global.md` lui-même, mais correspondent EXACTEMENT (même ordre, même
périmètre) à la « Phase E — Applications Flutter (P1) » de
`docs/plan-finalisation.md` (lignes 430-447), qui en donne la définition
complète. `ANA-P3-18` n'a été retrouvé nulle part dans `docs/` — traité
comme non défini (voir « Hors périmètre »).

**Contrainte d'environnement déterminante pour cette phase** : aucun
outillage Flutter/Dart n'est disponible dans cet environnement (`flutter`
et `dart` absents du PATH, vérifié avant de commencer). Toute modification
du code Dart des trois applications (`apps/mobile_agent`,
`apps/mobile_client`, `apps/desktop_operator`) ou de `packages/offline_sync`
aurait donc été NON VÉRIFIABLE (ni compilation, ni test). Le périmètre de
cette phase a été borné en conséquence : tout ce qui est en TypeScript/Node
(vérifiable par `yarn typecheck`/`yarn test`) a été implémenté ; tout ce qui
exigerait de modifier ou d'exécuter du Dart a été audité et documenté, pas
deviné à l'aveugle.

## DEC-P8-contrat-sync — L'API de synchronisation n'avait AUCUNE implémentation réelle

**Constat (fin-E1/fin-E2), le plus important de cette phase** : le
protocole de synchronisation hors-ligne (`packages/api-contracts/openapi/
sync.yaml`) est intégralement spécifié, et le client Dart
(`packages/offline_sync`) l'implémente et le TESTE déjà — mais uniquement
contre un mock Node (`packages/api-contracts/mock/mock-sync.mjs`). Côté
NestJS, **aucun module `sync` n'existait** : confirmé par recherche
exhaustive (`find apps/api/src -iname "*sync*"` ne renvoyait rien,
`app.module.ts` n'enregistrait aucun `SyncModule`). `sync_queue` (table
existant depuis la migration 0001, avec sa contrainte `UNIQUE(entity_uuid)`
déjà en place) n'était alimentée par aucun code applicatif.

**Décision** : nouveau module `apps/api/src/sync/` (`SyncController` +
`service.ts`), implémentant RÉELLEMENT les 4 routes du contrat
(`POST /sync/push`, `POST /sync/ack`, `GET /sync/pull`,
`GET /sync/catalog/{type}`), avec les mêmes formes de réponse JSON que le
mock (vérifié champ par champ contre `mock-sync.mjs` ET contre le parsing
du client Dart `http_sync_api.dart`/`sync_models.dart`, pour qu'un
basculement du mock vers ce vrai serveur soit transparent côté app). Réservé
aux comptes INTERNES (`req.auth`, même jeton que toute route interne) —
le portail client (mobile_client) utilise un jeton complètement différent
(`cid`+`jti`), voir DEC-P8-mobile-client ci-dessous.

**Idempotence** : garantie par la contrainte `UNIQUE(entity_uuid)` déjà
présente sur `sync_queue` — `INSERT ... ON CONFLICT (entity_uuid) DO
NOTHING`, jamais une lecture préalable qui laisserait une fenêtre de course
entre deux envois concurrents du même appareil (le scénario RÉEL visé :
reprise réseau après coupure, l'appareil renvoie le même lot). Testé :
le même `client_uuid` repoussé deux fois ne crée ni un second client, ni un
second remboursement — le même reçu définitif est renvoyé tel quel.

**Reçu définitif `R-YYYYMMDD-NNNN`** : avant cette phase, ce format
n'existait QUE côté client Dart (et son mock) — le serveur réel
(`cash/service.ts`, `nextReceiptNo`) générait un simple entier séquentiel
sans le préfixe documenté. Implémenté côté serveur pour CE protocole
spécifiquement (séquence par appareil et par jour, comme le mock) — n'a
PAS touché `cash/service.ts`, dont le format existant est utilisé par
d'autres écrans/flux déjà en production et sort du périmètre de cette
phase.

## DEC-P8-portee-bornee — Seuls 3 (entity_type, payload) sur 5 sont réellement appliqués

**Constat** : le payload de chaque `entity_type` est délibérément un
`object` libre dans le contrat OpenAPI (pas de schéma par type) — en
pratique, chaque payload réel observé dans le code Dart des trois
applications (`agent_repository.dart`, `client_repository.dart`,
`desktop_repository.dart`) porte des identités AMBIGUËS pour certains
cas : pas de compte d'épargne identifié pour un dépôt (`savings_txn`), pas
de caisse identifiée pour une opération desktop (`cash_op`, qui sert AUSSI,
de façon surprenante, à l'archivage d'un rapport hors-ligne —
`report_run`/`generer_hors_ligne` dans le même entity_type).

**Décision, pour ne jamais deviner un mapping dont une erreur silencieuse
coûterait de l'argent réel** :

- **`prospect`** → `registerProspect` (kyc/service.ts). Limitation
  documentée : le formulaire terrain ne saisit qu'un `nom` complet (pas de
  prénom distinct) — tout porté sur `lastName`, `firstName` vide.
- **`collection_action`** → `executeCollectionAction` (collections/
  service.ts), rattachée au DERNIER impayé actif du client (le payload ne
  porte pas d'`arrear_id` — résolu par `days_overdue` décroissant parmi les
  impayés non régularisés du client).
- **`repayment` avec `payload.type === 'echeance'`** → `recordRepayment`
  (repayments/service.ts), résolution du contrat par son numéro
  (`reference_contrat`) — EXACTEMENT le patron déjà construit et testé en
  phase 7 pour le webhook mobile money (même fonction, même garde-fou
  d'idempotence réutilisé via `clientUuid`, cette fois correctement : ici
  c'est bien un jeton d'idempotence PAR TENTATIVE, pas l'id du client — voir
  l'erreur évitée documentée dans decisions-phase7.md DEC-P7-mobile-money).
  C'est le scénario EXACT du critère de sortie de la phase (« un
  encaissement fait hors-ligne sur le mobile agent se synchronise, produit
  l'écriture comptable correcte et le reçu définitif, sans doublon après une
  reprise réseau ») — testé mot pour mot.
- **Tout le reste** (`repayment` type épargne/tontine, `savings_txn`,
  `cash_op`) → **`rejetee`** avec un message explicite
  (`NOT_IMPLEMENTED`, « saisie au back-office requise »). Choix délibéré :
  `rejetee` est un statut TERMINAL côté client (`sync_queue.dart` le sort de
  la file et notifie l'agent) — l'opération n'est donc jamais perdue
  silencieusement, elle redevient visible pour un traitement manuel, ce qui
  est le comportement le plus honnête disponible dans le contrat existant
  (qui n'a pas de 4ᵉ statut « en attente » côté réponse de push).

## DEC-P8-mobile-client — Le portail client self-service ne peut pas passer par ce protocole générique sans décision d'architecture

**Constat** : `mobile_client` (espace client, pas un compte interne) pousse
aussi des opérations via le MÊME protocole générique (`SyncEntityType.
cashOp`/`repayment`/`savingsTxn`), mais son payload de paiement
(`PaiementClient.toJson()`) ne porte AUCUNE identité de client — l'identité
devrait venir du jeton d'authentification. Or le portail client
(`client-tokens.ts`, claims `cid`+`jti`) est un système de jetons
ENTIÈREMENT DIFFÉRENT du jeton interne (`req.auth.sub`) que `SyncController`
exige. Le contrat OpenAPI de `sync.yaml` ne précise pas comment ces deux
mondes d'authentification coexistent sur les mêmes routes `/sync/*`.

**Décision : non implémenté, documenté comme un vrai gap d'architecture**
— pas une simple tâche de code. Avant de câbler `mobile_client` sur
`/sync/*`, il faut une décision explicite : soit un second contrôleur sous
`/api/v1/client/sync/*` acceptant le jeton client-portail, soit une
détection de type de jeton dans `SyncController` lui-même. Inventer l'un ou
l'autre sans trancher aurait un coût de refonte si le choix s'avère mauvais.
Le portail client dispose déjà, depuis la phase 7, de ses propres routes
dédiées pour les paiements (mobile money, webhook) et les demandes — ce
chantier reste donc fonctionnellement couvert par un autre chemin, pas
bloqué.

## DEC-P8-check-openapi — Le garde-fou CI `drift:api` ne vérifiait RIEN

**Constat** : `scripts/check-openapi.mjs` cherchait
`packages/api-contracts/openapi.yaml` — un chemin qui n'a JAMAIS existé (le
spec réel est à `packages/api-contracts/openapi/sync.yaml`). Le script
sortait donc toujours en succès silencieux (`existsSync` faux → `exit 0`),
et même s'il avait trouvé le fichier, sa « vérification » ne faisait que
compter des lignes ressemblant à des routes — jamais de comparaison
réelle contre le code. `yarn drift:api`, exécuté en CI (job `quality`,
étape « Drift checks »), ne bloquait donc JAMAIS rien.

**Décision** : script réécrit pour pointer sur le vrai chemin ET comparer
RÉELLEMENT chaque route déclarée dans `sync.yaml` (`paths:`) contre les
décorateurs `@Get`/`@Post` de `SyncController` — échec explicite (exit 1)
si une route documentée n'a pas son pendant dans le code. Portée
VOLONTAIREMENT restreinte au contrat de synchronisation (c'est tout ce que
`packages/api-contracts` documente — pas les ~190 routes des ~25 autres
contrôleurs de l'API, qui n'ont jamais été dans son périmètre).

## Hors périmètre de cette phase, documenté (audité, pas corrigé)

- **Génération d'un client Dart depuis l'OpenAPI** (fin-E1). Le client
  existant (`packages/offline_sync/lib/src/sync/http_sync_api.dart`) est
  écrit à la main, mais RÉEL, TESTÉ, et exactement aligné sur le contrat
  (vérifié champ par champ pendant cette phase). Introduire un pipeline de
  génération Dart (openapi-generator ou équivalent) serait un chantier
  d'outillage à part, pour un bénéfice net négatif ici : remplacer un code
  qui fonctionne et dont le contrat vient d'être honoré côté serveur, sans
  pouvoir vérifier le résultat (pas d'outillage Flutter dans cet
  environnement).
- **Recette terrain des trois applications** (fin-E3/E4/E5, critère de
  sortie explicite « applications ... passées en recette terrain »). Exige
  des appareils physiques et des utilisateurs réels — strictement hors de
  portée d'une session sans accès matériel. Les trois applications ont du
  code réel (pas des squelettes) et des suites de tests Dart déjà en place
  (`agent_test.dart`, `client_test.dart`, `desktop_test.dart`,
  `offline_sync_test.dart`) — aucune de ces suites n'a pu être exécutée ici
  (pas d'outillage Flutter), donc aucune garantie nouvelle n'a été ajoutée
  sur leur état actuel, seulement constaté qu'elles existent et sont
  substantielles.
- **Store hors-ligne persistant et chiffré (Drift+SQLCipher)** pour la
  consultation épargne/tontine. La LOGIQUE applicative (lecture du cache
  après `pull`, affichage solde/cotisations) est déjà réelle et testée
  (`ClientRepository.positions()`, test SPF-T8) — mais le store sous-jacent
  (`MemorySyncStore`) est en mémoire, perdu au redémarrage de l'app. Le
  remplacement par un store persistant chiffré est un TODO déjà documenté
  dans le code Dart lui-même (`agent_di.dart`, `main.dart`,
  `sync_store.dart`) — travail natif/plateforme qu'il serait irresponsable
  d'entreprendre sans pouvoir le compiler ni le tester.
- **CI Flutter** (`flutter test` pour les 3 apps + `offline_sync`). Non
  ajouté à `.github/workflows/ci.yml` : sans outillage Flutter local, il
  est impossible de savoir si ces suites passent AUJOURD'HUI — ajouter un
  gate CI sur un état non vérifié risquerait d'introduire un rouge
  immédiat sans pouvoir le diagnostiquer. Décision : laisser à une session
  disposant du SDK Flutter.
- **`ANA-P3-18`**. Introuvable ailleurs dans `docs/` — aucune élaboration à
  retrouver, aucun comportement observable à lui rattacher avec certitude.

## Validation

`yarn lint`, `yarn typecheck`, `yarn build` passent. `yarn workspace
@repo/api test` : 50 fichiers, 425 tests, tous verts (9 nouveaux tests pour
cette phase : prospect hors-ligne, idempotence stricte, relance terrain,
encaissement hors-ligne d'échéance avec reprise réseau, type non pris en
charge, opération invalide, catalogue produit, catalogue devise toujours
vide, pull des reçus non acquittés). `node scripts/check-openapi.mjs`
(= `yarn drift:api`) vérifie désormais réellement les 4 routes du contrat
de synchronisation contre `SyncController` et échoue si l'une manque.
Migrations 0111 appliquée sur `asuka` (dev) et `asuka_test`.
