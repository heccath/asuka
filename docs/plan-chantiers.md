# Plan de chantiers — RBAC & client

Consolidation de l'audit RBAC en **5 chantiers** cohérents. Ce document ne redoit pas
l'audit : il regroupe les correctifs en unités de livraison, désigne un propriétaire par
fichier, et fixe les interdits de parallélisme.

Toutes les affirmations sont sourcées `fichier:ligne`. Les divergences avec l'audit
initial sont signalées explicitement (§ divergence).

---

## 0. Faits établis (socle commun)

| # | Fait | Source |
|---|------|--------|
| F1 | Le `super_admin` reçoit 76 permissions | `packages/database/seeds/0007_rbac_operateur.sql:112` (`WHERE r.code = 'super_admin'`) |
| F2 | Les 10 rôles métier sont rattachés à `super_admin` comme parent | `packages/database/seeds/0010_rbac_roles_metier.sql:39-44` |
| F3 | Les 10 rôles métier reçoivent 31 permissions **identiques** | `packages/database/seeds/0010_rbac_roles_metier.sql:52-91` |
| F4 | `app_user_permissions` remonte récursivement `roles.parent_id` (transitivité + garde anti-cycle) | `packages/database/migrations/0007_rbac_user_roles.sql:43-69`, anti-cycle ligne 63 |
| F5 | Les 4 routes d'écriture RBAC sont gardées par `roles.modifier` | `apps/api/src/roles/roles.controller.ts:32, 47, 60, 72` |
| F6 | `roles.modifier` fait partie des 76 → détenu par **tous** les rôles métier | `packages/database/seeds/0007_rbac_operateur.sql:61` + héritage F2/F4 |
| F7 | `system` hérite de `super_admin` (76 effectives) | `packages/database/seeds/0007_rbac_operateur.sql:118` |
| F8 | `comptable` est créé mais est absent des **deux** listes de 0010 | `packages/database/seeds/0009_roles_metier.sql:28` vs `0010:42-44` et `0010:86-90` |
| F9 | `setPermissions` fait un `DELETE` puis ré-insert — écrasement total | `apps/api/src/roles/service.ts:88-92` |
| F10 | `removeRole` ne bloque que les rôles `is_template` et les rôles encore peuplés | `apps/api/src/roles/service.ts:107-111` |

### Quantification de l'écart (F2 + F3 + F4)

`76` (héritage) `+` `31` (propres) `−` `2` (déjà dans le socle) `=` **78 effectives**.

Les 2 permissions de 0010 absentes du socle 0007 sont exactement :

- `roles.configurer` (`0010:83`)
- `structures.lire` (`0010:73`)

→ Les 10 rôles métier ont donc **2 permissions de plus que le `super_admin`** : la
hiérarchie est inversée, le fils est plus puissant que la racine. C'est l'invariant à
casser, et il est mesurable par une requête SQL (critère de fin CH-2).

---


## CHANTIER 1 — Verrouiller l'API RBAC (P0, faille d'élévation)

**Objectif.** Fermer la voie d'élévation : plus aucune route d'écriture RBAC ne doit être
atteignable avec une permission détenue par un rôle métier non privilégié. Un `caissier`
ne doit plus pouvoir réécrire une matrice de permissions ni supprimer un rôle.

**Taille : M** (4 fichiers, ~1 journée).

**Périmètre de fichiers (propriétaire exclusif du chantier).**

| Fichier | Action |
|---------|--------|
| `apps/api/src/roles/roles.controller.ts` | Sortir de `roles.modifier` : `POST /roles` → `roles.creer`, `DELETE /roles/:id` → `roles.supprimer`, `PUT /roles/:id/permissions` → `roles.configurer`, `PATCH /roles/:id` → `roles.modifier` |
| `apps/api/src/roles/service.ts` | Empêcher l'auto-élévation : refuser `setPermissions` / `removeRole` sur `super_admin` et `system` |
| `apps/api/src/delegations/delegations.controller.ts:19-23` | Corriger le **module** du gate : les délégations ne sont pas du RBAC, elles sont aujourd'hui gardées par `roles.lire`/`roles.modifier` |
| `apps/api/src/common/auth/permissions.ts` | Ajouter le helper de test « possède toutes les permissions requises » si le contrôle d'élévation en a besoin |

**Ordre d'exécution interne.**

1. `permissions.ts` — helper d'abord (aucun autre fichier ne compile contre une
   signature absente).
2. `roles.controller.ts` — les 4 gates. Une seule passe, **pas de commit intermédiaire** :
   entre `roles.modifier` et `roles.creer` sur `POST /roles`, le contrôle est
   contradictoire.
