# User stories — v2 (incréments)

## 1. Comment lire ce document

Ce document rédige les **épics et user stories de la v2** (Phase 6 — incréments
post-v1, voir [Planification](planning.md) §4.6) au format **Gherkin**, dans le
même format que les 112 stories v1 ([client](user-stories.md),
[back-office](user-stories-backoffice.md), [plateforme](user-stories-platform.md)).

**Périmètre couvert** (4 épics) :

1. **Ratios prudentiels (BCEAO)** — moteur de ratios réglementaires configurable ;
2. **E-signature avancée** — certificats, conformité type eIDAS/OHADA ;
3. **API publique & portail développeur** — intégrations partenaires ouvertes ;
4. **Assurance partenaire** — API assureur, assurance épargne, sinistres.

> ℹ️ Les 24 stories v2 **ne sont pas comptées** dans les 112 stories v1 : elles sont
> planifiées en **continu** après la v1 ([backlog.md](backlog.md) §9 — Phase 6). Les
> **écrans v2** (portail développeur, tableaux de ratios, suivi assurance) seront ajoutés
> à [screens.md](screens.md) lors de la planification v2.

### 1.1 Format d'une story

```text
### US-V2-XX — Titre
**En tant que** <acteur>, **je veux** <capacité>, **afin de** <bénéfice>.
**Rôle** : <acteur> · **Priorité** : v2 · **Références** : <renvois>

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

| Préfixe    | Portée                                              |
| ---------- | --------------------------------------------------- |
| `US-C-XX`  | Parcours **client** v1 (45 stories)                 |
| `US-O-XX`  | Parcours **opérateur** v1, back-office (40 stories) |
| `US-P-XX`  | Parcours **plateforme** v1 (27 stories)             |
| `US-V2-XX` | **Incréments v2** — ce document (24 stories)        |

**Priorités** : `v1` = livré dans la version 1 · `v2` = incrément post-v1, priorité
interne **Haute / Moyenne / Basse** selon [planning.md](planning.md) §4.6.

### 1.3 Acteurs

**Client**, **Caissier**, **Comptable**, **DG**, **Risques & conformité**,
**Auditeur**, **Super admin opérateur**, **Super admin plateforme**,
**Développeur partenaire**, **Système** (automatisations).

> Chaque story implémente des **décisions actées** — les références (`doc.md` §X)
> pointent vers les documents de référence : [reporting](reporting.md),
> [security](security.md), [document-management](document-management.md),
> [integrations](integrations.md), [ancillary-services](ancillary-services.md),
> [notifications](notifications.md), [accounting](accounting.md),
> [monitoring-sla](monitoring-sla.md), [products](products.md).

---

## 2. Épic V2-1 — Ratios prudentiels (BCEAO)

> Références : [reporting.md](reporting.md) §9.2 (moteur de ratios réglementaires
> configurable), [accounting.md](accounting.md) §6, [notifications.md](notifications.md).
> Priorité v2 : **Haute** ([planning.md](planning.md) §4.6). Les **alertes opérationnelles**
> (PAR, caisse bloquée, clôture manquante…) restent livrées dès la **v1**
> ([reporting.md](reporting.md) §9.3) — cet épic porte uniquement sur les **seuils
> réglementaires** (type BCEAO).

### US-V2-01 — Configurer le référentiel de ratios réglementaires

**En tant que** super admin opérateur, **je veux** configurer les ratios et seuils
réglementaires **afin de** respecter la réglementation locale (type BCEAO).
**Rôle** : Super admin opérateur · **Priorité** : v2 · **Références** : [reporting.md](reporting.md) §9.2

```gherkin
Scénario : référentiel paramétré
  Étant donné une réglementation cible (ex. BCEAO) et des données comptables disponibles
  Quand l'opérateur configure un ratio (formule, périmètre, seuil, fréquence)
  Alors le ratio est enregistré dans le référentiel
  Et la formule est validée avant activation

