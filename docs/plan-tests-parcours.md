# Plan de test de bout en bout — produits, services, profils

> Document de travail de la campagne de test menée dans le navigateur, sur l'API
> réelle (base `asuka`, connexion `admin@asuka.test`, pas la démo). Chaque ligne se
> coche avec le résultat observé. Les anomalies sont consignées dans la section 5.

## 1. Évaluation du système

### 1.1 État de départ (constaté le jour de la campagne)

| Élément                                           | Constat                                                                                 |
| ------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Structures (siège, agences)                       | **Aucune** — la base ne contient aucune structure                                       |
| Clients / prospects                               | **Aucun**                                                                               |
| Caisses                                           | **Aucune** — impossible d'encaisser ou de décaisser                                     |
| Tontines / groupes / contrats / comptes d'épargne | **Aucun**                                                                               |
| Utilisateurs                                      | 1 seul (`admin@asuka.test`, sans structure)                                             |
| Produits                                          | 15+ produits de test laissés par les suites automatisées (`MORA-…`, `TESTM-…`)          |
| Tableau de bord                                   | « Indicateurs indisponibles » : les indicateurs demandent une structure de rattachement |

Conséquence : **le système ne sert encore à rien sur une base vierge**. Il faut
amorcer l'organisation (siège, agences, caisses, profils, produits propres) avant tout
parcours métier. Les produits de test doivent être archivés pour ne pas polluer la
recette.

### 1.2 Produits et services — ce que le code sait faire

| Produit / service                                   | Création                                                                             | Décaissement / encaissement              | Écritures comptables                                                                |
| --------------------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------- | ----------------------------------------------------------------------------------- |
| Crédit individuel                                   | `credits` (simulation, demande, évaluation, comité, décision, contrat, décaissement) | `disburseCredit`                         | `postDisbursementEntry` (décaissement) ; `postRepaymentEntry` (remboursement)       |
| Crédit de groupe                                    | groupes (`groups`, membres, rôles), demande liée au groupe                           | identique au crédit individuel           | identique                                                                           |
| Épargne (volontaire, préalable)                     | `savings` (comptes, dépôts, retraits, transferts)                                    | dépôt / retrait en caisse                | `postSavingsDepositEntry`, `postSavingsWithdrawalEntry`, `postSavingsTransferEntry` |
| Intérêts sur épargne                                | `savings/interest.ts`                                                                | crédit d'intérêts                        | `postSavingsInterestEntry`                                                          |
| Tontine (rotative)                                  | `tontines` (membres, sessions, cotisations, levée, clôture)                          | cotisation, levée (pot versé)            | `postTontineContributionEntry`, `postTontineLevyEntry`                              |
| Remboursement anticipé / partiel                    | `quoteEarlyRepayment`, `partialEarlyRepayment`                                       | encaissement                             | **à vérifier** (postings présents seulement sur `recordRepayment`)                  |
| Moratoire / rééchelonnement                         | `requestMoratorium`, `requestRescheduling`                                           | aucun flux                               | aucune écriture propre (à confirmer)                                                |
| Recouvrement / contentieux / radiation              | `collections`, `litigation`                                                          | provisions, radiation                    | `postEntry` (journaux caisse / opérations diverses)                                 |
| Caisse (ouverture, opérations, transferts, clôture) | `cash`                                                                               | encaissements, décaissements, transferts | `postCashTransferEntry`, `postGenericCashOpEntry`, `postBankMovementEntry`, clôture |
| Comptabilité                                        | `accounting` (journal, grand livre, balance, écritures manuelles avec validation)    | —                                        | —                                                                                   |
| Micro-assurance, transferts d'argent, factures      | non implémentés (cf. `ancillary-services.md`)                                        | —                                        | —                                                                                   |

### 1.3 Mouvements d'argent à maîtriser

Chaque mouvement doit produire **un flux de caisse** et **une écriture équilibrée**.
Les points de contrôle :

1. **Cohérence des soldes** : solde de caisse = ouverture + entrées − sorties ± transferts.
2. **Équilibre des écritures** : débit = crédit pour chaque pièce ; pas d'écriture hors période ouverte.
3. **Plafonds et fonds de caisse** : un décaissement au-delà du plafond ou du solde doit être refusé ou escaladé.
4. **Droits** : seul un caissier ouvert encaisse ; un montant au-dessus de la délégation remonte au DG.
5. **Traçabilité** : chaque opération a un auteur, une date, une caisse, une pièce.