3. `roles.service.ts` — garde-fous `super_admin` / `system`. Doit suivre le controller,
   car le test de non-régression appelle l'API.
4. `delegations.controller.ts` — dernier, car il change le module du gate et élargit le
   blast radius aux tests de délégations.

**Ce qu'il ne faut PAS faire en parallèle.**

- ❌ Ne pas toucher `seed 0010` pendant ce chantier. CH-1 retire la porte ; CH-2 change
  qui possède la clé. Modifier les deux en même temps rend tout test vert/non-vert
  ininterprétable.
- ❌ Ne pas toucher `apps/web` : le front expose encore des boutons qui vont commencer à
  renvoyer 403 (voir § chevauchement et CH-5).

**Critère de fin vérifiable.**

```sql
-- Un caissier ne doit plus avoir les permissions d'administration RBAC.
SELECT r.code,
       bool_or(rp.action IN ('creer','supprimer','configurer')) AS admin_rbac
  FROM roles r
  JOIN role_permissions rp ON rp.role_id = r.id
 WHERE r.code = 'caissier'
 GROUP BY r.code;
-- attendu : admin_rbac = false
```

Plus, en test d'API : un utilisateur `caissier` reçoit `403 forbidden` sur
`POST /api/v1/roles`, `PUT /api/v1/roles/:id/permissions`, `DELETE /api/v1/roles/:id` ;
et `DELETE` sur `super_admin` échoue même pour un `super_admin`.

**Risque.** `roles.creer`, `roles.supprimer` existent déjà au socle (0007:61) mais
`roles.configurer` n'existe que dans 0010 (l. 83). Si CH-1 livre avant CH-2, les 10 rôles
métier n'ont ni `roles.configurer` ni `roles.creer` → **le DG perd l'éditeur RBAC**.
C'est le risque n°1 du plan, traité par CH-2 (§ ordre global).

---



## CHANTIER 2 — Rétablir la matrice métier en base (P0, cause racine)

**Objectif.** Supprimer l'héritage `parent_id → super_admin` des 10 rôles métier, poser
une matrice différenciée par rôle, et brancher `comptable`. Ramener l'invariant : **aucun
rôle métier ne peut détenir plus de permissions que le `super_admin`**.

**Taille : L** (décision fonctionnelle + données ; le plus gros chantier du plan).

**Périmètre de fichiers (propriétaire exclusif).**

| Fichier | Action |
|---------|--------|
| `packages/database/seeds/0010_rbac_roles_metier.sql` | **Propriétaire unique.** Cœur du chantier : l. 39-44 (détacher), l. 52-91 (matrice), l. 86-90 (inclure `comptable`) |
| Nouveau `packages/database/migrations/0064_*.sql` | Corriger les bases **déjà peuplées** (un seed ne rattrape pas une installation existante) |
| `packages/database/seeds/0007_rbac_operateur.sql` | Commentaire seulement (l. 93-118) — ne pas toucher à la matrice du `super_admin` |

**Ordre d'exécution interne.**

1. Décider la matrice cible (décision **produit**, pas technique — le TODO de 0010 l. 21-23
   le dit explicitement). Le seed ne fait qu'appliquer.
2. Réécrire 0010 : `parent_id = NULL` pour les 10 rôles, `comptable` inclus dans les
   listes, permissions différenciées.
3. Écrire la migration 0064 qui **rejoue** la même correction sur les bases existantes
   (`UPDATE roles SET parent_id = NULL WHERE code IN (...)`, puis
   `DELETE FROM role_permissions WHERE role_id IN (...)` avant ré-insert).
4. Ensuite seulement : `yarn workspace @repo/database migrate` puis `seed`.

**Ce qu'il ne faut PAS faire en parallèle.**

- ❌ Ne pas scinder « détachement de l'héritage » et « définition de la matrice ». Même
  fichier, même décision produit. Splitting crée un état intermédiaire où les rôles
  métier ont **0 permission** → le bug du « menu vide » que 0010 prétend corriger
  (l. 11-14) ressuscite.
- ❌ Ne pas bloquer la décision fonctionnelle dans une PR de code.

**Critère de fin vérifiable.**

