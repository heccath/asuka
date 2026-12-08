# Plan de finalisation — de ~69 % à une application totalement fonctionnelle

**Rédigé le 2026-11-20** à partir d'un audit du code (pas seulement des documents de suivi,
qui marquent presque tout comme fait). Complète `etat-systeme.md` (état du système),
`plan-conformite.md` (écarts de conformité) et `backlog.md` (historique des sprints).

> **Révision du 2026-11-21.** Un audit du code métier (produits, crédits, épargne,
> tontines, groupes, caisse, recouvrement, comptabilité) a montré que le back-office est
> moins avancé qu'estimé : 97 routes API sur 175 n'ont aucun appel côté web, et plusieurs
> cycles de vie sont incomplets. La phase D est réécrite en conséquence (§ Phase D) et
> l'avancement global passe de ~65 % à ~59 %. **Mise à jour du 2026-11-21 (soir)** : les
> chantiers D1 à D9 et D10a/c/d sont livrés (API 328 tests verts, web 92) : avancement global
> réévalué à ~69 %, avec la réserve que les écrans n'ont pas été vérifiés dans un navigateur.

> **Méthode des pourcentages.** Estimation pondérée, pas une mesure : back-office 40 %,
> espace client 30 %, utilisateurs et sous-utilisateurs 20 %, transversal 10 %. Les
> estimations de charge sont en jours-homme (j-h), ordre de grandeur à ±40 %, pour un
> développeur qui connaît le dépôt.

## 0. Ce que « totalement fonctionnel » veut dire

La vision produit, telle qu'énoncée :

1. **La microfinance gère tout** : produits, processus, équipes, caisse, comptabilité.
2. **Le client se connecte**, voit les produits qu'il a souscrits ou qui lui ont été
   alloués, et **suit le déroulement** de chaque produit (demande, étapes, échéances).
3. **La microfinance crée et gère ses utilisateurs et sous-utilisateurs** comme elle veut.

Définition de fini, vérifiable pour chaque chantier ci-dessous :

- visible à l'écran (web, et mobile quand le parcours l'exige) ;
- appelé par l'API réelle, **sans repli démo** sur le chemin nominal ;
- gardé par une permission et tracé dans le journal d'audit ;
- couvert par un test automatisé (API et/ou e2e) ;
- lint, typecheck, tests et build verts ; documentation mise à jour.

## 1. Point de départ

| Pilier                                                                   | Avancement | Reste principal                                                                   |
| ------------------------------------------------------------------------ | ---------- | --------------------------------------------------------------------------------- |
| 1. Back-office : produits, processus, caisse, comptabilité, recouvrement | ~88 %      | Règles et versions à brancher, écrans à valider en navigateur, D10b, D11          |
| 2. Espace client : voir, souscrire, suivre                               | ~40 %      | Catalogue, demande en ligne, suivi d'étapes, pièces, notifications, mobile client |
| 3. Utilisateurs et sous-utilisateurs                                     | ~75 %      | Rattachement hiérarchique d'un utilisateur, arbre d'équipe, périmètre hérité      |
| Transversal : sécurité, conformité, apps Flutter, exploitation           | ~60 %      | Passerelle SMS, conformité RGPD/LCB-FT, apps branchées sur l'API, production      |