Mouvements à tester : décaissement de crédit, remboursement (total, partiel, anticipé),
dépôt et retrait d'épargne, intérêts, transfert entre caisses, cotisation et levée de
tontine, radiation, écriture manuelle.

## 2. Profils et sous-utilisateurs

| Profil                    | Rôle RBAC      | Entrée                | Ce qu'il doit faire                                        | Ce qui doit lui être refusé          |
| ------------------------- | -------------- | --------------------- | ---------------------------------------------------------- | ------------------------------------ |
| Opérateur (admin)         | `super_admin`  | `/login`              | Tout paramétrer, créer structures, produits, utilisateurs  | —                                    |
| Directeur général         | `dg`           | `/login`              | Valider crédits et utilisateurs, clôtures, tableau de bord | Modifier la comptabilité directement |
| Comptable                 | `comptable`    | `/login`              | Journal, balance, écritures manuelles                      | Décaisser un crédit                  |
| Caissier                  | `caissier`     | `/login`              | Ouvrir sa caisse, encaisser, décaisser, clôturer           | Valider un crédit, paramétrer        |
| Agent de crédit / terrain | `agent`        | `/login`              | Prospects, clients, demandes                               | Décider un crédit, encaisser         |
| Comité de crédit          | `comite`       | `/login`              | Voter / décider les demandes                               | Décaisser                            |
| Recouvrement              | `recouvrement` | `/login`              | Impayés, relances, contentieux                             | Encaisser en caisse                  |
| Client final              | —              | `/client/login` (OTP) | Simulation, demande, suivi, portefeuille                   | Voir les dossiers d'autrui           |

Sous-utilisateurs : un agent rattaché à une agence ne voit que cette agence ; un
utilisateur change d'agence depuis la fiche Utilisateurs (ajouté dans cette campagne).

## 3. Planning d'exécution

| #   | Phase                  | Contenu                                                                                                                     | Profil                      | Critère de sortie                          |
| --- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------- | ------------------------------------------ |
| P0  | Amorçage               | Siège, 2 agences, caisses ouvertes, produits propres, archivage des produits de test                                        | super admin                 | Dashboard chiffré, produits listés         |
| P1  | Équipe                 | Créer agent, caissier, comptable, comité, recouvrement, DG ; changer une affectation                                        | super admin                 | Chaque profil se connecte et voit son menu |
| P2  | Client complet         | Prospect → qualification → KYC → client → demande de crédit → évaluation → comité → décaissement → remboursements → clôture | agent, comité, DG, caissier | Contrat soldé, écritures équilibrées       |
| P3  | Épargne                | Ouverture de compte, dépôt, retrait, intérêts, transfert                                                                    | agent, caissier             | Soldes cohérents, écritures                |
| P4  | Tontine et groupe      | Groupe 3 membres, tontine, cotisations, levée, clôture                                                                      | agent, caissier             | Pot versé, dette 418000 soldée             |
| P5  | Caisse et comptabilité | Transfert entre caisses, clôture de journée, balance, écriture manuelle                                                     | caissier, comptable         | Balance équilibrée                         |
| P6  | Recouvrement           | Impayé, relance, contentieux, radiation                                                                                     | recouvrement                | Statuts et provisions cohérents            |
| P7  | Droits négatifs        | Chaque profil tente une action interdite                                                                                    | tous                        | Refus visible                              |
| P8  | Espace client          | OTP, portefeuille, demande en ligne                                                                                         | client                      | Parcours complet                           |

## 4. Grille de résultat

Légende : ✅ conforme · ⚠️ écart mineur · ❌ bloquant · ⏭ non testé (à reprendre).

Les résultats sont consignés en section 5 au fil de l'eau.

## 5. Résultats de la campagne

Base `asuka` (port 5433), connexion réelle `admin@asuka.test`, navigateur intégré.

### 5.1 Parcours menés jusqu'au bout

