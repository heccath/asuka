# Décisions de la phase 7 — plan ERP global

Document de décision pour la **phase 7** de [plan-erp-global.md](plan-erp-global.md)
(« Portail client et paiements mobile money »). Même format que les documents
des phases précédentes.

Date : 29/11/2026.

## Méthode

Les codes d'items du plan (`fin-B1` à `fin-B8`, `RG-Q4-CONN`, `RG-Q4-SIM`,
`fin-D10b`, `ANA-P2-8`, `ANA-P2-9`) ne sont, pour la plupart, définis
**nulle part ailleurs** dans `docs/` — recherché exhaustivement avant de
commencer (`fin-B1` et `fin-B7` ont une phrase d'élaboration dans
`plan-erp-global.md` lui-même ; les autres n'existent que comme codes bruts
dans la liste d'items de la phase). Le périmètre réel de la phase a donc été
reconstruit à partir du **critère de sortie** explicite du plan, pas des
codes eux-mêmes.

## DEC-P7-catalogue — Catalogue en ligne : les colonnes de filtrage n'existaient pas

**Constat (fin-B1)** : `products.souscription_en_ligne`/`.libre_service`
n'existaient pas (confirmé par grep sur le schéma et les migrations) —
aucun catalogue ne pouvait être filtré, par construction.

**Décision** : deux colonnes booléennes (migration 0108, défaut `false` —
un produit existant ne devient pas accidentellement souscriptible en ligne
après la migration) + route `GET /api/v1/client/products` (authentifiée,
même session que le reste du portail), qui ne renvoie que les produits
`actif` ET `souscription_en_ligne = true`. `products` est un référentiel
GLOBAL (pas de `structure_id`, RLS permissive par construction depuis la
migration 0057) : la route interroge directement le pool du portail, sans
fonction `SECURITY DEFINER` dédiée (contrairement au portefeuille/export,
qui eux portent sur des données propres au client).

## DEC-P7-simulation-session — TAEG ajouté ; simulation restée publique et hors session

**Constat (RG-Q4-SIM)** : `POST /api/v1/credits/simulate` existe déjà
(explicitement public, aucun contrôle d'auth) mais n'expose qu'un champ
`teg`, alors que `computeTeg` (teg.ts) **annualise déjà par composition** —
c'est la définition même du TAEG, pas un second calcul à faire.

**Décision** : champ `taeg` ajouté à `SimulateResult`, même valeur que
`teg` (pas un second calcul — un consommateur attendant la terminologie
UMOA/CEMAC la plus répandue lit la même donnée). **Délibérément laissé
public et hors session client** : un prospect non encore inscrit doit
pouvoir simuler avant de s'engager (cas d'usage réel du formulaire
d'accroche), et rattacher cette route à une session OTP la rendrait
inutilisable pour ce cas — aucune donnée personnelle n'y transite.

## DEC-P7-demande-client — Dépôt de demande de crédit par le client lui-même

**Constat (fin-B4)** : `submitApplication` (credits/service.ts) n'était
accessible qu'au back-office (`POST /api/v1/credits/applications`, jeton
interne + `credits.creer`) — **aucune route** ne permettait au client de
déposer SA propre demande depuis sa session OTP. De plus, `submitApplication`
ne faisait **aucun** contrôle AML (`requireNotFrozen` n'était appelé qu'au
décaissement) ni **aucun** contrôle de doublon (un client pouvait avoir N
demandes actives en parallèle sur le même produit).

**Décision** :

- `requireNotFrozen` + un contrôle de doublon (une demande déjà
  `soumise`/`en_evaluation`/`en_comite`/`approuvee` sur le MÊME produit → 409)
  ajoutés directement dans `submitApplication`, donc appliqués IDENTIQUEMENT
  au guichet et au self-service — rien n'est dupliqué ni affaibli pour un
  canal.
- `POST /api/v1/client/applications` appelle `submitApplication` **directement**
  depuis le contrôleur du portail, sans passer par aucune fonction `SECURITY
DEFINER` intermédiaire. Vérifié empiriquement (pas seulement supposé) :
  `getDb()`/`getPrisma()` (db/context.ts) retombent sur `getRequestPool()`
  quand aucune transaction `requestContext` n'est posée — ce qui est
  TOUJOURS le cas pour le portail client (il ne passe jamais par le
  middleware tenant, voir l'en-tête de client-portal.controller.ts). Les
  connexions de ce pool ne posent jamais `app_set_current_structure()`, donc
  les policies RLS restent en mode « non restreint » (règle documentée dans
  la migration 0057) — sans danger ici puisque chaque requête de
  `submitApplication` est déjà filtrée par `clientId`/`productId` explicites,
  jamais une lecture large.

## DEC-P7-suivi-dossier — Portefeuille étendu aux demandes en instruction

**Constat (fin-B5)** : `app_client_portfolio` (SECURITY DEFINER, migration
0023/0102) ne renvoyait que les CONTRATS déjà octroyés — un client ne
pouvait pas suivre une demande encore en instruction.

**Décision** : clé `applications` ajoutée (migration 0109), qui exclut les
demandes déjà rattachées à un contrat (`contracts.application_id`) — elles
restent visibles via la clé `contracts` existante, jamais doublées.

## DEC-P7-piece-controle — Dépôt de pièce par le client, type et taille contrôlés

**Constat (fin-B6)** : aucune route du portail ne permettait au client de
déposer une pièce ; côté back-office, `addClientDocument` ne validait ni le
type ni la taille du fichier — `storage_ref` était un simple texte.

**Décision** : `client_documents.mime_type`/`.size_bytes` (migration 0108,
facultatifs — ne cassent aucun appelant existant qui ne les passe pas) +
validation dans `addClientDocument` dès qu'ils sont transmis (`image/jpeg`,
`image/png`, `application/pdf` ; 5 Mo maximum — généreux pour une photo de
pièce d'identité, sans autoriser un fichier arbitraire). Rendus
**obligatoires** côté route self-service (`POST /api/v1/client/documents`),
seul point d'entrée qui les impose.

## DEC-P7-notif-preference — Préférence de canal, et événements crédit enfin notifiés

**Constat** : aucun champ de préférence n'existait (ni sur `clients` ni sur
`users`) ; surtout, **aucun événement crédit** (décision, décaissement) ne
déclenchait de notification — ni en dev-stub ni réellement — confirmé par
grep (`sendNotification` jamais appelé depuis `credits/service.ts` ni
`repayments/service.ts`).

**Décision** : `clients.notification_channel` (`sms` | `email` | `les_deux`,
défaut `sms` — comportement historique inchangé par défaut). Nouveau
helper partagé `common/notify-client.ts` (`notifyClient`), qui lit la
préférence et envoie sur le ou les canaux choisis, silencieusement (log,
pas d'exception) si le contact du canal est absent — un événement métier ne
doit jamais échouer parce que sa notification n'a pas pu partir. Branché à
`decideApplication` (décision) et `disburseCredit` (décaissement).
**Délibérément NON branché** sur les campagnes de relance
(`campaigns/service.ts`) : leur channel est un choix EXPLICITE de
l'administrateur pour toute une diffusion (raisons opérationnelles, ex.
coût), un concept différent d'une préférence individuelle — les forcer à
respecter la préférence de chaque destinataire contredirait cet usage
voulu.

## DEC-P7-mobile-money — Webhook, idempotence stricte, rapprochement via transit_accounts

**Constat (fin-B7, ANA-P1-3, REC-flux-mobile-money)** : `integrations/*`
ne faisait que CONFIGURER un fournisseur (catalogue, clés chiffrées, cycle
sandbox → testé → actif) — **aucune route** ne recevait de paiement,
**aucune idempotence**, et `transit_accounts` (table scaffold depuis la
migration 0001) n'était **jamais** alimentée par aucun code applicatif.

**Décision** :

- `mobile_money_payments` (migration 0108), contrainte **UNIQUE**
  `(provider, provider_transaction_id)` — l'idempotence est tranchée par
  cette contrainte, PAS par une lecture préalable (qui laisserait une
  fenêtre de course entre deux webhooks concurrents envoyés par le même
  fournisseur). `INSERT ... ON CONFLICT DO NOTHING` : 0 ligne retournée =
  doublon détecté, aucun effet de bord répété.
- Nouveau module `mobile-money/` : `POST /api/v1/mobile-money/webhook`
  (**public**, comme le portail client — un fournisseur n'a pas de jeton
  interne), répond toujours 200 (même quand le rapprochement échoue derrière)
  pour ne jamais déclencher un orage de nouvelles tentatives côté fournisseur
  pour une erreur qui ne se résoudra pas au prochain essai identique.
- Rapprochement : argent reçu → compte « transit » par fournisseur
  (find-or-create, balance incrémentée) → tentative d'application sur le
  contrat identifié par son numéro (`recordRepayment`, canal `mobile_money`)
  → si réussie, balance décrémentée et paiement marqué `rapproché` ; si le
  contrat est inconnu (404) ou dans un état qui refuse le remboursement
  (soldé, contentieux...), le paiement reste `reçu` — l'argent reste visible
  en transit pour un traitement manuel, **jamais perdu silencieusement**.
- **Piège évité, documenté dans le code** : `RecordRepaymentInput.clientUuid`
  sert une idempotence HORS-LIGNE différente (jeton généré par l'app mobile
  par tentative, `uq_repayments_client_uuid`) — y passer l'id du client lui-
  même aurait fait échouer toute réconciliation suivante du même client avec
  une erreur de contrainte sans rapport. Laissé `undefined` : l'idempotence
  webhook est déjà garantie par la contrainte dédiée ci-dessus.
- Acteur système pour `recordRepayment.requestedBy` (FK `users.id`, pas de
  session réelle pour un webhook) : trouvé-ou-créé à la volée
  (`systeme.mobile-money@asuka.internal`, `status = 'desactive'`, hash de
  mot de passe aléatoire jamais distribué) plutôt que supposé seedé par la
  migration — un `TRUNCATE ... CASCADE` sur `users` (tests, voir
  `db/operator-fixtures.ts`) l'aurait fait disparaître sans que le service
  puisse s'en remettre.
- Testé : réconciliation réussie, idempotence stricte (deux webhooks
  identiques → une ligne, un remboursement), contrat inconnu (404), contrat
  déjà soldé (paiement reste en transit).

## DEC-P7-profil — Modification de profil ; mandataire confirmé hors périmètre

**Constat (fin-B8)** : aucune route de modification de profil n'existait.
Le « mandataire » (délégation à un tiers) n'apparaît dans AUCUN schéma ni
code — recherché explicitement (`mandataire` dans `apps/api/src`) — mais
**déjà explicitement écarté du périmètre actuel** par un document de
décision produit préexistant (`docs/plan-rg-decisions.md` : « Pas de
délégation / mandataire... dans le portail », l'accès au guichet restant la
voie prévue pour ce besoin).

**Décision** :

- `PATCH /api/v1/client/me` : nom/e-mail modifiables **librement**, sans
  OTP — ils ne sont pas l'identifiant de connexion.
- Changement de **téléphone** (identifiant de connexion) : flux séparé en
  deux étapes, `POST /me/phone/request` (envoie un code AU NOUVEAU numéro,
  pas à l'ancien — le client doit prouver qu'il contrôle le nouveau numéro
  avant qu'il ne devienne son identifiant) puis `POST /me/phone/confirm`.
  `client_otps.target` (migration 0110) mémorise le numéro CIBLE du code :
  sans cette colonne, confirmer aurait appliqué le code le plus récent du
  client à n'importe quel numéro soumis en confirmation, pas seulement
  celui pour lequel il a réellement été envoyé — faille évitée par
  construction, pas par un contrôle ajouté après coup.
- Unicité du numéro vérifiée à la fois en amont (erreur claire dès la
  demande) et en dernier recours par la contrainte `clients_phone_key`
  (course entre deux demandes concurrentes sur le même numéro).
- **Mandataire : non implémenté, décision produit déjà prise avant cette
  phase** — confirmé toujours d'actualité, pas re-tranché ici. Rien à
  construire sans une décision sur qui peut être mandataire, quelles
  actions lui sont permises, et comment son identité est vérifiée.
- `POST auth/logout-all` : déjà présent et testé depuis une phase
  antérieure, reconfirmé fonctionnel.

## Hors périmètre de cette phase, documenté (audité, pas corrigé)

- **`fin-D10b`, `ANA-P2-8`, `ANA-P2-9`** : codes génériques introuvables
  ailleurs dans `docs/` — aucune élaboration à retrouver, aucun
  comportement observable à leur rattacher avec certitude. Non traités
  faute d'une définition à vérifier (inventer un périmètre serait pire que
  ne rien faire).
- **Dépôt de fichier réel (octet-stream).** Comme pour les pièces KYC
  existantes, ce chantier contrôle `storageRef`/`mimeType`/`sizeBytes` —
  l'upload du FICHIER lui-même (vers un stockage objet) reste hors du
  périmètre applicatif de ce dépôt, cohérent avec l'architecture déjà en
  place avant cette phase.
- **Dépôt mobile money de l'autre sens (versement vers une épargne).**
  Le webhook rapproche aujourd'hui uniquement vers un CONTRAT (remboursement
  de crédit) — le cas d'un versement mobile money sur un compte épargne
  n'a pas été construit, faute d'un besoin explicite dans le critère de
  sortie (qui ne mentionne que la réconciliation, pas le produit visé) ;
  extension naturelle si un besoin réel se présente.

## Validation

`yarn lint`, `yarn typecheck`, `yarn build` passent. `yarn workspace @repo/api
test` : 49 fichiers, 416 tests, tous verts (17 nouveaux tests pour cette
phase : catalogue, demande self-service + doublon, portefeuille étendu,
upload de pièce, TAEG, préférence de notification ×4, webhook mobile money
×4, profil/téléphone ×3). Migrations 0108 à 0110 appliquées sur `asuka`
(dev) et `asuka_test`.
