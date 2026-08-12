# Produits microfinance

Ce document définit le **catalogue de produits** de la plateforme asuka : crédit
individuel, crédit de groupe (groupes solidaires), crédit aux micro-entreprises,
épargne et **tontines**. Chaque produit est **configurable par opérateur**.

## 1. Catalogue de produits (configuration)

Un produit est un **modèle paramétré** qui sert à créer des contrats. Structure
commune :

| Champ        | Description                                                                        |
| ------------ | ---------------------------------------------------------------------------------- |
| Code & nom   | Identifiant unique + libellé du produit                                            |
| Type         | Crédit individuel / crédit de groupe / crédit micro-entreprise / épargne / tontine |
| Devise(s)    | Devise(s) autorisée(s) pour l'opérateur                                            |
| Paramètres   | Montants, durées, taux, frais, pénalités (selon type)                              |
| Règles       | Calculs, arrondis, plafonds, conditions d'éligibilité                              |
| Souscription | Guichet (agents) / en ligne (client avec validation) / mixte — par produit         |
| Statut       | Actif / suspendu / archivé (un produit suspendu ne crée plus de contrats)          |

Chaque opérateur dispose de son propre catalogue : **aucun produit n'est partagé
entre opérateurs** (multi-tenant).

---

## 2. Crédit individuel

Prêt classique accordé à un client individuel (ou à une personne physique pour son
activité).

### 2.1 Paramètres du produit

| Paramètre           | Exemple                            | Description                                  |
| ------------------- | ---------------------------------- | -------------------------------------------- |
| Montant min / max   | 50 000 – 5 000 000                 | Bornes du capital empruntable                |
| Durée min / max     | 1 – 24 mois                        | Durée du prêt                                |
| Taux                | fixe ou dégressif                  | Mode de calcul des intérêts (configurable)   |
| Frais               | dossier, assurance, administration | Frais prélevés à l'octroi                    |
| Pénalités de retard | % par jour de retard               | Appliquées sur les échéances impayées        |
| Épargne préalable   | % du montant (ex. 10 %)            | Caution financière exigée avant décaissement |
| Garanties           | caution, nantissement, hypothèque  | Types autorisés par produit                  |

### 2.2 Échéancier & amortissement

- **Amortissement constant** : capital remboursé en parts égales, intérêts décroissants ;
- **Mensualités constantes** (annuités) : montant fixe par échéance ;
- **In fine** : capital remboursé à la fin (selon configuration) ;
- **Fréquence** : hebdomadaire, bimensuelle, mensuelle (configurable).

### 2.3 Exemple de configuration

```yaml
produit: credit-commercial
type: credit-individuel
montant: { min: 100000, max: 2000000 }
duree: { min: 1, max: 12 }
taux: { mode: degressif, valeur: 24 } # % par an
frais:
  dossier: 2% # % du montant
  assurance: 1%
penalites: { retard: 1 } # % par jour de retard
epargne-prealable: 10% # % du montant
echeances: { frequence: mensuel, amortissement: constant }
```

### 2.4 Produits composés

**Décision validée** : les produits composés sont **natifs** — un produit peut
combiner **crédit + épargne obligatoire** dans un même contrat (l'épargne est prélevée
avec les échéances et restituée à la clôture). Le champ `Type` du catalogue peut
prendre une valeur composée (ex. `credit + epargne-obligatoire`).

---

## 3. Crédit de groupe (groupes solidaires)

Système inspiré de la finance solidaire (ex. Grameen Bank) : on prête à un **groupe**
dont les membres se portent **caution solidaire** les uns pour les autres.

### 3.1 Formation des groupes — « groupe ou pas ? »

| Option                | Description                                                                                                                                               |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Crédit de groupe**  | Les membres s'organisent en groupe (3 à 20 personnes, souvent 5), partageant des activités proches ou se connaissant ; le prêt est garanti collectivement |
| **Crédit individuel** | Pas de groupe : le client est seul responsable (cas de la section 2)                                                                                      |
| **Hybride**           | Groupes facultatifs : un opérateur peut activer l'un, l'autre ou les deux                                                                                 |

La plateforme gère la **formation du groupe** : création, critères d'admission,
rôles internes (président, secrétaire, trésorier), entrées/sorties de membres.

### 3.2 Règles du groupe solidaire

