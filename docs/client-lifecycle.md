# Cycle de vie client

> **✅ Sprint 14–15 livré — fin de cycle** (US-C-43 → 45 — [backlog.md](backlog.md)
> SP15-T1) : clôture du contrat (solde = 0 exigé, garanties libérées),
> clôture de la relation (purge KYC programmée à 5 ans) et historique complet
> du client (contrats, relances, radiations) — §9. Implémentation :
> `apps/api/src/collections/litigation.ts` (`closeContract`,
> `closeClientRelation`, `getClientHistory`), routes `/api/v1/collections/`
> `contracts/:id/close`, `clients/:id/close`, `clients/:id/history`.

Ce document décrit le **parcours complet du prospect au client**, puis du client au
suivi et à la clôture : prospection, demande, identification (KYC), évaluation de la
capacité de remboursement, comité de crédit, octroi, recouvrement et sortie.

## 1. Vue d'ensemble du pipeline

```
┌────────────┐   ┌───────────────┐   ┌──────────┐   ┌───────────────┐
│  PROSPECT  │ → │ PROSPECT      │ → │ DEMANDE  │ → │ CLIENT        │
│  (contact) │   │ QUALIFIÉ      │   │ DE CRÉDIT│   │ (contrat actif)│
└────────────┘   └───────────────┘   └──────────┘   └───────┬───────┘
                                                           │
        ┌──────────────────────────────────────────────────┼──────────────────┐
        ▼                                                  ▼                  ▼
┌──────────────┐    ┌──────────────┐    ┌──────────────┐    ┌──────────────┐
│ SUIVI &      │ →  │ RECOUVREMENT │ →  │ DÉFAUT /     │ →  │ CLÔTURÉ /    │
│ ÉCHÉANCIER   │    │ (si impayés) │    │ RÉÉCHÉLONNEMENT │  │ RADIÉ        │
└──────────────┘    └──────────────┘    └──────────────┘    └──────────────┘
```

### Statuts d'un prospect / client

| Statut              | Signification                                              |
| ------------------- | ---------------------------------------------------------- |
| `Prospect`          | Contact recueilli, non encore qualifié                     |
| `Prospect qualifié` | Éligibilité de base vérifiée, dossier ouvert               |
| `Demandeur`         | Demande de crédit (ou d'épargne) déposée                   |
| `Client`            | Fiche client complète validée (KYC OK)                     |
| `Client actif`      | Dispose d'au moins un contrat en cours                     |
| `Client en défaut`  | Présente des impayés                                       |
| `Clôturé`           | Tous les contrats soldés, relation volontairement terminée |
| `Radié`             | Sortie pour impayé irrécouvrable ou décision interne       |

## 2. Étape 1 — Prospection & acquisition

Objectif : **recruter des prospects** qualifiés pour alimenter le portefeuille.

| Élément        | Description                                                                                                 |
| -------------- | ----------------------------------------------------------------------------------------------------------- |
| Acteur         | Agent de terrain (approche active)                                                                          |
| Méthodes       | Ratissage de zones (marchés, quartiers), filières ciblées (commerce, agriculture), parrainage, partenariats |
| Campagnes      | Campagnes de prospection planifiées : zones cibles, objectifs par agent, suivi des résultats                |
| Fiche prospect | Nom, contact, zone, activité, besoin exprimé, source, agent référent, date                                  |
| Outil          | Mobile (Flutter) : saisie terrain hors-ligne, photo pièces                                                  |

## 3. Étape 2 — Demande & entretien initial

- Le prospect formalise sa **demande** (crédit ou épargne) en précisant le besoin :
  activité génératrice de revenus (AGR), trésorerie, équipement, habitat… ;
- L'agent réalise un **entretien initial** : situation familiale, activité, ressources ;
- Un **dossier de demande** est créé avec la liste des pièces attendues.

## 4. Étape 3 — Identification & KYC

Recueil et vérification des pièces **obligatoires** :

| Pièce                                                                        | Usage                    |
| ---------------------------------------------------------------------------- | ------------------------ |
| Pièce d'identité officielle (CNI, passeport)                                 | Identification du client |
| Justificatif de domicile (facture, attestation du chef de quartier)          | Localisation             |
| Preuve d'activité (patente, registre de commerce, constat visuel de l'agent) | Existence de l'activité  |
| Photos (portrait, activité, domicile)                                        | Dossier complet          |
| Références / co-emprunteur (selon produit)                                   | Garantie supplémentaire  |