```sql
-- (a) plus aucun rôle métier n'hérite de super_admin
SELECT code, parent_id FROM roles
 WHERE code IN ('agent','agent_portail','agent_groups','caissier','chef_agence',
                'dg','dg_cash','dg_groups','dg_roles','dg_structures','comptable');
-- attendu : parent_id IS NULL sur les 11 lignes

-- (b) aucun rôle métier n'excède le super_admin (effectives via app_user_permissions)
SELECT u.email, count(*) AS effectives
  FROM users u, app_user_permissions(u.id) GROUP BY u.email;
-- attendu : aucune ligne > 76

-- (c) comptable n'est plus vide
SELECT count(*) FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
 WHERE r.code = 'comptable';
-- attendu : > 0
```

**Risque.** Régression fonctionnelle large : retirer l'héritage retire des droits réels
à 10 rôles. Le symptôme le plus probable est un 403 sur une route métier dont le gate
n'a jamais été posé (voir CH-3) — c'est-à-dire un bug **présent avant** CH-2 mais masqué
par l'héritage. CH-3 doit donc être lu comme la suite logique, pas comme un supplément.

---



## CHANTIER 3 — Poser les gates manquants (P1)

**Objectif.** Chaque permission du socle doit contrôler au moins une route. Une
permission qui ne contrôle rien est une illusion de sécurité : elle apparaît dans
l'éditeur RBAC web, se coche, se décoche, et ne protège rien.

**Taille : L** (33 permissions, ~8 contrôleurs).

**Périmètre de fichiers.** Un contrôleur par module, dans l'ordre de risque :

| Priorité | Fichier | Permissions à poser |
|----------|---------|---------------------|
| 1 | `apps/api/src/portal/portal.controller.ts:132-208` | `utilisateurs.creer`, `utilisateurs.modifier`, `utilisateurs.supprimer` |
| 2 | `apps/api/src/kyc/kyc.controller.ts:64-214` | `clients.supprimer`, `clients.exporter` |
| 3 | `apps/api/src/accounting/accounting.controller.ts` | `comptabilite.configurer`, `comptabilite.executer` |
| 4 | `apps/api/src/credits/credits.controller.ts` | `credits.approuver`, `credits.executer`, `credits.modifier` |
| 5 | `apps/api/src/cash/cash.controller.ts` | `caisse.executer`, `caisse.modifier` |
| 6 | `notifications/`, `reporting/`, `savings/`, `tontines/`, `groups/`, `collections/` | le reliquat |

**Ordre d'exécution interne.** Par module, du plus sensible au moins sensible. Un seul
contrôleur par commit, pour isoler une régression 403.

**Ce qu'il ne faut PAS faire en parallèle.**

- ❌ Ne pas poser un gate sur une route dont le module métier n'a pas de permission
  correspondante dans le socle : le 403 serait garanti pour tout le monde. Vérifier
  l'existence de la permission **avant** d'écrire le gate.
- ❌ Ne pas commencer avant que CH-2 ait posé la matrice : sinon on ne sait plus à qui
  attribuer les permissions nouvellement contrôlées.

**Critère de fin vérifiable.** La requête d'inventaire des permissions non contrôlées
(§ divergence) doit retourner **zéro ligne**. Plus : `yarn workspace @repo/api test` vert.

**Risque.** Régression fonctionnelle maximale de tout le plan. Chaque gate posé peut
retirer l'accès à un rôle qui fonctionnait « par chance » via l'héritage de CH-2.
Mitigation : poser les gates **après** CH-2, module par module, avec un compte réel de
chaque rôle pour valider.

---

## CHANTIER 4 — Non-régression et vérifications (P1, transverse)

**Objectif.** Empêcher la régression. Le correctif doit être vérifié par le test, sinon
le prochain `db:reset` le casse.

**Taille : M.**

**Périmètre de fichiers.**

| Fichier | Contenu |
|---------|---------|
| Nouveau `apps/api/src/roles/roles.rbac.test.ts` | Non-régression CH-1 : 403 par rôle métier sur les 4 routes d'écriture |
| Nouveau test d'inventaire de matrice | Non-régression CH-2 : aucun rôle métier > `super_admin`, `comptable` non vide |
| `apps/api/src/roles/roles.controller.ts` (commentaire l. 1-3) | Le commentaire annonce `roles.lire / roles.modifier` — **devient faux** après CH-1 |
| `docs/security.md`, `docs/actors.md` | Matrice par rôle et modèle de délégation documentés |

**Ordre d'exécution interne.** Les tests d'inventaire de matrice d'abord (ils couvrent
CH-2), puis les tests 403 (CH-1), puis la doc.

**Ce qu'il ne faut PAS faire en parallèle.**

- ❌ Les tests de matrice et la migration 0064 ne peuvent pas être écrits en même temps :
  le test doit figer l'état **attendu**, qui est la sortie de CH-2.

