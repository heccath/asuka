# Plan de conformité — Asuka (microfinance IMF)

**Auteur** : Responsable Conformité & Sécurité (RGPD + LCB-FT/AML)
**Périmètre** : entrée en relation client (KYC), espace client (OTP), RGPD, RBAC back-office.
**Statut** : audit — _aucune modification de code appliquée_. Les tests de la Partie 2 sont
des **propositions de code**, à revue puis intégration.

---

## 0. Méthode et limites de l'audit

**Ce qui a été fait** : lecture statique de `apps/api/src/`, `packages/database/migrations/`,
`packages/database/seeds/`, `docs/`. Un script d'extraction temporaire (supprimé depuis) a
relevé les **43** couples `(module, action)` passés à `gatePermission()` dans les controllers et
les a confrontés à la matrice `super_admin` du seed 0007 (76 permissions). Toutes les
affirmations ci-dessous sont citées `fichier:ligne`.

**Ce qui n'a PAS été fait, et qui reste à faire avant toute conclusion d'audit** :

- **Aucun test n'a été exécuté.** Les conclusions « ce test est rouge aujourd'hui » sont
  déduites de l'analyse statique des seeds et des controllers, pas d'un run. Elles sont
  robustes (les faits sont lisibles dans le SQL et le TypeScript) mais doivent être
  confirmées par un premier run en intégration continue.
- **Aucun état de base vivante n'a été interrogé.** Le contenu réel de `role_permissions`
  après exécution des seeds n'est pas vérifié ; les conclusions valent pour une base
  migrée + seedée selon les fichiers du dépôt.
- Pas d'analyse de la passerelle SMS (inexistante à ce jour), pas de revue des
  sous-traitants externes, pas d'analyse des exports/rapports.