| Règle                           | Description                                                                                                                |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **Caution solidaire**           | Chaque membre est responsable du remboursement de tous les autres                                                          |
| **Zéro décaissement si impayé** | Tant qu'un membre a un impayé, le groupe n'obtient pas de nouveau décaissement                                             |
| **Suspension collective**       | Un impayé persistant suspend l'accès du groupe aux cycles suivants                                                         |
| **Décaissement échelonné**      | Les membres fiables reçoivent leur crédit en premier ; les autres suivent selon les remboursements                         |
| **Cycles**                      | Le groupe enchaîne des cycles de crédit : le bon remboursement d'un cycle ouvre le suivant (montants croissants possibles) |

### 3.3 Paramètres du produit groupe

| Paramètre               | Exemple                          | Description                           |
| ----------------------- | -------------------------------- | ------------------------------------- |
| Taille du groupe        | 3 – 20                           | Bornes du nombre de membres           |
| Montant par membre      | min / max                        | Capital unitaire par membre           |
| Montant total du groupe | plafond                          | Capital cumulé du groupe              |
| Règles d'admission      | ancienneté, parrainage           | Conditions pour entrer dans le groupe |
| Rôles internes          | président, secrétaire, trésorier | Obligatoires ou facultatifs           |

### 3.4 Gestion des membres

