# User stories — Parcours client

## 1. Comment lire ce document

Ce document découpe le [parcours client de bout en bout](client-journey.md) en
**user stories** au format **Gherkin**, prêtes pour l'équipe de développement et les tests
(Cucumber, Vitest + Gherkin…).

### 1.1 Format d'une story

```text
### US-C-XX — Titre
**En tant que** <acteur>, **je veux** <capacité>, **afin de** <bénéfice>.
**Rôle** : <acteur> · **Priorité** : <v1 | v2> · **Références** : <renvois>

Scénario : <cas nominal ou alternatif>
  Étant donné <contexte>
  Quand <action>
  Alors <résultat attendu>
  Et <résultat complémentaire>
```

> ℹ️ **Pour l'outillage de tests BDD** (Cucumber, Vitest-Gherkin…) : chaque Épic devra
> être déclaré avec le mot-clé `Fonctionnalité:` (ou `Epic:`) englobant ses scénarios —
> les stories ci-dessous sont volontairement lisibles en l'état, la déclaration BDD se
> fera à l'implémentation.

### 1.2 Convention d'identifiants

| Préfixe   | Portée                                                  |
| --------- | ------------------------------------------------------- |
| `US-C-XX` | Parcours **client** (ce document)                       |
| `US-O-XX` | Parcours **opérateur** (back-office — document à créer) |

**Priorités** : `v1` = doit être livré dans la version 1 · `v2` = prévu dans une version
ultérieure.

### 1.3 Acteurs

**Client** (espace web/mobile), **Prospect** (avant validation KYC), **Agent** (chargé de
crédit / agent de terrain), **Caissier**, **Comptable**, **Responsable de recouvrement**,
**Système** (automatisations).

> Chaque story implémente des **décisions actées** — les références
> (`doc.md` §X) pointent vers les documents de référence :
> [client-portal](client-portal.md), [client-lifecycle](client-lifecycle.md),
> [products](products.md), [security](security.md), [collections](collections.md),
> [notifications](notifications.md), [integrations](integrations.md),
> [document-management](document-management.md), [ancillary-services](ancillary-services.md),
> [cash-management](cash-management.md), [accounting](accounting.md).

---

## 2. Épic 1 — Inscription en ligne (Étape 1)

> Références : [client-journey.md](client-journey.md) §2, [client-portal.md](client-portal.md) §8.

### US-C-01 — S'inscrire en ligne

**En tant que** prospect, **je veux** créer un compte en ligne **afin de** démarrer ma
relation avec l'IMF sans me déplacer.
**Rôle** : Prospect · **Priorité** : v1 · **Références** : [client-portal.md](client-portal.md) §8.1

```gherkin
Scénario : inscription réussie
  Étant donné que la plateforme accepte les inscriptions en ligne
  Quand le prospect saisit son nom, son téléphone et son pays
  Alors un compte prospect est créé
  Et un accusé de réception est envoyé (SMS + email)
  Et le dossier est transmis à l'agence pour validation KYC

Scénario : téléphone déjà utilisé
  Quand le prospect s'inscrit avec un téléphone déjà enregistré
  Alors le système affiche une erreur
  Et propose une récupération de compte
```

### US-C-02 — Téléverser ses pièces d'identité avec OCR

**En tant que** prospect, **je veux** téléverser mes pièces d'identité **afin de** faire
valider mon identité.
**Rôle** : Prospect · **Priorité** : v1 · **Références** : [document-management.md](document-management.md) §9.1

```gherkin
Scénario : pièce lisible avec OCR
  Étant donné que le prospect téléverse une CNI lisible
  Quand le système exécute l'OCR
  Alors les données d'identité sont pré-remplies
  Et le prospect peut les corriger avant soumission

Scénario : pièce illisible
  Quand la pièce ne permet pas une lecture fiable
  Alors le système demande une nouvelle photo (résolution minimale)
  Et conserve la première version en historique
```

### US-C-03 — Contrôle de gel des avoirs à l'inscription

**En tant que** système, **je veux** vérifier le prospect contre les listes de gel des
avoirs **afin de** respecter la réglementation LCB-FT.
**Rôle** : Système · **Priorité** : v1 · **Références** : [security.md](security.md) §8.4

```gherkin
Scénario : prospect non sanctionné
  Quand le prospect soumet son inscription
  Alors le contrôle de gel des avoirs passe
  Et le dossier continue son parcours

Scénario : prospect sanctionné
  Quand le prospect figure sur une liste de gel
  Alors le compte est bloqué
  Et une alerte de conformité est créée (tracée)
  Et le prospect n'est pas informé du motif précis
```