> **Réserve bloquante pour un déploiement réel** : le paquet `packages/database/seeds/` est
> actuellement dans un état de renommage non commité (`git status`) où **les en-têtes
> internes des fichiers ne correspondent plus à leurs noms** :
> `0009_roles_metier.sql` s'auto-déclare « Seed 0011 » (ligne 2),
> `0010_rbac_roles_metier.sql` s'auto-déclare « Seed 0009 » (ligne 2),
> `0011_templates_email.sql` s'auto-déclare « Seed 0010 ».
> Une numérotation de traçabilité cassée est inacceptable pour un dossier d'audit LCB-FT
> (l'AMF exige de pouvoir identifier la version de chaque traitement appliqué).
> **À corriger avant toute revue contradictoire.**

---

## 1. Synthèse

Le produit tient debout sur le _paper_ : l'intention est documentée, la traçabilité des
décisions KYC existe, l'audit d'écriture est systématique, le RBAC est techniquement propre
(`gatePermission` partout, héritage récursif correct). Mais l'écart entre l'intention
documentée et le comportement réel est important, et il est **systématiquement dans le
mauvais sens** : là où la documentation promet une restriction, le code n'en met aucune.

| #    | Constat                                                                           | Gravité      | Conformité                    |
| ---- | --------------------------------------------------------------------------------- | ------------ | ----------------------------- |
| V-01 | OTP client : compteur `attempts` contournable, brute-force de l'espace 6 chiffres | **Critique** | LCB-FT art. 74 · sécurité     |
| V-02 | `clients.phone` sans unicité → usurpation de portefeuille client                  | **Critique** | LCB-FT art. 74 · RGPD art. 32 |
| V-03 | Jeton client `cid` non révocable (TTL 8 h, sans stockage), pas de logout          | **Élevée**   | RGPD art. 32                  |
| V-04 | Code OTP client généré par `Math.random()` (non CSPRNG)                           | **Élevée**   | LCB-FT art. 74                |
| V-05 | Code OTP client écrit **en clair** dans les logs                                  | **Élevée**   | RGPD art. 32                  |
| V-06 | Secret de session client sans garde-fou production (contrairement aux users)      | **Moyenne**  | sécurité                      |
| V-07 | Tous les rôles métier héritent des 76 permissions de `super_admin`                | **Critique** | LCB-FT art. 74                |
| V-08 | Rôle `comptable` : **0 permission effective**, 100 % des gates bloqués            | **Élevée**   | —                             |
| V-09 | `roles.supprimer` accordé mais **jamais appliqué** (DELETE gate par `modifier`)   | **Élevée**   | —                             |
| V-10 | `users.email` / `users.phone` sans unicité → login ambigu                         | **Élevée**   | sécurité                      |
| C-01 | Aucun consentement client enregistré (champ public non tracé)                     | **Critique** | RGPD art. 6-7                 |
| C-02 | Aucune purge KYC 5 ans (champ existe, jamais alimenté au bon moment)              | **Élevée**   | LCB-FT art. 33                |
| C-03 | Gel des avoirs (`aml_status='gel'`) **n'empêche pas** la conversion en client     | **Critique** | LCB-FT art. 74                |
| C-04 | `kyc_checks.aml_status` codé en dur à `'ok'`                                      | **Élevée**   | LCB-FT art. 74                |
| C-05 | Pas de registre des sous-traitants, pas de registre des traitements               | **Élevée**   | RGPD art. 30                  |

> **Mise à jour — migration 0065 (corrigé et testé) :** V-01, V-02, V-03 (révocation, logout, secret distinct ; TTL 8 h conservé, renouvellement non fait), V-04, V-05, V-06, V-10. Les index uniques `clients_phone_key`, `users_email_key`, `users_phone_key` sont posés après un rapport de doublons bloquant ; la normalisation E.164 du téléphone reste à faire. V-07/08/09 étaient déjà corrigés (CH-1/CH-2).
>
> **Mise à jour — migration 0066 et phase A du plan de finalisation :** C-03 (le gel des avoirs bloque la validation KYC et la conversion, avec re-vérification de la liste à la décision) et C-04 (`kyc_checks.aml_status` porte le statut réel) corrigés et testés ; V-03 complété (jeton d'accès 30 min, renouvellement avec rotation, session absolue 8 h) ; normalisation E.164 des téléphones (écriture, recherche, connexion). Restent : C-01 (consentement), C-02 (purge KYC 5 ans), C-05 (registres).

**Verdict** : le **back-office** n'est pas conforme à un déploiement réel (V-07, V-08, V-09) et
le **parcours client** non plus (V-01 à V-05). Aucune des trois dispositions structurantes de
la LCB-FT applicables à l'entrée en relation — vigilance (`sanctioned_persons`),
conservation (C-02), gel des avoirs (C-03) — n'est _outillée_ en production. La conformité est
aujourd'hui **documentée mais non implémentée**.

---

## 2. LCB-FT / AML — entrée en relation client

### 2.1 Ce qui existe déjà (à créditer)

| Brique                               | Emplacement                                                                                                                          | État               |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------ |
| Statut KYC sur le client             | `clients.kyc_status` — `apps/api/src/db/schema.ts:215`                                                                               | ✅                 |
| Historique des décisions             | `apps/api/src/kyc/service.ts:290-294` (INSERT `kyc_checks`)                                                                          | ✅ motif opposable |
| Motif de refus **obligatoire**       | `apps/api/src/kyc/service.ts:265-269` — refus sans motif → 400                                                                       | ✅ US-C-07         |
| Table des refus                      | `kyc_refusals` (`schema.ts:235`), alimentée `service.ts:269`                                                                         | ✅                 |
| Décideur + horodatage                | `clients.kyc_decided_by` / `kyc_decided_at` — `schema.ts:221-222`, posés `service.ts:284-285`                                        | ✅                 |
| Vérification d'expiration des pièces | `apps/api/src/kyc/service.ts:233-246`                                                                                                | ✅                 |
| Contrôle de listes (vigilance)       | `apps/api/src/kyc/service.ts:16-25` — `sanctioned_persons`                                                                           | ⚠️ C-03/C-04       |
| Ségrégation des tâches               | inscription **publique** `POST /api/v1/prospects` (`kyc.controller.ts:73`) vs décision `clients.approuver` (`kyc.controller.ts:158`) | ✅                 |
| Audit d'écriture systématique        | `apps/api/src/kyc/service.ts:72-77, 296-301, 326-331`                                                                                | ✅                 |

### 2.2 Manques bloquants pour un déploiement réel

**C-03 — Le gel des avoirs ne bloque rien. (Critique)**

Le contrôle de listes pose bien `clients.aml_status = 'gel'` à l'inscription
(`apps/api/src/kyc/service.ts:66`), et l'enum existe avec les bons niveaux
(`apps/api/src/db/schema.ts:55` : `ok`, `gel`, `vigilance_renforcee`, `ppe`).

Mais **aucun code ne relit `aml_status` pour interdire une opération**. La conversion en
client — qui est le moment où la relation passe de « dossier » à « risque financier réel » —
ne vérifie que `status` et `kyc_status` :

```ts
// apps/api/src/kyc/service.ts:316-322
if (row[0].status !== 'prospect_qualifie' || row[0].kycStatus !== 'valide') {
  throw new HttpError('Seul un prospect qualifié avec KYC validé peut être converti en client.', 409, 'conflict');
}
```

Un prospect correspondant à une personne sanctionnée (`aml_status = 'gel'`) peut donc être
**validé KYC puis converti en client**, et disposera d'un compte d'épargne
(`app_client_portfolio`, migration 0023:63-67) et d'un accès à l'espace client. C'est
précisément le scénario que l'article 74 de la loi 2024-016 interdit. Il manque un garde
`aml_status NOT IN ('gel','ppe')` dans `convertToClient` **et** dans `decideKyc` au moment
du `decision = 'valide'` (`service.ts:232`).

**C-04 — La trace AML dans l'historique est un mensonge. (Élevée)**

```sql
-- apps/api/src/kyc/service.ts:291-293
INSERT INTO kyc_checks (client_id, checked_by, decision, motif, aml_status, decision_at)
VALUES ($1, $2, $3, $4, 'ok', $5)
```

`aml_status` est **codé en dur à `'ok'`**. `kyc_checks.aml_status` ne peut donc jamais
contenir autre chose que `'ok'`, quelle que soit la décision. En cas de contrôle, la piste
d'audit affirme qu'un dossier sous sanction a été traité en AML « ok ». Ce n'est pas une
simple lacune, c'est une **inexactitude de registre**, le type de défaut qui détruit la
confiance dans le dispositif entier. La valeur doit venir de `clients.aml_status` au moment
de la décision.

---

**C-02 — Conservation 5 ans : le champ existe, la purge n'existe pas. (Élevée)**

`docs/security.md:131` annonce « Conservation KYC : 5 ans après fin de relation », echoed par
`US-C-44`. Dans le code, `clients.relationship_end` (`apps/api/src/db/schema.ts:223`,
`packages/database/migrations/0001_init.sql:226` — commentaire « purge KYC 5 ans US-C-44 »)
n'est écrit qu'à **un seul endroit dans toute la codebase** :

```
apps/api/src/collections/litigation.ts:730
  .set({ status: 'cloture', relationshipEnd: ... })
```

Autrement dit, la fin de relation est enregistrée **uniquement à la clôture d'un litige**,
jamais à la clôture d'un compte. Et il n'existe **aucun job, aucune requête, aucune
fonction** qui purge ou archive au-delà de 5 ans. `docs/security.md:131` décrit un dispositif
qui n'est pas implémenté. Il faut (i) alimenter `relationship_end` à la clôture réelle d'une
relation, (ii) un job de purge/archivage, (iii) la traçabilité de son exécution.

**Autres manques LCB-FT / AML :**

- **Pas de classification des risques client** (vigilance renforcée / PPE). L'enum existe
  (`schema.ts:55`) mais rien ne l'exerce : aucun seuil, aucune revue renforcée.
- **Pas d'entrée en relation simplifiée** pour les petits montants, ni de dérogation seuil.
- **Pas de registre des opérations en espèces** ni de rapprochement déclaratif : l'enum
  `aml_declarations` existe en base mais n'est alimentée par aucun code applicatif.
- **Pas de revue périodique** des clients existants (KYC à la reconduction).
- **Pas de gel d'avoirs opérationnel** : même si `aml_status` devient `'gel'` manuellement,
  rien ne bloque les écritures du client.

---

## 3. RGPD

### 3.1 Consentement — C-01 (Critique)

`POST /api/v1/prospects` est **publique** (`apps/api/src/kyc/kyc.controller.ts:73-98`) et
collecte `firstName`, `lastName`, `phone`, `email`, `zone` sans **aucune** trace de
consentement : pas de mention d'information, pas de finalité, pas de base légale, pas de
version, pas d'horodatage.

Le seul dispositif de consentement de la codebase est sur `loan_applications` :

```
packages/database/migrations/0001_init.sql — CREATE TABLE loan_applications
  consent_version   VARCHAR(20),
  consent_at        timestamptz,
```

Ces deux colonnes ne sont **jamais lues ni écrites** par le code applicatif (aucune
occurrence de `consentVersion` / `consentAt` dans `apps/api/src/`). Elles sont décoratives.

**Manquants pour être conforme :** une table `client_consents` (client, finalité, base légale,
version du document, horodatage, preuve) ; un DPO de privacy ; le renvoi à une mention
d'information versionnée avant collecte ; et la preuve que le consentement au traitement
conditionne la relation. Attention toutefois : pour les traitements LCB-FT, le consentement
**n'est pas** la base légale (interdit par l'art. 61 de la loi 2024-016) — il reste
nécessaire pour la prospection et la communication commerciale.

### 3.2 Minimisation

Correct sur le portefeuille client : `app_client_portfolio`
(`packages/database/migrations/0023_client_portal.sql:39-69`) ne renvoie que identité
courte, contrats, échéances, épargne — **pas** de donnée de tiers, pas de scoring, pas de
biométrie. C'est le bon niveau.

À l'inverse, `listClients()` (`apps/api/src/kyc/service.ts:210-212`) renvoie le dossier
complet (y compris `ocr_data` des pièces d'identité) à quiconque a `clients.lire`. Choix
métier assumé pour le back-office, mais à documenter comme traitement à accès restreint.

### 3.3 Droit à l'effacement — non outillé

`apps/api/src/db/repository.ts:161-175` : `softDelete()` est le seul mécanisme, et il lève
une exception si la table n'a pas de `deleted_at` (« suppression non autorisée »). C'est un
**garde-fou vertueux** (cohérent avec l'interdiction de DELETE physique), mais cela signifie :

- **Aucun droit à l'effacement (art. 17)** : `deleted_at` ≠ effacement ; la donnée reste en
  base et reste lisible par un admin via SQL.
- **Aucun droit à la portabilité (art. 20)** : pas d'export.
- **Aucun droit de rectification** au-delà du PATCH d'identité (`kyc.controller.ts:185-196`).

Pour une IMF, la réponse correcte n'est pas l'effacement (la LCB-FT impose la conservation
5 ans, art. 33) mais l'**anonymisation** : séparer la donnée d'identification de la donnée
d'exécution comptable à l'issue de la durée légale. Ce travail de conception n'a pas été fait.

---

### 3.4 Journalisation — V-05 (Élevée)

`apps/api/src/client-portal/client-portal.controller.ts:34` écrit le code OTP **en clair** :

```ts
console.log(`[OTP client dev] client=${clientId} : ${code}`);
```

Un log d'authentification contenant un secret à usage unique est un secret dans un système
faiblement protégé (rotation plus rapide, rétention plus longue, accès plus large que la
base). Le préfixe `[OTP client dev]` trahit une intention de développement jamais retirée ;
en l'absence de garde `NODE_ENV`, la ligne s'exécute **aussi en production**.

Par ailleurs `apps/api/src/kyc/service.ts:76` écrit le téléphone du client dans le journal
d'audit (`after: { phone: ... }`). C'est défendable (piste d'audit = accès restreint), mais
`apps/api/src/db/audit.ts:3` confirme que ce journal est en **écriture seule** (REVOKE
UPDATE/DELETE) : il est donc **conservé indéfiniment**, sans purge possible.

### 3.5 Sous-traitance — C-05 (Élevée)

Aucun registre des sous-traitants (art. 30), aucun registre des traitements, aucune clause
de sous-traitance. Le SMS n'existe pas encore (« Livraison console », pas de passerelle,
`client-portal.controller.ts:33`), ce qui est en soi une anomalie majeure pour une IMF en
production : **la validation d'identité d'un client repose aujourd'hui sur un code affiché
dans les logs du serveur**.

### 3.6 Sécurité des données (art. 32)

Bon niveau : RLS `structure` conservée après l'abandon du multi-opérateur
(`packages/database/migrations/0052_single_operator.sql:12-13`), audit before/after
(migration 0060). Les failles sont V-01 à V-05 et V-10, traitées en §4.

---

## 4. Sécurité du parcours client — vulnérabilités concrètes

### V-01 — OTP client : compteur `attempts` contournable (Critique)

**Chemin de code complet :**

1. `apps/api/src/main.ts:73-84` monte le limiteur strict `authLimiter` (10 req/min/IP)
   **uniquement** sur `/api/v1/auth/login` et `/api/v1/auth/otp`. Ce sont les deux seuls
   points de montage. Le seul autre garde-fou est `globalLimiter`
   (`apps/api/src/main.ts:67`), soit **600 req/min/IP** (`docs/security.md:111`) — trop
   large pour protéger une saisie de code à 6 chiffres.
2. Les deux routes de l'espace client ne sont donc soumises qu'au limiteur global :
   - `apps/api/src/client-portal/client-portal.controller.ts:93-98` — `POST /api/v1/client/auth/request`
   - `apps/api/src/client-portal/client-portal.controller.ts:100-107` — `POST /api/v1/client/auth/verify`
3. `requestOtp` **insère une nouvelle ligne `client_otps` à chaque appel**, avec `attempts`
   à sa valeur par défaut `0` :
   ```ts
   // apps/api/src/client-portal/client-portal.controller.ts:28-32
   await pool.query(
     `INSERT INTO client_otps (client_id, purpose, code_hash, expires_at)
      VALUES ($1, 'client_login', $2, now() + interval '5 minutes')`,
     [clientId, hashOtpCode(code)]
   );
   ```
   Le défaut `attempts SMALLINT NOT NULL DEFAULT 0` vient de
   `packages/database/migrations/0023_client_portal.sql:17`.
4. Le garde-fou `attempts >= 5` (`client-portal.controller.ts:57-62`) ne porte que sur
   **la ligne sélectionnée à l'instant t** (`client-portal.controller.ts:47-53`,
   `ORDER BY created_at DESC LIMIT 1`), et l'échec n'incrémente que cette ligne
   (`client-portal.controller.ts:67-72`).

**Exploit :** `POST /client/auth/request` (nouveau code, `attempts=0`) → 5 ×
`POST /client/auth/verify` en échec (`attempts` passe à 5) → `POST /client/auth/request`
(nouveau code, `attempts=0`) → recommencer. **Le compteur est réinitialisé à chaque
cycle : il ne limite rien.** L'espace de 10⁶ codes est donc attaquable sans fin.

**Ordre de grandeur :** à 600 req/min/IP, un cycle = 6 requêtes, soit ~100 cycles/min
≈ 500 codes testés/min. Les 10⁶ codes sont couverts en ≈ 33 h depuis une seule IP ; en
parallélisant sur quelques adresses, l'attaque devient une question de minutes. La preuve
de possession devient un problème de probabilité, plus de possession.

**Aggravant :** `client_otps` n'est purgée par aucun job — chaque `request` laissé sans
vérification s'accumule indéfiniment (cette table n'a pas de `deleted_at`, cf. migration
0023:12-21).

**Remédiation :** monter `authLimiter` sur `/api/v1/client/auth` (par IP **et** par numéro
de téléphone) ; et surtout compter les tentatives **par fenêtre temporelle et par client**,
pas par ligne OTP (table d'échecs, ou colonne `attempts` agrégée par
`(client_id, fenêtre de 15 min)`).

---

### V-02 — `clients.phone` sans unicité → usurpation de portefeuille (Critique)

**Perte de la contrainte, chaîne de causalité complète :**

1. La contrainte existait : `packages/database/migrations/0001_init.sql:163`
   ```
   UNIQUE (tenant_id, phone)
   ```
2. La migration 0052 (opérateur unique) supprime la colonne **avec `CASCADE`** :
   ```sql
   -- packages/database/migrations/0052_single_operator.sql:111
   EXECUTE format('ALTER TABLE %I DROP COLUMN tenant_id CASCADE', t);
   ```
   `clients` est bien dans la liste (`0052_single_operator.sql:96`). Or une contrainte
   `UNIQUE (tenant_id, phone)` **dépend** de `tenant_id` : le `CASCADE` l'entraîne.
3. Le schéma Drizzle ne porte plus qu'un index **non unique** :
   ```ts
   // apps/api/src/db/schema.ts:228-232
   table => [
     index('idx_clients_structure').on(table.structureId),
     index('idx_clients_phone').on(table.phone),
     index('idx_clients_kyc_status').on(table.kycStatus),
   ]
   ```
4. La résolution du client par téléphone reste un `LIMIT 1` **sans `ORDER BY`** :
   ```sql
   -- packages/database/migrations/0058_sql_functions_sans_tenant.sql:63-74
   CREATE FUNCTION app_client_find_by_phone(p_phone varchar)
   RETURNS TABLE (id uuid, phone varchar)
   ... SELECT c.id, c.phone FROM clients c
       WHERE c.phone = p_phone AND c.deleted_at IS NULL
       LIMIT 1;
   ```
   (idem `packages/database/migrations/0023_client_portal.sql:34-36`)

**Exploit.** Deux clients A (victime) et B (attaquant) partagent le numéro P.

1. B s'inscrit en prospect avec P : accepté, `POST /api/v1/prospects` est publique
   (`apps/api/src/kyc/kyc.controller.ts:73`) et rien n'empêche le doublon.
2. B appelle `POST /client/auth/request` avec P. `requestOtp` résout le numéro
   (`client-portal.controller.ts:20`) et insère un OTP pour **la ligne retenue à cet
   instant**.
3. B appelle `POST /client/auth/verify` avec P. `verifyOtp` résout **de nouveau,
   indépendamment** (`client-portal.controller.ts:40`). Le `LIMIT 1` sans `ORDER BY` n'est
   pas déterministe (l'ordre physique dépend du plan d'exécution) : la résolution peut
   retenir A.
4. Le jeton délivré contient alors `cid = A` (`client-portal.controller.ts:75`) et
   `GET /api/v1/client/me` (`client-portal.controller.ts:109-115`) renvoie
   `app_client_portfolio(A)` : **contrats, échéances, solde et compteurs d'épargne d'un
   tiers** (`packages/database/migrations/0023_client_portal.sql:39-69`).

**Aggravant.** Le code _croit_ être protégé : `apps/api/src/kyc/kyc.controller.ts:72`
commente « Un téléphone déjà enregistré renvoie 409 (contrainte UNIQUE(phone)) » et
`mapRegisterError` (`kyc.controller.ts:36-38`) traduit `23505` en 409. **Cette branche est
inatteignable** : la violation d'unicité ne peut plus se produire. Un contrôle apparent qui
n'existe plus est plus dangereux qu'un contrôle absent, car il est cité dans la
documentation et dans les revues.

**Remédiation :** réintroduire `CREATE UNIQUE INDEX clients_phone_key ON clients (phone)
WHERE deleted_at IS NULL` (migration), **et** remplacer les `LIMIT 1` sans `ORDER BY` par
une résolution déterministe qui **échoue** si le numéro est ambigu (`SELECT ... WHERE
phone = $1 AND deleted_at IS NULL` sans `LIMIT`, puis contrôle du nombre de lignes). Un
`LIMIT 1` silencieux sur un identifiant d'authentification ne doit pas exister.

---

### V-03 — Session client non révocable (Élevée)

```ts
// apps/api/src/client-portal/client-tokens.ts:6
const CLIENT_TTL_SECONDS = 8 * 60 * 60;
```

- `signClientToken` (`client-tokens.ts:16-22`) ne pose **ni `jti`, ni `sid`, ni
  `session_id`** : le jeton est purement stateless.
- `verifyClientToken` (`client-tokens.ts:24-32`) ne fait qu'un `jwtVerify` + contrôle de
  `cid`. **Aucune consultation serveur, donc aucune révocation possible.**
- `GET /api/v1/client/me` (`client-portal.controller.ts:109-115`) valide le jeton et rend
  le portefeuille. Il n'existe **aucune table de sessions client** : `client_otps`
  (`packages/database/migrations/0023_client_portal.sql:12-21`) ne contient que les codes
  OTP ; et comme en V-01, un OTP vérifié (`verified_at`) n'invalide rien globalement.
- Le controller n'expose que **trois** routes (`client-portal.controller.ts:93`, `:100`,
  `:109`). **Il n'y a pas de `POST /client/auth/logout`** — une recherche de `logout`,
  `revoke`, `session` dans `apps/api/src/client-portal/` ne renvoie qu'un seul résultat :
  le message d'erreur `client-portal.controller.ts:113`.

