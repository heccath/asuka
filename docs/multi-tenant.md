# Multi-tenant & Onboarding des opérateurs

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

## 5. Administration de la plateforme

- **Console plateforme** : liste des opérateurs, état (essai, actif, suspendu), KPI
  d'usage, gestion des mises à jour ;
- **Portail self-service opérateur dès la v1** (décision actée — voir §7) : l'opérateur
  gère lui-même ses **utilisateurs**, son **branding**, sa **facturation** et ses
  **paramètres**, sans intervention de la plateforme ;
- **Rôles plateforme** : super admin (crée/suspend des opérateurs), support technique ;
- les utilisateurs plateforme **ne voient pas** les données des opérateurs (séparation
  stricte, accès support tracé — voir [Sécurité](security.md)).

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