Scénario : seuil modifié
  Quand un seuil réglementaire change
  Alors l'ancienne valeur est conservée en historique (daté, tracé)
  Et le nouveau seuil s'applique aux prochains calculs
```

### US-V2-02 — Calculer les ratios prudentiels sur les données réelles

**En tant que** responsable risques & conformité, **je veux** consulter les ratios
calculés sur les données réelles **afin de** surveiller la santé de l'IMF.
**Rôle** : Risques & conformité · **Priorité** : v2 · **Références** : [reporting.md](reporting.md) §9.2

```gherkin
Scénario : calcul périodique
  Étant donné des données comptables et de portefeuille à jour
  Quand le calcul est exécuté (manuel ou planifié)
  Alors les ratios sont calculés (capital minimum, couverture du risque, liquidité, PAR…)
  Et les résultats sont horodatés avec le périmètre de données utilisé

Scénario : données insuffisantes
  Quand les données nécessaires au calcul manquent
  Alors le calcul est bloqué
  Et une alerte liste les données manquantes
```

### US-V2-03 — Alerter en cas de dépassement d'un seuil réglementaire

**En tant que** système, **je veux** déclencher une alerte quand un ratio réglementaire
franchit son seuil **afin de** permettre des actions correctives anticipées.
**Rôle** : Système · **Priorité** : v2 · **Références** : [notifications.md](notifications.md)

```gherkin
Scénario : seuil franchi
  Étant donné un ratio réglementaire sous son seuil minimal
  Quand le calcul détecte le dépassement
  Alors une alerte est créée (ratio, valeurs, niveau)
  Et les rôles concernés (DG, risques & conformité) sont notifiés

Scénario : seuil critique
  Quand le dépassement atteint le seuil critique
  Alors l'alerte est escaladée
  Et une action corrective doit être saisie (tracée)
```

### US-V2-04 — Produire l'état réglementaire périodique

**En tant que** comptable, **je veux** générer l'état réglementaire de la période **afin
de** le déclarer à l'autorité de tutelle.
**Rôle** : Comptable · **Priorité** : v2 · **Références** : [reporting.md](reporting.md) §9.2, [accounting.md](accounting.md) §6

```gherkin
Scénario : état généré
  Étant donné une période comptable clôturée
  Quand l'opérateur génère l'état réglementaire
  Alors l'état reprend les ratios et valeurs de la période
  Et l'export est conforme au format réglementaire (PDF/Excel)

Scénario : période non clôturée
  Quand la période comptable n'est pas clôturée
  Alors l'état est marqué « provisoire »
  Et il doit être confirmé après clôture
```

### US-V2-05 — Ventiler les ratios par agence

**En tant que** DG, **je veux** voir les ratios consolidés et par agence **afin de**
identifier les écarts inter-agences.
**Rôle** : DG · **Priorité** : v2 · **Références** : [reporting.md](reporting.md) §9 (consolidé multi-agences)

```gherkin
Scénario : ventilation par agence
  Étant donné plusieurs agences
  Quand le DG consulte le tableau des ratios
  Alors chaque ratio est affiché consolidé et ventilé par agence
  Et les écarts inter-agences sont signalés

Scénario : scopage par structure
  Quand un chef d'agence consulte le tableau
  Alors il ne voit que les ratios de son agence
```

### US-V2-06 — Auditer l'historique des calculs et des seuils

**En tant que** auditeur, **je veux** consulter l'historique des calculs et des
configurations **afin de** justifier les variations.
**Rôle** : Auditeur · **Priorité** : v2 · **Références** : [security.md](security.md) §3

```gherkin
Scénario : historique consultable
  Étant donné des calculs périodiques historisés
  Quand l'auditeur consulte un ratio
  Alors l'évolution (valeur, date, périmètre) est affichée
  Et les modifications de configuration sont tracées (qui, quand, avant/après)
