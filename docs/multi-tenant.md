# Multi-tenant & Onboarding des opérateurs

> **✅ Sprints 16–17 livrés** (US-P-01 → 11 — [backlog.md](backlog.md) SP16-17) :
> création de tenant guidée (wizard 10 étapes sauvegardable), profils
> pré-configurés clonés par tenant, produits standards (MCI/EPN/TON), admin
> opérateur provisionné, intégrations sandbox et imports de migration (0015),
> et **garde de mise en production** : le passage à l'état actif exige les 10
> étapes du wizard « fait » (US-P-11). Implémentation : migrations 0014/0015
> (fonctions SQL
> `SECURITY DEFINER` `app_platform_*` — le super admin plateforme n'a pas de
> tenant, la RLS FORCE le bloquerait), service `apps/api/src/platform/`,
> routes `/api/v1/platform/*` (gate niveau plateforme), console `/pf`.

## 1. Vue d'ensemble

La plateforme héberge **plusieurs opérateurs (IMF)** : décision actée **2 à 10 opérateurs,
des milliers de clients** (voir [Produit & Vision](product.md), §8). Chaque opérateur est
un **tenant isolé** : données, configuration, branding et versions d'apps propres.

> Perspective technique complémentaire : voir [Architecture](architecture.md), §10
> (Multi-tenant).

## 2. Modèle de tenancy

| Niveau                        | Contenu isolé                                                                                                    |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| **Plateforme** (nous)         | Utilisateurs plateforme, gestion des opérateurs, mises à jour                                                    |
| **Opérateur (IMF)**           | Données (clients, contrats, caisse, comptabilité), configuration (produits, devises, langues, profils), branding |
| **Agence / point de service** | Périmètre de données et d'utilisateurs (voir [Acteurs & Accès](actors.md))                                       |

Règles :

- **isolation stricte** des données entre opérateurs (jamais de fuite inter-tenants) ;
- la **configuration** est prévue **par défaut** (un nouvel opérateur démarre avec un
  socle paramétré, qu'il personnalise) ;
- les **mises à jour de la plateforme** ne cassent pas les configurations des opérateurs
  (versionnement).

## 3. Onboarding d'un opérateur

### 3.1 Parcours de création

```
Demande (formulaire : pays, langue, devise, taille prévue)
→ Contrat / facturation (module opérateur)
→ Création du tenant (environnement isolé, accès super admin)
→ Configuration initiale guidée (wizard)
→ Recette & validation
→ Mise en production
```

### 3.2 Configuration initiale guidée (wizard)

1. **Identité & localisation** : nom légal, pays, fuseau, réglementation applicable ;
2. **Devises & langues** : devise fonctionnelle + devises secondaires, langues des apps et
   des messages (multi-devises + multi-langues actés — voir [Produit & Vision](product.md)) ;
3. **Structure organisationnelle** : siège, agences, points de service (voir
   [Acteurs & Accès](actors.md)) ;
4. **Profils & rôles** : chargement des **profils pré-configurés** (modifiables — voir
   [Acteurs & Accès](actors.md), §9) ;
5. **Catalogue de produits** : activation des produits standards (voir
   [Produits](products.md)) et création des produits personnalisés ;
6. **Paramètres financiers** : plan comptable (voir [Comptabilité](accounting.md)),
   seuils (fonds de caisse, plafonds, délégations), taux de provisions
   (voir [Recouvrement](collections.md)) ;
7. **Intégrations** : mobile money, banque, SMS (voir [Intégrations](integrations.md)) ;
8. **Branding** : logo, couleurs, nom d'affichage des apps ;
9. **Utilisateurs initiaux** : super admin opérateur, direction, comptable ;
10. **Import de données** : migration des clients et contrats existants (voir
    [Intégrations](integrations.md) §6).

Chaque étape est **sauvegardable et reprenable** (le wizard n'est pas bloquant).

> **✅ Implémentation (SP16)** : les 10 étapes sont persistées dans
> `tenant_wizard_steps` (migration 0014, RLS tenant) avec les états
> `a_faire / en_cours / fait` + données JSONB par étape. La progression est
> lisible/écrite via `/api/v1/platform/tenants/:id/wizard` (super admin
> plateforme ou opérateur avec `parametrage.configurer` — self-service).
> À la création, le tenant démarre avec le siège, les 8 profils clonés et les
> produits MCI/EPN/TON déjà provisionnés (étapes 3 → 6 pré-remplies).

## 4. Branding & versions par opérateur

Ta vision initiale prévoit **plusieurs versions des apps selon l'opérateur**
(voir [Produit & Vision](product.md)). Concrètement :

- **White-label** : logo, couleurs, noms, devise par défaut — sans code spécifique ;
- **Variantes configurables** : modules activés/désactivés, champs obligatoires,
  règles métier par opérateur ;
- **Version des apps** : une base de code unique (web Next.js, mobile/desktop Flutter)
  paramétrée par tenant à l'exécution — évite de dupliquer les apps par opérateur ;
- les **différences profondes** (workflows spécifiques) sont gérées par **feature flags**
  et une **architecture de plugins** (décision actée — voir §7) pour les extensions
  propres à un opérateur, avec éventuel sur-mesure contractualisé.

### 4.1 Portail self-service opérateur (implémenté — Sprint 18)

> **✅ Sprint 18 livré** : US-P-12 → 14, 17, 18 implémentées (migration 0016).

Le portail `/api/v1/portal/*` (gate `parametrage.lire`/`configurer`) permet à
l'opérateur de gérer lui-même, sans intervention plateforme :

- **Vue opérateur** (US-P-18) : identité du tenant, KPI d'usage (utilisateurs,
  produits, structures, contrats), feature flags — `GET /api/v1/portal` ;
- **Branding** (US-P-13) : nom, couleurs, logo, devise — écrit dans
  `tenants.config.branding`, tracé dans l'audit (`portal.branding_updated`) ;
- **Paramètres** (US-P-14) : devises, langues, fuseau, canal OTP —
  `tenants.config.settings` ;
- **Feature flags** (US-P-17) : activation/désactivation par tenant — table
  `tenant_feature_flags` (lister, activer, refus des clés inconnues) ;
- **Utilisateurs** (US-P-12) : création avec rôles **du tenant courant** (les
  templates plateforme, `tenant_id NULL`, sont visibles mais copiés via
  US-P-05 — jamais assignés directement), désactivation, refus de
  l'auto-désactivation.

Web : écrans `/bo/portail` (onglets Branding, Feature flags, Utilisateurs) et
`/bo/facturation` (Sprint 19) dans le back-office.

## 5. Administration de la plateforme

- **Console plateforme** : liste des opérateurs, état (essai, actif, suspendu), KPI
  d'usage, gestion des mises à jour ;
- **Portail self-service opérateur dès la v1** (décision actée — voir §7) : l'opérateur
  gère lui-même ses **utilisateurs**, son **branding**, sa **facturation** et ses
  **paramètres**, sans intervention de la plateforme ;
- **Rôles plateforme** : super admin (crée/suspend des opérateurs), support technique ;
- les utilisateurs plateforme **ne voient pas** les données des opérateurs (séparation
  stricte, accès support tracé — voir [Sécurité](security.md)).

### 5.1 Supervision & support tracé (implémenté — Sprint 20)

> **✅ Sprint 20 livré** : US-P-23 → 26 (migration 0017, SP20-T1).

**Supervision (US-P-25)** — `/api/v1/platform/supervision` : liste des opérateurs
avec **KPI d'usage uniquement** (wizard, utilisateurs, produits, structures,
contrats actifs, clients, impayé de facturation, dernière activité). La plateforme
ne voit **jamais les données métier des clients** — compteurs seulement. Le rôle
template plateforme **« support »** (lecture seule + module support) complète le
super admin pour l'assistance.