**Impact.** Sur **8 heures**, un jeton volé (SMS intercepté, appareil partagé, XSS, token
exfiltré via les journaux) donne un accès complet et **non révocable** au portefeuille
d'épargne. Le client ne peut pas terminer sa session : il doit attendre l'expiration. En cas
de compromission signalée, la banque **n'a aucun levier** pour couper l'accès.

**Aggravant.** `apps/api/src/client-portal/client-tokens.ts:9` utilise
`process.env.JWT_SECRET ?? 'dev-secret-change-me'` **sans garde de production**, alors que
le module des utilisateurs internes en a une :

```ts
// apps/api/src/auth/tokens.ts:14-15
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET est obligatoire en production.');
}
```

En pratique le démarrage échoue quand même puisque `tokens.ts` est chargé par le même
`AppModule` — c'est donc une **défense en profondeur manquante**, pas une exploitation
directe. Le point de vigilance réel est le **partage du même secret** entre sessions
back-office et sessions client : une compromission de l'une est une compromission de
l'autre, et il est impossible de révoquer un secret sans couper les deux populations.

**Remédiation :** table `client_sessions (id, client_id, jti, issued_at, expires_at,
revoked_at, user_agent, ip)` ; claim `jti` dans le jeton ; vérification de `revoked_at` à
chaque `me` ; `POST /client/auth/logout` ; « se déconnecter de tous mes appareils » ; secret
client **distinct** de celui des utilisateurs internes ; durée de vie **courte** (15–30 min)
avec renouvellement.