Règles :

- Le dossier n'est présenté en comité que si le **KYC est complet** ;
- Les documents sont **versés et horodatés** dans la fiche client ;
- En cas de suspicion (LCB-FT), le dossier est bloqué et remonté au responsable
  risques & conformité.

## 5. Étape 4 — Évaluation de la capacité de remboursement

L'agent effectue une **descente sur le lieu d'activité** et réalise un
**compte d'exploitation simplifié** :

| Élément                         | Définition                                              |
| ------------------------------- | ------------------------------------------------------- |
| Chiffre d'affaires              | Revenus mensuels estimés de l'activité                  |
| Charges d'exploitation          | Achats, loyer, transport, personnel                     |
| Charges familiales              | Dépenses du foyer                                       |
| **Revenu net disponible (RND)** | CA − charges d'exploitation − charges familiales        |
| Taux d'endettement              | Mensualité du crédit / RND — **plafonné** (ex. 40–50 %) |

L'analyse s'appuie sur les **5 C du crédit** :

1. **Caractère** — historique, références, réputation ;
2. **Capacité** — capacité de remboursement (RND, taux d'endettement) ;
3. **Capital** — apport personnel, fonds propres de l'activité ;
4. **Collatéral** — garanties (épargne préalable, caution, nantissement) ;
5. **Conditions** — objet du crédit, secteur, environnement.

Le script produit une **recommandation** (montant proposé, durée, taux) qui alimente
le dossier présenté en comité.

> **Décision validée** : la plateforme est un **support à la décision** — elle calcule
> (RND, taux d'endettement, recommandation) mais la **décision reste humaine** : pas de
> scoring automatique en v1.

## 6. Étape 5 — Comité de crédit & délégations

### Délégations de signature

| Montant demandé | Instance de décision                       |
| --------------- | ------------------------------------------ |
| ≤ seuil 1       | Chargé de crédit (délégation individuelle) |
| ≤ seuil 2       | Chef d'agence / Responsable de crédit      |
| > seuil 2       | **Comité de crédit** (collégial)           |
| > seuil 3       | Direction générale                         |

> Les seuils sont **configurables par opérateur** et par agence.

### Décisions possibles

| Décision                        | Effet                                                        |
| ------------------------------- | ------------------------------------------------------------ |
| **Approbation**                 | Contrat généré, passage à l'octroi                           |
| **Approbation avec conditions** | Réduction de montant, durée, garantie supplémentaire         |
| **Report**                      | Compléments d'information demandés                           |
| **Rejet**                       | Motif consigné, prospect informé, possibilité de réouverture |

Le comité consigne son **avis motivé** : le dossier est traçable de bout en bout.

## 7. Étape 6 — Octroi & décaissement

| Action               | Détail                                                                             |
| -------------------- | ---------------------------------------------------------------------------------- |
| Signature du contrat | Conditions, échéancier, garanties, taux                                            |
| Épargne préalable    | Prélèvement de l'épargne obligatoire (caution financière) si prévue par le produit |
| Décaissement         | Espèces (caisse) ou Mobile Money / virement                                        |
| Documents            | Contrat signé, reçu de décaissement, échéancier remis au client                    |

> **Séparation des tâches** : la personne qui monte le dossier, celle qui l'approuve
> et celle qui décaissent doivent être différentes.

### 7.1 Gestion des garanties

**Décision validée** : gestion **complète** des garanties dès la v1.

| Étape        | Description                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------- |
| Constitution | Enregistrement du type de garantie (épargne préalable, caution, nantissement, hypothèque) et des pièces |
| Valorisation | Estimation de la valeur de la garantie (montant, évaluation)                                            |
| Suivi        | État de la garantie (active, en cours, libérée, saisie), rattachée au contrat                           |
| Libération   | Restitution automatique à la clôture du contrat (ex. épargne préalable)                                 |
| Saisie       | Mise en œuvre en cas de défaut, décision tracée                                                         |

## 8. Étape 7 — Suivi, recouvrement & gestion des impayés

### Suivi normal

- Rappel automatique des **échéances** (SMS/app mobile/email) ;
- Suivi terrain par l'agent (visites, contrôle d'activité) ;
- Suivi du **portefeuille** : encours, PAR (portefeuille à risque), provisions.

### Gestion des impayés (escalade)

| Niveau      | Action                                                 | Acteur                 |
| ----------- | ------------------------------------------------------ | ---------------------- |
| J+0 à J+3   | Relance amiable (appel, message)                       | Agent / système        |
| J+3 à J+15  | Relance renforcée, visite terrain                      | Chargé de crédit       |
| J+15 à J+30 | Mise en demeure, proposition de **rééchelonnement**    | Responsable de crédit  |
| > J+30      | Contentieux amiable, passage en **défaut**, provisions | Recouvrement / risques |

Le **rééchelonnement** (nouvel échéancier) et le **rééchelonnement partiel**
(paiement partiel + report) sont des décisions tracées, soumises à validation.

## 9. Étape 8 — Clôture & historique

- **Solde intégral** : le contrat est soldé, le client peut demander un nouveau cycle ;
- **Clôture du compte** : tous les contrats terminés, la relation se termine ;
- **Radiation** : impayé irrécouvrable — décision motivée, provisions passées ;
- L'**historique complet** du client (demandes, contrats, paiements, incidents) est
  conservé et consultable (avec droits).

## 10. Workflow des statuts (transitions)

```
Prospect ──(qualification)──► Prospect qualifié ──(demande)──► Demandeur
Demandeur ──(KYC complet)──► Client
Client ──(contrat signé)──► Client actif
Client actif ──(impayé)──► Client en défaut
Client en défaut ──(régularisation)──► Client actif
Client actif / défaut ──(soldé + clôture)──► Clôturé
Client en défaut ──(radiation)──► Radié
```

Chaque transition est **journalisée** (qui, quand, motif).

## 11. Règles & délais indicatifs

| Étape                     | Délai cible                     | Règle                            |
| ------------------------- | ------------------------------- | -------------------------------- |
| Qualification du prospect | ≤ 2 jours                       | Complétude minimale de la fiche  |
| Complétude KYC            | ≤ 5 jours                       | Dossier bloqué tant qu'incomplet |
| Décision comité           | ≤ 3 jours après dossier complet | Réunion à fréquence configurable |
| Décaissement              | ≤ 2 jours après approbation     | Sous réserve d'épargne préalable |

> Les délais sont **configurables par opérateur**.

## 12. Décisions actées

| #   | Décision                               | Détail                                                                                                                           |
| --- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Support à la décision**              | Calculs automatiques (RND, taux d'endettement, recommandation) mais décision toujours humaine — pas de scoring automatique en v1 |
| 2   | **Garanties : gestion complète**       | Constitution, valorisation, suivi, libération et saisie dès la v1                                                                |
| 3   | **Parcours de groupe : les deux**      | Parcours dédié pour les nouveaux groupes + regroupement des clients existants (voir [products.md](products.md))                  |
| 4   | **Campagnes de prospection dès la v1** | Zones cibles, objectifs par agent, suivi des résultats                                                                           |

Aucune question ouverte restante sur ce thème.
