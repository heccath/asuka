# Recouvrement & Provisions

> **✅ Sprint 14–15 livré** (US-O-26 → 32, US-C-39 → 45 — [backlog.md](backlog.md)
> SP14-15) : contentieux (dossier à J+30, chronologie, frais imputés selon la
> règle produit, réalisation de garanties avec répartition solde/surplus),
> rééchelonnement (apport obligatoire, compteur max 1, nouvel échéancier),
> radiation (double validation 2 approbateurs + OTP, écriture D 651 | C 411,
> suivi hors bilan, recouvrement post-radiation), fin de cycle (clôture contrat
> avec libération des garanties, clôture de relation, historique client) et
> KPIs recouvrement (PAR 30/90, taux, âge moyen). Implémentation :
> `apps/api/src/collections/litigation.ts`, routes `/api/v1/collections/*`,
> migration 0013, écran `/bo/recouvrement` (onglets Contentieux / Radiations /
> KPIs), tests `litigation.test.ts` (tenant TESTLIT, 13 cas).
>
## 1. Vue d'ensemble

Le **suivi quotidien** d'un crédit (échéancier, encaissements) est couvert par le
[Cycle de vie client](client-lifecycle.md). Ce document détaille le **recouvrement des
impayés** (stratégies, escalade, canaux) et la **dépréciation du portefeuille**
(provisions pour créances douteuses, radiation) — le cœur de la santé financière d'une IMF.

Le recouvrement est aussi un **flux de trésorerie** (voir [Trésorerie](cash-management.md))
et alimente des écritures comptables (voir [Comptabilité](accounting.md)).

## 2. Définition de l'impayé

Un contrat est en **impayé** dès qu'une échéance n'est pas réglée à sa date d'échéance.

| Situation           | Délai           | Statut de la créance         |
| ------------------- | --------------- | ---------------------------- |
| À jour              | —               | Saine                        |
| Impayé 1 échéance   | J+1 à J+30      | Sous surveillance            |
| Impayé 2 échéances  | J+30 à J+90     | Douteuse                     |
| Impayé 3+ échéances | J+90 et +       | Compromise                   |
| Radiation           | selon politique | Sortie du portefeuille actif |

> Les seuils exacts sont **configurables par opérateur** et alignés sur la politique de
> recouvrement et les exigences réglementaires locales.

## 3. Escalade de recouvrement

Le système propose un **plan d'action automatique** par créance, déclenché selon l'ancienneté
de l'impayé et l'historique du client :

```
J+1   → SMS de rappel automatique (voir Notifications)
J+3   → Appel téléphonique par l'agent (relance scriptée)
J+7   → Relance écrite / lettre de rappel (édition + suivi)
J+14  → Visite à domicile ou au lieu d'activité (agent de terrain)
J+21  → Implication du garant / membre du groupe solidaire (caution)
J+30  → Passage en gestion contentieuse (dossier transmis au responsable de recouvrement)
J+90+ → Recouvrement forcé / radiation (voir §5)
```

Règles :

- chaque action est **tracée** (date, canal, résultat, prochaine action) ;
- le **groupe solidaire** est impliqué automatiquement (caution solidaire — voir
  [Produits](products.md)) ;
- les relances sont **personnalisées par profil de risque** et par produit ;
- un **scoring indicatif de recouvrabilité** (probabilité de récupération, calculée sur
  l'historique du client et l'ancienneté) aide à **prioriser** les dossiers — la décision
  reste humaine (décision actée, voir §9) ;
- un **examen manuel** du dossier est obligatoire avant toute action au-delà de J+30
  (validation du responsable de recouvrement).

## 4. Recouvrement amiable vs forcé

### 4.1 Recouvrement amiable (J+1 → J+90)

- Relances (SMS, appels, lettres, visites) ;
- **rééchelonnement** : négociation d'un nouvel échéancier (décision actée — voir
  [Cycle de vie client](client-lifecycle.md), §12) avec règles : **nombre max de
  rééchelonnements configurable** (1 par défaut, décision actée — voir §9), apport
  obligatoire, approbation du comité de crédit ;
- **remboursement anticipé partiel** pour réduire les arriérés ;
- mobilisation de la **caution** (garant, groupe) ;
- **saisie des garanties** (voir [Cycle de vie client](client-lifecycle.md) — gestion
  complète des garanties actée) : évaluation, mise en demeure, réalisation.

### 4.2 Recouvrement forcé / contentieux (J+90 et +)

- Transmission du dossier à un **recouvreur / huissier / avocat partenaire** (tiers suivi
  dans le système : mandat, honoraires, suivi des actions) ;
- **saisie** des biens gagés, **vente** des garanties — **cycle complet intégré** dans la
  plateforme (décision actée, voir §9) : mise en demeure, évaluation, réalisation/vente,
  **répartition du produit** entre le solde dû et le surplus éventuel rendu au client ;
- actions judiciaires (suivi des audiences, décisions, frais).