---

### V-04 — Code OTP client généré par `Math.random()` (Élevée)

```ts
// apps/api/src/client-portal/client-portal.controller.ts:27
const code = String(Math.floor(Math.random() * 10 ** 6)).padStart(6, '0');
```

`Math.random()` **n'est pas un générateur cryptographiquement sûr** : son état interne est
récupérable par un nombre restreint d'observations, ce qui permet de prédire les codes
suivants. Le même dépôt fait correctement ailleurs :

```
apps/api/src/auth/otp.ts:3   import { createHash, randomInt } from 'node:crypto';
apps/api/src/auth/otp.ts:10  return String(randomInt(0, 10 ** OTP_LENGTH)).padStart(OTP_LENGTH, '0');
```

L'OTP interne utilise `crypto.randomInt` ; l'OTP client, qui authentifie l'accès à
l'épargne du client final, utilise `Math.random()`. C'est une régression de sécurité
introduite par le module le plus récent et le plus sensible.

**Remédiation :** réutiliser `generateOtp` de `apps/api/src/auth/otp.ts` dans
`requestOtp`. Une seule fonction de génération d'OTP dans la codebase, testée, revue.

### V-05 — Code OTP en clair dans les logs (Élevée)

```ts
// apps/api/src/client-portal/client-portal.controller.ts:34
console.log(`[OTP client dev] client=${clientId} : ${code}`);
```

Voir analyse en §3.4. Points à retenir : (i) le préfixe « dev » ne conditionne rien, la
ligne s'exécute en production ; (ii) elle est en outre en violation de la règle de
conventions du dépôt (« no `console.*` in app code ») — ce qui indique que cette ligne
n'est pas passée en revue.

### V-06 — Secret de session client sans garde-fou production (Moyenne)

Traité en V-03 « Aggravant ». Correction : appliquer à `client-tokens.ts:9` la même garde
que `apps/api/src/auth/tokens.ts:14-15`, et surtout séparer les deux secrets.

---

### V-10 — `users.email` / `users.phone` sans unicité → login ambigu (Élevée)

Même cause que V-02, mais sur la table `users` :
`packages/database/migrations/0001_init.sql:231-232` déclarait
`UNIQUE (tenant_id, email)` et `UNIQUE (tenant_id, phone)`, toutes deux emportées par le
`CASCADE` de `0052_single_operator.sql:111`.

Le dépôt **documente lui-même** le trou dans ses fixtures :

```
apps/api/src/db/operator-fixtures.ts:276-280
 * `users` n'a AUCUNE contrainte d'unicité sur `email` (seuls `id` et
 * `invite_token` sont uniques) : `ON CONFLICT (email)` échouerait avec
 * « there is no unique or exclusion constraint matching ».
```

Conséquence sur l'authentification :

```sql
-- packages/database/migrations/0055_auth_functions_sans_tenant.sql:49-52
WHERE (u.email = p_identifier OR u.phone = p_identifier)
ORDER BY u.id
LIMIT 1;
```

Un login résout vers le compte de **plus petit `id`** portant cet identifiant, sans
avertissement. Scénarios : un compte créé en double laisse la session accessible au premier
arrivé ; un `POST /portal/users` en doublon peut s'attribuer l'adresse d'un salarié
existant. Ici la `LIMIT 1` est précédée d'un `ORDER BY id` — donc déterministe mais
**silencieusement fausse**, ce qui est plus grave qu'un `LIMIT 1` aléatoire.