### US-C-04 — Déterminer l'agence de rattachement

**En tant que** système, **je veux** rattacher le prospect à l'agence de sa zone **afin de**
respecter le scopage des données.
**Rôle** : Système · **Priorité** : v1 · **Références** : [client-portal.md](client-portal.md) §8.4

```gherkin
Scénario : agence par défaut
  Quand le prospect indique sa localisation
  Alors l'agence de sa zone est proposée par défaut

Scénario : changement d'agence
  Quand le prospect demande un transfert vers une autre agence
  Alors la demande de transfert est enregistrée
  Et elle nécessite une validation avant effet
```

---

## 3. Épic 2 — Validation KYC (Étape 2)

> Références : [client-journey.md](client-journey.md) §3, [document-management.md](document-management.md) §9.

### US-C-05 — Valider le KYC d'un prospect

**En tant que** agent, **je veux** valider l'identité d'un prospect **afin de** le qualifier
client.
**Rôle** : Agent · **Priorité** : v1 · **Références** : [document-management.md](document-management.md) §9.1

```gherkin
Scénario : dossier complet et conforme
  Étant donné un prospect avec pièces obligatoires présentes et lisibles
  Quand l'agent vérifie les données (y compris celles issues de l'OCR)
  Alors le prospect devient client qualifié
  Et son compte client est prêt à être activé

Scénario : données OCR corrigées
  Quand l'agent corrige une donnée mal lue par l'OCR
  Alors la correction est enregistrée
  Et l'historique de la correction est conservé
```

### US-C-06 — Demander des pièces complémentaires

**En tant que** agent, **je veux** demander des pièces manquantes ou expirées **afin de**
compléter le dossier.
**Rôle** : Agent · **Priorité** : v1 · **Références** : [document-management.md](document-management.md) §9.2, [notifications.md](notifications.md) §7.1

```gherkin
Scénario : pièce manquante
  Quand le dossier est incomplet
  Alors l'agent demande les pièces manquantes
  Et le prospect est notifié (SMS/WhatsApp)

Scénario : pièce expirée
  Étant donné une pièce d'identité expirée
  Quand l'agent tente de valider le KYC
  Alors la validation est bloquée
  Et une demande de renouvellement est envoyée au prospect
```

### US-C-07 — Refuser un dossier KYC

**En tant que** agent, **je veux** refuser un dossier non conforme **afin de** protéger
l'IMF.
**Rôle** : Agent · **Priorité** : v1 · **Références** : [security.md](security.md) §5

```gherkin
Scénario : refus motivé
  Étant donné un dossier frauduleux ou incohérent
  Quand l'agent refuse le dossier
  Alors le refus est enregistré avec son motif (tracé et opposable)
  Et le prospect est notifié du refus sans détail sensible
```

---

## 4. Épic 3 — Activation du compte & espace client (Étape 3)

> Références : [client-journey.md](client-journey.md) §4, [client-portal.md](client-portal.md) §3.

### US-C-08 — Activer le compte client

**En tant que** système, **je veux** activer le compte d'un client qualifié **afin de**
lui donner accès à son espace.
**Rôle** : Système · **Priorité** : v1

```gherkin
Scénario : activation après KYC
  Étant donné un prospect validé par l'agent
  Quand le KYC est validé
  Alors le compte client est créé
  Et des identifiants d'activation sécurisés sont envoyés
```

### US-C-09 — Se connecter et réinitialiser son mot de passe

**En tant que** client, **je veux** me connecter et réinitialiser mon mot de passe **afin
de** accéder à mon espace.
**Rôle** : Client · **Priorité** : v1 · **Références** : [security.md](security.md) §2

```gherkin
Scénario : connexion réussie
  Quand le client saisit son identifiant et son mot de passe valides
  Alors il accède à son espace

Scénario : mot de passe oublié
  Quand le client demande une réinitialisation
  Alors un lien/code à usage unique est envoyé
  Et l'ancien mot de passe est révoqué
```

### US-C-10 — Consulter son espace

**En tant que** client, **je veux** consulter mon solde, mon échéancier, mon historique et
mes documents **afin de** suivre ma situation.
**Rôle** : Client · **Priorité** : v1 · **Références** : [client-portal.md](client-portal.md) §3