**Critère de fin vérifiable.** `yarn workspace @repo/api test` et
`yarn workspace @repo/web test` verts ; les 3 requêtes SQL des critères CH-1/CH-2
passent sur une base `db:reset`.

**Risque.** Faible. Le risque est l'inverse : ne pas le faire, et voir CH-2 annulé au
prochain `db:reset`.

---

## CHANTIER 5 — Alignement du client web (P2)

**Objectif.** Le client ne doit plus afficher une action qu'il ne peut pas exécuter. Après
CH-1, un `caissier` voit `/bo/roles` dans son menu (le menu est filtré sur `roles.lire`,
que le caissier possède) mais tous ses boutons échoueront en 403.

**Taille : M.**

**Périmètre de fichiers (propriétaire exclusif).**

| Fichier | Action |
|---------|--------|
| `apps/web/src/app/bo/roles/page.tsx` | Conditionner les `RowAction` « Permissions » (l. 327) et « Supprimer » (l. 333) et le formulaire de création (l. 212, 264) à la permission réellement détenue |
| `apps/web/src/lib/roles.ts` | Exposer la liste des permissions du client (la session expose déjà `permissions`, cf. `me.controller.ts:139`) |
| `apps/web/src/lib/menu.ts` | Aligner sur `MENU_DEFINITION` de `me.controller.ts:33-59` — les deux listes sont dupliquées |

**Ordre d'exécution interne.** `roles.ts` (helper) → `page.tsx` (usage) → `menu.ts`
(dédup). Le menu est filtré côté serveur par `can(module)` (`me.controller.ts:105-108`)
alors que `apps/web/src/lib/menu.ts:58-60` refait le filtre en mode démo : les deux
doivent rester alignés, sinon le menu démo et le menu réel divergent.

**Ce qu'il ne faut PAS faire en parallèle.**

- ❌ Ne pas commencer avant CH-1 **et** CH-3 : la liste des permissions à vérifier côté
  client n'est stable qu'une fois les gates posés.

**Critère de fin vérifiable.** Un `caissier` connecté ne voit ni « Supprimer » ni
l'éditeur de permissions sur `/bo/roles` ; `yarn workspace @repo/web test` vert.

**Risque.** Faible techniquement, mais **fort en expérience** : sans ce chantier, CH-1
dégrade l'IHM (boutons morts) et sera perçu comme une régression produit.

---



## Ordre global et interdits de parallélisme

```
CH-1 (verrou API)  ──►  CH-2 (matrice base)  ──►  CH-3 (gates manquants)  ──►  CH-5 (web)
                            │
                            └──────────►  CH-4 (non-régression, suit CH-2)
```

**Règles absolues :**

1. **CH-1 avant CH-2.** Retirer la porte avant de changer qui a la clé. Dans l'autre
   sens, on élargit l'accès pendant qu'on referme.
2. **CH-2 avant CH-3.** On ne peut pas attribuer une permission qu'on n'a pas encore
   décidée.
3. **CH-2 non-splittable** (héritage + matrice + `comptable` = un seul état cohérent).
4. **`seed 0010` a un seul propriétaire : CH-2.** Aucun autre chantier n'y écrit.
5. **CH-4 ne s'écrit qu'après** que l'état attendu est figé par CH-2.

### Propriétaires de fichiers (résolution des chevauchements)

| Fichier | Chantiers concernés | Propriétaire | Règle |
|---------|--------------------|--------------|-------|
| `seeds/0010_rbac_roles_metier.sql` | CH-2 (+ impact CH-1, CH-3) | **CH-2** | CH-1 et CH-3 ne l'ouvrent pas. S'ils ont besoin d'une permission, ils la demandent à CH-2. |
| `apps/api/src/roles/roles.controller.ts` | CH-1, CH-3, CH-4 | **CH-1** | CH-3 pose `roles.lire` **dans CH-1** (un seul commit). CH-4 ne fait que commenter. |
| `apps/api/src/roles/service.ts` | CH-1 | **CH-1** | — |
| `apps/api/src/common/auth/permissions.ts` | CH-1, CH-3 | **CH-1** | CH-3 le consomme, ne le modifie pas (sauf demande explicite). |
| `apps/web/src/app/bo/roles/page.tsx` | CH-5 (+ impact CH-1) | **CH-5** | CH-1 ne touche pas le front. |
| `seeds/0007_rbac_operateur.sql` | CH-2 (lecture), CH-3 (référence) | **CH-2** | 0007 est la source de vérité du socle : personne n'y ajoute de permission. |
| Nouveau `migrations/0064_*.sql` | CH-2 | **CH-2** | Une seule migration pour tout le chantier. |

