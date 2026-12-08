# Décisions de la phase 5 — plan ERP global

Document de décision pour la **phase 5** de [plan-erp-global.md](plan-erp-global.md)
(« Fonctions métier cœur »). Même format que les documents des phases
précédentes.

Date : 29/11/2026.

## Méthode

Contrairement aux phases précédentes (lecture de code + tests automatisés), cette
phase exigeait explicitement une vérification **dans un navigateur** (critère de
sortie : « chaque écran D1 à D9 vérifié »). Les serveurs de développement ont été
démarrés (`apps/api` sur 4004, `apps/web` sur 3004) et chaque écran `/bo/*` a été
ouvert avec une session réelle (`admin@asuka.test`), pas en mode démo.

**Prérequis d'environnement, réglé avant de commencer** : `apps/api/.env` (gitignoré,
local) pointait sur `localhost:5432/asuka` — port sur lequel rien n'écoute sur ce
poste (confirmé, `netstat`). Le conteneur Docker réellement disponible
(`asuka-postgres`) sert déjà une base `asuka` sur le port hôte 5433. Repointé
`DATABASE_URL`/`APP_DATABASE_URL` dessus pour pouvoir développer et vérifier dans le
navigateur. **Le vrai correctif (F2, plan-finalisation.md phase F) reste à faire en
phase 9** : soit un service `db` dans `docker-compose.dev.yml`, soit documenter
clairement cette base comme la base de développement de référence.

## DEC-P5-dashboard — Le tableau de bord et le reporting consolidé étaient cassés pour TOUT utilisateur réel

**Constat, le plus grave trouvé cette phase** : `/bo` (tableau de bord) et l'onglet
« Consolidé » de `/bo/reporting` affichaient **« Indicateurs indisponibles »** et des
zéros partout, pour N'IMPORTE QUEL compte réel — pas seulement en développement. Les
appels réseau réussissaient (200, données correctes), mais `apps/web/src/lib/
reporting.ts` déclarait `ApiConsolidated.lines`, alors que l'API renvoie
`report.byStructure` (`apps/api/src/reporting/service.ts:188`). `c.lines.map(...)`
levait un `TypeError` (`lines` est `undefined`), que le composant attrapait comme une
erreur réseau générique et traitait comme « API indisponible » — repli sur zéro pour
TOUT le tableau de bord, pas seulement la ventilation par agence.

**Décision** : corrigé le type et les deux usages (`apps/web/src/app/bo/page.tsx`,
`apps/web/src/app/bo/reporting/page.tsx`) pour lire `byStructure`. Ajouté les champs
`totals.encoursPerClient` et `alerts` au type, présents côté serveur mais absents côté
client.

**Pourquoi ce n'était pas détecté avant** : aucun test web n'exerçait ce chemin avec
des données API réelles (les tests unitaires du web ne frappent pas l'API ; les tests
d'intégration de l'API ne vérifient pas le rendu du client). C'est précisément le
risque que `fin-D-verif` (vérification au navigateur) est censé couvrir — un bug que
ni `yarn lint`, ni `yarn typecheck`, ni la suite API ne pouvaient voir.

## DEC-P5-tontine-format — Affichage à zéro pour des montants réels (petite échelle)

**Constat** : le détail d'une tontine affichait « 0 M FCFA » pour un pot de 40 000 FCFA
réel. `TontineDetailModal.tsx` formatait systématiquement en millions
(`(v/1_000_000).toLocaleString(...)`), ce qui arrondit tout montant sous ~50 000 FCFA à
zéro. Adapté à un jeu de démonstration (montants en centaines de milliers), pas à une
tontine pilote réelle à 20 000 FCFA la cotisation.

**Décision** : utilisé le formateur FCFA déjà présent dans le même fichier (`fcfa()`)
pour ces deux indicateurs plutôt que `millions()` — supprimé (mort après ce
changement). Le panneau de démonstration (`TontineDemoPanel.tsx`) garde `millions()` :
ses montants de démonstration sont déjà à l'échelle du million, et ce n'est pas le
chemin nominal.

## DEC-P5-roles-count — « Rôles disponibles » affichait 0 au premier chargement

