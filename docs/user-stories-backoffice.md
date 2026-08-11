# User stories — Back-office (opérateur)

## 1. Comment lire ce document

Ce document décrit les **user stories back-office** (gestion interne de l'IMF) au format
**Gherkin** — le pendant du parcours client (voir
[user-stories.md](user-stories.md), préfixe `US-C-*`). Les stories portent le préfixe
`US-O-*` (opérateur).

### 1.1 Format d'une story

```text
### US-O-XX — Titre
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

**Caissier**, **Superviseur / Chef d'agence**, **Comptable**, **Chef comptable**,
**Responsable de recouvrement**, **Comité de crédit**, **DG / Direction**, **Système**.

### 1.3 Documents de référence

[Trésorerie & caisses](cash-management.md) · [Comptabilité](accounting.md) ·
[Recouvrement & provisions](collections.md) · [Reporting & BI](reporting.md) ·
[Sécurité](security.md) · [Notifications](notifications.md) · [Acteurs & Accès](actors.md) ·
[Gestion documentaire](document-management.md).

---

## 2. Épic 1 — Caissier & opérations de caisse

> Références : [cash-management.md](cash-management.md) §2–§5, [actors.md](actors.md) §9.

### US-O-01 — Ouvrir la journée de caisse

**En tant que** caissier, **je veux** ouvrir ma caisse **afin de** commencer les opérations.
**Rôle** : Caissier · **Priorité** : v1 · **Références** : [cash-management.md](cash-management.md) §3, §6

```gherkin
Scénario : ouverture normale
  Étant donné une caisse rattachée à l'agence
  Quand le caissier ouvre la journée
  Alors le fonds de caisse initial est saisi (ou repris de la clôture précédente)
  Et la caisse est ouverte pour les opérations

Scénario : ouverture refusée
  Quand une clôture de la veille est manquante
  Alors l'ouverture est bloquée
  Et une alerte est envoyée au superviseur
```

### US-O-02 — Encaisser une opération au guichet

**En tant que** caissier, **je veux** encaisser (échéance, épargne, cotisation) **afin de**
créditer le compte du client.
**Rôle** : Caissier · **Priorité** : v1 · **Références** : [cash-management.md](cash-management.md) §4

```gherkin
Scénario : encaissement d'échéance
  Étant donné une échéance à payer
  Quand le caissier encaisse le montant
  Alors l'opération est enregistrée avec imputation exacte (échéance, intérêts de retard)
  Et un reçu numéroté est remis (numérotation continue par caisse et par jour)
  Et le contrat est mis à jour

Scénario : montant supérieur à l'échéance
  Quand le client paie plus que l'échéance
  Alors le trop-perçu est imputé selon les règles (échéances suivantes ou compte d'attente)
  Et le client est informé
```

### US-O-03 — Décaisser une opération au guichet

**En tant que** caissier, **je veux** décaisser (retrait d'épargne, crédit) **afin de**
remettre les fonds.
**Rôle** : Caissier · **Priorité** : v1 · **Références** : [cash-management.md](cash-management.md) §4.2, §4.3, [security.md](security.md) §8.1

```gherkin
Scénario : décaissement validé
  Étant donné un crédit approuvé (ou un retrait d'épargne autorisé)
  Quand le caissier effectue le décaissement avec contrôle d'une 2ᵉ personne + OTP
  Alors l'opération de caisse est enregistrée
  Et un reçu numéroté est remis

Scénario : décaissement au-delà du plafond d'opération
  Quand le montant dépasse le plafond d'opération
  Alors le décaissement exige une double validation + OTP avant exécution
  Et l'opération reste en attente tant que la validation n'est pas faite

Scénario : retrait sans solde suffisant
  Quand le solde d'épargne est insuffisant
  Alors le décaissement est refusé
  Et le solde disponible est affiché
```

### US-O-04 — Déposer l'excédent en banque

**En tant que** caissier, **je veux** déposer l'excédent en banque **afin de** respecter le
plafond de caisse.
**Rôle** : Caissier · **Priorité** : v1 · **Références** : [cash-management.md](cash-management.md) §3, §5

```gherkin
Scénario : dépôt banque
  Étant donné une caisse au-delà de son plafond
  Quand le caissier déclare un dépôt banque
  Alors l'opération Caisse → Banque est enregistrée (référence de bordereau)
  Et l'excédent est régularisé

Scénario : plafond dépassé
  Quand la caisse dépasse le plafond sans dépôt planifié
  Alors les encaissements en espèces sont bloqués jusqu'au dépôt
  Et le superviseur est alerté
```

### US-O-05 — Alimenter le fonds de caisse (retrait banque)

**En tant que** caissier, **je veux** retirer de la banque **afin de** reconstituer mon
fonds de caisse.
**Rôle** : Caissier · **Priorité** : v1 · **Références** : [cash-management.md](cash-management.md) §5

```gherkin
Scénario : retrait banque validé
  Étant donné un fonds de caisse insuffisant
  Quand le caissier déclare un retrait banque (validation superviseur)
  Alors l'opération Banque → Caisse est enregistrée
  Et le fonds de caisse est reconstitué
```

### US-O-06 — Gérer un transfert entre caisses

**En tant que** caissier, **je veux** émettre ou recevoir un transfert **afin de**
rééquilibrer les caisses.
**Rôle** : Caissier / Superviseur · **Priorité** : v1 · **Références** : [cash-management.md](cash-management.md) §5

```gherkin
Scénario : transfert émis
  Étant donné une caisse A avec excédent
  Quand la caisse A émet un transfert vers la caisse B (référence de transport)
  Alors le transfert passe en « en transit »
  Et la caisse B doit le réceptionner

Scénario : transfert réceptionné
  Quand la caisse B contrôle et réceptionne le transfert
  Alors le transfert passe à « clôturé »
  Et les deux caisses sont mises à jour

Scénario : transfert non réceptionné
  Quand le transfert n'est pas réceptionné sous le délai (X jours)
  Alors une alerte remonte au tableau de bord (voir Épic 5)
```

### US-O-07 — Multidevise dans une même caisse

**En tant que** caissier, **je veux** réaliser des opérations en devises secondaires **afin
de** servir les clients multidevises.
**Rôle** : Caissier · **Priorité** : v1 · **Références** : [cash-management.md](cash-management.md) §9.1, [accounting.md](accounting.md) §3

```gherkin
Scénario : opération en devise secondaire
  Étant donné une caisse contenant plusieurs devises
  Quand le caissier enregistre une opération en devise secondaire
  Alors l'opération est saisie dans sa devise
  Et la conversion utilise le taux configuré par l'opérateur
  Et les écarts de change sont comptabilisés

Scénario : conversion d'espèces (change)
  Quand un client demande un change de billets (ex. FCFA → GNF)
  Alors l'opération de conversion est enregistrée (taux + écart de change)
  Et la caisse est mise à jour dans les deux devises
```

---

## 3. Épic 2 — Clôture de caisse

> Références : [cash-management.md](cash-management.md) §6.

### US-O-08 — Clôturer la journée avec comptage par coupures

**En tant que** caissier, **je veux** clôturer ma journée **afin de** arrêter les opérations.
**Rôle** : Caissier · **Priorité** : v1 · **Références** : [cash-management.md](cash-management.md) §6.1, §9.2

```gherkin
Scénario : clôture normale
  Étant donné la fin des opérations sur la caisse
  Quand le caissier saisit le comptage par coupures (billets/pièces)
  Alors le système compare au solde théorique
  Et si l'écart est nul, la clôture est validée
  Et l'excédent au-delà du plafond est déclaré « à déposer »

Scénario : comptage incomplet
  Quand le comptage par coupures est incomplet
  Alors la clôture ne peut pas être soumise
  Et le système indique le total attendu
```

### US-O-09 — Constater un écart de caisse (règle stricte)

**En tant que** caissier, **je veux** déclarer un écart **afin de** régulariser la caisse.
**Rôle** : Caissier · **Priorité** : v1 · **Références** : [cash-management.md](cash-management.md) §6.1, §9.3

```gherkin
Scénario : excédent
  Quand le comptage dépasse le solde théorique
  Alors l'excédent est imputé sur un compte d'écart (à régulariser, ex. trop-perçu)

Scénario : déficit (règle stricte)
  Quand le comptage est inférieur au solde théorique (même d'un montant minime)
  Alors une procédure de contrôle est ouverte obligatoirement
  Et la clôture avec écart exige une confirmation OTP du superviseur
    (voir [security.md](security.md) §8.1)
  Et aucune régularisation silencieuse n'est possible
```

### US-O-10 — Valider la clôture (superviseur)

**En tant que** superviseur, **je veux** valider les clôtures **afin de** contrôler les
caisses.
**Rôle** : Superviseur / Chef d'agence · **Priorité** : v1 · **Références** : [cash-management.md](cash-management.md) §6.1, §8

```gherkin
Scénario : clôture validée
  Étant donné une clôture soumise (écart nul ou régularisé)
  Quand le superviseur valide
  Alors la clôture est définitive
  Et le rapport de clôture (PV de caisse) est généré

Scénario : clôture avec écart (OTP)
  Étant donné une clôture soumise avec écart
  Quand le superviseur valide la procédure de contrôle
  Alors sa validation exige un OTP (action sensible — voir [security.md](security.md) §8.1)

Scénario : séparation des tâches
  Quand le caissier tente de valider sa propre clôture
  Alors la validation est refusée (séparation des tâches)
```

### US-O-11 — Générer le rapport de clôture

**En tant que** chef d'agence, **je veux** obtenir le PV de caisse **afin de** garder une
trace journalière.
**Rôle** : Chef d'agence · **Priorité** : v1 · **Références** : [cash-management.md](cash-management.md) §6.1

```gherkin
Scénario : PV généré
  Quand une clôture est validée
  Alors le PV de caisse est généré (ouvertures, encaissements, décaissements, écarts)
  Et il est consultable et exportable
  Et les écritures comptables de clôture sont générées
```

### US-O-12 — Contrôler les comptes de transit

**En tant que** comptable, **je veux** vérifier les comptes de transit **afin de** les
solder en fin de période.
**Rôle** : Comptable · **Priorité** : v1 · **Références** : [cash-management.md](cash-management.md) §6.2

```gherkin
Scénario : compte de transit soldé
  Étant donné un compte de transit non nul en fin de journée
  Quand le comptable affecte les opérations en attente
  Alors le compte de transit redevient nul

Scénario : solde anormal
  Quand un compte de transit reste non soldé après le délai
  Alors une alerte est déclenchée (voir Épic 5)
```

### US-O-13 — Mode dégradé papier + resaisie

**En tant que** caissier, **je veux** continuer à travailler en cas d'indisponibilité du
système **afin de** servir les clients.
**Rôle** : Caissier · **Priorité** : v1 · **Références** : [cash-management.md](cash-management.md) §9.4

```gherkin
Scénario : opérations papier
  Étant donné le système indisponible
  Quand le caissier note les opérations sur le cahier de caisse papier
  Alors le service client continue

Scénario : resaisie à la reprise
  Quand le système redevient disponible
  Alors le caissier ressaisit les opérations
  Et chaque opération resaisie est marquée « resaisi » (contrôle des doublons)
```

---

## 4. Épic 3 — Comptable

> Références : [accounting.md](accounting.md) §3–§6.

### US-O-14 — Consulter les écritures automatiques

**En tant que** comptable, **je veux** consulter les écritures générées par les opérations
**afin de** contrôler la comptabilité.
**Rôle** : Comptable · **Priorité** : v1 · **Références** : [accounting.md](accounting.md) §3

```gherkin
Scénario : consultation des pièces
  Étant donné des opérations du jour
  Quand le comptable consulte le journal
  Alors chaque opération a sa pièce (débit/crédit)
  Et le lien opération ↔ écriture est visible (audit)
```

### US-O-15 — Corriger une écriture (contre-passation)

**En tant que** comptable, **je veux** corriger une écriture erronée **afin de** fiabiliser
les comptes.
**Rôle** : Comptable · **Priorité** : v1 · **Références** : [accounting.md](accounting.md) §3

```gherkin
Scénario : contre-passation
  Étant donné une écriture erronée
  Quand le comptable crée une contre-passation
  Alors l'écriture d'origine reste intacte (irréversible)
  Et une nouvelle pièce valide la correction
  Et la correction est validée par un superviseur
```

### US-O-16 — Saisir des écritures manuelles

**En tant que** comptable, **je veux** saisir des écritures manuelles **afin de** comptabiliser
amortissements, cessions et régularisations.
**Rôle** : Comptable · **Priorité** : v1 · **Références** : [accounting.md](accounting.md) §4

```gherkin
Scénario : écriture manuelle validée
  Quand le comptable saisit une écriture manuelle (débit/crédit)
  Alors elle est contrôlée (équilibre) et soumise à validation
  Et elle n'est comptabilisée qu'après validation

Scénario : écriture déséquilibrée
  Quand la somme des débits diffère des crédits
  Alors la saisie est refusée
```

### US-O-17 — Vérifier la balance et les grands livres

**En tant que** comptable, **je veux** consulter la balance **afin de** vérifier l'équilibre
des comptes.
**Rôle** : Comptable · **Priorité** : v1 · **Références** : [accounting.md](accounting.md) §4

```gherkin
Scénario : balance équilibrée
  Étant donné des écritures comptabilisées
  Quand le comptable ouvre la balance
  Alors la balance est affichée (générale + auxiliaires clients)
  Et tout déséquilibre est signalé immédiatement (contrôle permanent)
```

### US-O-18 — Rapprocher les relevés bancaires

**En tant que** comptable, **je veux** rapprocher les relevés bancaires **afin de**
justifier les soldes banque.
**Rôle** : Comptable · **Priorité** : v1 · **Références** : [cash-management.md](cash-management.md) §7

```gherkin
Scénario : rapprochement automatique
  Étant donné un relevé bancaire importé (CSV/OFX/API)
  Quand le comptable lance le rapprochement
  Alors les opérations de caisse correspondent automatiquement au relevé
  Et les écarts restants sont listés (frais, chèques impayés, en attente)

Scénario : écart justifié
  Quand des écarts restent après rapprochement
  Alors le comptable les justifie (commentaire obligatoire)
  Et l'état de rapprochement est validé
```

### US-O-19 — Clôturer le mois (régime souple)

**En tant que** comptable, **je veux** clôturer le mois **afin de** arrêter la période.
**Rôle** : Comptable / Chef comptable · **Priorité** : v1 · **Références** : [accounting.md](accounting.md) §6, §8.5

```gherkin
Scénario : clôture mensuelle
  Étant donné la fin du mois
  Quand le comptable arrête le mois (rapprochements, transit, provisions)
  Alors la période est verrouillée

Scénario : réouverture contrôlée
  Quand une opération manquante exige une réouverture
  Alors le chef comptable peut rouvrir la période (validation + traçabilité)
  Et la re-clôture est obligatoire ensuite
```

### US-O-20 — Clôturer l'exercice annuel

**En tant que** chef comptable, **je veux** clôturer l'exercice **afin de** arrêter les
comptes annuels.
**Rôle** : Chef comptable · **Priorité** : v1 · **Références** : [accounting.md](accounting.md) §6

```gherkin
Scénario : clôture annuelle
  Étant donné un exercice complet
  Quand le chef comptable exécute la clôture annuelle
  Alors les inventaires et amortissements sont enregistrés
  Et les à-nouveaux sont générés
  Et l'exercice est verrouillé (lecture seule, irréversible)
```

### US-O-21 — Produire les états financiers et l'export normalisé

**En tant que** comptable, **je veux** produire bilan et compte de résultat **afin de**
informer la direction et les auditeurs.
**Rôle** : Comptable · **Priorité** : v1 · **Références** : [accounting.md](accounting.md) §5, §8.4

```gherkin
Scénario : états financiers
  Quand le comptable génère le bilan et le compte de résultat (période, agence, produit)
  Alors les états sont affichés et exportables (PDF, Excel)
  Et l'export au format comptable normalisé (type FEC) est disponible pour les cabinets
```

### US-O-22 — Gérer les immobilisations

**En tant que** comptable, **je veux** gérer les immobilisations **afin de** comptabiliser
les amortissements.
**Rôle** : Comptable · **Priorité** : v1 · **Références** : [accounting.md](accounting.md) §8.3

```gherkin
Scénario : immobilisation enregistrée
  Quand le comptable enregistre une immobilisation (valeur, durée, mode)
  Alors le registre des immobilisations est mis à jour
  Et l'amortissement est calculé automatiquement (linéaire/dégressif)

Scénario : cession
  Quand l'immobilisation est cédée
  Alors la sortie est enregistrée (valeur nette, résultat de cession)
  Et les écritures correspondantes sont générées
```

### US-O-23 — Valider les provisions du mois

**En tant que** comptable, **je veux** valider les provisions **afin de** déprécier le
portefeuille.
**Rôle** : Comptable · **Priorité** : v1 · **Références** : [collections.md](collections.md) §5, §9.5

```gherkin
Scénario : provisions calculées
  Étant donné la fin du mois
  Quand le système calcule les provisions (1 % sain + catégories de risque)
  Alors le comptable les vérifie et les valide
  Et les dotations/reprises sont comptabilisées automatiquement

Scénario : ajustement justifié
  Quand le comptable ajuste un taux de provision
  Alors l'ajustement exige une justification
  Et il est tracé
```

---

## 5. Épic 4 — Recouvrement

> Références : [collections.md](collections.md) §3–§7.

### US-O-24 — Suivre la file des impayés

**En tant que** responsable de recouvrement, **je veux** consulter les impayés **afin de**
piloter le recouvrement.
**Rôle** : Responsable de recouvrement · **Priorité** : v1 · **Références** : [collections.md](collections.md) §3, §9.1

```gherkin
Scénario : file des impayés
  Étant donné des crédits en impayé
  Quand le responsable ouvre la file
  Alors chaque créance affiche ancienneté, statut et prochaine action
  Et un score indicatif de recouvrabilité aide à la priorisation (décision humaine)
```

### US-O-25 — Exécuter une relance

**En tant que** agent, **je veux** réaliser les relances du plan d'action **afin de**
récupérer les échéances.
**Rôle** : Agent / Responsable de recouvrement · **Priorité** : v1 · **Références** : [collections.md](collections.md) §3

```gherkin
Scénario : appel téléphonique
  Étant donné une créance à J+3
  Quand l'agent réalise l'appel (relance scriptée)
  Alors le résultat est enregistré (réponse, engagement, prochaine action)

Scénario : lettre de relance
  Étant donné une créance à J+7
  Quand l'agent édite la lettre de relance
  Alors la lettre est générée et suivie (envoi, date)
```

### US-O-26 — Passer un dossier en contentieux

**En tant que** responsable de recouvrement, **je veux** prendre en charge un dossier à J+30
**afin de** engager le recouvrement forcé.
**Rôle** : Responsable de recouvrement · **Priorité** : v1 · **Références** : [collections.md](collections.md) §3, §9.2

```gherkin
Scénario : passage en contentieux
  Étant donné un impayé ≥ J+30 (avec examen manuel obligatoire)
  Quand le responsable passe le dossier en contentieux
  Alors le dossier est rattaché au contentieux (chronologie, pièces, coûts)
  Et les frais contentieux sont imputés selon la règle du produit (client par défaut)
```

### US-O-27 — Négocier un rééchelonnement

**En tant que** comité de crédit, **je veux** valider un rééchelonnement **afin de**
récupérer la créance.
**Rôle** : Comité de crédit · **Priorité** : v1 · **Références** : [collections.md](collections.md) §9.4

```gherkin
Scénario : rééchelonnement validé
  Étant donné une demande de rééchelonnement (avec apport obligatoire)
  Quand le comité approuve
  Alors le nouvel échéancier est généré
  Et le compteur de rééchelonnements est incrémenté

Scénario : maximum atteint
  Quand le nombre maximal (1 par défaut) est atteint
  Alors la demande est refusée automatiquement
  Et le dossier poursuit son recouvrement
```

### US-O-28 — Mobiliser la caution / le groupe solidaire

**En tant que** agent, **je veux** mobiliser les garants **afin de** activer la caution
solidaire.
**Rôle** : Agent · **Priorité** : v1 · **Références** : [collections.md](collections.md) §3, [products.md](products.md) §3

```gherkin
Scénario : mobilisation à J+21
  Étant donné un impayé à J+21 avec garant ou groupe solidaire
  Quand l'agent déclenche la mobilisation
  Alors le garant / les membres du groupe sont notifiés (SMS/WhatsApp)
  Et l'action est tracée
```

### US-O-29 — Gérer le dossier contentieux

**En tant que** responsable de recouvrement, **je veux** suivre le dossier contentieux
**afin de** recouvrer par les voies légales.
**Rôle** : Responsable de recouvrement · **Priorité** : v1 · **Références** : [collections.md](collections.md) §4.2, §9.2

```gherkin
Scénario : suivi du dossier
  Étant donné un dossier en contentieux
  Quand le responsable enregistre les actions (huissier, audiences, décisions)
  Alors la chronologie et les coûts sont suivis
  Et les frais sont imputés selon la règle du produit
```

### US-O-30 — Réaliser une garantie

**En tant que** responsable de recouvrement, **je veux** réaliser une garantie **afin de**
récupérer le solde dû.
**Rôle** : Responsable de recouvrement · **Priorité** : v1 · **Références** : [collections.md](collections.md) §9.3

```gherkin
Scénario : cycle de réalisation
  Étant donné une garantie constituée sur un crédit impayé
  Quand le cycle est engagé (mise en demeure → évaluation → vente)
  Alors le produit de la vente est réparti (solde dû / surplus rendu au client)
  Et le tout est tracé

Scénario : surplus
  Quand le produit dépasse le solde dû
  Alors le surplus est restitué au client (traçabilité)
```

### US-O-31 — Valider une radiation (write-off)

**En tant que** comité de crédit / direction, **je veux** valider une radiation **afin de**
sortir une créance irrécouvrable.
**Rôle** : Comité de crédit / Direction · **Priorité** : v1 · **Références** : [collections.md](collections.md) §7

```gherkin
Scénario : radiation validée
  Étant donné une proposition de radiation (responsable de recouvrement)
  Quand le comité valide (double validation)
  Alors l'écriture de radiation est comptabilisée
  Et la créance est suivie en engagements hors bilan

Scénario : recouvrement après radiation
  Quand un montant est récupéré après radiation
  Alors il est encaissé et comptabilisé en produits exceptionnels
  Et le dossier est mis à jour
```

### US-O-32 — Surveiller les indicateurs de recouvrement

**En tant que** DG, **je veux** suivre PAR 30/90 et taux de recouvrement **afin de** piloter
la qualité du portefeuille.
**Rôle** : DG / Directeur · **Priorité** : v1 · **Références** : [collections.md](collections.md) §6

```gherkin
Scénario : indicateurs affichés
  Quand le DG ouvre le tableau de bord recouvrement
  Alors PAR 30, PAR 90, taux de recouvrement et âge moyen de l'impayé sont affichés
  Et les cibles (PAR 30 < 5 %, PAR 90 < 2 %) sont comparées
```

---

## 6. Épic 5 — Reporting & tableaux de bord

> Références : [reporting.md](reporting.md) §2–§7.

### US-O-33 — Afficher le tableau de bord de son rôle

**En tant que** <rôle>, **je veux** voir mon tableau de bord **afin de** piloter mon
activité.
**Rôle** : Tous rôles · **Priorité** : v1 · **Références** : [reporting.md](reporting.md) §2, [actors.md](actors.md) §6

```gherkin
Scénario : tableau de bord adapté
  Étant donné un utilisateur connecté
  Quand il ouvre son tableau de bord
  Alors il voit les indicateurs de son rôle (DG : consolidé ; chef d'agence : son agence ;
  caissier : sa caisse ; comptable : balance, transit, provisions)
  Et le scopage des données est respecté (jamais les données d'une autre agence)

Scénario : menu dynamique
  Quand un rôle n'a pas la permission d'un module
  Alors le menu correspondant est masqué
```

### US-O-34 — Suivre les KPI du portefeuille

**En tant que** responsable de crédit, **je veux** suivre les KPI **afin de** piloter la
production et la qualité.
**Rôle** : Responsable de crédit / Chef d'agence · **Priorité** : v1 · **Références** : [reporting.md](reporting.md) §3

```gherkin
Scénario : KPI financiers
  Étant donné des données opérationnelles
  Quand le responsable ouvre le reporting
  Alors encours, décaissements, PAR, taux de recouvrement et rentabilité sont affichés
  Et les indicateurs sont ventilables (période, agence, produit, agent)
```

### US-O-35 — Recevoir des alertes de seuil

**En tant que** responsable, **je veux** être alerté sur les seuils **afin de** réagir
rapidement.
**Rôle** : Responsable / Chef d'agence / Comptable · **Priorité** : v1 · **Références** : [reporting.md](reporting.md) §6, §9.3

```gherkin
Scénario : alerte PAR
  Étant donné un PAR 30 supérieur au seuil (ex. > 5 %)
  Quand le seuil est dépassé
  Alors une alerte est envoyée aux rôles concernés (notification/email)

Scénario : alerte caisse / transfert
  Quand une caisse est bloquée ou un transfert non réceptionné sous délai
  Alors l'alerte remonte automatiquement
```

### US-O-36 — Générer le rapport consolidé multi-agences

**En tant que** DG, **je veux** voir la consolidation **afin de** piloter le groupe.
**Rôle** : DG / Direction · **Priorité** : v1 · **Références** : [reporting.md](reporting.md) §9.5

```gherkin
Scénario : consolidation siège
  Étant donné plusieurs agences
  Quand le DG génère le rapport consolidé
  Alors portefeuille, caisse et comptes sont consolidés au niveau siège
  Et la ventilation par agence est disponible
  Et les écarts inter-agences sont détectés
```

### US-O-37 — Produire les états réglementaires (LCB-FT)

**En tant que** responsable conformité, **je veux** produire les déclarations **afin de**
satisfaire l'autorité.
**Rôle** : Responsable conformité · **Priorité** : v1 · **Références** : [reporting.md](reporting.md) §5, [security.md](security.md) §5

```gherkin
Scénario : déclaration DOS
  Étant donné des alertes LCB-FT validées
  Quand le responsable génère le rapport réglementaire
  Alors le tableau des opérations suspectes est produit (CSV/PDF)
  Et l'export est conforme au format demandé
```

> ℹ️ Les **ratios prudentiels** (type BCEAO) sont prévus en **v2** (reporting opérationnel
> d'abord) — voir [reporting.md](reporting.md) §9.2.

### US-O-38 — Planifier et diffuser des rapports

**En tant que** chef d'agence, **je veux** planifier des rapports **afin de** recevoir les
chiffres automatiquement.
**Rôle** : Chef d'agence / DG · **Priorité** : v1 · **Références** : [reporting.md](reporting.md) §6

```gherkin
Scénario : rapport programmé
  Étant donné un rapport configuré (quotidien/hebdo/mensuel)
  Quand la planification est activée
  Alors le rapport est envoyé aux destinataires aux échéances
  Et chaque génération est archivée (horodatée, paramètres)
```

### US-O-39 — Exporter les données (BI / API)

**En tant que** comptable / analyste, **je veux** exporter les données **afin de** les
analyser ou les brancher sur un BI externe.
**Rôle** : Comptable / Analyste · **Priorité** : v1 · **Références** : [reporting.md](reporting.md) §7, §9.1, [integrations.md](integrations.md) §8.3

```gherkin
Scénario : export Excel/CSV
  Étant donné une requête filtrée
  Quand l'utilisateur exporte
  Alors le fichier est téléchargé (Excel, CSV, PDF)
  Et l'export est journalisé

Scénario : accès API pour BI externe
  Quand l'opérateur a une intégration validée
  Alors ses données sont exposées via l'API (OAuth2) pour son BI externe
```

### US-O-40 — Suivre la performance sociale

**En tant que** DG, **je veux** suivre les indicateurs sociaux **afin de** mesurer l'impact.
**Rôle** : DG / Direction · **Priorité** : v1 · **Références** : [reporting.md](reporting.md) §4, §9.4

```gherkin
Scénario : indicateurs sociaux
  Étant donné des données clients
  Quand le DG ouvre le reporting social
  Alors portée (% de femmes, clients ruraux), réclamations et transparence sont affichés
```

---

## 7. Récapitulatif

| Épic                               | Stories           | Priorité |
| ---------------------------------- | ----------------- | -------- |
| 1. Caissier & opérations de caisse | US-O-01 → US-O-07 | v1       |
| 2. Clôture de caisse               | US-O-08 → US-O-13 | v1       |
| 3. Comptable                       | US-O-14 → US-O-23 | v1       |
| 4. Recouvrement                    | US-O-24 → US-O-32 | v1       |
| 5. Reporting & tableaux de bord    | US-O-33 → US-O-40 | v1       |

> **40 user stories back-office** complètent les 45 stories du parcours client
> ([user-stories.md](user-stories.md)) et les 27 stories plateforme
> ([user-stories-platform.md](user-stories-platform.md), préfixe `US-P-*`) — soit
> **112 stories** au total.