```gherkin
Scénario : consultation des positions
  Étant donné un client avec au moins un contrat
  Quand le client ouvre son espace
  Alors il voit : encours de crédit, solde d'épargne, prochaines échéances
  Et il peut consulter son historique et ses documents

Scénario : isolation des données
  Quand le client consulte son espace
  Alors il ne voit que ses propres données (jamais celles d'un autre client)
```

### US-C-11 — Modifier ses coordonnées (OTP)

**En tant que** client, **je veux** modifier mes coordonnées bancaires **afin de** les
mettre à jour.
**Rôle** : Client · **Priorité** : v1 · **Références** : [security.md](security.md) §8.1

```gherkin
Scénario : modification avec OTP
  Quand le client modifie ses coordonnées bancaires
  Alors un code OTP est envoyé par SMS
  Et la modification n'est appliquée qu'après saisie du code correct
  Et l'action est journalisée
```

---

## 5. Épic 4 — Demande de crédit en ligne (Étape 4)

> Références : [client-journey.md](client-journey.md) §5, [products.md](products.md) §9.

### US-C-12 — Simuler un crédit

**En tant que** client, **je veux** simuler un crédit **afin de** connaître mes échéances
avant de m'engager.
**Rôle** : Client · **Priorité** : v1 · **Références** : [products.md](products.md) §9.1

```gherkin
Scénario : simulation valide
  Étant donné un produit de crédit éligible en ligne
  Quand le client saisit montant et durée
  Alors le système affiche taux, frais, TEG/TAEG et échéancier prévisionnel
  Et aucune demande n'est créée (simple simulation)

Scénario : produit non éligible en ligne
  Quand le client tente de simuler un produit réservé au guichet
  Alors le système l'informe que la souscription se fait en agence
```

### US-C-13 — Déposer une demande de crédit en ligne

**En tant que** client, **je veux** déposer une demande de crédit en ligne **afin de**
demander un financement sans me déplacer.
**Rôle** : Client · **Priorité** : v1 · **Références** : [products.md](products.md) §9.1, [client-portal.md](client-portal.md) §8.1

```gherkin
Scénario : demande complète
  Étant donné un client avec KYC validé et pièces à jour
  Quand le client soumet sa demande de crédit (montant, durée, produit)
  Alors la demande rejoint le pipeline de l'agence
  Et le client reçoit une confirmation avec suivi du statut

Scénario : pièce expirée
  Étant donné un client avec une pièce d'identité expirée
  Quand le client tente de soumettre une demande
  Alors la soumission est bloquée (règle partagée : toute action sensible est bloquée
  tant que la pièce n'est pas renouvelée — voir US-C-06)
  Et une demande de renouvellement de pièce est déclenchée
```

### US-C-14 — Téléverser ses justificatifs

**En tant que** client, **je veux** téléverser mes justificatifs de revenus **afin de**
appuyer ma demande.
**Rôle** : Client · **Priorité** : v1 · **Références** : [client-portal.md](client-portal.md) §8.3, [document-management.md](document-management.md) §9.1

```gherkin
Scénario : justificatifs acceptés
  Étant donné une demande de crédit en cours
  Quand le client téléverse ses justificatifs (scan/photo)
  Alors ils sont rattachés à la demande
  Et marqués « à vérifier par l'agence »
```

### US-C-15 — Recevoir une pré-qualification indicative

**En tant que** client, **je veux** voir une pré-qualification indicative **afin de**
connaître mes chances avant le dossier complet.
**Rôle** : Client · **Priorité** : v1 · **Références** : [client-lifecycle.md](client-lifecycle.md) §12.1

```gherkin
Scénario : pré-qualification affichée
  Quand le système calcule la pré-qualification (capacité, RND, endettement)
  Alors elle est affichée comme INDICATIVE
  Et la décision finale est explicitement réservée à l'évaluation humaine
```

### US-C-16 — Donner son consentement (contrat)

**En tant que** client, **je veux** accepter les conditions **afin de** finaliser ma
demande.
**Rôle** : Client · **Priorité** : v1 · **Références** : [security.md](security.md) §8.2

```gherkin
Scénario : consentement tracé
  Quand le client accepte les conditions de la demande
  Alors l'acceptation est horodatée et journalisée (version du contrat, terminal)
  Et le consentement est conservé comme preuve
```

### US-C-17 — Souscrire l'assurance crédit

**En tant que** client, **je veux** souscrire l'assurance crédit proposée **afin de**
protéger ma famille et mon dossier.
**Rôle** : Client · **Priorité** : v1 · **Références** : [ancillary-services.md](ancillary-services.md) §6.2

