# Trésorerie & Gestion des caisses

## 1. Vue d'ensemble

La trésorerie est le cœur opérationnel d'une IMF : chaque agence et point de service
manipule de l'argent liquide au quotidien. Le module **Trésorerie & Caisses** gère :

- la hiérarchie des caisses (siège → agences → points de service → agents de terrain) ;
- les **opérations de caisse** (encaissements, décaissements, dépôts, retraits) ;
- les **fonds de caisse** et **plafonds** de sécurité ;
- les **mouvements entre caisses** (transferts, alimentations, rapatriements) ;
- la **clôture de journée** (comptage, contrôle, écart de caisse) ;
- le **rapprochement bancaire** (dépôts en banque, retraits).

Ce module est étroitement lié à la [Comptabilité](accounting.md) (chaque opération de
caisse génère des écritures) et au module [Recouvrement](collections.md) (les
encaissements de recouvrement passent par les caisses).

## 2. Hiérarchie des caisses

Chaque structure de l'IMF (voir [Acteurs & Accès](actors.md)) dispose d'une ou plusieurs
caisses :

| Type de caisse             | Rattachement     | Rôle                                                                      |
| -------------------------- | ---------------- | ------------------------------------------------------------------------- |
| Caisse principale          | Siège            | Centralisation des excédents, alimentation des agences, grands règlements |
| Caisse d'agence            | Agence           | Opérations courantes des clients de l'agence                              |
| Caisse de point de service | Point de service | Opérations locales, plafond réduit                                        |
| Caisse mobile              | Agent de terrain | Encaissements hors-ligne (cotisations, échéances) pendant les tournées    |

Règles :

- chaque caisse a un **responsable désigné** (le plus souvent un caissier) ;
- une caisse est **rattachée à une seule structure** ; elle peut contenir **plusieurs
  devises** (décision actée — voir §9) avec conversion au taux configuré ;
- les permissions d'ouverture/fermeture sont dans le module **Trésorerie** de
  [Acteurs & Accès](actors.md) (ex. `tresorerie.ouvrir-caisse`,
  `tresorerie.cloturer-journee`).

## 3. Fonds de caisse & plafonds

- **Fonds de caisse (FC)** : montant minimum à conserver en caisse au début de la journée
  (configurable par caisse). Tout excédent au-delà du plafond doit être déposé en banque.
- **Plafond de caisse** : montant maximum autorisé dans la caisse. Au-delà,
  la caisse est bloquée pour les encaissements « argent comptant » jusqu'au dépôt bancaire.
- **Plafond d'opération** : montant maximum par opération de caisse (ex. 2 000 000 FCFA).
  Au-delà → exigence de règlement par chèque ou virement, et/ou **double validation**.

## 4. Opérations de caisse

### 4.1 Typologie

| Opération      | Sens            | Exemples                                                        |
| -------------- | --------------- | --------------------------------------------------------------- |
| Encaissement   | Entrée          | Échéance de crédit, épargne, cotisation tontine, caution, frais |
| Décaissement   | Sortie          | Décaissement de crédit, retrait d'épargne, remboursement, achat |
| Dépôt banque   | Caisse → Banque | Excédent déposé en banque                                       |
| Retrait banque | Banque → Caisse | Alimentation du fonds de caisse                                 |
| Transfert      | Caisse → caisse | Alimentation d'agence, rapatriement d'excédent                  |

### 4.2 Règles d'exécution

- **2 personnes** : l'opérateur saisit, le **superviseur/caissier contrôle** (séparation des
  tâches) — au minimum pour les décaissements et les opérations au-delà d'un seuil.
- **Pièce justificative obligatoire** : chaque opération produit un reçu numéroté
  (numérotation continue par caisse et par jour) — reçu client, bordereau de dépôt, etc.
- **Imputation** : chaque opération est liée à un compte (voir [Comptabilité](accounting.md)) :
  le montant doit « tomber juste » par rapport au contrat (échéance, solde épargne…).
- **Aucune opération sans support** : pas de caisse « flottante », pas d'opérations
  « à régulariser » au-delà d'un délai (ex. 24 h).

### 4.3 Opérations spécifiques

- **Encaissement d'échéance** : l'agent sélectionne l'échéance, le système calcule les
  intérêts de retard éventuels, l'opération alimente automatiquement le remboursement.
- **Retrait d'épargne** : vérification du solde, du préavis éventuel (selon produit) et des
  règles de retrait partiel.
- **Décaissement de crédit** : uniquement après **approbation + double validation** (voir
  [Cycle de vie client](client-lifecycle.md)) et contrôle de la signature du contrat.

## 5. Mouvements entre caisses (transferts)

