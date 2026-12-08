# Décisions de la phase 1 — plan ERP global

Document de décision pour la **phase 1** de [plan-erp-global.md](plan-erp-global.md). Chaque décision indique son statut : **actée** (déjà décidée ailleurs dans le dépôt, reprise ici pour mémoire), **décidée ici** (tranchée dans ce document, avec la justification), ou **provisoire** (une valeur par défaut est posée pour ne pas bloquer le travail, mais la décision finale appartient à quelqu'un d'autre — achat, régulateur).

Date : 28/11/2026.

## 1. Décisions déjà actées ailleurs (reprises ici)

Ces décisions existent déjà dans le dépôt et sont appliquées dans le code. Elles sont listées pour que ce document soit le point d'entrée unique de la phase 1.

| Réf.    | Décision                                                                                                                  | Source                                          | État dans le code                                                                                                                                                                   |
| ------- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RG-Q1   | OTP client par passerelle SMS réelle, interdiction du canal console en production, fail-fast au démarrage sans passerelle | [plan-rg-decisions.md](plan-rg-decisions.md) §1 | **Partiel** : le fail-fast et l'absence de code en log sont en place (`otp.ts`), mais aucune passerelle SMS réelle n'est branchée — reste un item de la phase 3                     |
| RG-Q2   | Téléphone client unique (E.164, actifs), pas de doublon                                                                   | [plan-rg-decisions.md](plan-rg-decisions.md) §2 | **Fait** : index unique `clients_phone_key`, erreur explicite sur numéro ambigu (migration 0065)                                                                                    |
| RG-Q3   | Le client reste hors RBAC (pas de rôle, pas de ligne `users`)                                                             | [plan-rg-decisions.md](plan-rg-decisions.md) §3 | **Fait** à vérifier formellement par un contrôle SQL (phase 3)                                                                                                                      |
| RG-Q4   | Portail pilote : lecture, suivi, dépôt de pièce — pas de nouvelle souscription ni de paiement en ligne                    | [plan-rg-decisions.md](plan-rg-decisions.md) §4 | **Fait** (le portail actuel ne propose ni souscription ni paiement en ligne) ; la phase 7 du plan global les ouvre, ce qui suppose de **revisiter** cette décision avant la phase 7 |
| RG-Q5   | Matrice RBAC : rôles larges, permissions fines, sans héritage de `super_admin`                                            | [plan-rg-decisions.md](plan-rg-decisions.md) §5 | **Fait** (seed `0012_rbac_matrice_metier.sql`, invariants vérifiés au chargement)                                                                                                   |
| ADR-008 | Une base PostgreSQL par IMF, plan de contrôle réduit (3 à 5 IMF)                                                          | [ADR-008](adr/ADR-008.md)                       | Décidé, réalisation en phase 2/3/9                                                                                                                                                  |

**Point de vigilance (RG-Q4 vs phase 7)** : la décision RG de février 2026 excluait explicitement la souscription en ligne et le paiement en ligne du pilote. Le plan global (phase 7) les prévoit. Ce n'est pas une contradiction si la phase 7 n'a lieu qu'après le pilote RG-Q4 — mais quelqu'un doit confirmer, avant d'ouvrir la phase 7, que le pilote est terminé et que l'extension est voulue. Posé ici comme condition de sortie de la phase 6/entrée de la phase 7.

## 2. Décisions tranchées dans ce document

### DEC-1 — Souscription en ligne (fin-DEC1)

**Décision** : au démarrage, **toute demande de crédit passe par un agent** (aucun libre-service). Cohérent avec RG-Q4. La phase 7 (portail complet) devra revisiter ce point explicitement avant de l'ouvrir — ce n'est pas une décision qui s'étend automatiquement au portail complet.

### DEC-2 — Sous-utilisateurs et délégation (fin-DEC2)

**Décision** : un sous-utilisateur est **rattaché à un responsable** (`manager_id`), avec un périmètre de permissions qui ne peut jamais dépasser celui du responsable. Règles :

