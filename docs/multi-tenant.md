# Opérateur unique & isolation par structure

> **⚠️ Document renommé en contenu, pas en fichier.** L'ancien document
> décrivait le multi-tenant (2 à 10 opérateurs, console `/pf`, onboarding).
> Ces concepts ont été supprimés par [ADR-007](adr/ADR-007.md). Le nom de
> fichier est conservé pour ne pas casser les liens entrants ; le contenu
> décrit désormais l'architecture réelle.
>
> **Ce document est le point d'entrée** pour comprendre comment l'isolation
> des données fonctionne aujourd'hui.

## 1. Vue d'ensemble

La plateforme héberge **un seul opérateur (une IMF)**. Il n'y a plus de
plateforme au-dessus ni d'onboarding d'opérateurs : un seul administrateur
configure **son** opérateur.

| Niveau                 | Contenu                                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------ |
| **Opérateur (unique)** | Identité, devise, branding, configuration, feature flags — table `operator`, **une seule ligne** |
| **Agence / structure** | Périmètre de données et d'utilisateurs — la seule isolation réelle (voir §3)                     |

## 2. Ce qui a disparu

| Supprimé            | Détail                                                                                    |
| ------------------- | ----------------------------------------------------------------------------------------- |
| Table `tenants`     | Remplacée par `operator` (singleton, contrainte d'unicité)                                |
| Colonne `tenant_id` | Retirée de **46** tables                                                                  |
| Session SQL tenant  | `app_current_tenant()`, `app_set_current_tenant()`, header `x-tenant-id`, claim JWT `tid` |
| RLS tenant          | 84 policies `tenant_isolation`                                                            |
| Rôles plateforme    | 26 fonctions SQL `app_platform_*` (`tenant_id IS NULL`)                                   |
| Console `/pf`       | 20 fichiers, 21 routes `/api/v1/platform`                                                 |
| Onboarding          | Wizard 10 étapes, provisionnement d'opérateur, facturation inter-opérateurs               |

Détail et chronology : [ADR-007](adr/ADR-007.md).

## 3. Isolation : le RLS par structure

C'est **le** mécanisme d'isolation restant, et il estindépendant de
l'opérateur : une IMF servant plusieurs agences doit empêcher un chargé
d'agence de voir les clients d'une autre agence.

**Principe** : la session de requête pose la structure courante, et chaque
table est filtrée dessus.

```sql
-- Fonction de session (transaction-local, cf. middleware/tenant.ts)
SELECT app_set_current_structure('<structure_id>');
SELECT app_set_current_user('<user_id>');
SELECT app_set_current_impersonator('<user_id>');  -- impersonation
```

**Politique** (migration 0057) sur les tables racines :

```sql
USING (app_current_structure() IS NULL
       OR structure_id = ANY(app_visible_structures()))
```

et sur les tables enfants, par héritage transitif :

```sql
USING (EXISTS (SELECT 1 FROM <parent> p WHERE p.id = <child>.<parent_fk>))
```

`app_visible_structures()` (migration 0005) retourne la structure courante
**et tout son sous-arbre** : le siège couvre donc l'ensemble de l'opérateur.

> **Session sans structure = pas de restriction.** Les routes publiques et les
> scripts d'administration n'ont pas de structure posée. C'est délibéré — les
> endpoints sensibles vérifient eux-mêmes la présence d'un contexte.

**54 tables** sont protégées par ce RLS (`structure_isolation`).

## 4. Rôles et permissions

Deux rôles racine (`system` et `super_admin`), provisionnés par le
seed 0007, plus les rôles métiers créés par l'administrateur.

- `app_user_permissions(user_id)` agrège les permissions d'un utilisateur en
  suivant la hiérarchie `roles.parent_id` (un rôle enfant hérite de son parent) ;
- la matrice du `super_admin` couvre les 18 modules de `MENU_DEFINITION`.

## 5. Paramétrage de l'opérateur

Porté par `operator.config` (JSONB) — il n'y a plus de table
`tenant_feature_flags` (supprimée en 0052) :

```jsonc
{
  "features": { "tontine": true }, // feature flags
  "branding": { "displayName": "…", "primaryColor": "#0f766e" },
}
```

Écrans : `/bo/parametrage` (identité, branding, devise, drapeaux).

## 6. Garde-fous

Le multi-tenant peut revenir par inadvertance. Deux contrôles :

```bash
# 1. Audit du code et des migrations récentes
node packages/database/scripts/single-operator-audit.mjs
```

```sql
-- 2. Audit du schéma VIVANT (les fonctions SQL ne sont validées qu'à l'exécution)
SELECT proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.prosrc ~* 'tenant_id|tenants|app_current_tenant';
-- doit renvoyer 0 ligne
```

Voir [Acteurs & Accès](actors.md) pour les rôles applicatifs et
[Schéma de la base](database-schema.md) pour le détail des tables.
