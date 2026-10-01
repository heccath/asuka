# User stories — Plateforme (⚠️ historique, plus applicables)

> ## ⛔ Document archivé — 29/09/2026
>
> Les user stories `US-P-*` décrivaient le **niveau multi-opérateurs** :
> onboarding d'un opérateur, console `/pf`, supervision entrepairs, facturation
> inter-opérateurs. Ces fonctionnalités ont été **supprimées** par
> [ADR-007](adr/ADR-007.md) (opérateur unique) :
>
> - `POST /api/v1/platform/*` et la console `/pf` **n'existent plus** ;
> - le rôle « plateforme » (`tenant_id IS NULL`) et les 26 fonctions SQL
>   `app_platform_*` ont été supprimés ;
> - l'administrateur restant se configure lui-même via `/bo/parametrage`
>   et `/bo/utilisateurs` (stories `US-P-12` → `US-P-17` conservées et
>   implémentées dans le back-office).
>
> Ce document est conservé comme **trace historique** du produit (les
> identifiants `US-P-*` y sont encore référencés par `backlog.md` et
> `screens.md`). **Ne pas s'en servir comme spécification.**
>
> Ce qui fait référence aujourd'hui :
> [multi-tenant.md](multi-tenant.md) (isolation par structure),
> [user-stories-backoffice.md](user-stories-backoffice.md) (`US-O-*`),
> [actors.md](actors.md).

---

## 1. Comment lire ce document

Ce document décrit les **user stories de la plateforme asuka** (niveau multi-opérateurs) au
format **Gherkin** — le troisième volet après le parcours client
([user-stories.md](user-stories.md), `US-C-*`) et le back-office
([user-stories-backoffice.md](user-stories-backoffice.md), `US-O-*`). Les stories portent
le préfixe **`US-P-*`** (plateforme).

### 1.1 Format d'une story

```text
### US-P-XX — Titre
**En tant que** <acteur>, **je veux** <capacité>, **afin de** <bénéfice>.
**Rôle** : <acteur> · **Priorité** : <v1 | v2> · **Références** : <renvois>

Scénario : <cas nominal ou alternatif>
  Étant donné <contexte>
  Quand <action>
  Alors <résultat attendu>
  Et <résultat complémentaire>
```

> ℹ️ **Pour l'outillage BDD** (Cucumber, Vitest-Gherkin…) : déclarer chaque Épic avec le
> mot-clé `Fonctionnalité:` (ou `Epic:`) englobant ses scénarios, à l'implémentation.

### 1.2 Acteurs

