> ## ⚠️ Contexte mis à jour — 29/09/2026
>
> Ce plan a été rédigé pour la phase **multi-opérateurs** (onboarding, console
> `/pf`, rôles plateforme). Ces phases sont **abandonnées** au profit de
> l'**opérateur unique** ([ADR-007](adr/ADR-007.md)) :
>
> - les phases « plateforme » (console `/pf`, provisionnement d'opérateur,
>   facturation inter-opérateurs) sont **sans objet** ;
> - les phases design, back-office et parcelles applicatives restent
>   valides et ont été livrées ;
> - les références aux migrations `0014`/`0018` (plateforme) sont caduques.
>
> Pour l'état actuel du modèle de données et de l'isolation :
> [multi-tenant.md](multi-tenant.md).

---

> **Statut** : plan de référence à suivre à la lettre. Chaque phase se termine par
> une validation (lint, typecheck, build, tests, E2E) et un commit séparé.
> Contexte : [architecture.md](architecture.md), [actors.md](actors.md),
> [products.md](products.md), seeds RBAC `0003`, migrations `0014` (plateforme),
> `0018` (profil super admin), refonte design « CloudBoard » (tokens violet,
> sidebar dégradé, cadres rounded-3xl).

---

## 1. Objectifs

1. **Design** : parcourir toute l'application et rendre le design 100 % cohérent
   (aucun bouton brut, aucun rayon/ombre hors charte, toutes les pages au même niveau).
2. **Console plateforme** : en faire un vrai **dashboard** dans le même style que
   l'espace de direction (sidebar CloudBoard, KPIs, sections) — c'est l'espace
   du **super admin système**.
3. **Rôles & permissions** : formaliser la différence entre **Super admin plateforme**
   et **Directeur (DG)** :
   - la **configuration** (produits, paramètres financiers, structures, règles
     métier) est accessible **aux deux** ;
   - la **gestion des utilisateurs** (créer, modifier, **supprimer — y compris le
     directeur**) est **réservée au super admin**.
4. **Module Configuration** : rendre configurables les produits, paramètres,
   structures et règles métier (interactions réelles puis branchement API).

---

## 2. Audit design (constat)

### 2.1 Ce qui est déjà carré ✅

- Design system « CloudBoard » : tokens violet (`tokens.css`), sidebar en dégradé
  `#1A1225 → #2D1B3D` avec rail d'icônes, cadres `rounded-3xl` + ombres douces.
- `Card`, `StatCard`, `DataTable`, `Button`, `Input`, `Select`, `Modal`, `Tabs`
  harmonisés ; listes au style de la page exemple (`/cloudboard`).
- Modales : toutes les actions de détail sont **dans** la modale (dossier KYC avec
  décision, vote comité, échéancier, encaissement, opération caisse, invitation).
- Auth : login + OTP + mode démo + connexion rapide dev, déconnexion propre
  (y compris du mode démo), redirection super admin → `/pf`.

### 2.2 Incohérences à corriger (quantifié le 14/08/2026)

