# Plan de finalisation — de ~65 % à une application totalement fonctionnelle

**Rédigé le 2026-11-20** à partir d'un audit du code (pas seulement des documents de suivi,
qui marquent presque tout comme fait). Complète `etat-systeme.md` (état du système),
`plan-conformite.md` (écarts de conformité) et `backlog.md` (historique des sprints).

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
| 1. Back-office : produits, processus, caisse, comptabilité, recouvrement | ~80 %      | Écrans manquants, règles métier persistées, intégrations réelles                  |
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
| D     | Complétude du back-office                 | P1       | 20–28 j-h | —         |
| E     | Apps Flutter branchées sur l'API          | P1       | 25–35 j-h | B, D      |
| F     | Qualité, exploitation, mise en production | P1       | 12–18 j-h | A à D     |
| G     | Finition design et accessibilité          | P2       | 6–10 j-h  | —         |

Total : environ **107 à 151 j-h**. Les phases A, B et C sont le chemin critique vers une
première mise en service réelle ; D à G se parallélisent ensuite.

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

Écarts constatés dans `point-systeme-complet.md` et dans le code :

| Réf. | Manque                                                                                                | Charge      |
| ---- | ----------------------------------------------------------------------------------------------------- | ----------- |
| D1   | **Règles métier persistées** (plafonds, relances, escalade) : aujourd'hui en modales de démonstration | 4–5 j-h     |
| D2   | **Garanties et sûretés** : écran de gestion par contrat (les tables existent)                         | 3–4 j-h     |
| D3   | **Tableau d'amortissement complet** par contrat (aujourd'hui en modale)                               | 2–3 j-h     |
| D4   | **Campagnes de relance programmées** : écran, planification, suivi (moteur existant)                  | 4–5 j-h     |
| D5   | **Rapprochement automatique** des relevés mobile money (US-C-31) avec les intégrations                | 4–6 j-h     |
| D6   | **Supervision DRP** : écran de suivi des sauvegardes et des restaurations                             | 2–3 j-h     |
| D7   | **Vue facturation** et assistant d'intégration pas à pas (annoncés v2)                                | 3–4 j-h     |
| D8   | Reprise des écrans encore adossés à des données de démonstration (voir ci-dessous)                    | selon audit |

**D8.** Chaque page `/bo/*` mélange un chemin API réel et un repli démo. Auditer écran par
écran : le chemin nominal doit être 100 % API, le repli démo réservé au bouton « Explorer la
démo ». Les pages à vérifier en priorité sont celles qui ont le plus de références démo
(`parametrage`, `agences`, `utilisateurs`, `credits`).

**Fini quand** : pour chaque ligne, écran + route + permission + audit + test.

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

| Risque                                                   | Effet                                      | Parade                                                        |
| -------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------- |
| Doublons de téléphone/email dans une base existante      | La migration 0065 refuse de s'appliquer    | Rapport de doublons et résolution métier avant migration      |
| Choix du fournisseur SMS / mobile money tardif           | Bloque B (connexion client) et le paiement | Décider en début de phase A ; sandbox dès la première semaine |
| Ambiguïté sur « sous-utilisateur » et « produit alloué » | Refonte d'un modèle de données             | Confirmer les deux hypothèses (phases B et C) avant de coder  |
| Écrans à chemin démo                                     | Fausse impression de complétude            | Audit D8 avec critère « zéro repli sur le chemin nominal »    |
| Apps Flutter développées sur un contrat simulé           | Écart avec l'API au branchement            | E1 en premier, contrat vérifié en CI                          |
| Pas de passerelle SMS en production                      | Aucun client ne peut se connecter          | A1 avant toute mise en service                                |

## 4. Jalons proposés

1. **J1 — Mise en service interne** : A + C + D8 sur les écrans essentiels. Les agents et la
   direction travaillent en production réelle.
2. **J2 — Ouverture aux clients** : B complète + A1/A2. Le client se connecte, demande, suit.
3. **J3 — Terrain** : E + D5 + F1. Agents mobiles hors-ligne synchronisés.
4. **J4 — Finition** : D restant, F, G.

## 5. Décisions attendues

1. **Souscription en ligne** : revue par un agent pour toutes les demandes, ou libre-service
   pour certains produits ? (phase B)
2. **Sous-utilisateur** : rattachement à un responsable avec périmètre hérité ? (phase C)
3. **Fournisseurs** : SMS et mobile money (phase A1 et B7).
4. **Reprise de données** : existe-t-il une base ou des fichiers de l'ancien système à importer ?
5. **Langues et devises** : XOF uniquement et français uniquement au démarrage ?
