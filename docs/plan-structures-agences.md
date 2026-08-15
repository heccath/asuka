# Plan — Structures & agences : consultation, gestion et scopage

> **Statut** : plan de référence à suivre à la lettre (même format que
> plan-amelioration.md). Contexte : migration `0005_structure_scoping` (RLS par
> structure + `app_visible_structures()`), `tenant.ts` (scope posé depuis le
> claim JWT `sid`), `actors.md` §2, `multi-tenant.md` §7.

## 1. Point des mécanismes absents

L'infrastructure DB existe déjà (isolation par structure, sous-arbre visible :
le siège voit tout, une agence se voit elle-même + ses points de service), mais
**rien ne l'expose côté produit** :

| # | Mécanisme manquant | Constat |
| --- | --- | --- |
| M1 | **Consulter les données d'une agence précise** | Le scope structure est posé depuis le jeton (`sid`), jamais modifiable : le DG voit « tout » ou « rien » mais ne peut pas se mettre en vue « Agence Dakar » |
| M2 | **Sélecteur d'agence** (header) | Absent — aucune UI pour changer de périmètre de consultation |
| M3 | **Filtre par agence sur les listes** | Clients, prospects, caisse, recouvrement, crédits… ne proposent aucun filtre structure |
| M4 | **Dashboards/KPIs par agence** | Tous les KPIs sont consolidés « IMF » — pas de vue par agence (portefeuille, encaissements du jour, PAR de l'agence) |
| M5 | **CRUD structures branché sur l'API** | `parametrage` crée/modifie des agences en démo uniquement — aucun endpoint tenant `/api/v1/structures` |
| M6 | **« Gérer telle agence »** | Rattacher un responsable/chef d'agence, transférer la gestion, suspendre ou fermer une agence — inexistant |
| M7 | **Contrôle de consultation par structure** | La règle « qui peut voir telle agence » est codée en RLS mais invisible, non testée E2E, non vérifiable dans l'UI |

## 2. Règles cibles (à valider avec le métier)

- **RG-S1** : le périmètre de consultation d'un utilisateur = sa structure + ses
  descendantes (`app_visible_structures()`). Le **siège (DG)** couvre tout
  l'opérateur.
- **RG-S2** : le DG peut **se placer en vue d'une agence précise** (sélecteur) —
  toutes les listes et KPIs de l'écran suivent ce périmètre. La vue courante est
  sauvegardée (localStorage) et réinitialisable (« Toutes les agences »).
- **RG-S3** : le changement de périmètre est **autorisé côté serveur** : la
  structure demandée doit appartenir à `app_visible_structures()` de l'utilisateur,
  sinon 403. Le scope reste transactionnel (jamais persisté côté serveur).
- **RG-S4** : les agences se **créent/ferment** par le DG et le super admin
  (gate `parametrage.configurer`, comme les produits) — une agence fermée
  disparaît des vues et du sélecteur.
- **RG-S5** : un utilisateur est rattaché à **une** structure ; le DG peut
  **affecter un responsable** (chef d'agence) et **transférer** des membres —
  actions tracées (audit).

## 3. Backlog (à suivre dans l'ordre)

### Phase S1 — API : périmètre de consultation commutable · ✅ FAIT (14/08/2026)

| # | Tâche | DoD | État |
| --- | --- | --- | --- |
| S1.1 | `GET /api/v1/structures` : structures visibles de l'utilisateur (`app_visible_structures` filtré RLS tenant) — gate `parametrage.lire` | liste triée (siège, agences, points) | ✅ |
| S1.2 | `POST /api/v1/me/scope` `{ structureId }` : vérifie l'appartenance à `app_visible_structures()`, sinon 403 ; ne persiste rien (l'en-tête `X-Structure` porté par le client, validé à chaque requête) | tests Vitest : DG → agence OK, agence → hors périmètre 403 | ✅ |
| S1.3 | `tenant.ts` : si l'en-tête `X-Structure` est présent et validé (∈ sous-arbre visible), le scope structure le suit ; sinon repli `sid` | tests Vitest : scope effectif vérifié en RLS | ✅ |

### Phase S2 — API : CRUD structures tenant · ✅ FAIT (14/08/2026)

| # | Tâche | DoD | État |
| --- | --- | --- | --- |
| S2.1 | `POST /api/v1/structures` (nom, type, zone, parent_id) — gate `parametrage.configurer`, audit | création tracée, retour structure | ✅ |
| S2.2 | `PATCH /api/v1/structures/:id` (nom, zone, parent) + `POST /api/v1/structures/:id/status` (actif → **fermée** : masquée des vues) | fermeture idempotente + audit | ✅ |
| S2.3 | `parametrage` web branché sur ces endpoints (créer/modifier/fermer une agence) | CRUD réel remplaçant le mode démo | ✅ |

### Phase S3 — Web : sélecteur d'agence + périmètre courant · ✅ FAIT (14/08/2026)

| # | Tâche | DoD | État |
| --- | --- | --- | --- |
| S3.1 | **Sélecteur d'agence dans le header** du back-office : « Toutes les agences » + liste des structures visibles (chargée via S1.1) ; masqué si une seule structure | visible pour le DG, discret, au style CloudBoard | ✅ |
| S3.2 | Le périmètre courant est stocké en `localStorage` et envoyé en en-tête `X-Structure` par `apiFetch` | toutes les requêtes portent le périmètre | ✅ |
| S3.3 | Badge du périmètre courant dans les pages (eyebrow : « IMF Dakar · Agence Thiès ») | contexte toujours lisible | ✅ (le sélecteur affiche en permanence le périmètre actif) |

### Phase S4 — Web : filtres + vues par agence · 🔶 PARTIEL (15/08/2026)

| # | Tâche | DoD | État |
| --- | --- | --- | --- |
| S4.1 | Filtre structure sur les listes : clients, prospects, demandes, crédits, caisse, remboursements, recouvrement, reporting | chaque liste filtre par le périmètre courant | 🔶 partiel — l'en-tête `X-Structure` est validé serveur (S3) ; les listes du back-office restent démo |
| S4.2 | **Tableau de bord par agence** : KPIs (portefeuille, épargne, impayés, taux de remboursement) recalculés selon le périmètre | le dashboard suit le sélecteur | ✅ (bandeau « Vue : … » + KPIs par agence, démo) |
| S4.3 | Page « Agences » (back-office) : vue consolidée par agence (portefeuille, encaissements, équipe) — accès DG | page dédiée avec cartes par agence | ✅ (page `/bo/agences` : création, rattachement, fermeture) |

### Phase S5 — Gestion d'agence (RG-S5) · 🔶 PARTIEL (14/08/2026)

| # | Tâche | DoD | État |
| --- | --- | --- | --- |
| S5.1 | API : `PATCH /api/v1/users/:id/structure` (transfert de membre, gate super admin ou DG) + affectation du **responsable** (rôle `chef_agence` s'il n'existe pas : ajout seed 0003) | transfert tracé (audit) | ✅ (via `POST /api/v1/structures/:id/members`) |
| S5.2 | Web : page Agences → actions « Affecter un responsable », « Transférer un membre », « Fermer l'agence » (motif obligatoire) | flux complets en modale | ✅ (page `/bo/agences` + E2E transfert/fermeture) |
| S5.3 | Le périmètre d'un **chef d'agence** se limite à son agence (RLS existante) — vérifié E2E | un chef d'agence ne voit ni le sélecteur multi-agences ni les autres agences | ✅ (rôle `chef_agence` seed + migration 0024, `listStructures` scopé au sous-arbre, E2E dédié) |

### Phase S6 — Tests & documentation · ✅ FAIT (14/08/2026)

| # | Tâche | DoD | État |
| --- | --- | --- | --- |
| S6.1 | Vitest : scopage RLS (DG voit tout, agence isolée, hors périmètre → 403, agence fermée invisible) | suite verte | ✅ (6 tests `structures/service.test.ts` — suite API 173/173) |
| S6.2 | E2E : sélection d'agence → les listes/KPIs suivent ; retour « Toutes les agences » | E2E dédié | ✅ (« périmètre de consultation » — suite 20/20) |
| S6.3 | Docs : actors.md (consultation par structure), multi-tenant.md §7, architecture.md | docs synchronisées | 🔶 à compléter avec S4/S5.2 |

## 4. Validation & définition de « fait »

- Chaque phase : lint → typecheck → tests (API + web) → build → `yarn e2e:ui`, un
  commit par phase.
- Règle permanente : le périmètre de consultation est **toujours visible à
  l'écran** (sélecteur + badge), et toute action de gestion d'agence est
  **tracée** (audit).