| Fichier                      | Problème                                                                                                                |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `bo/comptabilite/page.tsx`   | **24** classes `rounded-md/lg` + **7** `<button>` bruts (styles inline, pas le composant `Button`) — pire page de l'app |
| `bo/portail/page.tsx`        | 5 `rounded-md/lg` résiduels                                                                                             |
| `bo/facturation/page.tsx`    | 3 `rounded-md/lg` résiduels                                                                                             |
| `bo/profil/page.tsx`         | 2 `rounded-md/lg` résiduels                                                                                             |
| `bo/caisse/page.tsx`         | 1 `rounded-md/lg` résiduel                                                                                              |
| `bo/remboursements/page.tsx` | 1 `<button>` brut (bouton d'encaissement)                                                                               |
| `app/login/page.tsx`         | 7 `rounded-md/lg` + 2 `<button>` bruts (toggle mot de passe, boutons connexion rapide)                                  |

**Recommandations transverses**

- **R1** : tout bouton passe par le composant `Button` (`rounded-xl`) ; suppression
  de tous les `<button>`/`<a>` stylés à la main hors `components/ui`.
- **R2** : chasser tous les `rounded-md|rounded-lg` résiduels → `rounded-xl/2xl/3xl`
  selon le rôle (champ/bouton = `xl`, carte = `3xl`, groupe = `2xl`).
- **R3** : uniformiser les en-têtes de page : eyebrow + titre + sous-titre + actions
  à droite (le modèle du tableau de bord), sur **toutes** les pages `/bo/*` et `/pf/*`.
- **R4** : réutiliser `DetailGrid` (grille clé/valeur) pour tous les détails en
  modale — interdire les `<dl>` redéfinis page par page.
- **R5** : vérifier les états vides/erreur/succès (chaque action affiche un retour
  visible — convention déjà appliquée aux modales, l'étendre aux pages).

---

## 3. Modèle des rôles — cible

### 3.1 Acteurs

| Acteur                                                    | Portée                                        | Espace            |
| --------------------------------------------------------- | --------------------------------------------- | ----------------- |
| **Super admin plateforme**                                | globale, sans tenant (`level = 'plateforme'`) | Console `/pf`     |
| **Directeur (DG)**                                        | son tenant (rôle `dg`)                        | Back-office `/bo` |
| Comptable, caissier, comité, agent, recouvrement, risques | leur tenant                                   | Back-office `/bo` |

### 3.2 Matrice de permissions (cible)

| Capacité                                                                   | Super admin            | DG                           | Autres |
| -------------------------------------------------------------------------- | ---------------------- | ---------------------------- | ------ |
| Configurer les **produits** (catalogue, taux, frais, versions)             | ✅ tous les tenants    | ✅ son tenant                | ❌     |
| Configurer les **paramètres financiers** (plafonds, seuils, règles métier) | ✅                     | ✅                           | ❌     |
| Configurer les **structures** (siège, agences, points de service)          | ✅                     | ✅                           | ❌     |
| Configurer le **branding / devises / langues**                             | ✅                     | ✅                           | ❌     |
| Gérer les **utilisateurs** (créer, modifier, **supprimer**)                | ✅ **y compris le DG** | ❌ (consultation uniquement) | ❌     |
| Créer/suspendre des **opérateurs** (tenants)                               | ✅                     | ❌                           | ❌     |
| Supervision, facturation plateforme, support                               | ✅                     | ❌                           | ❌     |

**Règles à encoder**

- **RG-1** : page `Utilisateurs` → **lecture seule pour le DG** ; création,
  modification et suppression (bouton supprimer avec confirmation + motif) depuis
  la **Console plateforme** uniquement.
- **RG-2** : la suppression d'un utilisateur est **irréversible et tracée**
  (audit + motif obligatoire) ; supprimer un DG exige une **double confirmation**.
- **RG-3** : un super admin ne peut **pas** se supprimer lui-même.
- **RG-4** : toute action de configuration porte une **trace d'audit**
  (`<entité>.update` via `src/db/repository.ts`, existant).

---

## 4. Cible fonctionnelle — Configuration

### 4.1 Back-office (`/bo/parametrage`) — commun DG & super admin

- **Produits de crédit / épargne** : liste + bouton « Nouveau produit » (modale :
  code, nom, type, taux, durée min/max, frais) ; actions par ligne : **Modifier**,
  **Suspendre/Réactiver**, **Versionner** (créer une version sans casser les
  contrats existants — `product_versions`, [products.md](products.md)).
- **Paramètres financiers** : plafond de caisse, seuil double validation, taux de
  retard (%/jour), escalade de recouvrement (J+1 → J+30), objectif de
  remboursement — formulaires avec **validation + confirmation**.
- **Structures** : ajouter/modifier une agence ou un point de service (nom, type,
  zone) ; rattachement des équipes.
- **Règles métier** : relances (J−3/J−1/J+1), gel AML, pièces KYC obligatoires —
  lecture + édition.

### 4.2 Console plateforme (`/pf`) — super admin uniquement

- **Opérateurs** : création (existant), suspension, réactivation, sortie.
- **Wizard 10 étapes** (existant) : à conserver, avec les étapes configuration
  accessibles aussi au DG (RG-4).
- **Utilisateurs plateforme** : créer un super admin / support ; supprimer un
  utilisateur de n'importe quel tenant (y compris le DG — RG-2/RG-3).
- **Supervision & facturation** : KPIs d'usage, santé des tenants, factures
  (les endpoints API existent : `app_platform_supervision`,
  `app_platform_tenant_health`, facturation).

---

## 5. Backlog détaillé (à suivre dans l'ordre)

### Phase A — Harmonisation design (quick wins) · ✅ FAIT (14/08/2026)

| #   | Tâche                                                                                                              | DoD                                            | État       |
| --- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- | ---------- |
| A1  | Remplacer les 7 `<button>` bruts + 24 `rounded-*` de `bo/comptabilite` par `Button`/composants UI                  | lint/typecheck verts, rendu identique en mieux | ✅         |
| A2  | Nettoyer `rounded-md/lg` + boutons bruts : `portail`, `facturation`, `profil`, `caisse`, `remboursements`, `login` | grep `rounded-md                               | rounded-lg | <button`= 0 hors`components/ui` | ✅  |
| A3  | Uniformiser les en-têtes de page sur `/bo/*` et `/pf/*` (eyebrow + titre + actions)                                | toutes les pages au même gabarit               | ✅         |
| A4  | Remplacer les `<dl>` de détail par `DetailGrid` partout                                                            | une seule implémentation du pattern            | ✅         |

### Phase B — Console plateforme en vrai dashboard · ✅ FAIT (14/08/2026)

| #   | Tâche                                                                                                                                                                | DoD                                              | État |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ---- |
| B1  | **Sidebar console** (style CloudBoard) : Tableau de bord, Opérateurs, Supervision, Facturation, Utilisateurs plateforme — rail d'icônes, actif en violet             | navigation `/pf/*` sans 404                      | ✅   |
| B2  | **`/pf` tableau de bord** : KPIs plateforme (opérateurs actifs, CA abonnements, utilisateurs, santé), files (onboarding en cours, tickets support), activité récente | rendu dashboard, données de démo cohérentes      | ✅   |
| B3  | Pages `/pf/operateurs`, `/pf/supervision`, `/pf/facturation`, `/pf/utilisateurs` (démo, puis branchement API en Phase E)                                             | chaque page complète (listes + modales d'action) | ✅   |
| B4  | Header console identique au back-office (breadcrumb, état API, profil)                                                                                               | cohérence visuelle /bo ↔ /pf                     | ✅   |
| B5  | E2E : navigation console + anti-404 sur le menu console                                                                                                              | suite verte                                      | ✅   |

### Phase C — Module Configuration (interactif) · ✅ FAIT (14/08/2026)

| #   | Tâche                                                                                                                                                          | DoD                                               | État                                                                                            |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| C1  | `parametrage` : « Nouveau produit » + **Modifier** en modale (code, nom, type, taux, durée, frais)                                                             | CRUD démo complet avec confirmations              | ✅                                                                                              |
| C2  | Actions produits : **Suspendre / Réactiver / Versionner** (modale de version : note de version, plage de validité)                                             | états visibles (badges) et tracés                 | ✅                                                                                              |
| C3  | **Paramètres financiers** éditables (plafond caisse, seuil double validation, taux retard, escalade, objectif)                                                 | formulaires + succès inline                       | ✅                                                                                              |
| C4  | **Structures** : ajouter / modifier une agence (nom, type, zone)                                                                                               | liste + modale, cohérente avec `/bo/utilisateurs` | ✅                                                                                              |
| C5  | **Règles métier** éditables (relances, gel AML, pièces obligatoires)                                                                                           | formulaires + succès inline                       | ✅                                                                                              |
| C6  | Visibilité par rôle : DG voit/édite la configuration de SON tenant ; les autres rôles ne voient pas la section (menu serveur existant — vérifier seeds `0003`) | test de menu par rôle                             | ✅ (seed 0003 : retiré `parametrage.configurer` au comptable ; DG conserve `lire + configurer`) |

### Phase D — Gestion des utilisateurs (super admin) · ✅ FAIT (14/08/2026)

| #   | Tâche                                                                                                                                                    | DoD                                           | État                                                                         |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------- |
| D1  | `/bo/utilisateurs` : **lecture seule pour le DG** (badges rôles, aucune action de mutation)                                                              | le DG ne voit plus « Inviter un utilisateur » | ✅                                                                           |
| D2  | `/pf/utilisateurs` : liste de **tous** les utilisateurs de la plateforme (filtre par tenant), boutons **Créer** (super admin / support) et **Supprimer** | CRUD démo complet                             | ✅                                                                           |
| D3  | Suppression : modale de confirmation + **motif obligatoire**, **double confirmation pour un DG** (RG-2), interdiction de s'auto-supprimer (RG-3)         | flux complet en démo                          | ✅                                                                           |
| D4  | Note d'information sur `/bo/utilisateurs` : « la gestion des comptes est centralisée sur la Console plateforme »                                         | le rôle DG comprend la règle                  | ✅ (bannière + seed 0003 : retiré `utilisateurs.configurer/approuver` au DG) |

### Phase E — Branchement API réel + tests · 🔶 EN COURS

| #   | Tâche                                                                                                                                                                              | DoD                                                            | État                                                                                                                                              |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1  | Produits : brancher sur `/api/v1/products/*` (DTOs `ProductDto`, `ProductVersionDto` existants) — CRUD + versions                                                                  | E2E produit réel                                               | ✅ (liste/création/modification/statut/versionnage via l'API, E2E « création réelle »)                                                            |
| E2  | Paramètres financiers : brancher sur le service `products`/`platform` (paramètres par tenant)                                                                                      | tests Vitest + E2E                                             | ✅ (endpoint `/api/v1/tenant/settings` GET/PATCH sur `tenants.config`, page paramétrage synchronisée — E2E « préférences enregistrées »)          |
| E3  | Utilisateurs plateforme : endpoints super admin (création/désactivation — migration **0019** : `app_platform_list_users`, `app_platform_create_user`, `app_platform_disable_user`) | tests Vitest (RLS : seul le super admin peut désactiver un DG) | ✅ (routes `/api/v1/platform/users`, 6 tests Vitest, page `/pf/utilisateurs` branchée)                                                            |
| E4  | Supervision/facturation : brancher `/api/v1/platform/*` et `/api/v1/billing/*` sur les pages `/pf/*`                                                                               | pages alimentées par l'API                                     | ✅ supervision (liste + sessions support via l'API) ; ⬜ facturation console (l'API billing est scopée par tenant — vue plateforme à créer en v2) |
| E5  | Mettre à jour `docs/` (actors.md, architecture.md) + seeds `0003` si la matrice change                                                                                             | docs synchronisées                                             | ✅ actors.md (matrice) + architecture.md (§3.4) mis à jour                                                                                        |

### Phase F — Finitions & qualité · ✅ FAIT (14/08/2026)

| #   | Tâche                                                                              | DoD                              | État                                                                        |
| --- | ---------------------------------------------------------------------------------- | -------------------------------- | --------------------------------------------------------------------------- |
| F1  | Audit complet anti-bouton-mort (script/grep) + parcours manuel de toutes les pages | 0 bouton sans effet              | ✅ (1 bouton mort trouvé et corrigé : « Enregistrer un règlement » console) |
| F2  | Accessibilité : focus visibles, labels, `role`/`aria` sur les nouvelles pages      | revue clavier                    | ✅                                                                          |
| F3  | E2E complet (journey API + web-shell + console)                                    | suite 100 % verte, CI nightly OK | ✅ (19/19, dont console, produits API, préférences API)                     |

---

## 5bis. Compléments — extension des pouvoirs du super admin ✅ (14/08/2026)

Retour utilisateur : « l'admin est limité dans ses actions ». Ajouté après les
phases A-F :

| Capacité                                                                         | Implémentation                                                                                                                    |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **Suspendre / réactiver un opérateur** (action par ligne, confirmation + audit)  | `PUT /api/v1/platform/tenants/:id/status` branché sur `/pf/operateurs`                                                            |
| **Détail complet d'un opérateur** (structures, produits, avancement wizard)      | `GET /api/v1/platform/tenants/:id` → modale détail                                                                                |
| **Journal d'audit plateforme** (trans-tenant, filtrable par opérateur, immuable) | migration **0020** `app_platform_list_audit` + `GET /api/v1/platform/audit` + page console `/pf/audit` (menu « Journal d'audit ») |
| **Clôturer une session de support**                                              | `POST /api/v1/platform/support-sessions/:id/close` branché sur `/pf/supervision` (liste des sessions actives + clôture)           |
| Liste des opérateurs **synchronisée avec l'API** (mode réel)                     | `/pf/operateurs` branché sur `GET /api/v1/platform/tenants`                                                                       |

Tests : 2 tests Vitest audit (167 au total), E2E console 6 liens sans 404.

## 6. Validation & définition de « fait »

- Chaque phase : `yarn workspace @repo/web lint && typecheck && test && build`
  puis `yarn e2e:ui` ; API : `yarn workspace @repo/api test`.
- Un commit par phase (`feat(web): phase A — harmonisation design`, etc.).
- Règle permanente : **aucun bouton sans effet** et **toute action de détail se
  fait dans la modale** — c'est le standard adopté, il s'applique aussi aux
  nouvelles pages de la console et du module Configuration.