Fait récemment : matrice des rôles métier (CH-1/CH-2), sécurité de l'espace client
(migration 0065 : OTP, sessions révocables, unicité du téléphone et de l'email), identité
visuelle et dashboard modernisés. Base de départ : API 181 tests, web 57 tests, e2e 28.

## 2. Vue d'ensemble des phases

| Phase | Objet                                     | Priorité | Charge    | Dépend de |
| ----- | ----------------------------------------- | -------- | --------- | --------- |
| A     | Verrous de mise en service                | P0       | 12–16 j-h | —         |
| B     | Espace client : voir, souscrire, suivre   | P0       | 22–30 j-h | A (SMS)   |
| C     | Utilisateurs et sous-utilisateurs         | P0       | 10–14 j-h | —         |
| D     | Complétude du back-office                 | P1       | 62–82 j-h | —         |
| E     | Apps Flutter branchées sur l'API          | P1       | 25–35 j-h | B, D      |
| F     | Qualité, exploitation, mise en production | P1       | 12–18 j-h | A à D     |
| G     | Finition design et accessibilité          | P2       | 6–10 j-h  | —         |

Total : environ **149 à 205 j-h** (révisé le 2026-11-21 : la phase D passe de 20–28 à
62–82 j-h après l'audit du code métier). Les phases A, B et C sont le chemin critique vers une
première mise en service réelle ; D à G se parallélisent ensuite. Au sein de la phase D,
les chantiers **D1 à D4** (crédit, épargne, recouvrement) conditionnent un usage réel et
passent avant le reste.

Ordre conseillé : **A → (B ∥ C) → D → F → E ∥ G**.

---

## Phase A — Verrous de mise en service (P0)

Rien de ce qui suit ne doit partir en production avant que cette phase soit terminée.

### A1. Passerelle SMS réelle — 4–6 j-h

> **Statut (2026-11-20) :** adaptateur HTTP générique livré et testé (`auth/sms-sender.ts` : reprises, délai, aucune fuite du code ; un échec d'envoi ne change pas la réponse de l'API). **Reste** : choisir le fournisseur, ajuster `buildRequest` à son format, recette avec un vrai numéro.

- **Constat.** `ConsoleOtpSender` n'écrit plus le code en production (V-05 corrigé) mais ne
  livre rien : sans passerelle, aucun client ne peut se connecter en production.
- **À faire.** Implémenter `OtpSender` pour un fournisseur SMS (choix à confirmer : un
  agrégateur couvrant la zone UEMOA), via `setOtpSender` ; file d'envoi avec reprises ;
  journal de livraison (reçu, échec) sans le code ; variables d'environnement documentées.
- **Fini quand.** Un client reçoit son code par SMS en recette ; un échec d'envoi est visible
  dans les journaux sans fuite du code ; test avec un faux fournisseur.

### A2. Session client courte avec renouvellement — 2–3 j-h

> **Statut (2026-11-20) : fait.** Jeton d'accès 30 min, `POST /client/auth/refresh` avec rotation du `jti`, session absolue 8 h non prolongeable, renouvellement automatique côté web ; 8 tests.

- **Constat.** La session client dure 8 h (V-03 partiellement traité : révocation faite).
- **À faire.** Jeton de 15 à 30 minutes, route `POST /client/auth/refresh` qui fait tourner le
  jeton (révoque l'ancien `jti`), renouvellement automatique côté web ; durée absolue maximale.
- **Fini quand.** Un jeton expiré se renouvelle sans nouvelle saisie de code tant que la
  session est active ; une session révoquée ne se renouvelle pas.

### A3. Téléphones : normalisation E.164 et reprise des doublons — 2–3 j-h

> **Statut (2026-11-20) : fait, hors procédure de fusion.** `normalizePhone` (API) et `app_normalize_phone` (migration 0066) ; appliqués à l'inscription, la mise à jour client, la création et le profil utilisateur, les imports, la connexion et l'espace client. **Reste** : l'outil de résolution des doublons (fusion de fiches / mandataire) est une décision métier, la migration s'arrête en les listant.

- **Constat.** L'index unique existe mais compare les numéros tels que saisis : `+221 77…`
  et `+22177…` sont deux valeurs. La migration 0065 s'arrête sur les doublons exacts.
- **À faire.** Normaliser à l'écriture (inscription, création utilisateur, import) ;
  migration de reprise qui normalise puis détecte les doublons ; procédure et rapport pour
  les résoudre (fusion de fiches ou mandataire, décision RG n°2).
- **Fini quand.** Deux saisies équivalentes d'un même numéro sont refusées ; le rapport de
  doublons est produit avant toute pose de contrainte sur une base existante.

### A4. Conformité LCB-FT et RGPD — 4–5 j-h (C-01 à C-05 de `plan-conformite.md`)

> **Statut (2026-11-20) :** C-03 et C-04 faits et testés. **Restent** : C-01 (consentement), C-02 (purge KYC à 5 ans), C-05 (registres).

- **C-01** Consentement client tracé, versionné, daté.
- **C-02** Purge KYC à 5 ans, programmée et auditée.
- **C-03** Le gel des avoirs (`aml_status = 'gel'`) doit **empêcher** la conversion en client.
- **C-04** `kyc_checks.aml_status` alimenté par le contrôle réel, plus codé en dur à `'ok'`.
- **C-05** Registre des traitements et des sous-traitants (document + page d'administration).
- **Fini quand.** Chaque point a un test de non-régression et une ligne dans le registre.

### A5. Durcissement restant — 1–2 j-h

> **Statut (2026-11-20) :** purge périodique faite (`maintenance/`, verrou consultatif, 3 tests) ; variables d'environnement documentées dans `etat-systeme.md`. **Reste** : limiteur par numéro au niveau du proxy.

- `/api/v1/client/auth/*` : limiteur **par numéro** en plus du limiteur par IP (aujourd'hui,
  le plafond par client est en base ; ajouter une protection au niveau du proxy).
- Purge périodique de `client_otps` et des sessions clientes expirées (tâche planifiée).
- Variables obligatoires en production : `JWT_SECRET`, `CLIENT_JWT_SECRET`, SMTP, SMS.

---

## Phase B — Espace client : voir, souscrire, suivre (P0)

**Constat.** L'API cliente n'a que 3 routes d'authentification et de lecture. Le client voit
ses contrats, échéances et comptes d'épargne ; il n'a ni catalogue, ni demande en ligne, ni
suivi d'étapes, ni pièces, ni paiements. Le dépôt acte déjà (`client-portal.md` §2) que la
souscription en ligne est **activable par produit et par opérateur** : ce réglage n'existe
pas encore.

> **Question ouverte à trancher avant de coder** : quand le client demande un produit en
> ligne, un agent revoit-il **chaque** demande avant qu'elle entre dans le circuit normal
> (recommandé : réutilise l'évaluation, le comité et l'octroi existants), ou certains
> produits (par exemple un compte d'épargne) s'ouvrent-ils en libre-service ? La suite
> suppose la revue par un agent ; le libre-service par produit s'ajoute ensuite par un
> réglage (B1).

### B1. Réglage « souscription en ligne » par produit — 2–3 j-h

- Colonne ou paramètre produit `souscription_en_ligne` (bool) et `libre_service` (bool) ;
  migration, API de modification gardée par `parametrage.configurer`, écran dans
  `/bo/parametrage`.
- **Fini quand.** Un produit désactivé n'apparaît pas au client ; test API.

### B2. Catalogue côté client — 3–4 j-h

- `GET /api/v1/client/products` : produits actifs, souscription en ligne activée, avec
  paramètres utiles (montants, durées, frais) lus depuis `product_parameters`/`product_fees`.
- Page `/client/produits` : fiches claires, simulateur déjà existant réutilisé.
- Produits **alloués** : un produit ouvert par un agent pour le client apparaît déjà dans son
  portefeuille ; ajouter une section « Mes produits » qui regroupe souscrits et alloués,
  avec l'origine (en ligne / agence) et le statut.
- **Fini quand.** Le client voit le catalogue filtré, et « Mes produits » distingue origine
  et statut.

### B3. Demande en ligne — 5–7 j-h

- `POST /api/v1/client/applications` (crédit) : crée une `loan_applications` au statut
  `brouillon`/`soumise`, rattachée au client de la session (jamais d'identifiant client dans
  le corps), avec montant, durée, objet.
- Contrôles : KYC validé (sinon renvoi vers la complétion), produit éligible, pas de
  doublon de demande ouverte, plafonds du produit.
- Entrée dans le circuit existant (évaluation → comité → décision → octroi → décaissement).
- Ouverture de compte d'épargne : demande équivalente (table de demandes de souscription
  ou nouveau type de demande).
- **Fini quand.** Une demande faite par le client apparaît dans `/bo/demandes` avec l'origine
  « en ligne » ; elle suit le circuit complet jusqu'au contrat ; tests API et e2e.

### B4. Suivi des étapes (le « process ») — 4–5 j-h

- `GET /api/v1/client/applications` et `/:id` : statut courant, historique daté des étapes
  (soumise, en évaluation, au comité, décision, octroi, décaissement), prochaine étape et
  qui doit agir (le client ou la microfinance), motif en cas de refus (formulé pour le client).
- Frise d'avancement dans `/client/demandes/[id]`.
- Pour les contrats actifs : échéancier complet (tableau d'amortissement), historique des
  paiements, solde restant dû, prochaine échéance.
- **Fini quand.** À chaque changement de statut côté back-office, le client voit l'étape à
  jour ; aucune donnée interne (notes d'évaluation, votes du comité) n'est exposée.

### B5. Pièces à fournir — 3–4 j-h

- Liste des pièces demandées (déjà modélisée : `client_documents`, demande de pièces par le
  back-office) ; dépôt de fichiers côté client avec contrôle de type, de taille et analyse ;
  statut de chaque pièce (à vérifier, validée, refusée avec motif).
- **Fini quand.** Une pièce demandée par l'agent apparaît côté client ; le dépôt la passe en
  « à vérifier » ; le refus est visible avec son motif.

### B6. Notifications client — 2–3 j-h

- Réutiliser le moteur existant : SMS/email à chaque étape visible du client ; préférences
  de canal ; centre de notifications dans l'espace client.
- **Fini quand.** Chaque changement de statut de B4 déclenche une notification tracée.

### B7. Paiement mobile money — 4–6 j-h

- Branchement d'un agrégateur (sandbox puis production) pour rembourser une échéance ou
  alimenter l'épargne ; webhook idempotent ; rapprochement via `transit_accounts`.
- **Fini quand.** Un paiement test crédite l'échéance et génère l'écriture comptable.

### B8. Profil, mandataire, consentements — 2–3 j-h

- Modification de coordonnées avec revalidation par OTP ; historique des appareils connectés
  et « me déconnecter de tous mes appareils » (la route existe déjà) ; **mandataire/délégation**
  (décision RG n°2 : le numéro partagé se règle par la délégation, pas par un doublon) ;
  consultation et retrait des consentements.

---

## Phase C — Utilisateurs et sous-utilisateurs (P0)

**Constat.** Création par mot de passe ou invitation, approbation, suspension, éditeur de
rôles, délégations par montant et hiérarchie d'agences existent. En revanche **un utilisateur
n'est pas rattaché à un autre utilisateur** : seules les agences (`structures.parent_id`) et
les rôles (`roles.parent_id`, héritage) ont une hiérarchie, et les rôles métier ont été
détachés de `super_admin` à dessein.

> **À confirmer** : « sous-utilisateur » = utilisateur rattaché à un responsable (un chef
> d'agence a ses caissiers et agents) avec un périmètre hérité. C'est l'hypothèse retenue.

### C1. Modèle de rattachement — 3–4 j-h

- Colonne `users.manager_id` (auto-référence, anti-cycle comme pour les rôles) ; migration ;
  contrainte de profondeur maximale ; interdiction de se rattacher soi-même.
- **Fini quand.** Un utilisateur peut avoir un responsable ; le cycle est refusé en base.

### C2. Règles de gestion déléguée — 3–4 j-h

- Un responsable peut créer, suspendre et réaffecter **ses** sous-utilisateurs, dans la limite
  de **ses propres permissions** (aucune élévation : un sous-utilisateur ne peut pas recevoir
  plus que ce que détient celui qui le crée) ; l'approbation en double validation s'applique
  toujours (BUG-3-002).
- Périmètre hérité : les structures visibles d'un sous-utilisateur sont incluses dans celles
  de son responsable.
- **Fini quand.** Un caissier ne peut pas créer un compte avec `roles.configurer` ; test de
  non-élévation (voir le test du chantier CH-1).

### C3. Écran d'équipe — 2–3 j-h

- Vue arbre/organigramme dans `/bo/utilisateurs` : filtrer par responsable ou par agence,
  réaffecter en lot, voir les permissions effectives d'un utilisateur (déjà calculées par
  `app_user_permissions`).

### C4. Cycle de vie — 2–3 j-h

- Départ d'un responsable : réaffectation obligatoire de ses sous-utilisateurs avant
  désactivation ; révocation des sessions à la suspension ; journal d'audit des changements
  de rattachement ; relance des invitations expirées.

---

## Phase D — Complétude du back-office (P1)

> **Révisée le 2026-11-21** d'après l'audit du code métier (lecture des contrôleurs, services,
> clients web et tests ; aucun parcours exécuté).

### D0. Constat de l'audit

- **Couverture web de l'API : 78 routes appelées sur 175 (44 %).** Mesure généreuse : elle
  compte aussi des fonctions de client existantes mais inutilisées par les écrans
  (`addGroupMemberApi`, `contributeTontineApi`, `fetchPendingUsers`, `fetchConsumption`).
- Routes sans aucun appel web, par domaine : comptabilité 27 sur 29, recouvrement et
  contentieux 21 sur 22, crédits 7 sur 10, reporting 8 sur 10, remboursements et épargne
  (dépôt, transfert) 6 sur 8, intégrations 6 sur 6, imports 3 sur 3.
- **Aucun marqueur `TODO`/`FIXME`** dans le code : les manques ne sont pas signalés, ils se
  trouvent en comparant les cycles de vie aux routes et aux écrans.
- **Tests absents** : épargne et tontines n'ont aucun test dédié.

| Domaine        | Avancement | Écart principal                                                                       |
| -------------- | ---------- | ------------------------------------------------------------------------------------- |
| Produits       | ~80 %      | « Versionnage » = simple compteur : pas d'historique, version non épinglée au contrat |
| Crédits        | ~55 %      | Circuit complet en API et testé ; écrans : saisie de demande et liste des contrats    |
| Remboursements | ~50 %      | API complète ; écrans en lecture seule                                                |
| Épargne        | ~35 %      | Aucune ouverture de compte ; retrait non comptabilisé ; pas d'intérêts ; 0 test       |
| Tontines       | ~35 %      | Membres, sessions, cotisations sans écran ; rien comptabilisé ; 0 test                |
| Groupes        | ~55 %      | Ajout de membre non utilisé par l'écran ; pas de retrait ; crédit non relié au groupe |
| Caisse         | ~65 %      | Clôture, validation superviseur et transferts sans écran                              |
| Recouvrement   | ~30 %      | Scan jamais déclenché (ni écran, ni planification) : la liste reste vide              |
| Comptabilité   | ~40 %      | 27 routes sur 29 sans écran (saisie, contre-passation, états, FEC, rapprochement)     |
| Règles métier  | 0 %        | La fenêtre de Paramétrage simule l'enregistrement (`setTimeout`) : rien n'est stocké  |

### D1. Circuit de crédit et de remboursement à l'écran — 6–8 j-h (priorité 1)

> **Statut (2026-11-21) : livré, écrans non vérifiés en navigateur.** Routes détail/brouillon/soumission/annulation/compléments/contrat+amortissement/garanties, crédit de groupe (`group_id`), écrans demandes, crédits, remboursements, simulateur ; 27 tests API, 3 web. **Corrigé ensuite** : le moratoire réactive ses échéances à la fin de la grâce (tâche planifiée quotidienne, 2 tests). **Reste** : garde d'élévation de privilège absente du circuit, `getProductSnapshot` non utilisé, rééchelonnement seulement demandé ici (approbation côté recouvrement).

- **Constat.** `evaluate`, `vote`, `decide`, `guarantees`, `grant`, `disburse`, `simulate` ne
  sont appelés par aucun écran ; remboursement anticipé, moratoire et rééchelonnement non plus.
  Les statuts `soumise`, `complements` et `annulee` existent mais aucune route ne permet de les
  faire évoluer : pas de soumission d'un brouillon, d'annulation, ni de réponse aux compléments.
- **À faire.** Page de détail d'une demande (statut, historique, évaluation, votes) ; actions
  évaluer, voter, décider, octroyer, décaisser selon permission ; gestion des garanties par
  contrat ; tableau d'amortissement complet ; routes `GET applications/:id`, `PATCH`
  (brouillon), annulation, réponse aux compléments, `GET contracts/:id` ; écrans de
  remboursement (encaisser, anticipé, moratoire, rééchelonnement).
- **Fini quand.** Un agent mène une demande de la saisie au décaissement sans quitter
  l'interface ; chaque action est gardée, tracée et testée ; un refus ou un complément est
  visible dans l'historique.

### D2. Épargne complète — 6–8 j-h (priorité 1)

> **Statut (2026-11-21) : livré, écrans non vérifiés en navigateur.** Ouverture, dépôt, retrait comptabilisé et passant par la caisse, transfert, intérêts mensuels idempotents (planifiés le 1er du mois), blocage, clôture ; 17 tests API, 4 web. **Reste** : saisie OTP du second validateur à l'écran (au-delà du plafond de caisse), intérêts sur solde à l'exécution (pas de solde quotidien), permission `epargne.executer` du rôle caissier à décider.

- **Constat.** Aucun code ne crée un compte d'épargne (ni API, ni écran). Le **retrait**
  (`POST savings/accounts/:id/withdraw`) met à jour le solde et l'audit mais ne génère **aucune
  écriture comptable** et ne touche pas la caisse, alors que le dépôt génère son écriture : les
  comptes ne sont plus équilibrés dès le premier retrait. Les intérêts ne sont jamais calculés
  (le compte 661 de la rémunération n'est jamais utilisé). Pas de clôture, ni de blocage
  manuel. Aucun test.
- **À faire.** Ouverture de compte (produit d'épargne, dépôt initial, KYC valide) ; retrait
  comptabilisé et passant par la caisse du guichet, avec plafond et solde minimum du produit ;
  intérêts périodiques (paramètre de taux du produit, écriture D 661 / C compte client) ;
  clôture et blocage ; écrans de dépôt, retrait, transfert, relevé
  (`GET accounts/:id/transactions` est déjà prêt) ; tests de bout en bout.
- **Fini quand.** Un retrait et un dépôt laissent la balance équilibrée et le solde de caisse
  juste ; les intérêts du mois sont générés une fois ; test d'équilibre comptable en CI.

### D3. Recouvrement vivant — 6–8 j-h (priorité 1)

> **Statut (2026-11-21) : livré, écrans non vérifiés en navigateur.** Planificateur (registre, verrou, traces `scheduled_job_runs`), scan quotidien 02:00 UTC, provisions en brouillon le 1er du mois, écrans de relance, contentieux, rééchelonnement, radiation à double validation ; 27 tests API, 2 web. **Reste** : écran des exécutions planifiées, provisions sans structure.

- **Constat.** `scanArrears` n'est appelé que par `POST collections/scan`, que ni un écran ni
  une planification ne déclenchent : la liste des impayés reste vide. Aucun traitement
  automatique n'existe (provisions, amortissements, intérêts, relances). Les 17 routes de
  contentieux et de radiation n'ont pas de client web.
- **À faire.** Tâche quotidienne de scan (même mécanisme que `maintenance/`, avec verrou
  consultatif) ; écrans de relance (SMS, appel, lettre, visite), dossier contentieux
  (chronologie, frais, garanties), rééchelonnement (une fois maximum), radiation avec double
  validation ; provisions mensuelles automatisées.
- **Fini quand.** Un impayé créé la veille apparaît le lendemain sans action manuelle ; une
  relance et une radiation se font à l'écran, avec double validation et traces.

### D4. Tontines et groupes de bout en bout — 5–6 j-h (priorité 2)

> **Statut (2026-11-21) : livré, écrans non vérifiés en navigateur.** Services extraits, cycle complet comptabilisé (dette 418000) et passant par la caisse, défauts, pénalités, clôture, retrait de membre ; 17 tests API, 3 web. **Reste** : saisie OTP à l'écran pour une levée au-delà du plafond.

- **Constat.** Les écrans de tontine créent une tontine et enregistrent une levée ; l'ajout de
  membres, la planification des sessions et les cotisations n'ont pas d'écran, donc la
  tontine créée par l'interface est inutilisable. Cotisations et levées ne sont ni
  comptabilisées ni rattachées à la caisse. Côté groupes, `addGroupMemberApi` n'est pas
  utilisé par l'écran, le retrait de membre n'existe pas, et une demande de crédit ne peut pas
  viser un groupe (`credit_groupe` sans lien).
- **À faire.** Écrans membres, sessions, cotisations, levée ; écritures comptables et mouvement
  de caisse ; clôture de cycle ; défaut de cotisation ; lien demande de crédit ↔ groupe avec
  caution solidaire effective ; tests (aujourd'hui 0 pour les tontines).
- **Fini quand.** Un cycle complet (constitution, cotisations, levées, clôture) se déroule à
  l'écran, équilibre la comptabilité et la caisse, et est couvert par un test.

### D5. Écrans de comptabilité — 8–10 j-h (priorité 2)

> **Statut (2026-11-21) : livré, écrans non vérifiés en navigateur.** Onglets journal (saisie, validation, contre-passation), états et grand livre, FEC, banque (import, lettrage automatique), clôtures, immobilisations, provisions ; correctif `postInternalTransferEntry`. **Reste** : lettrage manuel d'une ligne de relevé, motif de contre-passation stocké seulement dans l'audit, rendu mobile non contrôlé.

- 27 routes sur 29 sans écran : saisie manuelle (brouillon puis validation), contre-passation,
  grand livre, états financiers, export FEC, comptes bancaires et import de relevés,
  rapprochement avec lettrage, clôtures mensuelle et annuelle, immobilisations, provisions.
- **Fini quand.** Un comptable fait son mois (saisie, rapprochement, provisions, clôture)
  sans passer par l'API.

### D6. Caisse : clôture, validation, transferts — 3–4 j-h

> **Statut (2026-11-21) : livré, écrans non vérifiés en navigateur.** `GET /cash/closures`, clôture avec comptage et écart, validation superviseur, transferts, validation au-delà du plafond ; 25 tests API, 7 web. **Reste** : réception d'un transfert côté destinataire, procès-verbal en texte (pas PDF).

- Écrans de clôture de journée (comptage par coupures, écart, procès-verbal), validation par un
  superviseur avec OTP, transferts entre caisses, validation des opérations au-delà du
  plafond ; route de **liste des clôtures** (absente).

### D7. Règles métier persistées — 4–5 j-h

> **Statut (2026-11-21) : service livré, branchements à faire.** Table `business_rules` + historique, API, écran, `getRuleValue` ; 10 tests API. **Reste** : brancher les règles dans la caisse (arbitrage `op_cap` / règle), le retrait d'épargne, l'escalade de relance (`ESCALATION_STEPS`), les seuils de délégation de crédit, le plafond de rééchelonnements.

- Table et API de règles (plafonds, relances, escalade) avec historique ; branchement des
  services concernés (caisse, recouvrement) ; remplacement de la fenêtre simulée.

### D8. Reporting, imports et intégrations à l'écran — 6–8 j-h

> **Statut (2026-11-21) : livré, écrans non vérifiés en navigateur.** Reporting complet, pages imports (aperçu, doublons), intégrations, campagnes, sauvegardes, facturation (module serveur créé). **Reste** : e-mails des rapports programmés, montage de `BACKUP_DIR` en production, contexte transactionnel des tâches campagnes/rapports à valider en conditions réelles.

- Rapports programmés, exécutions archivées, export, rapport réglementaire et social ;
  assistant d'import (téléversement, aperçu, erreurs ligne à ligne) ; gestion des
  intégrations (fournisseurs, test, activation, suspension).

### D9. Versionnage réel des produits — 3–4 j-h

> **Statut (2026-11-21) : livré côté données, branchement à faire.** `product_versions` immuable, version épinglée sur demandes et contrats, historique et comparaison à l'écran ; 8 tests API. **Reste** : utiliser `getProductSnapshot` dans les calculs sur dossiers existants (crédits, remboursements).

- Table d'historique des versions ; la version du produit est **épinglée** sur la demande et
  le contrat (un changement de taux ne modifie pas un contrat en cours) ; écran d'historique
  et de comparaison.

### D10. Reprises de l'ancien plan — 13–18 j-h

> **Statut (2026-11-21) :** D10a (campagnes), D10c (supervision des sauvegardes) et D10d (facturation) livrés avec D8. **Restent** D10b (rapprochement automatique mobile money) et D11 (audit des replis démo).

| Réf. | Manque                                                                 | Charge  |
| ---- | ---------------------------------------------------------------------- | ------- |
| D10a | **Campagnes de relance programmées** : écran, planification, suivi     | 4–5 j-h |
| D10b | **Rapprochement automatique** des relevés mobile money (US-C-31)       | 4–6 j-h |
| D10c | **Supervision DRP** : suivi des sauvegardes et des restaurations       | 2–3 j-h |
| D10d | **Vue facturation** et assistant d'intégration pas à pas (annoncés v2) | 3–4 j-h |

### D11. Audit des replis démo — 2–3 j-h (transversal)

- Chaque page `/bo/*` mélange un chemin API réel et un repli démo. Pour chaque écran, le chemin
  nominal doit être 100 % API et le repli réservé au bouton « Explorer la démo ». Pages à
  vérifier en priorité : `parametrage`, `agences`, `utilisateurs` (liste locale de comptes
  fictifs `US-501…`), `credits`.

### Ordre et charge de la phase D

| Ordre | Chantiers        | Charge    |
| ----- | ---------------- | --------- |
| 1     | D1, D2, D3       | 18–24 j-h |
| 2     | D4, D5, D6, D7   | 20–25 j-h |
| 3     | D8, D9, D10, D11 | 24–33 j-h |

Total phase D : **62–82 j-h**.

**Fini quand** : pour chaque chantier, écran + route + permission + audit + test, et la balance
comptable reste équilibrée à l'issue de chaque parcours métier.

---

## Phase E — Applications Flutter (P1)

**Constat.** `mobile_agent`, `mobile_client` et `desktop_operator` ont chacun une dizaine de
fichiers Dart, un test, et ne parlent qu'au **serveur de simulation** de `packages/api-contracts`.
Le socle hors-ligne (`packages/offline_sync`) est testé.

- **E1. Contrat réel** — 4–5 j-h : aligner `packages/api-contracts` (OpenAPI) sur l'API
  réelle (push/pull/ack/résolution), générer le client Dart, vérifier le contrat en CI
  (`scripts/check-openapi.mjs` existe).
- **E2. Endpoints de synchronisation côté API** — 6–8 j-h : implémenter push/pull/ack avec
  idempotence `client_uuid`, résolution de conflits, reçus provisoires `P-` → définitifs `R-`.
- **E3. Mobile client** — 6–8 j-h : mêmes parcours que la phase B (connexion OTP, produits,
  demande, suivi, notifications push).
- **E4. Mobile agent** — 6–8 j-h : tournées, encaissements hors-ligne, recouvrement terrain.
- **E5. Poste opérateur** — 4–6 j-h : caisse, clôture, rapports hors-ligne, mode dégradé papier.
- **Fini quand.** Un encaissement fait hors-ligne sur le mobile agent se synchronise, produit
  l'écriture comptable correcte et le reçu définitif, sans doublon après une reprise réseau.

---

## Phase F — Qualité, exploitation, mise en production (P1)

- **F1. Tests de bout en bout** — 4–5 j-h : étendre `e2e/` aux parcours client (connexion,
  demande, suivi) et utilisateurs (création déléguée, non-élévation) ; l'API tourne sur base
  jetable en CI.
- **F2. Environnement de développement** — 1–2 j-h : le fichier `docker-compose.dev.yml` n'a pas
  de service de base de données (la décision actée est un PostgreSQL local) ; ajouter un service
  `db` optionnel, ou documenter la base Docker ; résoudre le conflit de port 5432 courant.
  Tests web : sous Node 26 le `localStorage` expérimental casse 25 tests (CI en Node 20, donc
  verte) ; épingler la version de Node (`.nvmrc`/`engines`) ou lancer avec
  `--no-experimental-webstorage`.
- **F3. Performance** — 2–3 j-h : index sur les requêtes du dashboard et des listes, pagination
  des listes longues, temps de réponse mesurés sous charge réaliste.
- **F4. Observabilité et alertes** — 2–3 j-h : tableaux de bord existants (`docker/monitoring`) à
  brancher sur des SLO ; alertes sur les échecs de livraison SMS et de synchronisation.
- **F5. Déploiement** — 3–5 j-h : environnement de préproduction identique à la production,
  secrets gérés hors dépôt, migrations jouées avec le rapport de doublons, restauration testée,
  procédure de reprise de données depuis l'ancien système (module d'import existant).
- **F6. Documentation et formation** — 2–3 j-h : guide agent, guide administrateur, guide client ;
  mise à jour de `etat-systeme.md`.

---

## Phase G — Finition design et accessibilité (P2)

- **G1.** Appliquer l'identité Malachite aux écrans restants : `/client/*`, `/invite`,
  `/cloudboard` (une soixantaine de couleurs codées en dur), `/design-system`, Storybook.
- **G2.** Tableaux : vue « cartes » en mobile pour les listes longues (aujourd'hui défilement
  horizontal) ; mêmes en-têtes collants et densité réglable.
- **G3.** Accessibilité : audit WCAG 2.2 AA (contrastes des deux thèmes, focus visible, lecteurs
  d'écran sur les graphiques et la palette de commandes), tests automatisés (axe).
- **G4.** Langues : externaliser les textes pour un éventuel anglais ou une langue locale.
- **G5.** Thème par opérateur : l'accent est déjà piloté par les variables `--brand-*` ; ajouter
  l'écran de réglage (logo, couleur) depuis `/bo/portail`.

---

## 3. Risques

| Risque                                                   | Effet                                           | Parade                                                        |
| -------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------- |
| Doublons de téléphone/email dans une base existante      | La migration 0065 refuse de s'appliquer         | Rapport de doublons et résolution métier avant migration      |
| Choix du fournisseur SMS / mobile money tardif           | Bloque B (connexion client) et le paiement      | Décider en début de phase A ; sandbox dès la première semaine |
| Ambiguïté sur « sous-utilisateur » et « produit alloué » | Refonte d'un modèle de données                  | Confirmer les deux hypothèses (phases B et C) avant de coder  |
| Écrans à chemin démo                                     | Fausse impression de complétude                 | Audit D11 avec critère « zéro repli sur le chemin nominal »   |
| Retrait d'épargne non comptabilisé                       | Balance comptable fausse dès le premier retrait | D2 en priorité ; test d'équilibre comptable en CI             |
| Recouvrement jamais déclenché                            | Aucun impayé suivi, provisions fausses          | D3 : planification quotidienne du scan                        |
| Apps Flutter développées sur un contrat simulé           | Écart avec l'API au branchement                 | E1 en premier, contrat vérifié en CI                          |
| Pas de passerelle SMS en production                      | Aucun client ne peut se connecter               | A1 avant toute mise en service                                |

## 4. Jalons proposés

1. **J1 — Mise en service interne** : A + C + D1 à D3 (crédit, épargne, recouvrement). Les agents et la
   direction travaillent en production réelle.
2. **J2 — Ouverture aux clients** : B complète + A1/A2. Le client se connecte, demande, suit.
3. **J3 — Terrain** : E + D5 + F1. Agents mobiles hors-ligne synchronisés.
4. **J4 — Finition** : D restant, F, G.

## 5. Décisions attendues

> **28/11/2026 — tranchées.** Les 5 décisions ci-dessous ont été actées dans
> [decisions-phase1.md](decisions-phase1.md) (DEC-1 à DEC-5) à l'ouverture de
> la phase 1 du [plan ERP global](plan-erp-global.md). Le détail et la
> justification de chacune sont dans ce document ; seule DEC-3 (fournisseurs)
> reste provisoire (décision d'achat déléguée au responsable administratif).

1. **Souscription en ligne** : revue par un agent pour toutes les demandes, ou libre-service
   pour certains produits ? (phase B) → **DEC-1** : par un agent pour toutes les demandes au démarrage.
2. **Sous-utilisateur** : rattachement à un responsable avec périmètre hérité ? (phase C) → **DEC-2** : oui, avec anti-cycle et profondeur limitée.
3. **Fournisseurs** : SMS et mobile money (phase A1 et B7). → **DEC-3** : agrégateur Sénégal par défaut, choix final à l'achat.
4. **Reprise de données** : existe-t-il une base ou des fichiers de l'ancien système à importer ? → **DEC-4** : aucun système antérieur identifié, pas de reprise externe prévue.
5. **Langues et devises** : XOF uniquement et français uniquement au démarrage ? → **DEC-5** : oui.
