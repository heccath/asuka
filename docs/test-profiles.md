# Guide de recette — tous les profils de l'application

> **Objectif** : tester méthodiquement chaque profil (rôle) de l'application
> Asuka — connexion, menu visible, permissions accordées **et refusées**,
> parcours métier de bout en bout.
>
> **Prérequis** : API sur <http://localhost:4004>, web sur
> <http://localhost:3004> (voir [`getting-started.md`](getting-started.md)).
> Base PostgreSQL `asuka` migrée + seedée.

---

## 1. Les profils en un coup d'œil

| Code           | Nom                       | Périmètre principal                                                      | Entrée                       |
| -------------- | ------------------------- | ------------------------------------------------------------------------ | ---------------------------- |
| `super_admin`  | Administrateur plateforme | Console plateforme `/pf` (opérateurs, facturation, supervision, support) | `/login` → redirection `/pf` |
| `dg`           | Directeur général         | Tout en lecture, validations finales (crédits, utilisateurs), clôtures   | `/login` → `/bo`             |
| `risques`      | Risques & conformité      | Lecture seule + exports (conformité, audit)                              | `/login` → `/bo`             |
| `comptable`    | Comptable                 | Comptabilité (écritures, journaux, balance, FEC), config paramétrage     | `/login` → `/bo`             |
| `caissier`     | Caissier                  | Caisse complète (ouverture → opérations → clôture), guichet              | `/login` → `/bo`             |
| `comite`       | Comité de crédit          | Évaluation et décision des demandes de crédit                            | `/login` → `/bo`             |
| `agent`        | Agent de terrain          | Prospection, dossiers clients, crédit, terrain (le plus large)           | `/login` → `/bo`             |
| `recouvrement` | Agent de recouvrement     | Impayés, relances, contentieux                                           | `/login` → `/bo`             |
| `support`      | Support technique         | Console plateforme, lecture seule + sessions de support tracées          | `/login` → `/pf`             |
| `client`       | Client final              | Portail self-service (portefeuille, simulateur)                          | `/client/login` (OTP)        |

> Les rôles `super_admin` et `support` sont des **rôles plateforme** (tenant
> NULL) ; les 7 autres sont clonés dans chaque tenant à la création de
> l'opérateur (migration 0014). Le rôle `client` n'a pas de rôle RBAC : il
> passe par le portail OTP dédié.

---

## 2. Préparer l'environnement de test

### 2.1 Créer un opérateur de recette avec tous les profils

Le script crée un tenant en `essai`, le siège, **tous les profils clonés**,
3 produits (MCI/EPN/TON) et **un utilisateur par profil** :

```bash
yarn workspace @repo/api create:operator -- \
  --code TEST1 --name "IMF Recette" \
  --email admin@test.imf --password "Test1234!" \
  --firstName Jean --lastName Dupont
```

Sortie attendue : la liste des profils et des utilisateurs créés. Le mot de
passe est identique pour tous les utilisateurs du tenant.

### 2.2 Identifiants de connexion

| Profil                 | Identifiant                   | Mot de passe        |
| ---------------------- | ----------------------------- | ------------------- |
| super_admin (tenant)   | `admin@test.imf`              | `Test1234!`         |
| dg                     | `dg-test1@test.imf`           | `Test1234!`         |
| risques                | `risques-test1@test.imf`      | `Test1234!`         |
| comptable              | `comptable-test1@test.imf`    | `Test1234!`         |
| caissier               | `caissier-test1@test.imf`     | `Test1234!`         |
| comite                 | `comite-test1@test.imf`       | `Test1234!`         |
| agent                  | `agent-test1@test.imf`        | `Test1234!`         |
| recouvrement           | `recouvrement-test1@test.imf` | `Test1234!`         |
| super_admin plateforme | `recit-pf@test.test`          | `Asuka2026!Recette` |
| client                 | téléphone enregistré          | — (OTP 6 chiffres)  |

> La connexion accepte **email ou téléphone** comme identifiant.

### 2.3 Lancer les applications

```bash
yarn dev:api   # API sur http://localhost:4004
yarn dev:web   # Web sur http://localhost:3004
```

Sanity check : `curl http://localhost:4004/health` → `{"status":"ok",...}`.

---

## 3. Méthode de test d'un profil

Pour chaque profil, dérouler le même canevas :

1. **Connexion** — `/login`, saisir identifiant + mot de passe. Contrat réel :
   `POST /api/v1/auth/login` → **201** `{ token, user }` (BUG-1-005 — et non
   200 + `accessToken`).
   - Si OTP requis (compte avec MFA activé) : relever le code dans la
     console de l'API (`[OTP dev] purpose=login → ... : 123456`) et le saisir.