```

---

## 3. Épic V2-2 — E-signature avancée

> Références : [security.md](security.md) §8.2 (décision 2 : e-signature avancée en v2),
> [document-management.md](document-management.md) §4. Priorité v2 : **Moyenne**
> ([planning.md](planning.md) §4.6).

### US-V2-07 — Signer un contrat à distance (e-signature avancée)

**En tant que** client, **je veux** signer mon contrat à distance avec une signature
électronique avancée **afin de** éviter de me déplacer.
**Rôle** : Client · **Priorité** : v2 · **Références** : [security.md](security.md) §8.2

```gherkin
Scénario : signature avancée
  Étant donné un contrat prêt à signer et une identité vérifiée
  Quand le client signe à distance (e-signature avec certificat)
  Alors la signature est créée avec ses données de preuve (identité, horodatage, empreinte)
  Et le contrat signé est archivé en version définitive

Scénario : identité non vérifiée
  Quand l'identité du client ne peut pas être vérifiée
  Alors la signature à distance est refusée
  Et le client est orienté vers le guichet
```

### US-V2-08 — Vérifier l'identité du signataire

**En tant que** système, **je veux** vérifier l'identité du signataire avant la
signature **afin de** garantir la valeur probante.
**Rôle** : Système · **Priorité** : v2 · **Références** : [security.md](security.md) §8.1, §8.2

```gherkin
Scénario : vérification renforcée
  Étant donné un client souhaitant signer à distance
  Quand le système exécute la vérification (OTP + données d'identité + pièce)
  Alors le résultat (réussite/échec) est consigné
  Et la signature n'est proposée qu'en cas de réussite

Scénario : échec de vérification
  Quand la vérification échoue
  Alors la tentative est journalisée (vigilance LCB-FT)
  Et un plafond de tentatives déclenche une alerte de conformité
```

### US-V2-09 — Conserver la preuve de signature

**En tant que** système, **je veux** conserver le paquet de preuve (document, certificat,
horodatage, empreintes) **afin de** assurer sa valeur légale.
**Rôle** : Système · **Priorité** : v2 · **Références** : [document-management.md](document-management.md) §4

```gherkin
Scénario : preuve conservée
  Étant donné un contrat signé avec e-signature avancée
  Quand la preuve est archivée
  Alors le paquet de preuve est conservé (document, certificat, horodatage, empreinte)
  Et son intégrité peut être vérifiée à tout moment

Scénario : vérification par un tiers
  Quand un tiers vérifie la validité de la signature
  Alors le système confirme émetteur, intégrité et date
  Et les certificats révoqués sont détectés
```

### US-V2-10 — Signer en présence (tablette / guichet)

**En tant que** caissier, **je veux** faire signer le client sur tablette **afin de**
numériser la signature manuscrite.
**Rôle** : Caissier · **Priorité** : v2 · **Références** : [document-management.md](document-management.md) §4 —
prolonge la signature au guichet v1 ([user-stories.md](user-stories.md) **US-C-23**)

```gherkin
Scénario : signature manuscrite numérisée
  Étant donné un client au guichet
  Quand le caissier présente le contrat sur tablette et le client signe
  Alors la signature manuscrite numérisée est rattachée au contrat
  Et la version signée est horodatée et archivée

Scénario : tablette indisponible
  Quand la tablette est indisponible
  Alors le contrat papier signé est scanné
  Et rattaché avec la mention « signé sur papier » (tracé)
```

### US-V2-11 — Gérer le cycle de vie des certificats

**En tant que** super admin opérateur, **je veux** gérer les certificats de signature
**afin de** assurer leur validité continue.
**Rôle** : Super admin opérateur · **Priorité** : v2 · **Références** : [security.md](security.md) §8.2

```gherkin
Scénario : renouvellement
  Étant donné un certificat proche de l'expiration
  Quand le système détecte la fin de validité
  Alors une alerte de renouvellement est déclenchée
  Et les nouvelles signatures utilisent le nouveau certificat

Scénario : révocation
  Quand un certificat est compromis ou révoqué
  Alors il est marqué révoqué (daté, tracé)
  Et les signatures déjà émises restent vérifiables (horodatage antérieur)
```

---

## 4. Épic V2-3 — API publique & portail développeur

> Références : [integrations.md](integrations.md) §8.3 (décision 3 : portail développeur
> public en v2), §5 (API REST OAuth2), [monitoring-sla.md](monitoring-sla.md).
> Priorité v2 : **Haute** ([planning.md](planning.md) §4.6). L'**API interne** existe dès
> la **v1**, réservée aux intégrations validées ([integrations.md](integrations.md) §8.3) —
> la v2 ouvre l'**auto-inscription** des partenaires et le **portail public**.

### US-V2-12 — Publier le portail développeur

**En tant que** super admin plateforme, **je veux** ouvrir un portail développeur
documenté **afin de** permettre aux partenaires d'intégrer l'API.
**Rôle** : Super admin plateforme · **Priorité** : v2 · **Références** : [integrations.md](integrations.md) §8.3

```gherkin
Scénario : documentation interactive
  Étant donné l'API REST documentée de la plateforme
  Quand le portail développeur est publié
  Alors la documentation est accessible (endpoints, schémas, exemples)
  Et un environnement sandbox est proposé pour tester

Scénario : version d'API
  Quand une nouvelle version d'API est publiée
  Alors l'ancienne version reste disponible (politique de compatibilité)
  Et sa fin de vie est annoncée (dépréciation)
```

### US-V2-13 — Créer une application partenaire

**En tant que** développeur partenaire, **je veux** enregistrer mon application **afin
de** obtenir des accès API.
**Rôle** : Développeur partenaire · **Priorité** : v2 · **Références** : [integrations.md](integrations.md) §5, §8.3

```gherkin
Scénario : application approuvée
  Étant donné une demande d'accès API
  Quand le développeur enregistre son application (nom, contacts, cas d'usage)
  Alors la demande est examinée par la plateforme
  Et à l'approbation, des identifiants (client id / secret) sont émis

Scénario : demande refusée
  Quand la demande ne respecte pas les règles d'accès
  Alors le refus est notifié avec son motif
  Et la demande peut être corrigée et représentée
```

### US-V2-14 — Authentifier et autoriser les appels API

**En tant que** système, **je veux** authentifier et autoriser chaque appel API **afin
de** protéger les données.
**Rôle** : Système · **Priorité** : v2 · **Références** : [security.md](security.md) §2, [integrations.md](integrations.md) §5

```gherkin
Scénario : appel autorisé
  Étant donné une application approuvée
  Quand l'application appelle l'API avec un jeton OAuth2 valide
  Alors la requête est authentifiée
  Et les données sont scopées par opérateur et par permission de l'application

Scénario : jeton invalide
  Quand le jeton est expiré, révoqué ou invalide
  Alors l'appel est rejeté (401)
  Et l'échec est journalisé (audit)
```

### US-V2-15 — Appliquer quotas et rate limiting

**En tant que** système, **je veux** limiter le volume d'appels par application **afin
de** garantir la stabilité de la plateforme.
**Rôle** : Système · **Priorité** : v2 · **Références** : [monitoring-sla.md](monitoring-sla.md)

```gherkin
Scénario : quota respecté
  Étant donné une application avec un quota défini
  Quand le volume d'appels reste sous le quota
  Alors les appels sont servis normalement

Scénario : quota dépassé
  Quand le quota ou le débit maximal est dépassé
  Alors les appels sont rejetés (429) avec l'entête de réinitialisation
  Et l'équipe plateforme est alertée si le dépassement est persistant
```

### US-V2-16 — Configurer les webhooks sortants

**En tant que** développeur partenaire, **je veux** configurer des webhooks **afin de**
être notifié des événements de la plateforme.
**Rôle** : Développeur partenaire · **Priorité** : v2 · **Références** : [integrations.md](integrations.md) §5

```gherkin
Scénario : webhook configuré
  Étant donné une application approuvée
  Quand le développeur configure une URL de webhook pour un événement
  Alors les événements correspondants sont envoyés (signés, avec retries)
  Et les échecs de livraison sont journalisés

Scénario : livraison échouée
  Quand la livraison échoue après plusieurs tentatives
  Alors l'événement reste en file d'attente
  Et un rapport d'échec est disponible dans le portail
```

### US-V2-17 — Tester l'intégration en sandbox

**En tant que** développeur partenaire, **je veux** tester l'API en sandbox **afin de**
valider mon intégration sans risque.
**Rôle** : Développeur partenaire · **Priorité** : v2 · **Références** : [integrations.md](integrations.md) §7

```gherkin
Scénario : sandbox dédiée
  Étant donné un environnement sandbox isolé
  Quand le développeur exécute ses appels de test
  Alors il utilise des données fictives isolées du tenant réel
  Et aucun effet sur les données de production

Scénario : promotion en production
  Quand l'intégration est validée en sandbox
  Alors la demande de mise en production est soumise
  Et elle est approuvée par la plateforme avant activation
```

### US-V2-18 — Superviser l'usage de l'API

**En tant que** super admin plateforme, **je veux** suivre l'usage de l'API **afin de**
détecter les abus et piloter les capacités.
**Rôle** : Super admin plateforme · **Priorité** : v2 · **Références** : [monitoring-sla.md](monitoring-sla.md), [integrations.md](integrations.md) §7

```gherkin
Scénario : métriques d'usage
  Étant donné des appels API en production
  Quand la plateforme consulte le tableau d'usage
  Alors les métriques sont affichées (volumétrie, latence, erreurs par application)
  Et l'audit des appels est consultable (qui, quoi, quand)

Scénario : anomalie détectée
  Quand un comportement anormal est détecté (pic, hausse d'erreurs)
  Alors une alerte est créée
  Et l'accès peut être suspendu temporairement (tracé)
```

---

## 5. Épic V2-4 — Assurance partenaire

> Références : [ancillary-services.md](ancillary-services.md) §6.1 (API générique
> assureur), §6.2 (prime configurable), [products.md](products.md) §7.
> Priorité v2 : **Basse** ([planning.md](planning.md) §4.6).

### US-V2-19 — Connecter une compagnie d'assurance partenaire

**En tant que** super admin opérateur, **je veux** connecter une compagnie partenaire
via l'API assureur **afin de** automatiser les échanges.
**Rôle** : Super admin opérateur · **Priorité** : v2 · **Références** : [ancillary-services.md](ancillary-services.md) §6.1

```gherkin
Scénario : connexion API générique
  Étant donné un contrat avec une compagnie d'assurance
  Quand l'opérateur configure la connexion (endpoints, identifiants, flux)
  Alors la connexion est testée (sandbox avant production)
  Et les flux configurés (souscription, primes, sinistres) sont activés

Scénario : compagnie indisponible
  Quand la compagnie est indisponible
  Alors les échanges passent en file d'attente
  Et le mode manuel (bordereaux) reste disponible en secours
```

### US-V2-20 — Transmettre une souscription au partenaire

**En tant que** système, **je veux** transmettre les adhésions au partenaire **afin de**
activer les garanties.
**Rôle** : Système · **Priorité** : v2 · **Références** : [ancillary-services.md](ancillary-services.md) §6.1, §6.2

```gherkin
Scénario : souscription transmise
  Étant donné une adhésion validée côté IMF
  Quand le système transmet la souscription (identité, produit, garanties)
  Alors le partenaire accuse réception
  Et la garantie est activée (attestation reçue)

Scénario : refus du partenaire
  Quand le partenaire refuse la souscription
  Alors l'adhésion est marquée refusée
  Et le client est notifié avec la suite à donner
```

### US-V2-21 — Synchroniser et rapprocher les primes

**En tant que** comptable, **je veux** rapprocher les primes avec le partenaire **afin
de** fiabiliser la comptabilité.
**Rôle** : Comptable · **Priorité** : v2 · **Références** : [ancillary-services.md](ancillary-services.md) §6.1, [accounting.md](accounting.md)

```gherkin
Scénario : primes rapprochées
  Étant donné des primes prélevées et transmises
  Quand le bordereau périodique du partenaire est rapproché
  Alors les écarts sont signalés
  Et les écritures comptables sont ajustées si besoin

Scénario : écart non réconcilié
  Quand un écart ne peut pas être expliqué
  Alors il reste en suspens tracé
  Et le comptable est alerté
```

### US-V2-22 — Déclarer et suivre un sinistre

**En tant que** client, **je veux** déclarer un sinistre **afin de** faire jouer ma
garantie.
**Rôle** : Client · **Priorité** : v2 · **Références** : [ancillary-services.md](ancillary-services.md) §6.1

```gherkin
Scénario : déclaration en ligne
  Étant donné une garantie active
  Quand le client déclare un sinistre (type, pièces, date)
  Alors la déclaration est transmise au partenaire
  Et le statut est suivi dans l'espace client

Scénario : sinistre instruit
  Quand le partenaire instruit le dossier
  Alors les mises à jour (accepté/refusé/indemnisation) sont synchronisées
  Et le dénouement est tracé (indemnisation, impact sur le crédit)
```

### US-V2-23 — Proposer l'assurance épargne

**En tant que** client, **je veux** souscrire une assurance sur mon épargne **afin de**
protéger mon capital.
**Rôle** : Client · **Priorité** : v2 · **Références** : [ancillary-services.md](ancillary-services.md) §5, [products.md](products.md) §7

```gherkin
Scénario : adhésion assurance épargne
  Étant donné un produit d'assurance épargne configuré
  Quand le client souscrit l'assurance sur son compte d'épargne
  Alors la prime est prélevée selon la règle du produit
  Et l'adhésion est enregistrée (statut suivi)

Scénario : prime impayée
  Quand la prime ne peut pas être prélevée
  Alors un rappel est envoyé au client
  Et la couverture est suspendue après le délai de grâce (tracé)
```

### US-V2-24 — Ventiler les commissions assurance par agence

**En tant que** DG, **je veux** suivre les commissions assurance par agence **afin de**
piloter la rentabilité.
**Rôle** : DG · **Priorité** : v2 · **Références** : [ancillary-services.md](ancillary-services.md) §6 (décision 4), [reporting.md](reporting.md)

```gherkin
Scénario : ventilation par agence
  Étant donné des commissions d'assurance générées
  Quand le DG consulte le reporting des commissions
  Alors elles sont ventilées par agence et par produit
  Et comparées aux objectifs

Scénario : export consolidé
  Quand le siège consulte le reporting
  Alors les commissions sont disponibles en consolidé
  Et l'export est disponible (Excel/PDF)
```

---

## 6. Récapitulatif

| Épic                           | Stories       | Priorité v2 ([planning.md](planning.md) §4.6) |
| ------------------------------ | ------------- | --------------------------------------------- |
| 1. Ratios prudentiels (BCEAO)  | US-V2-01 → 06 | Haute                                         |
| 2. E-signature avancée         | US-V2-07 → 11 | Moyenne                                       |
| 3. API publique & portail dev. | US-V2-12 → 18 | Haute                                         |
| 4. Assurance partenaire        | US-V2-19 → 24 | Basse                                         |

> **24 user stories v2** complètent les 112 stories v1 — soit **136 stories** au total
> (112 v1 + 24 v2). Chaque story est testable (Gherkin) et rattachée à ses
> décisions actées. Les **écrans v2** et le **backlog v2** (tâches, sprints) seront
> élaborés lors de la planification de la v2, après retour de la v1 en production.