**Remédiation :** `UNIQUE (lower(email))` sur `users` (email étant l'identifiant de login),
puis refus explicite à la création.

---

## 5. RBAC — l'élévation de privilèges de masse

### V-07 — Tous les rôles métier héritent de toute la matrice `super_admin` (Critique)

**La cause est un seed, et elle est explicite dans ses commentaires.**

```sql
-- packages/database/seeds/0010_rbac_roles_metier.sql:39-44
UPDATE roles
   SET parent_id = racine
 WHERE parent_id IS NULL
   AND code IN ('agent', 'caissier', 'chef_agence', 'dg',
                'agent_portail', 'agent_groups',
                'dg_cash', 'dg_groups', 'dg_roles', 'dg_structures');
```

Or `app_user_permissions` remonte **récursivement** la hiérarchie :

```sql
-- packages/database/migrations/0007_rbac_user_roles.sql:50-60
WITH RECURSIVE user_role_tree AS (
  SELECT r.id AS role_id, r.parent_id, ARRAY[r.id] AS path
  FROM user_roles ur JOIN roles r ON r.id = ur.role_id
  WHERE ur.user_id = p_user_id
  UNION ALL
  SELECT r.id, r.parent_id, t.path || r.id ...
```

Le seed dit lui-même le problème :

```
packages/database/seeds/0010_rbac_roles_metier.sql:21-23
-- TODO(produit) : remplacer cet héritage par une vraie matrice métier (un
-- caissier ne doit pas voir la comptabilité). Le découpage fin est une décision
-- fonctionnelle, pas une correction technique : il est hors périmètre ici.
```

**Résultat concret :** les 10 rôles métier listés au `UPDATE` héritent des **76
permissions** de `super_admin` (`packages/database/seeds/0007_rbac_operateur.sql:40-113`),
auxquelles s'ajoutent leurs permissions propres (seed 0010:52-91). Autrement dit :

| Rôle          | Permissions effectives | Réalité métier                            |
| ------------- | ---------------------- | ----------------------------------------- |
| `caissier`    | **76 + ses 6**         | encaisse des espèces                      |
| `agent`       | **76 + ses 10**        | instruit un dossier client sur le terrain |
| `chef_agence` | **76 + ses 6**         | périmètre d'une agence                    |
| `dg_roles`    | **76 + ses 7**         | gestion des rôles                         |

Un caissier peut **supprimer un rôle** (`roles.supprimer`), **supprimer un utilisateur**
(`utilisateurs.supprimer`), **supprimer un client** (`clients.supprimer`), **configurer la
comptabilité** (`comptabilite.configurer`) et **modifier le profil RBAC de n'importe qui**
(`roles.modifier` → `PUT /api/v1/roles/:id/permissions`,
`apps/api/src/roles/roles.controller.ts:54-68`). Il peut s'octroyer — ou octroyer à
n'importe quel compte — `credits.octroyer` en réécrivant une matrice.

C'est le niveau de contrôle qu'exige l'article 74 : séparation des tâches, traçabilité,
maîtrise des risques. Ici il n'y a **aucune séparation des tâches** : la totalité du
système est accessible à tout utilisateur non-admin.

**Aggravant.** `system` est également rattaché à `super_admin`
(`seeds/0007_rbac_operateur.sql:118-119`) et hérite donc des mêmes 76 permissions — sans
contrepoids : rien ne contrôle qui peut endosser `system`.

**Remédiation :** supprimer le rattachement au `super_admin` (seed 0010:39-44) et livrer une
**matrice métier explicite** par rôle, revue par le contrôle de conformité. C'est la décision
fonctionnelle mise en attente depuis le seed — elle ne peut plus attendre un déploiement réel.

---

### V-08 — Le rôle `comptable` a zéro permission (Élevée)

Le rôle est créé :

```sql
-- packages/database/seeds/0009_roles_metier.sql:28
('comptable',       'Comptable',                   false),
```

Puis **omis des deux listes** du seed 0010 :

- `packages/database/seeds/0010_rbac_roles_metier.sql:42-44` — liste du `UPDATE ... parent_id` : `'comptable'` absent ;
- `packages/database/seeds/0010_rbac_roles_metier.sql:86-90` — liste du `INSERT role_permissions` : `'comptable'` absent.

Résultat : `comptable` a `parent_id IS NULL` et **zéro ligne** dans `role_permissions`.
Donc `app_user_permissions` renvoie un ensemble vide et le compte est bloqué sur **100 %
des 43 gates** de l'application. Un poste-comptable est littéralement inutilisable.

C'est l'erreur inverse de V-07 : le même seed produit un caissier _trop puissant_ et un
comptable _impuissant_. Les deux stems du même défaut — la matrice n'a jamais été écrite,
l'héritage a été utilisé comme pansement.

---

### V-09 — `roles.supprimer` accordé mais jamais appliqué (Élevée)

La permission est dans la matrice `super_admin` (`seeds/0007_rbac_operateur.sql:61`) et
même dans celle du profil DG (`packages/database/migrations/0045_dg_profils_permissions.sql:18`).
Mais **aucun gate ne la vérifie**. La suppression d'un rôle est gardée par `modifier` :

```ts
// apps/api/src/roles/roles.controller.ts:70-75
@Delete(':id')
async remove(@Req() req: Request, @Param('id') roleId: string): Promise<Record<string, unknown>> {
  await gate(req, 'modifier');
  await removeRole(roleId);
  return { deleted: true };
}
```

Conséquence : `roles.supprimer` est une permission **accordée à 76+ comptes et contrôlée
par personne**. Un profil disposant seulement de `roles.lire` + `roles.modifier` peut
supprimer n'importe quel rôle non-template. La garde réelle est dans
`apps/api/src/roles/service.ts` (refus sur rôle template, testé en
`apps/api/src/roles/service.test.ts:152-161`), **pas** dans le RBAC.

Le même constat vaut pour `clients.supprimer` et `utilisateurs.supprimer` : accordés dans
la matrice, **aucun gate correspondant** — sur les clients, il n'existe même aucune route
`DELETE` (les deux seuls `@Delete` de l'API sont
`apps/api/src/roles/roles.controller.ts:70` et
`apps/api/src/reporting/reporting.controller.ts:114`). Une permission accordée sans gate
est un droit que l'on croit contrôler et qui ne l'est pas : c'est le pire cas, parce
qu'elle donne une **fausse assurance** lors d'une revue de sécurité.

**Remédiation :** soit aligner le gate sur la permission (`gate(req, 'supprimer')`), soit
retirer la permission de la matrice. **La première option est la seule conforme** — une
action destructive doit avoir son propre droit.

---

## 6. Partie 2 — Tests de non-régression proposés (code Vitest)

### 6.0 Où les placer, et pourquoi ils sont rouges aujourd'hui

**Un seul fichier proposé : `apps/api/src/db/rbac-matrix.test.ts`** (nouveau).

**Pourquoi un seul fichier** : les quatre tests partagent le même socle (connexion admin,
extraction de l'inventaire des gates, calcul des permissions effectives). Les séparer
imposerait de dupliquer l'extraction statique quatre fois et d'introduire quatre points de
divergence. `apps/api/src/db/` est le bon répertoire : c'est là que vit déjà le test
d'intégration RBAC qui vérifie précisément l'héritage `parent_id`
(`apps/api/src/db/access2.test.ts:150-168`). Les fixtures `operator-fixtures.ts` fournissent
`resetBusinessData`, `purgeTestRoles`, `operatorId`.

**Contraintes d'intégration à respecter** :

- `resetBusinessData` **préserve** `roles` et `role_permissions`
  (`apps/api/src/db/operator-fixtures.ts:29-40`) — c'est un référentiel, pas une donnée de
  test. Nos tests doivent donc **lire** les rôles du seed, pas les recréer.
- `fileParallelism: false` (`apps/api/vitest.config.ts:52`) : les fichiers de test sont
  sérialisés, le `TRUNCATE` d'un fichier ne peut pas écraser les fixtures d'un autre.
- `it.skipIf(!reachable)` si la base est injoignable — sinon la suite « passe à vide ».
- Les permissions effectives sont calculées par une CTE récursive **qui reproduit
  `app_user_permissions`** (migration 0007:50-60) : indispensable, car le test doit juger
  l'héritage, pas seulement les lignes directes.

### 6.1 Socs communs

```ts
// apps/api/src/db/rbac-matrix.test.ts  (PROPOSITION — non appliqué)
//
// Garde-fous de séparation des tâches — non-régression RBAC.
//
// Contexte : le seed packages/database/seeds/0010_rbac_roles_metier.sql rattache
// les rôles métier à `super_admin` (lignes 39-44). Comme app_user_permissions
// remonte récursivement parent_id (migration 0007_rbac_user_roles.sql:50-60),
// chaque rôle métier hérite des 76 permissions de la racine : un caissier peut
// supprimer un rôle, un client, un utilisateur et configurer la comptabilité.
// Symétriquement, `comptable` est absent des deux listes du seed 0010 et se
// retrouve avec zéro permission.
//
// Ces tests sont volontairement ÉCHOUANTS aujourd'hui. Ils documentent la cible.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Client } from 'pg';
import { Client as PgClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { operatorId } from './operator-fixtures.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const SRC_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// ---------------------------------------------------------------------------
// 1. Inventaire des gates : extraction statique des controllers.
//    Même logique que le contrôle de conformité (43 gates au 2026-02).
// ---------------------------------------------------------------------------

/**
 * Controllers dont le gate est factorisé par un helper local `gate(req, action)`
 * dont le module est codé en dur : on réinjecte le module pour reconstituer le
 * couple. C'est le seul moyen de couvrir ces controllers sans les modifier.
 */
const HELPER_GATES: Record<string, string> = {
  'roles/roles.controller.ts': 'roles',
  'savings/savings.controller.ts': 'epargne',
  'groups/groups.controller.ts': 'groupes',
  'structures/structures.controller.ts': 'parametrage',
  'tenant-settings/tenant-settings.controller.ts': 'parametrage',
  'tontines/tontines.controller.ts': 'tontines',
};

function walkControllers(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) walkControllers(p, out);
    else if (entry.endsWith('.controller.ts')) out.push(p);
  }
  return out;
}

/** Ensemble des `module.action` réellement appliqués par un gatePermission(). */
function collectGates(): Set<string> {
  const gates = new Set<string>();

  for (const file of walkControllers(SRC_ROOT)) {
    const rel = file.replace(SRC_ROOT.replace(/\\/g, '/'), '').replace(/^\//, '');
    const lines = readFileSync(file, 'utf8').split('\n');

    // (a) gatePermission(user, 'module', 'action') — littéral.
    for (const line of lines) {
      const m = line.match(/gatePermission\([^,]+,\s*'([^']+)'\s*,\s*'([^']+)'\s*\)/);
      if (m) gates.add(`${m[1]}.${m[2]}`);
    }

    // (b) gate(req, 'action') via un helper au module codé en dur.
    const helperModule = HELPER_GATES[rel];
    if (helperModule) {
      for (const line of lines) {
        const m = line.match(/\bgate\(req,\s*'([^']+)'\s*\)/);
        if (m) gates.add(`${helperModule}.${m[1]}`);
      }
    }

    // (c) gate(req, 'module', 'action') — portal.controller.ts.
    for (const line of lines) {
      const m = line.match(/\bgate\(req,\s*'([^']+)'\s*,\s*'([^']+)'\s*\)/);
      if (m) gates.add(`${m[1]}.${m[2]}`);
    }
  }
  return gates;
}

/** Matrice `super_admin` déclarée par le seed 0007 (source de vérité de la cible). */
function superAdminMatrix(): Set<string> {
  const seed = readFileSync(join(SRC_ROOT, '../../database/seeds/0007_rbac_operateur.sql'), 'utf8');
  const block = seed.slice(
    seed.indexOf('INSERT INTO role_permissions'),
    seed.indexOf('AS p(module, action)')
  );
  const set = new Set<string>();
  for (const m of block.matchAll(/\('([a-z_]+)',\s*'([a-z_]+)'\)/g)) set.add(`${m[1]}.${m[2]}`);
  return set;
}

/** Permissions effectives d'un rôle, héritage récursif compris (cf. migration 0007). */
async function effectivePermissions(admin: Client, code: string): Promise<string[]> {
  const r = await admin.query<{ perm: string }>(
    `WITH RECURSIVE tree AS (
       SELECT id, parent_id, ARRAY[id] AS path FROM roles WHERE code = $1
       UNION ALL
       SELECT r.id, r.parent_id, t.path || r.id
         FROM roles r JOIN tree t ON r.id = t.parent_id
        WHERE NOT r.id = ANY(t.path)
     )
     SELECT DISTINCT rp.module || '.' || rp.action AS perm
       FROM tree t JOIN role_permissions rp ON rp.role_id = t.id
      ORDER BY 1`,
    [code]
  );
  return r.rows.map(row => row.perm);
}

// ---------------------------------------------------------------------------
// 2. Politique de séparation des tâches (la cible que ces tests défendent).
// ---------------------------------------------------------------------------

/** Les 11 rôles métier créés par les seeds 0009/0010 (ni `system` ni `super_admin`). */
const BUSINESS_ROLES = [
  'dg', 'agent_portail', 'chef_agence', 'caissier', 'comptable', 'agent',
  'agent_groups', 'dg_cash', 'dg_groups', 'dg_roles', 'dg_structures',
];

/**
 * Permissions destructrices qu' AUCUN rôle ne doit détenir — pas même la racine.
 * Supprimer un rôle est un acte de gouvernance : il ne doit pas dépendre d'une
 * ligne de `role_permissions` accordée par un seed.
 */
const FORBIDDEN_FOR_EVERYONE = ['roles.supprimer'];

/**
 * Permissions réservées à `super_admin`. Autorisées à la racine, interdites à
 * tous les rôles métier.
 *
 * ⚠️ `system` est volontairement EXCLU de l'exemption, alors qu'il hérite de
 * super_admin (seed 0007_rbac_operateur.sql:118-119). C'est un choix de
 * conformité : tant que le rattachement de `system` n'est pas détaché et revu,
 * ce test reste rouge. Si le contrôle de conformité juge ce rattachement
 * acceptable (support), remplacer `SUPER_ADMIN_ONLY` par un ensemble incluant
 * 'system' — et le documenter comme décision de risque assumée.
 */
const SUPER_ADMIN_ONLY = [
  'utilisateurs.supprimer',
  'clients.supprimer',
  'comptabilite.configurer',
];

/** Permissions qu'un caissier ne doit jamais obtenir (séparation des tâches). */
const FORBIDDEN_FOR_CAISSIER = ['comptabilite.lire', 'credits.octroyer', 'roles.supprimer'];

/** Droits minimaux attendus du comptable pour que son poste soit utilisable. */
const COMPTABLE_MINIMUM = ['comptabilite.lire', 'comptabilite.creer', 'comptabilite.modifier'];

let admin: PgClient;
let reachable = true;

beforeAll(async () => {
  try {
    admin = new PgClient({ connectionString: ADMIN_URL });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
});

afterAll(async () => {
  if (!reachable) return;
  await admin.end();
});
```

---

### 6.2 Test A — aucune escalade de privilèges par héritage (CRITIQUE)

```ts
describe('Test A — permissions destructrices hors matrice racine', () => {
  it.skipIf(!reachable)('chaque rôle métier existe dans le catalogue', async () => {
    const { rows } = await admin.query<{ code: string }>(
      `SELECT code FROM roles WHERE code = ANY($1::text[])`,
      [BUSINESS_ROLES]
    );
    // Sans ce prérequis, les tests suivants « passeraient » sur un jeu incomplet.
    expect(rows.map(r => r.code).sort()).toEqual([...BUSINESS_ROLES].sort());
  });

  it.skipIf(!reachable)(
    'aucun rôle métier ne détient une permission réservée à super_admin',
    async () => {
      const forbidden = [...FORBIDDEN_FOR_EVERYONE, ...SUPER_ADMIN_ONLY];
      const offenders: string[] = [];

      for (const code of BUSINESS_ROLES) {
        const perms = await effectivePermissions(admin, code);
        for (const bad of forbidden) {
          if (perms.includes(bad)) offenders.push(`${code} → ${bad}`);
        }
      }

      expect(
        offenders,
        `Séparation des tâches violée (héritage super_admin, seed 0010:39-44) :\n  ` +
          offenders.join('\n  ')
      ).toEqual([]);
    }
  );

  it.skipIf(!reachable)(
    'super_admin ne détient AUCUNE permission interdite à tous',
    async () => {
      const perms = await effectivePermissions(admin, 'super_admin');
      const offenders = perms.filter(p => FORBIDDEN_FOR_EVERYONE.includes(p));
      expect(
        offenders,
        `Ces permissions ne doivent exister pour aucun rôle, racine comprise :\n  ` +
          offenders.join('\n  ')
      ).toEqual([]);
    }
  );

  it.skipIf(!reachable)(
    'super_admin détient bien les permissions qui lui sont réservées',
    async () => {
      // Test de symétrie : sans lui, on pourrait « corriger » V-07 en retirant
      // les permissions à la racine au lieu de couper l'héritage.
      const perms = await effectivePermissions(admin, 'super_admin');
      const missing = SUPER_ADMIN_ONLY.filter(p => !perms.includes(p));
      expect(missing, `Permissions réservées absentes de la racine : ${missing}`).toEqual([]);
    }
  );
});
```

**Pourquoi il est rouge aujourd'hui :**

- `super_admin ne détient AUCUNE permission interdite à tous` → **ROUGE**. `super_admin`
  possède `roles.supprimer` (`packages/database/seeds/0007_rbac_operateur.sql:61`).
- `aucun rôle métier ne détient une permission réservée à super_admin` → **ROUGE**. Les 10
  rôles métier rattachés à la racine (`seeds/0010_rbac_roles_metier.sql:39-44`) héritent de
  `utilisateurs.supprimer` (0007:50), `clients.supprimer` (0007:66) et
  `comptabilite.configurer` (0007:101), plus `roles.supprimer` (0007:61) — soit **40
  violations**. Le message d'échec les liste une à une.
- `chaque rôle métier existe dans le catalogue` → vert (seed 0009:21-34).
- `super_admin détient bien ses permissions réservées` → vert, et c'est volontaire : il
  empêche une correction superficielle consistant à retirer les permissions à la racine
  au lieu de couper l'héritage.

---

### 6.3 Test B — le rôle `comptable` est utilisable (ÉLEVÉE)

```ts
describe('Test B — le rôle comptable n’est pas verrouillé', () => {
  it.skipIf(!reachable)('comptable a au moins une permission effective', async () => {
    const perms = await effectivePermissions(admin, 'comptable');
    expect(
      perms.length,
      'Le rôle `comptable` est créé par seeds/0009_roles_metier.sql:28 mais est absent ' +
        'des DEUX listes du seed 0010 (parent_id ligne 42-44, permissions ligne 86-90) : ' +
        'il hérite de rien et ne reçoit rien.'
    ).toBeGreaterThan(0);
  });

  it.skipIf(!reachable)('comptable n’est pas bloqué sur 100 % des gates', async () => {
    const gates = [...collectGates()];
    expect(gates.length).toBeGreaterThan(0); // garde-fou : ne pas valider un inventaire vide

    const perms = new Set(await effectivePermissions(admin, 'comptable'));
    const openGates = gates.filter(g => perms.has(g));

    expect(
      openGates.length / gates.length,
      `comptable ouvre ${openGates.length}/${gates.length} gates. ` +
        `Un contrôleur comptable doit pouvoir saisir une écriture comptable.`
    ).toBeGreaterThan(0);
  });

  it.skipIf(!reachable)('comptable a ses droits minima de saisie comptable', async () => {
    const perms = new Set(await effectivePermissions(admin, 'comptable'));
    const missing = COMPTABLE_MINIMUM.filter(p => !perms.has(p));
    expect(missing, `Droits minima absents : ${missing}`).toEqual([]);
  });

  it.skipIf(!reachable)('comptable n’hérite pas de la matrice racine', async () => {
    const perms = await effectivePermissions(admin, 'comptable');
    const root = await effectivePermissions(admin, 'super_admin');
    // Un comptable qui a les 76 permissions de la racine est un admin déguisé.
    expect(perms.length).toBeLessThan(root.length / 2);
  });
});
```

**Pourquoi il est rouge aujourd'hui :** `comptable` n'est listé ni au `UPDATE ... parent_id`
(`seeds/0010_rbac_roles_metier.sql:42-44`) ni à l'`INSERT role_permissions`
(`seeds/0010_rbac_roles_metier.sql:86-90`). Résultat : `parent_id IS NULL` et zéro ligne de
permission → `perms.length === 0`. Les **quatre** tests sont rouges (le dernier passe par
accident — 0 < 38 — mais il mérite d'être gardé).

---

### 6.4 Test B2 — le caissier n'a pas de droits de direction (ÉLEVÉE)

```ts
describe('Test B2 — le caissier reste un caissier', () => {
  it.skipIf(!reachable)('le caissier ne détient aucun droit de direction', async () => {
    const perms = new Set(await effectivePermissions(admin, 'caissier'));
    const offenders = FORBIDDEN_FOR_CAISSIER.filter(p => perms.has(p));

    expect(
      offenders,
      `Un caissier encaisse des espèces ; il ne doit ni lire la comptabilité, ` +
        `ni octroyer un crédit, ni administrer les rôles. Offenses : ${offenders.join(', ')}`
    ).toEqual([]);
  });

  it.skipIf(!reachable)('le caissier conserve ses propres droits d’encaissement', async () => {
    const perms = new Set(await effectivePermissions(admin, 'caissier'));
    // Test de symétrie : on ne « corrige » pas B2 en vidant le rôle.
    for (const needed of ['caisse.lire', 'caisse.encaisser']) {
      expect(perms.has(needed), `Droit d'encaissement manquant : ${needed}`).toBe(true);
    }
  });

  it.skipIf(!reachable)('le caissier est plus étroit que le DG', async () => {
    const caissier = (await effectivePermissions(admin, 'caissier')).length;
    const dg = (await effectivePermissions(admin, 'dg')).length;
    expect(caissier).toBeLessThan(dg);
  });
});
```

**Pourquoi il est rouge aujourd'hui :** `caissier` est dans la liste du `UPDATE parent_id`
(`seeds/0010_rbac_roles_metier.sql:42`) et hérite donc des 76 permissions racines, dont les
trois testées : `comptabilite.lire` (0007:100), `credits.octroyer` (0007:77),
`roles.supprimer` (0007:61) — **3 violations**. Les deux autres tests sont verts et le
resteront : ils verrouillent la correction pour qu'on ne vide pas le rôle au lieu de le
restreindre.

---

### 6.5 Test C — la matrice racine suit les gates (et l'inverse)

> **Avertissement important, à lire avant d'adopter ce test.** Le Test C avait été
> formulé dans un seul sens : « _aucun gate sans permission correspondante_ ». Cette
> vérification a été exécutée pendant l'audit, et **elle est VERTE aujourd'hui** : les 43
> gates extraits des controllers sont tous couverts par la matrice `super_admin`
> (76 permissions), avec **0 gate orphelin**. Écrire ce test seul n'aurait rien protégé :
> il serait vert avant comme après n'importe quelle correction.
>
> Le vrai défaut est le **sens inverse**, et il est grave : **33 permissions sont
> accordées sans qu'aucun gate ne les contrôle** — dont `roles.supprimer`,
> `utilisateurs.supprimer` et `clients.supprimer` (V-09). Une permission non appliquée
> donne une fausse assurance lors d'une revue de sécurité. Le test ci-dessous porte donc
> sur les **deux** sens, et c'est le second qui est rouge.

```ts
/**
 * Permissions critiques : accordées dans la matrice mais dont l'absence de contrôle
 * doit être traitée comme un défaut. Si l'action est destructive, elle a son droit.
 */