```gherkin
Scénario : assurance liée au produit
  Étant donné un produit avec assurance crédit obligatoire ou optionnelle
  Quand le client choisit l'assurance
  Alors la prime est affichée (prélevée sur le décaissement par défaut)
  Et l'adhésion est enregistrée
```

---

## 6. Épic 5 — Évaluation (Étape 5)

> Références : [client-journey.md](client-journey.md) §6, [client-lifecycle.md](client-lifecycle.md) §12.

### US-C-18 — Enregistrer les garanties

**En tant que** agent, **je veux** enregistrer les garanties du client **afin de** sécuriser
le crédit.
**Rôle** : Agent · **Priorité** : v1 · **Références** : [client-lifecycle.md](client-lifecycle.md) §12.2

```gherkin
Scénario : garantie enregistrée
  Étant donné une demande de crédit en évaluation
  Quand l'agent saisit une garantie (nantissement, hypothèque, caution)
  Alors la garantie est enregistrée avec sa valorisation
  Et rattachée au dossier (pièces, suivi)

Scénario : garantie obligatoire manquante
  Quand le produit exige une garantie et qu'aucune n'est enregistrée
  Alors le dossier ne peut pas passer à la décision
```

### US-C-19 — Calculer la capacité de remboursement

**En tant que** agent, **je veux** voir les calculs de capacité **afin de** évaluer la
demande.
**Rôle** : Agent · **Priorité** : v1 · **Références** : [client-lifecycle.md](client-lifecycle.md) §12.1

```gherkin
Scénario : calculs affichés
  Étant donné un compte d'exploitation saisi
  Quand le système calcule RND et taux d'endettement
  Alors les résultats sont affichés (avec cible 40–50 %)
  Et le système émet une recommandation INDICATIVE (décision humaine)

Scénario : taux d'endettement élevé
  Quand le taux d'endettement dépasse la cible
  Alors le système le signale
  Et l'agent peut justifier ou refuser — jamais de blocage automatique
```

---

## 7. Épic 6 — Comité de crédit & décision (Étape 6)

> Références : [client-journey.md](client-journey.md) §7, [client-lifecycle.md](client-lifecycle.md) §6.

### US-C-20 — Double validation + OTP de l'approbation

**En tant que** approbateur, **je veux** valider une approbation avec une seconde personne
et un OTP **afin de** sécuriser les décisions sensibles.
**Rôle** : Agent / Responsable · **Priorité** : v1 · **Références** : [actors.md](actors.md) §9, [security.md](security.md) §8.1

```gherkin
Scénario : approbation double + OTP
  Étant donné une demande nécessitant une double validation
  Quand le premier approbateur approuve
  Alors la demande passe en attente de seconde approbation
  Quand la seconde personne approuve avec un OTP valide
  Alors la décision est enregistrée (les deux validateurs tracés)

Scénario : OTP invalide
  Quand un approbateur saisit un OTP incorrect
  Alors l'approbation est rejetée
  Et l'échec est journalisé
```

### US-C-21 — Décision du comité de crédit

**En tant que** comité de crédit, **je veux** examiner les demandes au-delà des délégations
**afin de** décider en collégialité.
**Rôle** : Comité de crédit · **Priorité** : v1 · **Références** : [client-lifecycle.md](client-lifecycle.md) §6

```gherkin
Scénario : demande hors délégation
  Étant donné une demande au-dessus du plafond de délégation
  Quand la demande atteint le comité
  Alors chaque membre vote (décision tracée)
  Et l'issue (acceptée/refusée/compléments) est enregistrée
```

### US-C-22 — Notifier la décision au client

**En tant que** système, **je veux** notifier la décision **afin de** tenir le client
informé.
**Rôle** : Système · **Priorité** : v1 · **Références** : [notifications.md](notifications.md) §7.1

```gherkin
Scénario : décision acceptée
  Quand la demande est approuvée
  Alors le client est notifié (SMS/WhatsApp)
  Et son espace affiche le nouveau statut

Scénario : demande de compléments
  Quand la décision exige des compléments
  Alors le client est notifié avec la liste des pièces/données attendues
```

---

## 8. Épic 7 — Signature & octroi (Étape 7)

> Références : [client-journey.md](client-journey.md) §8, [security.md](security.md) §8.2.

### US-C-23 — Signer le contrat (consentement tracé)