- **Entrée** : un nouveau membre rejoint le groupe (validation interne) ;
- **Sortie** : un membre sort (solde de ses obligations d'abord) ;
- **Défaillance d'un membre** : la charge est répartie sur le groupe (caution solidaire) ;
- **Historique du groupe** : cycles, performances, incidents — conservé pour les décisions.

---

## 4. Crédit aux micro-entreprises

Crédit destiné aux **Activités Génératrices de Revenus (AGR)** : petit commerce,
artisanat, agriculture, services.

### 4.1 Spécificités

| Élément           | Description                                                                       |
| ----------------- | --------------------------------------------------------------------------------- |
| Évaluation        | Compte d'exploitation simplifié (voir [client-lifecycle.md](client-lifecycle.md)) |
| Suivi d'activité  | Visites terrain, contrôle de l'usage du crédit                                    |
| Cycles croissants | Montants progressifs selon l'historique de remboursement                          |
| Secteurs          | Configurables par opérateur (commerce, agriculture, élevage, transport…)          |

### 4.2 Paramètres additionnels

- Secteurs éligibles ;
- Plafonds par secteur ;
- Fréquence de visite obligatoire (ex. mensuelle) ;
- Indicateurs d'activité à relever (CA, charges).

---

## 5. Épargne

Comptes d'épargne gérés par l'IMF.

### 5.1 Types d'épargne

| Type                              | Description                                                               |
| --------------------------------- | ------------------------------------------------------------------------- |
| **Épargne volontaire**            | Dépôts/retraits libres du client                                          |
| **Épargne préalable obligatoire** | Caution exigée avant un crédit (bloquée tant que le prêt n'est pas soldé) |
| **Épargne de garantie**           | Gage financier lié à un contrat de crédit                                 |

### 5.2 Paramètres du produit épargne

| Paramètre            | Exemple                    | Description                                  |
| -------------------- | -------------------------- | -------------------------------------------- |
| Dépôt min / max      | 1 000 – 10 000 000         | Bornes par opération                         |
| Taux de rémunération | % par an                   | Intérêts crédités (périodicité configurable) |
| Plafond de solde     | montant                    | Plafond par compte                           |
| Retraits             | libres / limités / bloqués | Selon le type d'épargne                      |
| Frais                | tenue de compte, retrait   | Frais éventuels                              |

---

## 6. Tontines

La **tontine** est un mécanisme d'épargne et de crédit collectif, très ancré dans les
pratiques communautaires. La plateforme permet de **créer et gérer des tontines**
comme produits ouverts par les opérateurs (et éventuellement autogérés par les
groupes).

### 6.1 Types de tontines

| Type                             | Fonctionnement                                                                                                                                                                                                                         |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Rotative (épargne tournante)** | À chaque période, la cagnotte collectée est attribuée à un seul membre selon un ordre (tirage au sort, consensus, ancienneté). Le premier touché « rembourse » en cotisant aux tours suivants ; le dernier a épargné sur tout le cycle |
| **À accumulation (caisse)**      | Les cotisations s'accumulent dans une caisse commune, prêtée à des membres (avec intérêts) ; le capital + intérêts sont redistribués au prorata à la fin du cycle                                                                      |
| **Aux enchères**                 | Lors de la collecte, les membres enchérissent (taux/montant) pour recevoir la cagnotte immédiatement                                                                                                                                   |
| **Mixte**                        | Cumul : tontine rotative (besoins rapides) + caisse de secours/solidarité (deuil, maladie)                                                                                                                                             |

### 6.2 Paramètres d'une tontine

| Paramètre              | Description                                     |
| ---------------------- | ----------------------------------------------- |
| Membres                | Liste des participants (min/max)                |
| Périodicité            | Quotidienne, hebdomadaire, mensuelle…           |
| Montant de cotisation  | Fixe par période (par membre)                   |
| Type                   | Rotative / accumulation / enchères / mixte      |
| Ordre de rotation      | Tirage au sort, consensus, ancienneté, enchères |
| Caisse de secours      | Option : prélèvement d'un fonds de solidarité   |
| Durée du cycle         | Nombre de périodes (ex. N membres → N périodes) |
| Règles d'entrée/sortie | Validation, remplacement, exclusion             |

### 6.3 Cycle de vie d'une tontine

1. **Création** : constitution du groupe, choix du type et des paramètres ;
2. **Cotisations** : collecte à chaque période (encaissements tracés par membre) ;
3. **Rotation** (rotative) : attribution de la cagnotte au membre désigné ;
   ou **gestion de caisse** (accumulation) : prêts internes, intérêts ;
4. **Distribution** : répartition du capital + intérêts en fin de cycle ;
5. **Clôture / nouveau cycle** : bilan du cycle, relance éventuelle.

### 6.4 Règles

- Chaque cotisation est une **opération tracée** (membre, montant, date, agent/caisse) ;
- Les **impayés de cotisation** sont gérés (relance, pénalité, exclusion) ;
- La **redistribution** est calculée automatiquement selon les règles du type ;
- Les tontines sont **scopées** à leur opérateur et accessibles selon les permissions
  (voir [actors.md](actors.md)).

**Décision validée** : la **gestion est configurable par tontine** — soit gérée
entièrement par l'IMF, soit **autogérée par le groupe** avec supervision et
validation de l'IMF (option dans les paramètres).

---

## 7. Configuration par opérateur

- Chaque opérateur crée ses **produits** (catalogue propre) ;
- **Multi-devises** et **multi-langues** par opérateur (si activées) ;
- Les **règles de calcul** (taux, pénalités, arrondis, jours ouvrés) sont paramétrables ;
- Un produit **suspendu** ne génère plus de nouveaux contrats ;
- Les produits sont **versionnables** : modifier un produit n'altère pas les contrats
  en cours (les contrats conservent les règles de leur date de souscription).

> **✅ Sprint 18 livré** (US-P-15) : API `/api/v1/products/*` (gate
> `parametrage.lire`/`configurer`) — liste, création, mise à jour **versionnée**
> (une nouvelle version est créée, les contrats en cours conservent la leur),
> changement de statut `actif → suspendu` (plus de nouveaux contrats) ;
> paramètres et frais gérés en cascade avec le produit ; historique des versions
> consultable. Voir [database-schema.md](database-schema.md) §11.8 et
> [backlog.md](backlog.md) SP18-T2.

## 8. Règles transverses

- **Arrondis** : règles d'arrondi des intérêts et pénalités (configurables) ;
- **Dates** : calcul des échéances sur jours calendaires ou ouvrés ;
- **Numérotation** : séquences de contrats et de comptes par opérateur ;
- **Contreparties** : chaque opération de caisse génère les écritures comptables
  correspondantes (intégration comptabilité) ;
- **Remboursements anticipés** et **moratoires** (suspension temporaire d'échéances) :
  gérés dès la v1 (décision validée) — recalcul des intérêts, décision tracée.

## 9. Décisions actées

| #   | Décision                                            | Détail                                                                                         |
| --- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 1   | **Souscription configurable**                       | Par produit / opérateur : guichet (agents) ou en ligne (client, avec validation agent)         |
| 2   | **Tontines : les deux modes**                       | Gestion par l'IMF **ou** autogestion par le groupe avec supervision — configurable par tontine |
| 3   | **Produits composés natifs**                        | Un produit peut combiner crédit + épargne obligatoire dans un même contrat                     |
| 4   | **Remboursements anticipés & moratoires dès la v1** | Gérés nativement, avec recalcul des intérêts et traçabilité                                    |