**Santé d'un tenant (SP20-T3)** — `/api/v1/platform/tenants/:id/health` : activité
7 jours, jobs d'import récents, file de synchro en attente, sessions support
actives — pour le monitoring opérationnel.

**Support tracé (US-P-26)** — `/api/v1/platform/support-sessions` : chaque accès
d'assistance est une **session temporaire** (5 à 240 min), limitée et **entièrement
journalisée** dans l'audit (`support.session_opened` / `support.session_closed`).
Jamais d'accès silencieux : la table `support_sessions` n'est accessible que via
les fonctions SECURITY DEFINER (super admin ou support), qui re-vérifient
l'autorisation à chaque appel.

**Isolation (US-P-23/24)** : audit d'isolation automatisé (SP20-T1) — deux tenants
de test, vérification que B ne voit ni lit ni écrit rien chez A (lecture scopée,
`WITH CHECK` 42501, UPDATE 0 ligne) sur les tables clés. Test
`apps/api/src/platform/isolation.test.ts`.

## 6. Évolution de l'échelle

- **Base de données partagée avec scopage strict en v1** (décision actée — voir §7),
  avec **bascule possible** d'un gros opérateur vers sa **base dédiée** si les besoins
  l'exigent (voir [Architecture](architecture.md) §10) ;
- Architecture pensée pour **passer de quelques opérateurs à des dizaines** ;
- les **coûts** (SMS, paiements) sont imputés par opérateur et suivis dans le reporting.

## 7. Décisions actées

| #   | Décision                                     | Détail d'implémentation                                                                                                                                                           |
| --- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Base partagée + scopage strict**           | Une base de données partagée avec **isolation logique par tenant** en v1 ; **bascule possible** d'un opérateur vers sa **base dédiée** si le besoin (volume, conformité) l'exige. |
| 2   | **Onboarding hybride**                       | Le **wizard de configuration est en ligne** (self-service pour la configuration) ; la **création du tenant est validée/assistée** par l'équipe plateforme.                        |
| 3   | **Portail self-service opérateur dès la v1** | L'opérateur gère lui-même utilisateurs, branding, facturation et paramètres via son portail.                                                                                      |
| 4   | **Feature flags + plugins**                  | **Feature flags** par opérateur pour les options/règles ; **architecture de plugins** pour les extensions spécifiques à un opérateur.                                             |