**En tant que** client, **je veux** signer mon contrat **afin de** finaliser l'octroi.
**Rôle** : Client · **Priorité** : v1 · **Références** : [security.md](security.md) §8.2

```gherkin
Scénario : signature en ligne
  Étant donné un contrat prêt à signer
  Quand le client accepte le contrat (consentement cliquable)
  Alors la signature est horodatée et journalisée (version, terminal)
  Et le contrat est rattaché au dossier

Scénario : signature au guichet
  Étant donné un contrat signé au guichet
  Quand l'agent scanne le contrat signé
  Alors la version scannée est rattachée au contrat
```

### US-C-24 — Vérifier les pièces avant octroi

**En tant que** système, **je veux** vérifier les pièces et la conformité **afin de**
garantir un octroi valide.
**Rôle** : Système · **Priorité** : v1 · **Références** : [document-management.md](document-management.md) §9.2

```gherkin
Scénario : tout est conforme
  Étant donné un contrat signé
  Quand le système vérifie pièces (non expirées), gel des avoirs, fonds disponibles
  Alors l'octroi peut avoir lieu

Scénario : pièce expirée
  Quand une pièce obligatoire est expirée
  Alors l'octroi est bloqué
  Et une alerte de renouvellement est déclenchée
```

### US-C-25 — Octroyer le crédit

**En tant que** système, **je veux** activer le crédit **afin de** générer l'échéancier.
**Rôle** : Système · **Priorité** : v1 · **Références** : [products.md](products.md) §9.3

```gherkin
Scénario : crédit actif
  Quand toutes les vérifications passent
  Alors le crédit devient actif
  Et l'échéancier est généré (dates, montants, amortissement)
  Et l'épargne préalable/garantie (produits composés) est verrouillée
```

---

## 9. Épic 8 — Décaissement (Étape 8)

> Références : [client-journey.md](client-journey.md) §9, [integrations.md](integrations.md) §8.

### US-C-26 — Décaisser au guichet

**En tant que** caissier, **je veux** décaisser un crédit au guichet **afin de** remettre les
fonds au client.
**Rôle** : Caissier · **Priorité** : v1 · **Références** : [cash-management.md](cash-management.md) §4 —
le détail caisse (source de vérité) est dans
[user-stories-backoffice.md](user-stories-backoffice.md) **US-O-03**

```gherkin
Scénario : décaissement guichet
  Étant donné un crédit approuvé et signé
  Quand le caissier effectue le décaissement (contrôle 2 personnes)
  Alors l'opération de caisse est enregistrée
  Et un reçu numéroté est remis au client
  Et les écritures comptables sont générées

Scénario : décaissement bloqué
  Quand le crédit n'est pas approuvé ou non signé
  Alors le décaissement est refusé par le système
```

### US-C-27 — Décaisser par mobile money

**En tant que** système, **je veux** verser le crédit par mobile money **afin de** décaisser
sans passage au guichet.
**Rôle** : Système · **Priorité** : v1 · **Références** : [integrations.md](integrations.md) §8.1, §8.2

```gherkin
Scénario : décaissement mobile money réussi
  Étant donné un produit autorisant le décaissement mobile money
  Quand le décaissement est initié via l'agrégateur
  Alors la transaction est envoyée au fournisseur
  Et la confirmation webhook déclenche l'opération interne
  Et le client est notifié avec le numéro de transaction

Scénario : échec fournisseur
  Quand le fournisseur renvoie une erreur
  Alors le décaissement reste en attente (file d'attente)
  Et l'équipe est alertée (monitoring)
```

### US-C-28 — Prélever la prime d'assurance et verrouiller l'épargne

**En tant que** système, **je veux** appliquer les prélèvements liés à l'octroi **afin de**
financer l'assurance et respecter le produit composé.
**Rôle** : Système · **Priorité** : v1 · **Références** : [ancillary-services.md](ancillary-services.md) §6.2, [products.md](products.md) §9.3

```gherkin
Scénario : prime prélevée sur le décaissement
  Étant donné un produit avec assurance crédit (prime sur décaissement par défaut)
  Quand le décaissement est effectué
  Alors la prime est prélevée du montant
  Et l'adhésion d'assurance est activée

Scénario : épargne préalable verrouillée
  Étant donné un produit composé crédit + épargne obligatoire
  Quand le crédit est octroyé
  Alors l'épargne préalable est verrouillée jusqu'à l'apurement
```

---

## 10. Épic 9 — Remboursements (Étape 9)