**Chevauchement le plus sensible : `seed 0010`.** Il est au cœur de trois corrections
(78 effectives / `comptable` vide / matrice non différenciée) et il est **lu** par CH-1
(qui a besoin de `roles.configurer`) et CH-3 (qui a besoin de savoir qui détient quoi).
C'est la raison pour laquelle CH-2 est séquentiel et non parallélisable, et la raison pour
laquelle les gates de CH-3 ne peuvent pas être posés « au fil de l'eau ».

---

## Divergence avec l'audit initial : 33 et non 42 permissions non contrôlées

L'audit annonçait **42** permissions du `super_admin` sans gate. Un inventaire exact des
`gatePermission` sur l'ensemble des `*.controller.ts` de `apps/api/src` donne :

- `76` permissions au socle (0007)
- `43` effectivement contrôlées par un gate
- **`33` non contrôlées**

Liste exacte des 33 :

```
caisse.executer         caisse.modifier         clients.exporter        clients.supprimer
comptabilite.configurer comptabilite.executer  credits.approuver       credits.executer
credits.modifier        demandes.approuver      demandes.creer          demandes.lire
demandes.modifier       facturation.creer       facturation.executer    facturation.lire
notifications.creer     notifications.executer  notifications.lire      prospects.creer
prospects.modifier      recouvrement.creer     recouvrement.modifier   remboursements.creer
remboursements.executer  reporting.creer         reporting.executer      roles.creer
roles.supprimer         tableau_de_bord.lire    utilisateurs.creer      utilisateurs.modifier
utilisateurs.supprimer
```

Requête de vérification (à rejouer en fin de CH-3) :

```sql
WITH gated(module, action) AS (VALUES
  ('comptabilite','creer'),('comptabilite','exporter'),('comptabilite','lire'),
  ('comptabilite','modifier'),('utilisateurs','lire'),('utilisateurs','configurer'),
  ('utilisateurs','approuver'),('caisse','creer'),('caisse','encaisser'),
  ('caisse','lire'),('caisse','ouvrir'),('caisse','transferer'),('caisse','cloturer'),
  ('recouvrement','executer'),('recouvrement','lire'),('credits','creer'),
  ('credits','decider'),('credits','evaluer'),('credits','lire'),('credits','octroyer'),
  ('roles','lire'),('roles','modifier'),('groupes','lire'),('groupes','creer'),
  ('groupes','modifier'),('clients','lire'),('clients','creer'),('clients','approuver'),
  ('clients','modifier'),('prospects','lire'),('parametrage','lire'),
  ('parametrage','configurer'),('notifications','envoyer'),('epargne','creer'),
  ('epargne','executer'),('epargne','lire'),('remboursements','lire'),
  ('reporting','lire'),('reporting','configurer'),('reporting','exporter'),
  ('tontines','lire'),('tontines','creer'),('tontines','executer')
), socle AS (
  SELECT DISTINCT rp.module, rp.action FROM role_permissions rp
    JOIN roles r ON r.id = rp.role_id WHERE r.code = 'super_admin'
)
SELECT s.* FROM socle s LEFT JOIN gated g USING (module, action)
 WHERE g.module IS NULL ORDER BY s.module, s.action;
-- attendu en fin de CH-3 : 0 ligne
```

**Écart probable :** l'audit a compté des permissions « sans gate dédié » en incluant des
actions couvertes par un gate-parent (`roles.modifier` couvrant `roles.creer`, etc.) ou des
permissions issues du socle 0010. **Cela ne change pas le constat** — le problème de fond
est identique — mais la liste exacte ci-dessus est plus exploitable : elle découpe le
travail en 6 modules au lieu d'un chantier indistinct de 42 tâches. Le seuil du critère
de fin est donc **33 → 0**.

---

## Récapitulatif

| Chantier | Objet | Taille | Dépend de | Bloque |
|----------|-------|--------|-----------|--------|
| CH-1 | Verrouiller l'API RBAC | M | — | CH-2, CH-3, CH-5 |
| CH-2 | Rétablir la matrice métier | L | CH-1 | CH-3, CH-4, CH-5 |
| CH-3 | Poser les 33 gates manquants | L | CH-1, CH-2 | CH-5 |
| CH-4 | Non-régression + doc | M | CH-2 | — |
| CH-5 | Alignement du client web | M | CH-1, CH-3 | — |