2. **Menu** — vérifier que la sidebar affiche **exactement** les entrées
   attendues (le menu est un reflet des permissions serveur renvoyées par
   `/api/v1/me`, pas un filtrage cosmétique).
3. **Accords (tests positifs)** — exécuter les actions clés du profil et
   vérifier le résultat attendu (201/200, données visibles).
4. **Refus (tests négatifs)** — tenter les actions interdites :
   - via l'UI : l'entrée de menu absente, le bouton masqué ;
   - via l'API (plus fiable) : `curl` avec le jeton du profil → **HTTP 403**
     `{"error":"forbidden",...}`.
5. **Déconnexion** — menu profil → « Déconnexion » → retour `/login`.

> Récupérer un jeton pour les tests négatifs :
>
> ```bash
> TOKEN=$(curl -s -X POST http://localhost:4004/api/v1/auth/login \
>   -H 'Content-Type: application/json' \
>   -d '{"identifier":"dg-test1@test.imf","password":"Test1234!"}' \
>   | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).token))")
> curl -s -o /dev/null -w '%{http_code}\n' -X POST http://localhost:4004/api/v1/caisse/operations \
>   -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{}'
> # → 403 attendu pour un profil sans permission caisse:executer
> ```

---

## 4. super_admin — Administrateur plateforme

### Connexion & entrée

- [ ] `/login` avec `recit-pf@test.test` → atterrit sur la **console plateforme** `/pf`.
- [ ] `/api/v1/me` renvoie `level: 'plateforme'`.

### Menu attendu (console `/pf`)

Opérateurs, Supervision, Facturation, Support, Notifications. **Pas** de menu
back-office métier (`/bo`) — sauf via **impersonation**.

### Tests positifs

- [ ] Créer un opérateur (onboarding : tenant + siège + profils + produits).
- [ ] Ouvrir la fiche d'un opérateur : KPI d'usage (compteurs, jamais de
      données métier de clients — US-P-25).
- [ ] Facturation : consulter les factures d'un opérateur.
- [ ] **Impersonation** : démarrer une session « agir comme » sur un tenant →
      la bannière d'impersonation est visible ; l'action est tracée.
- [ ] Terminer l'impersonation (bannière → « Quitter ») → retour console.

### Tests négatifs

- [ ] Un super_admin **sans tenant** ne doit pas pouvoir lire les clients
      d'un opérateur via l'API directe (RLS plateforme) → 403/404.
- [ ] Endpoint inconnu → 404 `not_found` (contrat inchangé).

---

## 5. dg — Directeur général

### Menu attendu