> Références : [client-journey.md](client-journey.md) §10, [client-portal.md](client-portal.md) §8.2.

### US-C-29 — Recevoir les rappels d'échéance

**En tant que** client, **je veux** recevoir des rappels **afin de** payer mes échéances à
temps.
**Rôle** : Système → Client · **Priorité** : v1 · **Références** : [notifications.md](notifications.md) §7.1, §7.2

```gherkin
Scénario : rappel préventif
  Étant donné une échéance à venir
  Quand J−3 ou J−1 avant l'échéance
  Alors un rappel est envoyé (SMS + WhatsApp, dans les fenêtres horaires)
  Et il indique montant, date et canaux de paiement

Scénario : échéance impayée
  Quand l'échéance n'est pas réglée à J+1
  Alors une relance automatique est envoyée (voir Épic 10)
```

### US-C-30 — Rembourser en ligne

**En tant que** client, **je veux** rembourser en ligne **afin de** payer sans me déplacer.
**Rôle** : Client · **Priorité** : v1 · **Références** : [client-portal.md](client-portal.md) §8.2, [integrations.md](integrations.md) §8.1

```gherkin
Scénario : remboursement mobile money
  Étant donné une échéance à payer
  Quand le client paie en ligne (mobile money via agrégateur, carte ou virement)
  Alors le paiement est confirmé instantanément
  Et l'échéance est marquée payée
  Et un reçu est disponible dans l'espace client
  Et une confirmation SMS/WhatsApp est envoyée

Scénario : montant incorrect
  Quand le client saisit un montant différent de l'échéance
  Alors le système applique les règles d'imputation (échéance, intérêts de retard, trop-perçu)
```

### US-C-31 — Rembourser par virement bancaire entrant

**En tant que** système, **je veux** rapprocher les virements entrants **afin de** créditer
les échéances sans saisie manuelle.
**Rôle** : Système · **Priorité** : v1 · **Références** : [integrations.md](integrations.md) §8.4, [cash-management.md](cash-management.md) §7

```gherkin
Scénario : virement rapproché
  Étant donné un virement bancaire entrant d'un client
  Quand le relevé est importé et rapproché
  Alors l'échéance est créditée automatiquement
  Et les écritures comptables sont générées

Scénario : virement non identifié
  Quand le virement ne peut pas être rattaché à un client
  Alors il passe en compte de transit
  Et le comptable est alerté pour affectation
```

### US-C-32 — Rembourser au guichet

**En tant que** caissier, **je veux** encaisser une échéance **afin de** créditer le contrat.
**Rôle** : Caissier · **Priorité** : v1 · **Références** : [cash-management.md](cash-management.md) §4 —
le détail caisse (source de vérité) est dans
[user-stories-backoffice.md](user-stories-backoffice.md) **US-O-02**

```gherkin
Scénario : encaissement d'échéance
  Étant donné un client au guichet
  Quand le caissier encaisse l'échéance (intérêts de retard calculés automatiquement)
  Alors l'opération de caisse est enregistrée
  Et un reçu numéroté est remis
  Et le contrat est mis à jour
```

### US-C-33 — Remboursement anticipé

**En tant que** client, **je veux** rembourser par anticipation **afin de** réduire mes
intérêts.
**Rôle** : Client · **Priorité** : v1 · **Références** : [products.md](products.md) §9.4

```gherkin
Scénario : remboursement anticipé total
  Étant donné un crédit en cours
  Quand le client effectue un remboursement anticipé
  Alors le système recalcule les intérêts dus
  Et affiche le solde exact avant paiement
  Et l'opération est tracée

Scénario : anticipation partielle
  Quand le client anticipe partiellement
  Alors l'échéancier est recalculé (montant ou durée selon la règle du produit)
```

### US-C-34 — Demander un moratoire

**En tant que** client, **je veux** demander une suspension temporaire **afin de** faire
face à une difficulté passagère.
**Rôle** : Client · **Priorité** : v1 · **Références** : [products.md](products.md) §9.4

```gherkin
Scénario : moratoire accordé
  Étant donné un client en difficulté temporaire
  Quand la demande de moratoire est approuvée (décision tracée)
  Alors les échéances sont suspendues pour la période
  Et la fin de contrat est décalée selon la règle du produit

Scénario : moratoire refusé
  Quand la demande est refusée
  Alors le client est notifié avec le motif
  Et le recouvrement suit son cours
```

### US-C-35 — Déposer de l'épargne en ligne