**Super admin plateforme** (console asuka, gère les opérateurs), **Support technique**,
**Opérateur** (super admin de l'IMF / gestionnaire du tenant), **Système**.

### 1.3 Documents de référence

[Multi-tenant & onboarding](multi-tenant.md) · [Produit & Vision](product.md) ·
[Acteurs & Accès](actors.md) · [Sécurité](security.md) · [Intégrations](integrations.md) ·
[Reporting](reporting.md) · [Comptabilité](accounting.md) · [Produits](products.md).

---

## 2. Épic 1 — Onboarding opérateur

> Références : [multi-tenant.md](multi-tenant.md) §3.

> **✅ Sprints 16–20 livrés** : US-P-01 → 26 implémentées (migrations 0014 → 0017
> — wizard + garde de mise en production US-P-11, intégrations sandbox → prod
> avec secrets chiffrés, imports de migration avec contrôle qualité ; services
> `apps/api/src/{platform,integrations,imports}/*`, routes `/api/v1/platform/*`,
> `/integrations/*`, `/imports/*`, console `/pf` — voir [backlog.md](backlog.md)
> SP16-17 et [multi-tenant.md](multi-tenant.md) §3.2).
>
> **Sprints 18–19** : portail self-service (US-P-12 → 14, 17, 18 — branding,
> paramètres, feature flags, utilisateurs avec rôles du tenant), produits
> (US-P-15 — CRUD, versionnage, statut) et facturation (US-P-19 → 21 — facture
> mensuelle idempotente, consommation SMS/transactions, règlements partiels) —
> services `apps/api/src/{portal,products,billing}/*`, routes `/api/v1/portal/*`,
>
> **Sprint 20** : supervision (US-P-25 — KPI par opérateur sans données métier),
> support tracé (US-P-26 — sessions temporaires 5 à 240 min journalisées dans
> l'audit, rôle template « support ») et **audit d'isolation** (US-P-23/24 — test
> multi-tenants `isolation.test.ts` : aucune fuite en lecture/écriture) —
> migration 0017, service `apps/api/src/platform/supervision.ts`, console `/pf`
> onglets Supervision + Support — voir [multi-tenant.md](multi-tenant.md) §5.1.
> `/products/*`, `/billing/*`, écrans `/bo/portail` + `/bo/facturation` — voir
> [multi-tenant.md](multi-tenant.md) §4.1 et [backlog.md](backlog.md) SP18-19.

### US-P-01 — Créer un tenant (demande & validation)

**En tant que** super admin plateforme, **je veux** créer le tenant d'un opérateur **afin
de** l'accueillir sur la plateforme.
**Rôle** : Super admin plateforme · **Priorité** : v1 · **Références** : [multi-tenant.md](multi-tenant.md) §3.1, §7.2

```gherkin
Scénario : création validée (onboarding hybride)
  Étant donné une demande d'opérateur (pays, langue, devise, taille prévue)
  Quand le super admin valide et crée le tenant
  Alors un environnement isolé est créé
  Et l'accès super admin opérateur est provisionné
  Et le wizard de configuration est disponible

Scénario : demande incomplète
  Quand des informations obligatoires manquent (pays, devise)
  Alors la création est bloquée
  Et les champs manquants sont indiqués
```

### US-P-02 — Parcourir le wizard de configuration

**En tant que** opérateur, **je veux** configurer mon tenant pas à pas **afin de** démarrer
avec un socle paramétré.
**Rôle** : Opérateur · **Priorité** : v1 · **Références** : [multi-tenant.md](multi-tenant.md) §3.2

```gherkin
Scénario : configuration guidée
  Étant donné un tenant créé
  Quand l'opérateur parcourt le wizard (10 étapes)
  Alors chaque étape est sauvegardable et reprenable
  Et le wizard n'est pas bloquant (on peut reprendre plus tard)

Scénario : étape obligatoire manquante
  Quand une étape obligatoire (devise, structure) n'est pas complétée
  Alors l'opérateur est invité à la terminer avant la mise en production
```

### US-P-03 — Configurer identité, devises & langues

**En tant que** opérateur, **je veux** définir mon identité, mes devises et mes langues
**afin de** adapter la plateforme à mon pays.
**Rôle** : Opérateur · **Priorité** : v1 · **Références** : [multi-tenant.md](multi-tenant.md) §3.2, [product.md](product.md) §8.1

```gherkin
Scénario : configuration multi-devises
  Quand l'opérateur configure sa devise fonctionnelle + devises secondaires
  Alors les devises sont enregistrées
  Et le taux de conversion par défaut est paramétrable

Scénario : configuration multi-langues
  Quand l'opérateur choisit ses langues (apps + messages)
  Alors les interfaces et notifications utilisent ces langues
```

### US-P-04 — Configurer la structure organisationnelle

**En tant que** opérateur, **je veux** créer ma structure (siège, agences, points de
service) **afin de** organiser mon activité.
**Rôle** : Opérateur · **Priorité** : v1 · **Références** : [multi-tenant.md](multi-tenant.md) §3.2, [actors.md](actors.md) §2

```gherkin
Scénario : structure créée
  Quand l'opérateur crée son siège, ses agences et ses points de service
  Alors la hiérarchie est enregistrée
  Et chaque structure devient une unité de scopage des données
```

### US-P-05 — Charger les profils pré-configurés

**En tant que** opérateur, **je veux** charger les profils de rôles **afin de** démarrer
avec des permissions prêtes.
**Rôle** : Opérateur · **Priorité** : v1 · **Références** : [multi-tenant.md](multi-tenant.md) §3.2, [actors.md](actors.md) §9.4

```gherkin
Scénario : profils chargés
  Quand l'opérateur charge les profils pré-configurés (DG, chef d'agence, caissier…)
  Alors les profils sont créés
  Et ils sont modifiables (duplication, ajustement) par l'opérateur
```

### US-P-06 — Configurer le catalogue de produits

**En tant que** opérateur, **je veux** activer et personnaliser mes produits **afin de**
proposer mon offre.
**Rôle** : Opérateur · **Priorité** : v1 · **Références** : [multi-tenant.md](multi-tenant.md) §3.2, [products.md](products.md) §9.1

```gherkin
Scénario : catalogue activé
  Étant donné les produits standards de la plateforme
  Quand l'opérateur active les produits souhaités et en crée des personnalisés
  Alors le catalogue de l'opérateur est prêt
  Et les produits non activés sont invisibles pour ses équipes et clients
```

### US-P-07 — Configurer les paramètres financiers

**En tant que** opérateur, **je veux** paramétrer comptabilité, seuils et provisions
**afin de** respecter mes règles internes.
**Rôle** : Opérateur · **Priorité** : v1 · **Références** : [multi-tenant.md](multi-tenant.md) §3.2, [accounting.md](accounting.md) §8.1, [collections.md](collections.md) §9.4

```gherkin
Scénario : plan comptable
  Quand l'opérateur choisit son référentiel (SYSCOHADA pré-chargé par défaut)
  Alors le plan comptable est initialisé
  Et les comptes sont modifiables (référentiel générique)

Scénario : seuils et provisions
  Quand l'opérateur saisit plafonds de caisse, délégations et taux de provisions
  Alors ces paramètres s'appliquent à son tenant
  Et les révisions ultérieures restent tracées
```

### US-P-08 — Configurer intégrations & branding

**En tant que** opérateur, **je veux** brancher mes intégrations et personnaliser mon
identité **afin de** être opérationnel.
**Rôle** : Opérateur · **Priorité** : v1 · **Références** : [multi-tenant.md](multi-tenant.md) §3.2, [integrations.md](integrations.md) §7

```gherkin
Scénario : intégrations configurées
  Quand l'opérateur configure mobile money, banque et SMS (environnements de test d'abord)
  Alors les connecteurs sont enregistrés avec leurs secrets chiffrés
  Et la mise en production exige la validation des tests (sandbox)

Scénario : branding appliqué
  Quand l'opérateur saisit logo, couleurs et nom d'affichage
  Alors toutes les apps (web, mobile, desktop) affichent son identité
```

### US-P-09 — Créer les utilisateurs initiaux

**En tant que** opérateur, **je veux** créer les comptes de démarrage **afin de** activer
l'équipe.
**Rôle** : Opérateur · **Priorité** : v1 · **Références** : [multi-tenant.md](multi-tenant.md) §3.2, [actors.md](actors.md) §9.3

```gherkin
Scénario : utilisateurs initiaux
  Quand l'opérateur crée super admin, direction et comptable
  Alors les comptes sont créés avec les profils chargés
  Et les comptes de rôles sensibles sont validés selon la hiérarchie (siège)
```

### US-P-10 — Importer les données de migration

**En tant que** opérateur, **je veux** importer mes clients et contrats **afin de**
migrer mon activité.
**Rôle** : Opérateur · **Priorité** : v1 · **Références** : [integrations.md](integrations.md) §6

```gherkin
Scénario : import validé
  Étant donné un fichier de migration (clients, contrats, historiques)
  Quand l'opérateur lance l'import
  Alors les données sont validées avant intégration
  Et les erreurs sont listées (correction possible)
  Et l'import est tracé (qui, quand, fichier)

Scénario : données erronées
  Quand le fichier contient des données invalides (ex. dates, montants)
  Alors aucune ligne invalide n'est importée
  Et un rapport d'erreurs est fourni
```

### US-P-11 — Mettre en production le tenant

**En tant que** super admin plateforme, **je veux** activer le tenant en production **afin
de** lancer l'opérateur.
**Rôle** : Super admin plateforme · **Priorité** : v1 · **Références** : [multi-tenant.md](multi-tenant.md) §3.1

```gherkin
Scénario : passage en production
  Étant donné un tenant configuré et recetté
  Quand le super admin valide le passage en production
  Alors le tenant passe à l'état « actif »
  Et la facturation démarre
```

---

## 3. Épic 2 — Portail self-service opérateur

> Références : [multi-tenant.md](multi-tenant.md) §5, §7.3.

### US-P-12 — Gérer ses utilisateurs

**En tant que** opérateur, **je veux** gérer les utilisateurs de mon tenant **afin de**
contrôler les accès.
**Rôle** : Opérateur · **Priorité** : v1 · **Références** : [multi-tenant.md](multi-tenant.md) §7.3, [actors.md](actors.md) §4

```gherkin
Scénario : création d'utilisateur
  Quand l'opérateur crée un utilisateur avec son rôle et sa structure
  Alors le compte est créé avec les permissions du rôle
  Et la validation hiérarchique s'applique aux rôles sensibles

Scénario : désactivation
  Quand un utilisateur quitte l'opérateur
  Alors son compte est désactivé (sessions révoquées)
  Et son historique reste conservé (audit)
```

### US-P-13 — Gérer son branding

**En tant que** opérateur, **je veux** ajuster mon branding **afin de** rester cohérent
avec mon image.
**Rôle** : Opérateur · **Priorité** : v1 · **Références** : [multi-tenant.md](multi-tenant.md) §4

```gherkin
Scénario : mise à jour du branding
  Quand l'opérateur modifie logo, couleurs ou nom d'affichage
  Alors le changement s'applique immédiatement aux apps
  Et la modification est tracée
```

### US-P-14 — Gérer ses paramètres

**En tant que** opérateur, **je veux** ajuster mes paramètres (devises, langues, règles)
**afin de** faire évoluer mon tenant.
**Rôle** : Opérateur · **Priorité** : v1 · **Références** : [multi-tenant.md](multi-tenant.md) §7.3

```gherkin
Scénario : modification d'un paramètre
  Étant donné un paramètre existant (ex. langues, plafonds)
  Quand l'opérateur le modifie
  Alors la nouvelle valeur est appliquée
  Et l'ancienne valeur reste consultable (historique)
```

### US-P-15 — Gérer ses produits

**En tant que** opérateur, **je veux** activer/désactiver ou créer des produits **afin de**
adapter mon offre.
**Rôle** : Opérateur · **Priorité** : v1 · **Références** : [products.md](products.md) §9.1

```gherkin
Scénario : produit désactivé
  Quand l'opérateur désactive un produit
  Alors il n'est plus proposable
  Et les contrats en cours restent gérés normalement
```

### US-P-16 — Gérer ses intégrations

**En tant que** opérateur, **je veux** gérer mes connecteurs et clés API **afin de**
maintenir mes intégrations.
**Rôle** : Opérateur · **Priorité** : v1 · **Références** : [integrations.md](integrations.md) §8.3, [security.md](security.md) §6

```gherkin
Scénario : rotation de clé API
  Quand l'opérateur renouvelle une clé d'intégration
  Alors l'ancienne clé est révoquée
  Et la nouvelle est active immédiatement

Scénario : fournisseur désactivé
  Quand l'opérateur désactive un fournisseur de paiement
  Alors les produits concernés basculent sur les fournisseurs restants
  Et les opérations en attente sont gérées (file d'attente)
```

### US-P-17 — Gérer ses feature flags

**En tant que** opérateur, **je veux** activer/désactiver des options **afin de**
personnaliser mon tenant sans code.
**Rôle** : Opérateur · **Priorité** : v1 · **Références** : [multi-tenant.md](multi-tenant.md) §7.4

```gherkin
Scénario : option activée
  Étant donné un feature flag disponible (ex. dépôt d'épargne en ligne)
  Quand l'opérateur l'active
  Alors la fonctionnalité devient disponible dans ses apps
  Et la désactivation est possible à tout moment
```

> ℹ️ Les **extensions profondes** propres à un opérateur (workflows spécifiques) passent par
> l'**architecture de plugins** (décision [multi-tenant.md](multi-tenant.md) §7.4) —
> mécanisme technique documenté dans [architecture.md](architecture.md).

### US-P-18 — Piloter son tenant (vue opérateur)

**En tant que** opérateur, **je veux** voir l'état de mon tenant **afin de** suivre mon
activité.
**Rôle** : Opérateur · **Priorité** : v1 · **Références** : [multi-tenant.md](multi-tenant.md) §5, [reporting.md](reporting.md) §9.5

```gherkin
Scénario : vue d'ensemble
  Quand l'opérateur ouvre son espace
  Alors il voit l'état de son tenant (actif, config complète, mises à jour disponibles)
  Et des KPI d'usage (agences, utilisateurs, produits)
```

---

## 4. Épic 3 — Facturation

> Références : [multi-tenant.md](multi-tenant.md) §6, §7.3.

### US-P-19 — Consulter sa facture

**En tant que** opérateur, **je veux** consulter ma facture **afin de** connaître mes coûts.
**Rôle** : Opérateur · **Priorité** : v1 · **Références** : [multi-tenant.md](multi-tenant.md) §7.3

```gherkin
Scénario : facture du mois
  Étant donné une période facturée
  Quand l'opérateur ouvre sa facture
  Alors l'abonnement et la consommation sont détaillés
  Et la facture est exportable (PDF) et son historique consultable
```

### US-P-20 — Suivre sa consommation

**En tant que** opérateur, **je veux** suivre ma consommation facturée **afin de**
anticiper mes coûts.
**Rôle** : Opérateur · **Priorité** : v1 · **Références** : [multi-tenant.md](multi-tenant.md) §6, [notifications.md](notifications.md) §7.3

```gherkin
Scénario : consommation détaillée
  Étant donné des coûts imputés (SMS par agence, transactions de paiement)
  Quand l'opérateur consulte le détail
  Alors la consommation est affichée par type (et par agence pour les SMS)
  Et le cumul de la période est visible

Scénario : seuil de consommation
  Quand la consommation atteint un seuil configuré
  Alors une alerte est envoyée à l'opérateur
```

### US-P-21 — Régler sa facture

**En tant que** opérateur, **je veux** régler ma facture **afin de** rester à jour.
**Rôle** : Opérateur · **Priorité** : v1 · **Références** : [multi-tenant.md](multi-tenant.md) §7.3, [integrations.md](integrations.md) §8

```gherkin
Scénario : paiement enregistré
  Quand l'opérateur règle sa facture (mobile money, virement)
  Alors le paiement est rapproché et la facture marquée payée
  Et un reçu est disponible

Scénario : paiement partiel
  Quand l'opérateur règle partiellement
  Alors le solde restant est suivi
  Et les relances tiennent compte du paiement partiel
```

### US-P-22 — Gérer les statuts de compte

**En tant que** super admin plateforme, **je veux** gérer les statuts des opérateurs **afin
de** garantir la continuité de service.
**Rôle** : Super admin plateforme · **Priorité** : v1 · **Références** : [multi-tenant.md](multi-tenant.md) §5

```gherkin
Scénario : suspension pour impayé
  Étant donné un opérateur en impayé après relances
  Quand le super admin suspend le tenant
  Alors les opérations nouvelles sont bloquées (lecture seule des données)
  Et les données restent intactes (réactivation possible)

Scénario : réactivation
  Quand l'impayé est régularisé
  Alors le tenant est réactivé
  Et les opérations reprennent normalement

Scénario : suspension par l'opérateur
  Quand l'opérateur demande sa suspension (fin d'activité)
  Alors le processus de sortie est engagé (export des données, clôture)
```

---

## 5. Épic 4 — Multi-tenant & isolation

> Références : [multi-tenant.md](multi-tenant.md) §2, §7.

### US-P-23 — Garantir l'isolation des données

**En tant que** système, **je veux** isoler les données de chaque opérateur **afin de**
garantir la confidentialité.
**Rôle** : Système · **Priorité** : v1 · **Références** : [multi-tenant.md](multi-tenant.md) §2, [security.md](security.md) §1

```gherkin
Scénario : isolation stricte
  Étant donné deux opérateurs sur la plateforme
  Quand un utilisateur du tenant A interroge ses données
  Alors il ne voit jamais de données du tenant B (scopage strict)
  Et une tentative d'accès croisé est journalisée
```

### US-P-24 — Identifier le tenant à chaque requête

**En tant que** système, **je veux** identifier le tenant à chaque requête **afin de**
appliquer le scopage.
**Rôle** : Système · **Priorité** : v1 · **Références** : [multi-tenant.md](multi-tenant.md) §2, [architecture.md](architecture.md) §10

```gherkin
Scénario : tenant identifié
  Étant donné une requête API (token OAuth2)
  Quand la requête arrive
  Alors le tenant est déterminé (header/token)
  Et toute la chaîne de traitement respecte ce tenant
```

### US-P-25 — Superviser les opérateurs (console plateforme)

**En tant que** super admin plateforme, **je veux** superviser les opérateurs **afin de**
gérer la plateforme.
**Rôle** : Super admin plateforme · **Priorité** : v1 · **Références** : [multi-tenant.md](multi-tenant.md) §5

```gherkin
Scénario : liste des opérateurs
  Quand le super admin ouvre la console
  Alors il voit la liste des opérateurs et leur état (essai, actif, suspendu)
  Et des KPI d'usage par opérateur

Scénario : accès sans données
  Quand le super admin consulte un opérateur
  Alors il voit la configuration et l'état — jamais les données métier des clients
```

### US-P-26 — Assister un opérateur (support tracé)

**En tant que** support technique, **je veux** assister un opérateur **afin de** résoudre
ses problèmes.
**Rôle** : Support technique · **Priorité** : v1 · **Références** : [multi-tenant.md](multi-tenant.md) §5, [security.md](security.md) §3

```gherkin
Scénario : accès support
  Étant donné un ticket support validé
  Quand le support accède au contexte de l'opérateur
  Alors l'accès est limité, temporaire et entièrement tracé
  Et il ne voit que ce qui est nécessaire (jamais d'accès silencieux)
```

### US-P-27 — Migrer un tenant vers une base dédiée

**En tant que** super admin plateforme, **je veux** basculer un opérateur vers sa base
dédiée **afin de** répondre à ses besoins de volume/conformité.
**Rôle** : Super admin plateforme · **Priorité** : v2 · **Références** : [multi-tenant.md](multi-tenant.md) §7.1

```gherkin
Scénario : bascule planifiée
  Étant donné un opérateur éligible (volume, conformité)
  Quand la bascule vers la base dédiée est exécutée (fenêtre de maintenance)
  Alors les données sont migrées avec contrôle d'intégrité
  Et l'opérateur continue de fonctionner sans perte (rollback possible)
```

---

## 6. Récapitulatif

| Épic                              | Stories           | Priorité                  |
| --------------------------------- | ----------------- | ------------------------- |
| 1. Onboarding opérateur           | US-P-01 → US-P-11 | v1 (US-P-10 import : v1)  |
| 2. Portail self-service opérateur | US-P-12 → US-P-18 | v1                        |
| 3. Facturation                    | US-P-19 → US-P-22 | v1                        |
| 4. Multi-tenant & isolation       | US-P-23 → US-P-27 | v1 (US-P-27 bascule : v2) |

> **27 user stories plateforme** complètent le parcours client
> ([user-stories.md](user-stories.md), 45 stories) et le back-office
> ([user-stories-backoffice.md](user-stories-backoffice.md), 40 stories) — soit
> **112 stories** au total, toutes testables et rattachées aux décisions actées.
> Le **modèle de facturation** (abonnement, tarifs unitaires SMS/transactions) reste un
> paramètre configurable par contrat opérateur.