Pilotage (Tableau de bord), Clients (lecture), Crédits (lecture +
**approbation**), Groupes/Tontines/Épargne (lecture), Caisse (lecture +
**clôture**), Recouvrement (lecture + export), Comptabilité (lecture +
export), Reporting (+ configurer), Configuration (paramètres), Équipe
(utilisateurs : lire/configurer/**approuver**), Notifications (+ envoyer).

### Tests positifs

- [ ] Tableau de bord : KPI visibles, export possible.
- [ ] **Approuver** une demande de crédit en attente (validation finale).
- [ ] **Clôturer** la journée de caisse (clôture DG).
- [ ] Exporter la balance comptable (FEC/CSV).
- [ ] Approuver la création d'un utilisateur (workflow à double validation).

### Tests négatifs (→ 403)

- [ ] Créer/modifier un client (`clients:creer` absent).
- [ ] Exécuter une opération de caisse (`caisse:executer` absent).
- [ ] Créer une écriture comptable (`comptabilite:creer` absent).
- [ ] Évaluer une demande (`demandes:evaluer` absent — il approuve, il
      n'évalue pas).

---

## 6. risques — Risques & conformité

### Menu attendu

Tableau de bord, Prospects/Clients/Demandes/Crédits/Caisse/Recouvrement/
Reporting/Paramètres — **tout en lecture** + exports clients/crédits/reporting.

### Tests positifs

- [ ] Consulter dossiers clients et crédits.
- [ ] Exporter la liste des crédits (CSV).
- [ ] Exporter un rapport.

### Tests négatifs (→ 403)

- [ ] Toute **écriture** : créer client, approuver demande, clôturer caisse,
      créer écriture, configurer un produit → toutes interdites.
- [ ] Aucun bouton d'action (Approuver, Encaisser…) visible dans l'UI.

---

## 7. comptable — Comptable

### Menu attendu

Tableau de bord, Clients/Crédits/Caisse (lecture), **Comptabilité**
(lire/creer/modifier/exporter/**configurer**), Reporting (lire/exporter),
Paramètres (lire + configurer), Utilisateurs (lecture).

### Tests positifs

- [ ] Consulter les journaux, la balance, le grand livre.
- [ ] **Créer** une écriture manuelle (od) et la **modifier**.
- [ ] Générer l'export FEC.
- [ ] Configurer le plan comptable / mapping automatique.
- [ ] Configurer un paramètre financier.

### Tests négatifs (→ 403)

- [ ] Approuver une demande de crédit.
- [ ] Ouvrir/encaisser en caisse.
- [ ] Créer/modifier un client.
- [ ] Gérer les utilisateurs (créer/rôles).

---

## 8. caissier — Caissier

### Menu attendu

Tableau de bord, Prospects (lire/creer), Clients (lire/creer/modifier),
Crédits/Groupes (lecture), Tontines (lire/creer), Épargne (lire/creer),
**Caisse (complète)**, Notifications (+ envoyer). Pas de Comptabilité,
Reporting, Recouvrement, Utilisateurs.

### Tests positifs (parcours guichet complet)

- [ ] **Ouvrir** la caisse du jour (fond de caisse).
- [ ] Encaisser un remboursement d'échéance (espèces/mobile money).
- [ ] Recevoir un dépôt d'épargne, effectuer un retrait.
- [ ] Transférer de la caisse vers la banque (approvisionnement inverse).
- [ ] Consulter le journal de caisse et l'**exporter**.
- [ ] **Clôturer** la caisse : écarts calculés, clôture bloquante si écart
      non justifié.
- [ ] Créer un prospect puis un client au guichet.

### Tests négatifs (→ 403)

- [ ] Approuver une demande de crédit.
- [ ] Accéder à la comptabilité ou au reporting.
- [ ] Gérer les utilisateurs / rôles.
- [ ] Ouvrir une caisse d'une **autre structure** (scopage structure → 403/404).

---

## 9. comite — Comité de crédit

### Menu attendu

Tableau de bord, Prospects/Clients (lecture), **Demandes (lire +
approuver)**, **Crédits (lire + évaluer + décider)**, Reporting (lecture).

### Tests positifs

- [ ] Lister les demandes en attente d'évaluation.
- [ ] **Évaluer** une demande (score 5C, notes d'évaluation versionnées).
- [ ] **Décider** : accorder / refuser avec motif.
- [ ] **Approuver** une demande (vote du comité).

### Tests négatifs (→ 403)

- [ ] **Octroyer** (décaisser) un crédit (`credits:octroyer` absent — c'est
      le travail après décision, réservé au flux crédit/caisse autorisé).
- [ ] Créer un client ou un prospect.
- [ ] Toucher la caisse, la comptabilité, les utilisateurs.

---

## 10. agent — Agent de terrain

### Menu attendu (le plus large)

Tableau de bord, Prospects (complet), Clients (complet + approuver),
Demandes (lire/creer), Crédits (lire/creer/évaluer/décider/**octroyer**),
Groupes solidaires (lire/creer/modifier), Tontines (lire/creer/executer),
Épargne (lire/creer/executer), Caisse (lire/creer/executer), Recouvrement
(lire/executer), Notifications (+ envoyer). Pas de Comptabilité/Reporting/
Paramètres/Utilisateurs.

### Tests positifs

- [ ] Recruter un prospect, le **qualifier en client** (KYC complet).
- [ ] Créer une demande de crédit pour son client.
- [ ] Évaluer, décider puis **octroyer** (décaissement via caisse).
- [ ] Former un **groupe solidaire** (3–20 membres) et lancer un cycle.
- [ ] Créer une tontine et exécuter une levée.
- [ ] Exécuter une action de recouvrement terrain (visite, promesse).

### Tests négatifs (→ 403)

- [ ] Clôturer une caisse (`caisse:cloturer` absent).
- [ ] Exporter la comptabilité / accéder aux journaux.
- [ ] Configurer produits ou paramètres.
- [ ] Gérer les utilisateurs.

---

## 11. recouvrement — Agent de recouvrement

### Menu attendu

Tableau de bord, Prospects/Clients/Demandes (lecture), Crédits
(lire/creer/modifier/exporter), Caisse (lecture), **Recouvrement
(lire/executer/exporter)**, Reporting (lecture).

### Tests positifs

- [ ] Lister les impayés (échéances en retard, aging buckets).
- [ ] Lancer une **relance** (SMS/notification) et la tracer.
- [ ] Enregistrer une action de recouvrement (promesse de paiement).
- [ ] Passer un dossier en **contentieux**.
- [ ] Exporter la liste de recouvrement.
- [ ] Scoring de recouvrement visible (sous surveillance / douteuse).

### Tests négatifs (→ 403)

- [ ] Approuver/évaluer une demande.
- [ ] Ouvrir/clôturer une caisse.
- [ ] Créer un client (création réservée guichet/agent).
- [ ] Comptabilité, paramètres, utilisateurs.

---

## 12. support — Support technique (plateforme)

### Menu attendu (console `/pf`)

Opérateurs, Supervision, **Support** (sessions). Lecture seule sur les
modules métier (`lire` uniquement) + module support (lire/ouvrir/cloturer).

### Tests positifs

- [ ] Consulter la liste des opérateurs (compteurs d'usage, jamais de
      données métier).
- [ ] **Ouvrir une session de support** sur un tenant : objet, durée —
      l'accès est **limité, temporaire et entièrement tracé** (US-P-26).
- [ ] Pendant la session : consulter les écrans de l'opérateur en lecture.
- [ ] **Clôturer** la session → accès immédiatement révoqué.
- [ ] Vérifier dans l'audit_log que toutes les actions de la session sont
      tracées avec l'identité du support.

### Tests négatifs (→ 403)

- [ ] Modifier quoi que ce soit chez l'opérateur (aucune action d'écriture).
- [ ] Ouvrir une session de support sans objet / après clôture.
- [ ] Accéder à la facturation (module absent de sa matrice).

---

## 13. client — Client final (portail self-service)

> Le client ne passe **pas** par `/login` : son entrée est
> `/client/login` (authentification par **OTP téléphone**, sans mot de passe).

### Tests positifs

- [ ] `/client/login` → saisir le téléphone → code OTP 6 chiffres (lu dans
      la console API : `[OTP dev] purpose=... → ...`).
- [ ] `/client/portefeuille` : épargne, crédits, échéances, tontines du
      client connecté **uniquement**.
- [ ] `/client/simulateur` : simuler un crédit (mensualités, intérêts).
- [ ] Notifications reçues.

### Tests négatifs

- [ ] OTP expiré (> 5 min) ou faux (> 5 essais) → refus net.
- [ ] Téléphone inconnu → pas de fuite d'information (réponse identique).
- [ ] URL directe `/bo/...` depuis un compte client → refusé (pas de jeton
      back-office).

---

## 14. Cas d'erreur transverses (tous profils)

| Cas                       | Attendu                                                            |
| ------------------------- | ------------------------------------------------------------------ |
| Mot de passe faux         | 401 `invalid_credentials` — « Identifiants invalides. »            |
| 5 échecs consécutifs      | Compte **verrouillé** 15 min → 423 `account_locked`                |
| Compte désactivé          | 401 `account_inactive` (contrat réel — voir campagne 1, BUG-1-004) |
| Rate limit (login)        | > 10 req/min sur login/OTP → 429                                   |
| Jeton expiré              | 401 `unauthorized` → redirection `/login`                          |
| OTP expiré (5 min)        | Refus, possibilité de redemander un code                           |
| OTP erroné ×5             | Code invalidé, en demander un nouveau                              |
| Endpoint interdit au rôle | 403 `forbidden` (jamais 500)                                       |
| Endpoint inconnu          | 404 `{"error":"not_found"}`                                        |

### Vérification OTP sur un profil back-office (MFA)

- [ ] Activer le MFA sur le compte de test (`mfaEnabled`) → au login
      suivant, l'API renvoie `{requiresOtp: true, expiresIn: 300,
  delivery: 'sms'}` → l'écran passe à l'étape OTP → le code console
      valide la connexion.

---

## 15. Grille de synthèse (à cocher par campagne de recette)

| Profil           | Login OK | Menu conforme | Accord (clé)                   | Refus (403) | Logout |
| ---------------- | -------- | ------------- | ------------------------------ | ----------- | ------ |
| super_admin (pf) | ☐        | ☐             | ☐ onboarding+impersonation     | ☐           | ☐      |
| dg               | ☐        | ☐             | ☐ approbation crédit + clôture | ☐           | ☐      |
| risques          | ☐        | ☐             | ☐ exports                      | ☐ écriture  | ☐      |
| comptable        | ☐        | ☐             | ☐ écriture + FEC               | ☐           | ☐      |
| caissier         | ☐        | ☐             | ☐ cycle caisse complet         | ☐           | ☐      |
| comite           | ☐        | ☐             | ☐ évaluation + décision        | ☐           | ☐      |
| agent            | ☐        | ☐             | ☐ prospect→client→crédit       | ☐           | ☐      |
| recouvrement     | ☐        | ☐             | ☐ relance + contentieux        | ☐           | ☐      |
| support (pf)     | ☐        | ☐             | ☐ session tracée               | ☐ écriture  | ☐      |
| client (OTP)     | ☐        | ☐             | ☐ portefeuille + simulateur    | ☐           | ☐      |

**Campagne** : date ______ · testeur ______ · build/commit ____________

> Toute anomalie : noter le profil, la route API, la réponse HTTP reçue vs
> attendue, et le `request-id` présent dans les logs API.