**En tant que** client, **je veux** déposer de l'épargne en ligne **afin de** épargner sans
me déplacer.
**Rôle** : Client · **Priorité** : v1 · **Références** : [client-portal.md](client-portal.md) §8.2

```gherkin
Scénario : dépôt en ligne réussi
  Étant donné un produit d'épargne éligible au dépôt en ligne
  Quand le client effectue un dépôt (mobile money/carte/virement)
  Alors le solde d'épargne est crédité
  Et un reçu est disponible
  Et les écritures comptables sont générées
```

### US-C-36 — Transfert interne entre clients

**En tant que** client, **je veux** transférer de l'argent à un autre client **afin de**
régler une dette ou aider un proche.
**Rôle** : Client · **Priorité** : v1 · **Références** : [ancillary-services.md](ancillary-services.md) §6.3

```gherkin
Scénario : transfert interne réussi
  Étant donné un client émetteur avec solde suffisant
  Quand le client initie un transfert interne (montant + bénéficiaire)
  Alors le compte émetteur est débité
  Et le compte bénéficiaire est crédité
  Et la commission configurable est appliquée
  Et les deux parties sont notifiées

Scénario : solde insuffisant
  Quand le solde de l'émetteur est insuffisant
  Alors le transfert est refusé
  Et l'erreur est affichée
```

---

## 11. Épic 10 — Gestion des difficultés (Étape 10)

> Références : [client-journey.md](client-journey.md) §11, [collections.md](collections.md) §9.

### US-C-37 — Déclencher l'escalade automatique

**En tant que** système, **je veux** exécuter le plan d'action d'impayé **afin de**
recouvrer méthodiquement.
**Rôle** : Système · **Priorité** : v1 · **Références** : [collections.md](collections.md) §3

```gherkin
Scénario : escalade complète
  Étant donné une échéance impayée
  Alors à J+1 un SMS de rappel est envoyé
  Et à J+3 un appel est planifié (agent)
  Et à J+7 une lettre de relance est éditée
  Et à J+14 une visite terrain est planifiée (agent de terrain, hors-ligne)
  Et à J+21 la caution / le groupe est mobilisé
  Et à J+30 le dossier passe en gestion contentieuse

Scénario : action tracée
  Quand chaque action est réalisée
  Alors elle est journalisée (date, canal, résultat, prochaine action)
```

### US-C-38 — Prioriser les dossiers (scoring indicatif)

**En tant que** responsable de recouvrement, **je veux** voir la probabilité de
récupération **afin de** prioriser mes actions.
**Rôle** : Responsable de recouvrement · **Priorité** : v1 · **Références** : [collections.md](collections.md) §9.1

```gherkin
Scénario : priorisation
  Étant donné plusieurs créances en impayé
  Quand le responsable consulte la file de recouvrement
  Alors un score indicatif de recouvrabilité est affiché par créance
  Et la décision de traitement reste humaine (aucune action automatique seule)
```

### US-C-39 — Négocier un rééchelonnement

**En tant que** client, **je veux** négocier un nouvel échéancier **afin de** retrouver une
situation soutenable.
**Rôle** : Client / Comité · **Priorité** : v1 · **Références** : [collections.md](collections.md) §9.4

```gherkin
Scénario : premier rééchelonnement accordé
  Étant donné un crédit en impayé
  Quand la demande de rééchelonnement est approuvée (comité, apport obligatoire)
  Alors un nouvel échéancier est généré
  Et le compteur de rééchelonnements passe à 1

Scénario : rééchelonnement au-delà du maximum
  Quand le nombre maximal de rééchelonnements (1 par défaut) est atteint
  Alors la demande est refusée automatiquement
  Et le client est orienté vers le contentieux si applicable
```

### US-C-40 — Impliquer la caution / le groupe solidaire

**En tant que** agent, **je veux** mobiliser la caution **afin de** recouvrer via les
garants.
**Rôle** : Agent · **Priorité** : v1 · **Références** : [collections.md](collections.md) §3, [products.md](products.md) §3

```gherkin
Scénario : mobilisation de la caution
  Étant donné un crédit avec garant ou groupe solidaire
  Quand l'impayé atteint J+21
  Alors le garant / les membres du groupe sont notifiés (caution solidaire)
  Et chaque action est tracée
```

### US-C-41 — Passer en contentieux

**En tant que** responsable de recouvrement, **je veux** gérer le contentieux **afin de**
recouvrer par les voies forcées.
**Rôle** : Responsable de recouvrement · **Priorité** : v1 · **Références** : [collections.md](collections.md) §9.2