**Constat** : `/bo/utilisateurs` affichait « Rôles disponibles : 0 » à l'arrivée sur la
page, alors que 8 rôles métier (visibles dans le tableau des membres de l'équipe)
existent. `fetchRoles()` n'était appelé que paresseusement, à l'ouverture de la modale
« Nouvel utilisateur » — jamais au chargement de la page elle-même.

**Décision** : `apps/web/src/app/bo/utilisateurs/page.tsx` — appel ajouté dans le
`useEffect` de chargement initial, avec échec silencieux (le compteur reste à 0, la
modale retente l'appel) plutôt que de bloquer l'affichage de la liste d'utilisateurs
sur un échec de cet appel secondaire.

## DEC-P5-siege-dup — Le seed du siège n'était pas réellement idempotent

**Constat** : `/bo` et `/bo/reporting` levaient un avertissement React (« Encountered
two children with the same key... Siège ») — la base de développement contenait DEUX
lignes `structures` identiques nommées « Siège ». `structures` n'a AUCUNE contrainte
unique sur `(type, name)` : `INSERT ... ON CONFLICT DO NOTHING` (seed
`0007_rbac_operateur.sql`) n'avait donc rien à quoi s'opposer — chaque replay du seed
sur une base déjà seedée insérait un second siège.

**Décision** : remplacé par `INSERT ... SELECT ... WHERE NOT EXISTS (SELECT 1 FROM
structures WHERE type = 'siege')` — idempotent sans ajouter de contrainte (une
contrainte unique est un chantier à part : il faudrait d'abord vérifier qu'aucune
installation réelle n'a légitimement deux structures de type `siege`, ce qui n'a pas
été fait ici). Doublon de la base de développement locale nettoyé manuellement (pas un
changement de code).

## DEC-P5-d7-rules — Les règles métier (D7) ne gouvernaient rien : branchées

**Constat** : la table, l'API et l'écran des règles métier (`business_rules`, D7)
existaient et fonctionnaient depuis la phase 1, mais **aucun service consommateur ne
les lisait** — `getRuleValue()` n'avait aucun appelant. Changer une règle dans
`/bo/parametrage` ne changeait concrètement rien.

**Décision** : branché les quatre clés qui s'y prêtaient sans ambiguïté, chacune
testée (voir plus bas) :

- **`caisse.plafond_operation`** (`apps/api/src/cash/service.ts`,
  `recordCashOperation`) — arbitrage `op_cap` / règle : la colonne
  `cash_registers.op_cap`, quand elle est configurée (> 0), prévaut (comportement
  historique inchangé, zéro régression sur les caisses déjà paramétrées). Sans elle
  (0, valeur par défaut), **aucun plafond ne s'appliquait jamais** — la règle comble ce
  trou plutôt que d'exiger un `op_cap` sur chaque caisse.
- **`epargne.plafond_retrait`** (`apps/api/src/savings/service.ts`,
  `withdrawFromAccount`) — plafond par opération et/ou journalier, **distinct** du
  plafond de caisse : rejeté net (400) plutôt qu'en double validation, faute d'un flux
  de validation établi pour les canaux hors guichet (virement, mobile money). Avant ce
  branchement, un retrait hors guichet n'avait **aucun** plafond possible, même
  configuré.
- **`recouvrement.escalade`** (`apps/api/src/collections/service.ts`,
  `runArrearsScan`) — portée **globale uniquement** : le scan traite tout le
  portefeuille en une seule requête SQL (`VALUES` construit dynamiquement depuis la
  règle plutôt qu'une constante figée au chargement du module) ; une portée par
  agence/produit exigerait de résoudre la règle PAR échéance, hors budget de ce
  branchement — documenté comme limitation, pas silencieusement ignoré.
- **`credit.reechelonnements_max`** (`apps/api/src/repayments/service.ts`,
  `requestRescheduling`) — remplace la limite « 1 » codée en dur ; portée produit sinon
  globale, comme le catalogue le prévoit.

**Délibérément NON branché, documenté** : **`credit.seuils_delegation`**. Son rôle
(« pour ce montant, quel rôle DEVRAIT décider ») chevauche `role_delegations` +
`assertWithinDelegation` (phase 4 : « ce rôle PEUT-IL décider jusqu'à ce montant »),
déjà le mécanisme d'application testé et utilisé par `decideApplication`. Les deux
n'ont jamais été réconciliés par une décision produit ; les brancher ensemble risquait
une double contrainte potentiellement contradictoire sans arbitrage clair. Laissé en
l'état — question ouverte, pas un oubli.

**Testé** : un test par branchement (`cash/registers.test.ts`, `savings/savings.test.ts`,
`collections/arrears.test.ts`, `repayments/moratorium.test.ts`), chacun prouvant
qu'une règle ACTIVE change réellement le comportement (pas seulement que la valeur par
défaut du catalogue continue de s'appliquer, déjà couvert par `rules/rules.test.ts`
depuis la phase 1).

## DEC-P5-scheduler-screen — Écran des exécutions planifiées (D3)

**Constat** : `GET /api/v1/scheduler/runs` existait (traces des tâches planifiées —
scan des impayés, intérêts d'épargne, provisions, etc.) sans aucun client web — le
seul moyen de vérifier que le planificateur tournait était une requête SQL directe.

**Décision** : nouveau composant en lecture seule
(`apps/web/src/components/parametrage/SchedulerRunsPanel.tsx`,
`apps/web/src/lib/scheduler.ts`), ajouté à `/bo/parametrage` (même gate
`parametrage.lire` que l'API, pas de nouvelle route de menu — réutilise la page déjà
visible par les rôles concernés). Lecture seule : aucune action de relance depuis
l'écran, volontairement — ce n'est pas le lieu pour forcer une exécution hors
planification.

## DEC-P5-d9-snapshot — Versionnage produit : pinning déjà en place, `getProductSnapshot` resté hors périmètre

**Investigué** : `fin-D1`/`fin-D9` signalaient `getProductSnapshot` comme « non
utilisé ». Vérifié : `contracts.params_snapshot` et `loan_applications.product_version`
existent et SONT alimentés à la création du contrat
(`apps/api/src/credits/service.ts:722`, `createContractAndSchedule`) — un changement de
taux après coup ne modifie donc PAS un contrat déjà créé, pour les champs copiés dans
ce snapshot. `getProductSnapshot()` (qui lit `product_versions`, la table d'HISTORIQUE
complète, différente du snapshot JSON pinné) n'est en revanche appelé que par l'écran
d'historique/comparaison de version (`products.controller.ts`), jamais par un calcul
métier.

**Non tranché, faute de temps pour un audit complet** : reste à vérifier si une
demande qui change de statut (évaluation, décision) entre deux dates lit les
paramètres LIVE du produit (`getProductParam`) ou ceux figés à sa propre soumission —
risque réel mais non confirmé comme un bug (contrairement au tableau de bord). Un futur
passage doit tracer chaque appel à `getProductParam` depuis `credits/service.ts` et
déterminer, pour chacun, s'il s'applique à une DEMANDE pas encore décidée (où lire le
LIVE est défendable) ou à un CONTRAT déjà émis (où ce serait le bug que D9 décrit).

## Hors périmètre de cette phase, documenté (audité, pas corrigé)

- **D5 — lettrage manuel d'une ligne de relevé bancaire.** Vérifié : seul le
  rapprochement AUTOMATIQUE (`POST bank-statements/:id/reconcile`) existe, côté API et
  écran (`BankTab.tsx`). Pas de garde-fou de conception claire (un seul rapprochement
  possible par ligne ? partiel ? quelles lignes de journal sont éligibles ?) — relève
  d'une décision produit, pas d'une correction ponctuelle.
- **D5 — motif de contre-passation stocké dans la donnée (pas seulement l'audit).**
  Non vérifié dans cette passe.
- **D6 — réception d'un transfert de caisse côté destinataire ; procès-verbal de
  clôture en PDF (pas seulement en texte).** Non vérifiés dans cette passe — tous deux
  exigent un travail de rendu (génération de PDF) hors du périmètre « vérification
  d'écran » de cette phase.
- **D8 — e-mails des rapports programmés.** Non vérifié : l'écran
  `/bo/reporting` → « Rapports programmés » existe, l'envoi effectif par e-mail n'a pas
  été tracé dans cette passe.
- **Règles de paramétrage branchées : seuils de délégation crédit.** Voir
  DEC-P5-d7-rules — délibérément non branché.

## Validation

`yarn lint`, `yarn typecheck`, `yarn build` passent. `yarn workspace @repo/api test` :
47 fichiers, 391 tests, tous verts (4 nouveaux tests pour le branchement des règles).
Vérification au navigateur : `/bo`, `/bo/reporting`, `/bo/demandes`, `/bo/credits`,
`/bo/remboursements`, `/bo/epargne`, `/bo/tontines`, `/bo/caisse`,
`/bo/comptabilite`, `/bo/groupes`, `/bo/recouvrement`, `/bo/parametrage`,
`/bo/agences` (création d'agence testée de bout en bout), `/bo/utilisateurs`,
`/bo/imports`, `/bo/integrations`, `/bo/campagnes`, `/bo/facturation`,
`/bo/sauvegardes`, `/bo/prospects`, `/bo/clients`, `/bo/notifications`, `/bo/portail`
— tous chargent des données réelles sans repli démo sur le chemin nominal, à
l'exception des deux champs tontine explicitement signalés « non exposé par l'API ».
`yarn workspace @repo/web test` reste à l'incident déjà noté en phase 1 (5 fichiers /
25 tests en échec sur `window.localStorage`, traitement en phase 9).