const MUST_BE_ENFORCED = [
  'roles.supprimer',        // DELETE /api/v1/roles/:id
  'utilisateurs.supprimer', // suppression de compte
  'clients.supprimer',      // suppression de dossier client
];

describe('Test C — la matrice racine est alignée sur les gates', () => {
  it.skipIf(!reachable)('l’extraction des gates n’est pas vide', () => {
    // Garde-fou absolu : sans lui, les deux tests suivants « passeraient » sur une
    // extraction cassée (renommage de fichier, refactor des helpers de gate).
    const gates = collectGates();
    expect(gates.size, 'Aucun gatePermission() extrait — l’inventaire est-il cassé ?')
      .toBeGreaterThan(30);
  });

  it.skipIf(!reachable)(
    'C1 — tout gate appliqué a sa permission dans la matrice super_admin',
    () => {
      const gates = collectGates();
      const matrix = superAdminMatrix();
      const uncovered = [...gates].filter(g => !matrix.has(g)).sort();

      expect(
        uncovered,
        `Gates sans permission racine : le super_admin serait bloqué sur sa propre ` +
          `application.\n  ${uncovered.join('\n  ')}`
      ).toEqual([]);
    }
  );

  it.skipIf(!reachable)(
    'C2 — toute permission critique est réellement contrôlée par un gate',
    () => {
      const gates = collectGates();
      const unenforced = MUST_BE_ENFORCED.filter(p => !gates.has(p));

      expect(
        unenforced,
        `Permissions accordées mais jamais appliquées par un gatePermission(). ` +
          `Elles laissent croire à un contrôle qui n'existe pas :\n  ` +
          unenforced.join('\n  ')
      ).toEqual([]);
    }
  );

  it.skipIf(!reachable)(
    'C3 — aucune permission orpheline non revue (liste blanche explicite)',
    () => {
      const gates = collectGates();
      const matrix = superAdminMatrix();

      /**
       * Permissions accordées à la racine sans gate correspondant. Une partie est
       * légitime : ce sont des permissions de MENU (`lire` conditionne l'affichage
       * dans /api/v1/me, apps/api/src/me/me.controller.ts:33-59) ou des droits
       * réservés au front (`utilisateurs.configurer`, cf. portal.controller.ts:176).
       *
       * ⚠️ Cette liste est la PARTIE SENSIBLE du test : elle est vide aujourd'hui
       * alors que 33 permissions sont orphelines. Il faut la remplir EXPLICITEMENT,
       * permission par permission, avec un motif — c'est la revue de conformité qui
       * tranche, pas le développeur. Toute permission orpheline non listée fait
       * échouer le test.
       */
      const REVIEWED_ORPHANS = new Set<string>([
        // Exemples d'entrées de menu / visibilité d'écrans, sans gate métier :
        // 'tableau_de_bord.lire',
        // 'notifications.lire',
        // Exemples de droits de configuration utilisés par le front :
        // 'utilisateurs.configurer',
      ]);

      const orphans = [...matrix].filter(p => !gates.has(p)).sort();
      const unreviewed = orphans.filter(p => !REVIEWED_ORPHANS.has(p));

      expect(
        unreviewed,
        `${orphans.length} permissions orphelines, dont ${unreviewed.length} non revues.\n` +
          `Chaque permission orpheline doit être soit supprimée de la matrice, soit ` +
          `listée dans REVIEWED_ORPHANS avec son motif.\n  ${unreviewed.join('\n  ')}`
      ).toEqual([]);
    }
  );
});
```

**Pourquoi il est rouge aujourd'hui :**

- `C1` → **VERT**. Les 43 gates sont couverts. Test conservé comme garde-fou anti-régression.
- `C2` → **ROUGE**. Aucune des trois permissions critiques n'est appliquée :
  - `roles.supprimer` : `DELETE /api/v1/roles/:id` est gardé par `gate(req, 'modifier')`
    (`apps/api/src/roles/roles.controller.ts:72`) ;
  - `utilisateurs.supprimer` : aucun gate correspondant dans
    `apps/api/src/portal/portal.controller.ts` (ses 12 gates portent `lire`, `approuver`
    ou `configurer`) ;
  - `clients.supprimer` : aucun `@Delete` sur les clients dans toute l'API.
    → **3 violations.**
- `C3` → **ROUGE**. **33 permissions orphelines** sont accordées à `super_admin` sans
  gate, et `REVIEWED_ORPHANS` est vide. Liste complète, pour la revue :

  `caisse.executer`, `caisse.modifier`, `clients.exporter`, `clients.supprimer`,
  `comptabilite.configurer`, `comptabilite.executer`, `credits.approuver`,
  `credits.executer`, `credits.modifier`, `demandes.approuver`, `demandes.creer`,
  `demandes.lire`, `demandes.modifier`, `facturation.creer`, `facturation.executer`,
  `facturation.lire`, `notifications.creer`, `notifications.executer`,
  `notifications.lire`, `prospects.creer`, `prospects.modifier`, `recouvrement.creer`,
  `recouvrement.modifier`, `remboursements.creer`, `remboursements.executer`,
  `reporting.creer`, `reporting.executer`, `roles.creer`, `roles.supprimer`,
  `tableau_de_bord.lire`, `utilisateurs.creer`, `utilisateurs.modifier`,
  `utilisateurs.supprimer`.

  Seules `tableau_de_bord.lire` et `notifications.lire` sont probablement légitimes :
  elles ne servent qu'au filtrage du menu (`apps/api/src/me/me.controller.ts:106-108`).
  Les 31 autres demandent une décision de conformité.

---

## 7. Récapitulatif des tests proposés

| Test                                      | Fichier                               | Statut aujourd'hui | Échec attendu                                                                    | Passe après                                                                                                                                    |
| ----------------------------------------- | ------------------------------------- | ------------------ | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| **A** — pas d'escalade par héritage       | `apps/api/src/db/rbac-matrix.test.ts` | 🔴 ROUGE           | 40 violations (10 rôles × 4 permissions) + `super_admin` porte `roles.supprimer` | seed 0010:39-44 supprimé, matrice métier écrite, `roles.supprimer` retiré de 0007:61                                                           |
| **B** — `comptable` utilisable            | idem                                  | 🔴 ROUGE (4 tests) | `perms.length === 0`, 0/43 gates ouverts                                         | `comptable` ajouté au seed 0010 avec sa matrice propre                                                                                         |
| **B2** — `caissier` non-dirigeant         | idem                                  | 🔴 ROUGE           | 3 violations (`comptabilite.lire`, `credits.octroyer`, `roles.supprimer`)        | rattachement `parent_id` coupé pour `caissier`                                                                                                 |
| **C1** — couverture des gates             | idem                                  | 🟢 VERT            | —                                                                                | (garde-fou)                                                                                                                                    |
| **C2** — permissions critiques appliquées | idem                                  | 🔴 ROUGE           | 3 permissions accordées sans gate                                                | `roles.controller.ts:72` passe à `gate(req, 'supprimer')` ; gates `utilisateurs.supprimer` / `clients.supprimer` posés ou permissions retirées |
| **C3** — pas d'orpheline non revue        | idem                                  | 🔴 ROUGE           | 33 orphelines                                                                    | `REVIEWED_ORPHANS` rempli et justifié, ou permissions supprimées                                                                               |

**Ordre de mise en œuvre recommandé** : C2 et C3 d'abord (ils ne dépendent d'aucune
décision métier et rendent le terrain lisible), puis B et B2, puis A — qui exige la
matrice métier complète et donc une décision de gouvernance. Les tests sont conçus pour
pouvoir être mergés rouges sous `it.fails` si la CI l'exige, mais l'objectif est qu'ils
deviennent verts après la remédiation.

> **Deux tests complémentaires, non demandés mais fortement recommandés** : un test
> d'unicité de `clients.phone` et de `users.email` (V-02, V-10) — vérifiable par simple
> introspection de `pg_indexes` — et un test de révocabilité de session client (V-03), qui
> suppose d'abord la table `client_sessions` et ne peut donc pas être écrit avant la
> remédiation.

---

## 8. Plan de remédiation — séquencement

**Lot 0 — bloquant, avant toute mise en production (≈ 2 j)**

| #    | Action                                                                                             | Fichiers                                                    |
| ---- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| V-01 | Monter `authLimiter` sur `/api/v1/client/auth` ; compter les tentatives par fenêtre et par client  | `apps/api/src/main.ts:73-84`, `client-portal.controller.ts` |
| V-02 | Migration `UNIQUE (phone) WHERE deleted_at IS NULL` sur `clients` ; résolution sans `LIMIT 1` muet | nouvelle migration + `app_client_find_by_phone`             |
| V-04 | Réutiliser `generateOtp` (`crypto.randomInt`)                                                      | `client-portal.controller.ts:27`                            |
| V-05 | Supprimer le `console.log` du code OTP ; brancher une passerelle SMS                               | `client-portal.controller.ts:34`                            |
| C-03 | Garde `aml_status NOT IN ('gel','ppe')` dans `convertToClient` et `decideKyc`                      | `apps/api/src/kyc/service.ts:232, 316`                      |
| C-04 | Prendre `aml_status` réel dans l'insertion `kyc_checks`                                            | `apps/api/src/kyc/service.ts:291-293`                       |
| V-10 | `UNIQUE (lower(email))` sur `users` + refus à la création                                          | nouvelle migration                                          |

**Lot 1 — séparation des tâches (≈ 5 j, bloque toute ouverture réseau du back-office)**

1. Décision de gouvernance : matrice métier par rôle, revue et signée.
2. Supprimer le rattachement `parent_id` vers `super_admin`
   (`seeds/0010_rbac_roles_metier.sql:39-44`), livrer le seed de remplacement.
3. Ajouter `comptable` au seed (V-08).
4. Poser les gates `supprimer` manquants (V-09) — ou retirer les permissions.
5. Intégrer et faire passer `apps/api/src/db/rbac-matrix.test.ts` au vert.

**Lot 2 — conformité LCB-FT / RGPD (≈ 15 j)**

`client_sessions` + logout (V-03) ; `client_consents` + mention d'information (C-01) ;
`relationship_end` à la clôture réelle + job de purge (C-02) ; registre des
sous-traitants (C-05) ; procédure d'anonymisation à 5 ans (§3.3) ; classification des
risques client.

**Lot 3 — durcissement**

Secret client distinct (V-06) ; revue des 33 permissions orphelines (C3) ; audit de la
nomenclature des seeds (§0) ; tests E2E de non-régression sur les trois routes OTP.

---

## 9. Ce qu'il faut faire en premier

Si une seule chose doit être faite cette semaine : **le Lot 0**. V-01, V-02, C-03 et V-04
sont des failles exploitables soit par un tiers non authentifié, soit par un usager de rang
inférieur, et elles portent sur des fonds ou des données personnelles. Aucune décision de
gouvernance, aucun arbitrage produit n'est nécessaire pour les corriger — ce sont des
corrections techniques pures.

Le Lot 1 est le plus important en valeur mais il exige une décision : **qui a le droit de
supprimer un rôle ?** Cette question doit être tranchée par la gouvernance, pas par un
développeur. C'est pourquoi le Test A est écrit avec une liste de permissions explicite et
documentée plutôt qu'avec une heuristique.