```gherkin
Scénario : dossier contentieux
  Étant donné un dossier en impayé > J+30
  Quand le dossier passe en contentieux
  Alors il est transmis au responsable de recouvrement (et éventuellement à un huissier partenaire)
  Et les frais contentieux sont imputés selon la règle du produit (client par défaut)
  Et le dossier suit les actions (audiences, décisions, coûts)
```

### US-C-42 — Réaliser une garantie

**En tant que** responsable de recouvrement, **je veux** réaliser une garantie **afin de**
récupérer le solde dû.
**Rôle** : Responsable de recouvrement · **Priorité** : v1 · **Références** : [collections.md](collections.md) §9.3

```gherkin
Scénario : vente de garantie
  Étant donné une garantie constituée sur un crédit impayé
  Quand le cycle de réalisation est engagé (mise en demeure, évaluation, vente)
  Alors le produit de la vente est réparti (solde dû / surplus rendu au client)
  Et le solde restant, s'il existe, reste suivi (hors bilan après radiation)

Scénario : surplus rendu
  Quand le produit de la vente dépasse le solde dû
  Alors le surplus est restitué au client (tracé)
```

---

## 12. Épic 11 — Clôture & historique (Étape 11)

> Références : [client-journey.md](client-journey.md) §12.

### US-C-43 — Clôturer le crédit et libérer les garanties

**En tant que** agent, **je veux** clôturer un crédit soldé **afin de** finaliser le
contrat.
**Rôle** : Agent · **Priorité** : v1 · **Références** : [client-lifecycle.md](client-lifecycle.md) §12.2

```gherkin
Scénario : crédit soldé
  Étant donné un crédit entièrement remboursé
  Quand le contrat est clôturé
  Alors son statut passe à « soldé »
  Et les garanties sont libérées (gestion complète)
  Et l'épargne préalable/garantie est déverrouillée
```

### US-C-44 — Clôturer la relation (conservation)

**En tant que** agent, **je veux** clôturer la relation client **afin de** solder les
comptes.
**Rôle** : Agent · **Priorité** : v1 · **Références** : [security.md](security.md) §8.3

```gherkin
Scénario : clôture de relation
  Étant donné un client sans solde ni engagement en cours
  Quand la relation est clôturée
  Alors les comptes sont soldés et les documents remis
  Et les pièces KYC sont conservées 5 ans après la fin de relation
  Et la purge est programmée à l'échéance (journalisée)
```

### US-C-45 — Consulter l'historique (audit trail)

**En tant que** auditeur, **je veux** consulter l'historique complet **afin de** vérifier la
traçabilité.
**Rôle** : Auditeur / Conformité · **Priorité** : v1 · **Références** : [security.md](security.md) §3

```gherkin
Scénario : consultation de l'historique
  Étant donné un parcours client complet
  Quand l'auditeur consulte le dossier
  Alors toutes les actions sont affichées (qui, quoi, quand, terminal)
  Et les données ne sont pas modifiables (journal d'audit)
  Et l'export est disponible pour les auditeurs
```

---

## 13. Récapitulatif

| Épic                          | Stories           | Priorité |
| ----------------------------- | ----------------- | -------- |
| 1. Inscription en ligne       | US-C-01 → US-C-04 | v1       |
| 2. Validation KYC             | US-C-05 → US-C-07 | v1       |
| 3. Activation du compte       | US-C-08 → US-C-11 | v1       |
| 4. Demande de crédit en ligne | US-C-12 → US-C-17 | v1       |
| 5. Évaluation                 | US-C-18 → US-C-19 | v1       |
| 6. Comité & décision          | US-C-20 → US-C-22 | v1       |
| 7. Signature & octroi         | US-C-23 → US-C-25 | v1       |
| 8. Décaissement               | US-C-26 → US-C-28 | v1       |
| 9. Remboursements             | US-C-29 → US-C-36 | v1       |
| 10. Difficultés               | US-C-37 → US-C-42 | v1       |
| 11. Clôture & historique      | US-C-43 → US-C-45 | v1       |

> **45 user stories** couvrent le parcours client complet. Chaque story est testable
> (Gherkin) et rattachée à ses décisions actées. Les stories **back-office** (caissier,
> clôture de caisse, comptable, recouvrement, reporting) sont dans
> [user-stories-backoffice.md](user-stories-backoffice.md) (préfixe `US-O-*`).