| Parcours                                                                                                                                                                                      | Résultat                                                                                        |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| P0 Amorçage : 2 agences, caisse Médina ouverte, rôles métier restaurés                                                                                                                        | ✅ (le siège existait par seed ; création d'un siège impossible à l'écran, cf. A4)              |
| P1 Équipe : agent, caissier, comptable, DG créés et actifs                                                                                                                                    | ✅ (création d'un compte : statut « Actif » immédiat, cf. A8)                                   |
| P2 Client : prospect → KYC → conversion client → demande → évaluation → vote/décision double validation (code OTP du DG) → octroi (contrat CT-…) → décaissement guichet (OTP) → remboursement | ✅ avec blocages, cf. A1                                                                        |
| Contrôle décaissement sans fonds                                                                                                                                                              | ✅ refusé : « Fond de caisse insuffisant » (US-C-26)                                            |
| Écritures du journal                                                                                                                                                                          | ✅ débit = crédit (1 547 083 FCFA), décaissement 411/532 exact ; remboursement à vérifier (A13) |
| P3 Épargne : ouverture 100 000, retrait 30 000                                                                                                                                                | ✅ solde 70 000                                                                                 |
| P4 Tontine : cycle, 2 membres, sessions, 2 cotisations, levée 40 000 au bénéficiaire                                                                                                          | ✅                                                                                              |
| P5 Caisse : ouverture, approvisionnement, journal                                                                                                                                             | ✅ journal ; clôture à l'aveugle présente, non validée (journée laissée ouverte)                |
| P7 Droits négatifs (API, par profil)                                                                                                                                                          | ✅ agent et comptable refusés comme prévu ; caissier : cf. A9                                   |
| P8 Espace client : OTP, portefeuille, échéancier                                                                                                                                              | ✅ connexion ; ❌ encours (A14)                                                                 |
| P6 Recouvrement, contentieux, radiation                                                                                                                                                       | ⏭ non testé (reste à faire)                                                                     |
| Groupe solidaire, moratoire, rééchelonnement, remboursement anticipé, transfert entre caisses                                                                                                 | ⏭ non testés                                                                                    |

### 5.2 Anomalies

Gravité : **B** = bloque un processus métier · **M** = résultat faux ou incohérent · **m** = gêne.

| #   | Gravité | Constat                                                                                                                                                                                                                                                                                         | État                                                                                                                                                                                                                   |
| --- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1  | **B**   | Aucun écran n'ajoute une pièce d'identité au client. L'éligibilité crédit l'exige, et une pièce ajoutée après la validation KYC reste « à vérifier » : la décision KYC ne se rejoue pas. Tout client validé avant sa pièce est bloqué. Contourné ici par l'API (pièce posée avant la décision). | Ouvert                                                                                                                                                                                                                 |
| A2  | **B**   | Le super admin (niveau opérateur, sans structure) ne pouvait ni créer une caisse ni rattacher un utilisateur : « Structure hors de votre périmètre ». Cause : `structureInScope` ne suivait pas la RLS.                                                                                         | **Corrigé** (API + test)                                                                                                                                                                                               |
| A3  | **B**   | Fiche prospect : « Dossier introuvable » (la page ne chargeait que les clients).                                                                                                                                                                                                                | **Corrigé** (web)                                                                                                                                                                                                      |
| A4  | m       | L'écran Agences ne propose que « Agence » et « Point de service » : impossible de créer un siège.                                                                                                                                                                                               | Ouvert                                                                                                                                                                                                                 |
| A5  | M       | Les profils `comite` et `risques` décrits dans la recette n'existent pas dans les seeds.                                                                                                                                                                                                        | Ouvert                                                                                                                                                                                                                 |
| A6  | **B**   | Les suites de tests API (`resetBusinessData`, `purgeTestRoles`) réinitialisent la base de développement et ont supprimé les rôles `caissier` et `agent` et les agences de la recette. Rejoué le seed (idempotent) pour restaurer les rôles.                                                     | **Corrigé** : base dédiée `asuka_test` (port 5433), garde dans `vitest.config.ts`, procédure dans `docs/getting-started.md`. La recette `asuka` n'est plus touchée par les suites.                                     |
| A7  | m       | Page Utilisateurs : « Rôles disponibles 0 » tant que le formulaire de création n'a pas été ouvert.                                                                                                                                                                                              | Ouvert                                                                                                                                                                                                                 |
| A8  | m       | Message « créé en attente d'approbation » alors que le compte est directement « Actif ».                                                                                                                                                                                                        | Ouvert                                                                                                                                                                                                                 |
| A9  | M       | Le caissier peut créer une caisse (201). Le seed lui accorde `caisse.creer`, alors que le contrôleur documente « caisse.creer (DG) ». Décision de politique à trancher. Une caisse de test « x » a été créée par mon test et ne peut pas être supprimée à l'écran.                              | **Corrigé** (permission) — [DEC-A9](decisions-phase1.md#dec-a9--droit-de-créer-une-caisse-pt-a9), seed `0013_caisse_creer_dg.sql`. La suppression d'une caisse à l'écran reste hors périmètre (aucune route n'existe). |
| A10 | M       | Simulateur : TEG affiché **13 %** pour un taux nominal de 24 % dégressif. À faire valider par la comptabilité.                                                                                                                                                                                  | **Corrigé** (méthode actuarielle) — [DEC-TEG](decisions-phase1.md#dec-teg--méthode-de-calcul-du-teg-pt-a10), `apps/api/src/credits/teg.ts`. Validation réglementaire BCEAO toujours en attente.                        |
| A11 | m       | La mensualité affichée (47 083 FCFA) est une moyenne ; la 1re échéance réelle est 51 667 FCFA.                                                                                                                                                                                                  | Ouvert                                                                                                                                                                                                                 |
| A12 | M       | Caisse : « Retrait en banque » (apport de fonds) enregistré en « Encaissement / Échéance ».                                                                                                                                                                                                     | Ouvert                                                                                                                                                                                                                 |
| A13 | M       | Remboursement partiel : répartition au prorata (capital 37 970 / intérêts 9 113) au lieu d'imputer d'abord les intérêts. À valider par le comptable.                                                                                                                                            | **Corrigé** (intérêts d'abord) — [DEC-A13](decisions-phase1.md#dec-a13--imputation-dun-remboursement-partiel-pt-a13), `apps/api/src/common/repayment-allocation.ts`.                                                   |
| A14 | **B**   | Espace client : « Encours de crédit » affiche 500 000 FCFA après un remboursement de 47 083. Il doit afficher le capital restant dû.                                                                                                                                                            | **Corrigé** — [DEC-A14](decisions-phase1.md#dec-a14--encours-de-crédit-au-portail-client-pt-a14), migration `0102_portefeuille_capital_restant.sql`.                                                                   |
| A15 | M       | Caisse : « Fonds de caisse (jour) » affiche 1 187 083 (total encaissé). Le solde théorique est 617 083 (encaissé − décaissé).                                                                                                                                                                   | **Corrigé** — [DEC-A15](decisions-phase1.md#dec-a15--fonds-de-caisse-affiché-pt-a15), `apps/web/src/app/bo/caisse/page.tsx`.                                                                                           |
| A16 | m       | Catalogue et rôles pollués par les tests : 15+ produits `MORA-…`/`TESTM-…`, rôles de fixtures (`agent_d1`, `limite_d1`, …).                                                                                                                                                                     | Ouvert                                                                                                                                                                                                                 |
| A17 | m       | Tableau de bord : « Indicateurs indisponibles » sur une base sans structure ; à investiguer.                                                                                                                                                                                                    | Ouvert                                                                                                                                                                                                                 |
| A18 | m       | Menu « Profils » encore présent : la liste vient de l'API (`me.controller.ts`), pas du front.                                                                                                                                                                                                   | **Corrigé**                                                                                                                                                                                                            |

### 5.3 Ce qui reste à faire

1. P6 recouvrement (impayé, relance, contentieux, radiation) et provisions.
2. Groupe solidaire (3 membres minimum), moratoire, rééchelonnement, remboursement anticipé, transfert entre caisses, clôture de journée validée.
3. Décisions à prendre : A1 (écran de pièces), A6 (base de test dédiée), A9 (droit `caisse.creer`), A10/A13 (règles de calcul TEG et imputation).
4. Les suites API tournent désormais sur `asuka_test` : elles peuvent être relancées sans effacer la recette.