- anti-cycle (un responsable ne peut pas être rattaché, même indirectement, à l'un de ses subordonnés) ;
- profondeur maximale de la hiérarchie à définir en phase 4 (recommandation : 3 niveaux, à valider) ;
- un responsable ne peut pas être désactivé tant que ses subordonnés ne sont pas réaffectés.

Réalisation : phase 4 (« Rôles, délégation et gouvernance »).

### DEC-3 — Fournisseurs SMS et mobile money (fin-DEC3)

**Décision provisoire** (achat, hors périmètre technique — RG l'a explicitement renvoyée au responsable administratif) : utiliser, à titre de valeur par défaut pour le développement et les tests, un agrégateur couvrant le Sénégal (et si possible la Côte d'Ivoire), conformément à la piste déjà posée par RG-Q1. **Le choix final du fournisseur reste à faire par la personne responsable des achats** ; ce choix ne bloque pas la phase 3, qui peut être développée contre l'interface `OtpSender`/`NotificationSender` existante, indépendante du fournisseur retenu.

### DEC-4 — Reprise de données d'un ancien système (fin-DEC4)

**Décision** : à ce jour, aucun fichier ni base d'un système antérieur n'a été identifié dans le dépôt ou mentionné par l'utilisateur. **Aucune reprise de données externe n'est prévue** pour le pilote. La phase 9 du plan global garde un item de reprise, mais il s'agit de la base de développement actuelle devenant la base de l'IMF pilote (ADR-008, phase 6 du plan multi-IMF), pas d'un système tiers. Si un système antérieur existe réellement, cette décision devra être revue — c'est une question à poser à l'utilisateur, pas une donnée du code.

### DEC-5 — Langues et devises (fin-DEC5)

**Décision** : **français uniquement, XOF uniquement** au démarrage. Cohérent avec le périmètre « hors périmètre » déjà proposé dans [plan-erp-global.md](plan-erp-global.md) §4. Multi-devises et multi-langues restent hors périmètre jusqu'à ce qu'un besoin client explicite les demande.

### DEC-TEG — Méthode de calcul du TEG (PT-A10)

**Constat** : la formule en place (`(intérêts + frais) / capital × 12/durée × 100`) sous-évaluait fortement le coût réel d'un prêt à capital dégressif — 13 % affiché pour un taux nominal de 24 %, anomalie A10 de la recette.

**Décision** : adopter la **méthode actuarielle** (taux périodique qui annule la valeur actuelle nette des flux, annualisé par composition, pas par une règle de trois), implémentée dans [teg.ts](../apps/api/src/credits/teg.ts). Les frais prélevés à l'avance sont déduits du capital effectivement reçu par le client avant de résoudre le taux.

**Provisoire** : le texte réglementaire BCEAO/UMOA précis définissant le TEG n'a pas été retrouvé (voir [analyse-erp-microfinance.md](analyse-erp-microfinance.md) §7). La méthode actuarielle est la pratique standard et la plus défendable en l'absence du texte, mais **elle doit être confirmée par la conformité/la comptabilité avant toute communication réglementaire du chiffre** — exactement la réserve que portait déjà l'anomalie A10 dans la recette.

### DEC-A13 — Imputation d'un remboursement partiel (PT-A13)

**Constat** : un remboursement partiel répartissait le montant payé au prorata entre capital et intérêts (exemple recette : 37 970 F de capital / 9 113 F d'intérêts sur un paiement qui ne couvrait pas l'échéance en entier), ce qui pouvait annoncer une réduction de capital alors que des intérêts dus restaient impayés.

**Décision** : un paiement, total ou partiel, **couvre d'abord les intérêts dus sur l'échéance, puis les frais, et seulement le reste réduit le capital**. Implémenté dans [repayment-allocation.ts](../apps/api/src/common/repayment-allocation.ts), appliqué à l'écriture comptable (`accounting/service.ts`), au solde d'anticipation (`repayments/service.ts`) et au capital restant dû exposé au portail client (migration `0102_portefeuille_capital_restant.sql`). Pour un paiement qui couvre l'échéance en entier, le résultat est strictement identique à l'ancien calcul — seul le cas partiel change.

### DEC-A14 — Encours de crédit au portail client (PT-A14)

**Constat** : l'espace client affichait le montant initial du contrat (« Encours de crédit » = 500 000 F), qui ne bougeait jamais après un remboursement.

**Décision** : afficher le **capital restant dû**, calculé avec la règle DEC-A13 (intérêts d'abord). Ajouté au champ `capitalOutstanding` de `app_client_portfolio` (migration 0102) et consommé par `apps/web/src/app/client/portefeuille/page.tsx`.

### DEC-A15 — Fonds de caisse affiché (PT-A15)

**Constat** : la carte « Fonds de caisse (jour) » affichait le même chiffre que « Encaissé (jour) » (total encaissé, 1 187 083 F), au lieu du solde théorique (encaissé − décaissé, 617 083 F).

**Décision** : « Fonds de caisse » affiche désormais `encaissé − décaissé` du jour. Corrigé dans `apps/web/src/app/bo/caisse/page.tsx`. Le solde n'inclut pas le fonds d'ouverture de la journée (`fundFloor`) : seul le mouvement du jour est montré, cohérent avec la formule donnée par l'anomalie elle-même (« 617 083 = 1 187 083 − décaissé »).

### DEC-A9 — Droit de créer une caisse (PT-A9)

**Constat** : le contrôleur documente la création d'une caisse comme réservée au DG, mais le seed RBAC l'accordait au caissier et ne l'accordait pas au DG.

**Décision** : créer une caisse est un acte d'organisation de l'agence, pas un acte quotidien de guichet — **seul le `dg` a `caisse.creer`**. Implémenté dans `packages/database/seeds/0013_caisse_creer_dg.sql`, avec un invariant vérifié au chargement du seed.

**Reste ouvert, hors décision de permission** : l'anomalie signalait aussi qu'une caisse de test créée par erreur ne pouvait pas être supprimée à l'écran. Aucune route de suppression de caisse n'existe dans `cash.controller.ts`. Ce n'est pas bloquant pour la phase 1 (la cause — un caissier qui pouvait créer une caisse par erreur — est supprimée), mais une route de suppression ou de désactivation de caisse reste à envisager en phase 5 si le besoin se confirme.

## 3. Décisions renvoyées (ne peuvent pas être tranchées ici)

| Réf.                 | Sujet                                                                                             | Pourquoi non tranchée ici                                                                                               | Qui doit trancher                                          |
| -------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| ANA-VAL-1            | Référentiel exact de reporting SFD et seuils prudentiels BCEAO                                    | Les textes n'ont pas été retrouvés par la recherche web                                                                 | BCEAO / cellule de supervision nationale                   |
| ANA-VAL-3            | Opérateur mobile money à privilégier (Wave, Orange Money, MTN MoMo) et choix agrégateur ou direct | Dépend des tarifs contractuels et de la couverture géographique réelle de la clientèle, non disponibles depuis ce poste | Direction / responsable des achats                         |
| ANA-VAL-4            | Politique de pénalités et de suspension des versements en tontine                                 | C'est une règle qui engage les membres de la tontine, pas une règle technique                                           | Direction / utilisateurs de tontine                        |
| ANA-TONTINE-verif    | Règles de cycle de tontine (statuts, suspension) citées dans l'analyse                            | La source (un article non retrouvé) n'est pas fiable                                                                    | À revérifier par une recherche dédiée avant implémentation |
| DEC-3 (fournisseur)  | Choix contractuel final du fournisseur SMS/mobile money                                           | Décision d'achat                                                                                                        | Responsable administratif                                  |
| PLAN-DEC-hebergement | Un serveur PostgreSQL partagé pour 3 à 5 IMF, ou un serveur par IMF                               | Dépend du budget d'infrastructure                                                                                       | Direction technique                                        |

## 4. Décisions multi-IMF (ADR-008 — questions ouvertes)

| Réf.                  | Décision                                             | Valeur retenue                                                                                                                               | Statut                                                                                              |
| --------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| PLAN-DEC-identifiant  | Identifiant de connexion par IMF                     | Champ « Établissement » sur la page de connexion (pas de sous-domaine au démarrage)                                                          | **Décidée ici**, cohérente avec la recommandation de [plan-multi-imf.md](plan-multi-imf.md) phase 4 |
| PLAN-DEC-admin        | Création du compte administrateur d'une nouvelle IMF | Invitation par e-mail (réutilise le parcours `/invite` existant), pas de mot de passe temporaire                                             | **Décidée ici**                                                                                     |
| PLAN-DEC-hebergement  | Un serveur partagé ou un serveur par IMF             | **Renvoyée** (§3) — à trancher avec la direction technique selon le budget                                                                   | Ouverte                                                                                             |
| PLAN-DEC-release      | Cadence de release et durée du canari                | Release manuelle (pas de cadence fixe imposée tant que le volume reste à 3-5 IMF), canari 48 h minimum sur l'IMF pilote avant généralisation | **Décidée ici**                                                                                     |
| ADR-008-QO-nom-pilote | Nom et slug de l'IMF pilote                          | **Renvoyée** — nom à fournir par l'utilisateur (c'est un nom d'établissement réel, pas une donnée technique)                                 | Ouverte                                                                                             |

## 5. Suivi

Ce document doit être relu avant d'ouvrir la phase 7 (portail complet), car RG-Q4 l'exclut explicitement du pilote. Il doit aussi être relu si un système antérieur à reprendre est identifié (DEC-4) ou si le fournisseur SMS/mobile money change (DEC-3).