- **Alimentation** : caisse principale → caisse d'agence (souvent via banque ou transporteur).
- **Rapatriement** : caisse d'agence → caisse principale (excédents).
- **Transfert direct** entre deux caisses de la même structure, tracé avec **référence de
  transport** (n° de sac, transporteur, date d'arrivée) et **contrôle de réception**.

Workflow d'un transfert :

```
Émission (caisse A) → En transit (statut) → Réception (caisse B, vérification) → Clôturé
```

Tout transfert **non réceptionné sous X jours** remonte dans une alerte du tableau de bord
(voir [Reporting](reporting.md)).

## 6. Clôture de journée

La clôture de journée est obligatoire **chaque jour ouvré**, pour chaque caisse.

### 6.1 Processus (étape par étape)

1. **Fin des opérations** : l'ouverture d'opérations est bloquée sur la caisse ;
2. **Comptage** : le caissier compte le fonds (billets par coupure, pièces) ;
3. **Saisie du comptage** : le système compare au solde théorique (ouvertures + encaissements
   − décaissements − transferts) ;
4. **Écart de caisse** (règle stricte — décision actée, voir §9) :
   - écart **nul** → clôture validée ;
   - **excédent** → imputé sur un compte d'écart, à régulariser (ex. trop-perçu) ;
   - **déficit** → **procédure de contrôle obligatoire** : ouverture d'une enquête (PV,
     entretien du caissier), validation superviseur, régularisation tracée ;
5. **Dépôt banque** : l'excédent au-delà du plafond est déclaré « à déposer » ;
6. **Validation superviseur** : le superviseur (chef d'agence) valide la clôture ;
7. **Écritures** : génération automatique des écritures comptables (voir
   [Comptabilité](accounting.md)) et du **rapport de clôture** (PV de caisse).

### 6.2 Comptes de transit

Pendant la journée, les encaissements en attente d'affectation (ex. dépôts banque non
confirmés) passent par des **comptes de transit** qui doivent être soldés à la clôture.

## 7. Rapprochement bancaire

- Saisie/import des **relevés bancaires** (fichier CSV, OFX, ou agrégateur — voir
  [Intégrations](integrations.md)).
- Le système rapproche automatiquement les opérations de caisse (dépôts, retraits,
  virements) avec le relevé.
- **Points à rapprocher** : écart = opérations en attente, frais bancaires, intérêts,
  chèques impayés.
- **États de rapprochement** validés par le comptable, avec justification des écarts.

## 8. Règles & contrôles transverses

- **Séparation des tâches** : un caissier ne peut pas valider sa propre clôture ;
- **Double validation** sur : décaissements au-delà du plafond d'opération, clôtures avec
  écart, transferts au-delà d'un seuil (voir [Acteurs & Accès](actors.md), §9) ;
- **Traçabilité** : horodatage de chaque opération, utilisateur, terminal, version de l'app
  (voir [Sécurité](security.md)) ;
- **Hors-ligne** : les opérations saisies hors-ligne par les agents de terrain sont
  synchronisées et reçoivent leur numéro de reçu définitif à la synchronisation
  (voir [Cycle de vie client](client-lifecycle.md) et [Intégrations](integrations.md)) ;
- **Multi-devises** : une caisse peut contenir **plusieurs devises** (ex. FCFA + GNF).
  Chaque opération est saisie dans sa devise ; les conversions (dépôt de change,
  comptabilisation) utilisent le **taux configuré par l'opérateur** et les écarts de
  change sont comptabilisés (voir [Comptabilité](accounting.md)).

## 9. Décisions actées

| #   | Décision                                                     | Détail d'implémentation                                                                                                                                                                                                                                  |
| --- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Multidevise dans une même caisse**                         | Une caisse peut contenir plusieurs devises (ex. FCFA + GNF). Chaque opération est saisie dans sa devise ; la conversion utilise le **taux configuré par opérateur** et les **écarts de change** sont comptabilisés (voir [Comptabilité](accounting.md)). |
| 2   | **Comptage par coupures obligatoire**                        | À chaque clôture, le caissier saisit le détail des coupures (billets/pièces) avant validation — contrôle renforcé et base de contrôle pour les audits.                                                                                                   |
| 3   | **Écart de caisse : règle stricte**                          | Tout écart, même minime, déclenche une **procédure de contrôle** (excédent : compte d'écart à régulariser ; déficit : enquête + validation superviseur). Pas de régularisation silencieuse par le caissier.                                              |
| 4   | **Mode dégradé papier + resaisie**                           | En cas d'indisponibilité du système, les opérations sont notées sur un **cahier de caisse papier** ; à la reprise, elles sont **resaisies et marquées « resaisi »** (traçabilité, contrôle des doublons).                                                |
| 5   | **Transferts inter-agences via banque gérés dans le module** | Suivi complet des transferts par banque : référence de virement/transport, **contrôle de réception**, alertes en cas de non-réception sous X jours (voir [Reporting](reporting.md)).                                                                     |