Le système garde un **dossier contentieux** complet : chronologie, pièces, coûts engagés,
montants récupérés. Les **frais contentieux** (huissier, avocat, frais de justice) sont
imputés au client ou à l'IMF selon la **règle configurable par produit** (imputation au
client par défaut, décision actée — voir §9).

## 5. Provisions pour créances douteuses

> **✅ Sprint 13 livré** (US-O-23 — [backlog.md](backlog.md) SP13-T2) : calcul mensuel
> automatique par catégorie (`computeProvisions`), validation avec dotation/reprise
> comptabilisée (D 691 | C 491 / D 491 | C 791), ajustement justifié obligatoire
> (`adjustProvision`). Implémentation : `apps/api/src/accounting/closing.ts`,
> routes `/api/v1/accounting/provisions`, migration 0012.

Chaque fin de mois, le système calcule la **provision** sur les créances en impayé selon des
taux par catégorie de risque (paramétrables, exemples indicatifs de pratiques courantes) :

| Catégorie         | Ancienneté  | Taux de provision (indicatif) |
| ----------------- | ----------- | ----------------------------- |
| Saine             | à jour      | 1 % (provision forfaitaire)   |
| Sous surveillance | J+1 → J+30  | 10 %                          |
| Douteuse          | J+30 → J+90 | 50 %                          |
| Compromise        | J+90 et +   | 100 %                         |

Règles :

- **provision forfaitaire sur le portefeuille sain** (1 %) appliquée dès la v1, en plus
  des provisions par catégorie de risque (décision actée — voir §9) ;
- le calcul se fait sur le **capital restant dû** des échéances en impayé (et selon la
  politique, sur l'encours total du contrat en fonction de la dégradation) ;
- les provisions sont **automatiquement comptabilisées** (dotation en charges — voir
  [Comptabilité](accounting.md)) et **reprises** lors des remboursements ;
- les taux sont **configurables par opérateur** et révisables (le comptable peut ajuster
  avec justification) ;
- les provisions alimentent le **tableau des créances par catégorie de risque**
  (annexe du bilan).

## 6. Indicateurs de portefeuille

Le module de recouvrement alimente les indicateurs clés (voir [Reporting](reporting.md)) :

| Indicateur                         | Définition                                              | Cible indicative |
| ---------------------------------- | ------------------------------------------------------- | ---------------- |
| **PAR 30** (Portefeuille à risque) | Encours des crédits avec arriéré > 30 j ÷ encours total | < 5 %            |
| **PAR 90**                         | Idem avec arriéré > 90 j                                | < 2 %            |
| Taux de recouvrement               | Montants recouvrés ÷ montants exigibles (période)       | > 95 %           |
| Taux de radiation                  | Montants radiés ÷ encours moyen                         | < 1 %            |
| Âge moyen de l'impayé              | Moyenne des jours d'arriéré                             | —                |

## 7. Radiation (write-off)

La radiation est la **sortie comptable** d'une créance considérée comme irrécouvrable
(elle reste suivie hors bilan en **engagements hors bilan** jusqu'à prescription).

Workflow :

```
Proposition (responsable recouvrement) → Revue (comité de crédit / direction) →
Validation (double) → Écriture de radiation → Suivi hors bilan (recouvrement après radiation)
```

- les **recouvrements après radiation** (montants récupérés) sont encaissés et
  comptabilisés en produits exceptionnels ;
- toute radiation est **tracée** et opposable aux auditeurs.

## 8. Rôles & permissions

- **Chargé de crédit / agent** : relances, actions du plan d'action ;
- **Responsable de recouvrement** : gestion du contentieux, propositions de radiation ;
- **Comité de crédit / direction** : rééchelonnement, radiation ;
- **Comptable** : validation des provisions ;
- Module **Recouvrement** dans la matrice des permissions (voir [Acteurs & Accès](actors.md)).

## 9. Décisions actées

| #   | Décision                                          | Détail d'implémentation                                                                                                                                                                                                                                                       |
| --- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Scoring indicatif de recouvrabilité**           | Probabilité de récupération affichée par créance (historique, ancienneté, garanties) pour **prioriser les dossiers** — support à la décision, jamais automatique (cohérent avec le « pas de scoring automatique » acté dans [Cycle de vie client](client-lifecycle.md), §12). |
| 2   | **Frais contentieux configurables par produit**   | Règle d'imputation des frais (huissier, avocat, justice) paramétrable par produit/opérateur ; **imputation au client par défaut** (ajout à la dette).                                                                                                                         |
| 3   | **Garanties intégrées au contentieux dès la v1**  | Cycle complet dans la plateforme : mise en demeure, évaluation, **réalisation/vente**, répartition du produit (solde dû / surplus rendu au client).                                                                                                                           |
| 4   | **Rééchelonnements configurables (1 par défaut)** | Nombre maximal de rééchelonnements paramétrable par opérateur/produit ; **1 par défaut**, approbation du comité de crédit requise.                                                                                                                                            |
| 5   | **Provisions forfaitaires dès la v1**             | **1 % sur le portefeuille sain** + provisions par catégorie de risque, calcul **mensuel automatique** (voir [Comptabilité](accounting.md)).                                                                                                                                   |
