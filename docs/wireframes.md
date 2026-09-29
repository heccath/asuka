# Maquettes filaires — Écrans clés

## 1. Contexte

Ce document contient les **wireframes (maquettes filaires)** des écrans clés, tels qu'ils
seront implémentés dans les applications (voir [screens.md](screens.md)) :

| #   | Écran                                     | Application                 | Rôle                     | Stories          |
| --- | ----------------------------------------- | --------------------------- | ------------------------ | ---------------- |
| 1   | **Tableau de bord DG** (`SC-BO-03`)       | Back-office web             | DG / Directeur           | US-O-32 → 36     |
| 2   | **Validation KYC** (`SC-BO-07`)           | Back-office web             | Agent                    | US-C-05 → 07     |
| 3   | **Clôture de caisse** (`SC-BO-21`)        | Back-office web / desktop   | Caissier / Superviseur   | US-O-08 → 11     |
| 4   | **Opérations de caisse** (`SC-BO-18`)     | Back-office web / desktop   | Caissier                 | US-O-02, 03, 07  |
| 5   | **Dossier contentieux** (`SC-BO-34`)      | Back-office web             | Resp. de recouvrement    | US-O-26, 29      |
| 6   | **Onboarding opérateur** (`SC-PF-03/04`)  | Console plateforme          | Super admin / Opérateur  | US-P-01 → 11     |
| 7   | **Espace client** (`SC-CL-03`)            | Mobile (Flutter) + web      | Client                   | US-C-10, 30, 35  |
| 8   | **Tournées & prospects** (`SC-MO-02`)     | Mobile agent (Flutter)      | Agent de terrain         | US-C-01, 02      |
| 9   | **Encaissements hors-ligne** (`SC-MO-03`) | Mobile agent (Flutter)      | Agent de terrain         | US-O-02, US-C-30 |
| 10  | **Caisse & opérations** (`SC-DK-01`)      | Desktop opérateur (Flutter) | Caissier                 | US-O-02, 03, 07  |
| 11  | **Rapports hors-ligne** (`SC-DK-03`)      | Desktop opérateur (Flutter) | Caissier / Chef d'agence | US-O-32 → 34     |

> Les wireframes sont volontairement **basse fidélité** : structure, zones, contenu et
> interactions. Le rendu visuel final (couleurs, typographie, espacements) suit la
> direction visuelle §13.

---

## 2. Tableau de bord DG — `SC-BO-03`

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ asuka  ▸ [Opérateur ▾]   [Agence : Toutes ▾]   [Période : Août 2026 ▾]   🔔   👤 DG │
├──────────┬─────────────────────────────────────────────────────────────────────────┤
│ ▸ Tableau│                                                                         │
│   de bord│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌────────────────┐  │
│   Clients│  │ ENCOURS      │ │ PAR 30       │ │ RECOUVREMENT │ │ CLIENTS ACTIFS │  │
│   Crédits│  │ ₣ 145,2 M    │ │ ▓▓▓░ 4,1 %   │ │ ▓▓▓▓▓▓ 96,3 %│ │ 2 348          │  │
│   Caisse │  │ +8,3 % m-1   │ │ cible < 5 %  │ │ cible > 95 % │ │ +124 ce mois   │  │
│   Compta │  └──────────────┘ └──────────────┘ └──────────────┘ └────────────────┘  │
│   Recouv │                                                                         │
│   Report │  ┌ PORTEFEUILLE PAR AGENCE ─────────────┐  ┌ ALERTES DE SEUIL ────────┐ │
│   Notif. │  │ ████ Agence Dakar          68 M      │  │ ⚠ PAR 30 à 4,1 %        │ │
│   Conform│  │ ████ Agence Thiès          45 M      │  │   (seuil 5 %)            │ │
│   Param. │  │ ██  Point de service Rufisque 32 M   │  │ ⚠ 3 transferts non       │ │
│          │  │ ██  Point de service Mbao     24 M   │  │   réceptionnés           │ │
│          │  └──────────────────────────────────────┘  │ ⚠ 1 clôture manquante    │ │
│          │                                           └───────────────────────────┘ │
│          │  VALIDATIONS EN ATTENTE (2)                  PROCHAINS IMPAYÉS            │
│          │  ┌──────────────┬────────┬─────────┐       ┌───────────┬───────────┐    │
│          │  │ Demande      │ Agence │         │       │ Client    │ Ancienneté│    │
│          │  │ #2456 · 1,5 M│ Dakar  │ [Ouvrir]│       │ A. Diallo │ J+12      │    │
│          │  │ #2459 · 800k │ Thiès  │ [Ouvrir]│       │ M. Sarr   │ J+25      │    │
│          │  └──────────────┴────────┴─────────┘       └───────────┴───────────┘    │
└──────────┴─────────────────────────────────────────────────────────────────────────┘
```

### Légende des zones

| Zone                       | Contenu & interactions                                                                                                | Règles / décisions actées                                                                                                                   |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **Barre supérieure**       | Sélecteur opérateur, filtre agence (scopage), période, notifications, profil                                          | Le DG voit le **consolidé** ; un chef d'agence ne verrait que son agence (scopage — [actors.md](actors.md) §2)                              |
| **KPI cards**              | Encours, PAR 30, taux de recouvrement, clients actifs — avec cibles et tendance                                       | Cibles : PAR 30 < 5 %, recouvrement > 95 % ([collections.md](collections.md) §6) ; cliquer ouvre le détail ventilé (agence, produit, agent) |
| **Graphique portefeuille** | Répartition de l'encours par agence                                                                                   | Ventilation disponible à tous les niveaux ([reporting.md](reporting.md) §9.5)                                                               |
| **Alertes de seuil**       | PAR dépassé, transferts en retard, clôtures manquantes                                                                | Alertes automatiques dès la v1 ([reporting.md](reporting.md) §9.3) ; clic → écran concerné                                                  |
| **Validations en attente** | Demandes de crédit à approuver, avec état visible (ex. « ⏳ 2ᵉ validation » quand une première approbation a eu lieu) | La décision passe par **double validation + OTP** ([actors.md](actors.md) §9, [security.md](security.md) §8.1)                              |
| **Prochains impayés**      | Créances les plus anciennes                                                                                           | **Scoring indicatif de recouvrabilité** pour prioriser ([collections.md](collections.md) §9.1)                                              |

**Navigation latérale** : menu **dynamique** filtré par permissions ([actors.md](actors.md) §6) — le DG voit Reporting, Recouvrement, Conformité ; un caissier ne verrait que Caisse & Clôtures.

---

## 3. Validation KYC — `SC-BO-07`

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ asuka  ▸ Clients ▸ Validation KYC                                    👤 Agent │
├──────────────────────────────────────────────────────────────────────────────┤
│ PROSPECT : Aminata DIALLO · +221 77 123 45 67 · Agence Dakar Centre          │
│ Inscription : 12/08/2026 · Zone : Dakar (agence par défaut)                  │
│                                                                              │
│ ── 1 · IDENTITÉ (OCR — données pré-remplies) ─────────────────────────────   │
│   Nom        [ Diallo          ]  Prénom      [ Aminata          ]           │
│   Date naiss.[ 12/03/1990      ]  Lieu de naiss. [ Dakar        ]           │
│   N° CNI     [ 2 345 6789 0012 ]  Valide jusqu'au  [ 11/2036   ]           │
│   ✏️ Données issues de l'OCR — à vérifier et corriger si besoin              │
│                                                                              │
│ ── 2 · PIÈCES TÉLEVERSÉES ────────────────────────────────────────────────   │
│   ┌─────────────┐  ┌─────────────┐  ┌─────────────┐                         │
│   │ CNI recto   │  │ CNI verso   │  │ Photo       │                         │
│   │  [ aperçu ] │  │  [ aperçu ] │  │  [ aperçu ] │                         │
│   │ ✓ lisible   │  │ ✓ lisible   │  │ ✓ conforme  │                         │
│   └─────────────┘  └─────────────┘  └─────────────┘                         │
│                                                                              │
│ ── 3 · CONTRÔLES LCB-FT ──────────────────────────────────────────────────   │
│   Gel des avoirs ......... ✓ Aucune correspondance (liste à jour)            │
│   Vigilance renforcée .... — Non requis                                      │
│   PPE .................... Non                                               │
│                                                                              │
│ ── 4 · DÉCISION ──────────────────────────────────────────────────────────   │
│   [ Valider le KYC ]   [ Demander des pièces ]   [ Refuser (motif) ]         │
│   Dossier complet : 3/3 pièces · validité OK                                  │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Légende des zones

| Zone                   | Contenu & interactions                                                                                    | Règles / décisions actées                                                                                                                                        |
| ---------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **En-tête prospect**   | Identité, téléphone, agence (imposée par la zone, modifiable), date d'inscription                         | Agence par zone + transfert validable ([client-portal.md](client-portal.md) §8.4)                                                                                |
| **1 · Identité (OCR)** | Champs pré-remplis par l'**OCR**, éditables                                                               | OCR dès la v1 avec **contrôle humain** ([document-management.md](document-management.md) §9.1)                                                                   |
| **2 · Pièces**         | Aperçus des pièces, contrôle lisibilité/complétude ; **pièce expirée → blocage** (renouvellement demandé) | KYC obligatoire avant toute opération ([security.md](security.md) §5) ; pièce expirée → alerte + blocage ([document-management.md](document-management.md) §9.2) |
| **3 · LCB-FT**         | Résultats gel des avoirs, vigilance, PPE                                                                  | Listes mises à jour (abonnement + manuel, [security.md](security.md) §8.4)                                                                                       |
| **4 · Décision**       | Valider / demander des pièces / refuser (motif obligatoire)                                               | Refus **tracé et opposable** ; le prospect devient **client qualifié** ([client-lifecycle.md](client-lifecycle.md))                                              |

---

## 4. Clôture de caisse — `SC-BO-21`

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ asuka  ▸ Caisse ▸ Clôture de journée                                  👤 Caissier │
├──────────────────────────────────────────────────────────────────────────────┤
│ CAISSE : Caisse principale · Agence Dakar · Devise : FCFA (multi-devises)     │
│ Caissier : I. NDIAYE · Date : 12/08/2026 · Jour n° 247                        │
│                                                                              │
│ ── SOLDE THÉORIQUE ──────────────────────────────────────────────────────    │
│   Fonds d'ouverture ............  1 000 000                                   │
│   + Encaissements ..............  8 450 000                                   │
│   − Décaissements ..............  3 200 000                                   │
│   − Transferts émis ............  1 500 000                                   │
│   = SOLDE THÉORIQUE ............  4 750 000                                   │
│                                                                              │
│ ── COMPTAGE PAR COUPURES (obligatoire) ──────────────────────────────────    │
│   Coupure │ Qté │ Montant         Coupure │ Qté │ Montant                    │
│   10 000  │ 120 │ 1 200 000       500     │ 300 │  150 000                   │
│    5 000  │ 300 │ 1 500 000       200     │ 250 │   50 000                   │
│    2 000  │ 400 │   800 000       100     │ 200 │   20 000                   │
│    1 000  │ 500 │   500 000       pièces  │  —  │   30 000                   │
│   TOTAL COMPTÉ ......................... 4 250 000                           │
│                                                                              │
│ ── ÉCART DE CAISSE ──────────────────────────────────────────────────────    │
│   Théorique 4 750 000 − Compté 4 250 000 = − 500 000 (DÉFICIT)               │
│   ⚠ Règle stricte : tout écart déclenche une procédure de contrôle            │
│   [ Ouvrir la procédure ] → PV + entretien caissier + OTP superviseur        │
│                                                                              │
│ DÉPÔT BANQUE : aucun dépôt requis (sous le plafond)                 │
│                                                                              │
│ [ Valider la clôture ]   [ Sauvegarder brouillon ]                            │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Légende des zones

| Zone                      | Contenu & interactions                                                      | Règles / décisions actées                                                                                                                                               |
| ------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **En-tête caisse**        | Caisse, agence, devises, caissier, date, numéro de journée                  | Une caisse peut contenir **plusieurs devises** ([cash-management.md](cash-management.md) §9.1)                                                                          |
| **Solde théorique**       | Calcul automatique : ouverture + encaissements − décaissements − transferts | Calcul **automatique**, aucune saisie ([cash-management.md](cash-management.md) §6.1)                                                                                   |
| **Comptage par coupures** | Table de saisie par coupure (billets/pièces)                                | **Obligatoire** à chaque clôture ([cash-management.md](cash-management.md) §9.2) ; clôture impossible si incomplet                                                      |
| **Écart de caisse**       | Comparaison théorique vs compté                                             | **Règle stricte** : déficit, même minime → procédure de contrôle + **OTP superviseur** ([cash-management.md](cash-management.md) §9.3, [security.md](security.md) §8.1) |
| **Dépôt banque**          | Excédent au-delà du plafond déclaré « à déposer »                           | Plafond de caisse bloquant ([cash-management.md](cash-management.md) §3)                                                                                                |
| **Actions**               | Valider (puis validation superviseur) / brouillon                           | **Séparation des tâches** : le caissier ne valide pas sa propre clôture ([cash-management.md](cash-management.md) §8) ; génération du **PV de caisse**                  |

---

## 5. Opérations de caisse (caissier) — `SC-BO-18`

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ asuka  ▸ Caisse ▸ Opérations de guichet                              👤 Caissier │
├──────────────────────────────────────────────────────────────────────────────┤
│ CAISSE : Caisse principale · Agence Dakar · Jour n° 247 · 12/08/2026        │
│ Devise : [ FCFA ▾ ] · Solde comptable : 8 450 000 · Plafond op. : 2 000 000 │
│                                                                              │
│ [ Encaisser ] [ Décaisser ]  [ Transferts ]  [ Dépôts banque ]               │
│                                                                              │
│ ── ENCAISSEMENT — échéance de crédit ────────────────────────────────────   │
│   Client      [ Diallo Aminata ▾ ]   Compte 00-4567-12 · Contrat #2456      │
│   Échéance    #5 · 25/08/2026 · 92 500 FCFA        [ Sélectionner ]         │
│   Intérêts de retard ..... 0 (à jour)     Trop-perçu ..... 0                 │
│   Montant reçu [ 92 500 ] FCFA                                               │
│   → Imputation : échéance #5 (92 500) · reste à payer : 0                    │
│   [ Enregistrer ]  → reçu n° 1043 (numérotation continue caisse/jour)       │
│                                                                              │
│ ── DÉCAISSEMENT — retrait d'épargne ─────────────────────────────────────   │
│   Client      [ Sarr Moussa ▾ ]   Compte 00-3456-78 · Épargne libre         │
│   Solde disponible ..... 850 000 FCFA    Montant [ 200 000 ] FCFA            │
│   Préavis — non requis (produit « Épargne libre »)                           │
│   ✓ Contrôle 2ᵉ personne : OTP superviseur saisi                            │
│   ✓ 200 000 < plafond op. (2 000 000) — pas de double validation            │
│   [ Décaisser ]  → reçu n° 1044                                              │
│                                                                              │
│ ⚠ Exemple : montant > plafond op. → « en attente de double validation + OTP »│
│                                                                              │
│ Dernières opérations (aujourd'hui)                                           │
│   #1042 · 12:31 · ENCAIS · Fall      · cotisation tontine · 50 000 FCFA     │
│   #1041 · 12:05 · DÉCAIS · Kane      · retrait épargne    · 75 000 FCFA     │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Légende des zones

| Zone                     | Contenu & interactions                                                                             | Règles / décisions actées                                                                                                                                                                                                                   |
| ------------------------ | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **En-tête caisse**       | Caisse, agence, jour, devise sélectionnée, solde comptable, plafond d'opération                    | Plafond d'opération (ex. 2 000 000 FCFA) : au-delà → chèque/virement et/ou **double validation** ([cash-management.md](cash-management.md) §3)                                                                                              |
| **Onglets d'opérations** | Encaisser / Décaisser / Transferts / Dépôts banque                                                 | —                                                                                                                                                                                                                                           |
| **Encaissement**         | Sélection client → échéance → calcul intérêts de retard → montant → imputation exacte              | Imputation « tombe juste » sur le contrat ([cash-management.md](cash-management.md) §4.2) ; **reçu numéroté** (numérotation continue par caisse/jour) ; **trop-perçu** imputé (échéances suivantes ou compte d'attente) — US-O-02           |
| **Décaissement**         | Retrait d'épargne (solde, préavis) ou décaissement de crédit (après octroi) ; contrôle 2ᵉ personne | **Contrôle d'une 2ᵉ personne + OTP** ([security.md](security.md) §8.1) ; refus si solde insuffisant — US-O-03 ; décaissement de crédit uniquement après **approbation + double validation** ([cash-management.md](cash-management.md) §4.3) |
| **Double validation**    | Au-delà du plafond d'opération → opération en attente jusqu'à double validation + OTP              | Décaissements au-delà du plafond → **double validation** ([cash-management.md](cash-management.md) §8) — US-O-03                                                                                                                            |
| **Multidevise**          | Sélecteur de devise, taux configuré par l'opérateur, écarts de change comptabilisés                | Une caisse peut contenir plusieurs devises ; saisie en devise, conversion au taux configuré ([cash-management.md](cash-management.md) §9.1) — US-O-07                                                                                       |
| **Opérations du jour**   | Liste des reçus émis (n°, heure, sens, client, motif, montant)                                     | Traçabilité horodatée (utilisateur, terminal) ([cash-management.md](cash-management.md) §8)                                                                                                                                                 |

---

## 6. Dossier contentieux — `SC-BO-34`

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ asuka  ▸ Recouvrement ▸ Contentieux                        👤 Resp. recouv.  │
├──────────────────────────────────────────────────────────────────────────────┤
│ DOSSIER #C-2026-014 · Contrat #2456 · Diallo Aminata · Agence Dakar         │
│ Créance : 1 165 000 FCFA · Ancienneté : J+47 (2 échéances) · Compromise     │
│ Scoring de recouvrabilité : ▓▓▓░░ 62 % (indicatif — décision humaine)       │
│                                                                              │
│ ── CHRONOLOGIE ────────────────────────────────────────────────────────    │
│   J+1  · SMS de rappel auto ............. ✓ envoyé                          │
│   J+3  · Appel scripté .................. ✓ engagement de paiement J+7      │
│   J+7  · Lettre de relance .............. ✓ remise en main propre           │
│   J+14 · Visite à domicile .............. ✓ absente — voisin informé        │
│   J+21 · Mobilisation caution ........... ✓ garants notifiés (SMS)          │
│   J+30 · Passage en contentieux ......... ✓ examen manuel effectué          │
│   J+40 · Mise en demeure huissier ....... ✓ envoyée (n° d'acte)             │
│                                                                              │
│ ── COÛTS & FRAIS (règle produit « Crédit individuel ») ──────────────────   │
│   Frais huissier ....... 75 000 FCFA  ·  Frais justice .... 40 000 FCFA     │
│   → imputés au client (par défaut) · total créance 1 165 000 FCFA           │
│                                                                              │
│ ── GARANTIE ────────────────────────────────────────────────────────────    │
│   Moto Yamaha — évaluation : 900 000 FCFA                                    │
│   Cycle : [mise en demeure] → [évaluation] → [réalisation / vente]          │
│   Répartition du produit : solde dû / surplus rendu au client (tracé)        │
│                                                                              │
│ [ Nouvelle action ] [ Rééchelonnement (1 max) ] [ Proposer radiation ]      │
│ Prochaine étape : audience tribunal — 02/09/2026 (huissier)                  │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Légende des zones

| Zone                       | Contenu & interactions                                                                      | Règles / décisions actées                                                                                                                                                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **En-tête dossier**        | Contrat, client, créance, ancienneté, statut, **scoring indicatif de recouvrabilité**       | Scoring **indicatif** — support à la décision, jamais automatique ([collections.md](collections.md) §9.1)                                                                                                                                |
| **Chronologie**            | Escalade J+1 → J+90+ tracée (canal, résultat, prochaine action)                             | Plan d'action automatique par ancienneté ([collections.md](collections.md) §3) ; **examen manuel obligatoire** avant toute action au-delà de J+30                                                                                        |
| **Passage en contentieux** | J+30 → dossier rattaché au contentieux (chronologie, pièces, coûts)                         | Impayé ≥ J+30 avec examen manuel — US-O-26                                                                                                                                                                                               |
| **Coûts & frais**          | Frais huissier, avocat, justice ; imputation au client ou à l'IMF selon la règle du produit | **Frais configurables par produit**, imputés au **client par défaut** (ajout à la dette) ([collections.md](collections.md) §9.2) — US-O-29                                                                                               |
| **Garantie**               | Cycle complet : mise en demeure → évaluation → réalisation/vente ; répartition du produit   | **Garanties intégrées au contentieux dès la v1** ; solde dû / surplus rendu au client, tracé ([collections.md](collections.md) §9.3) — US-O-30                                                                                           |
| **Actions**                | Nouvelle action, **rééchelonnement (1 max)**, proposition de radiation                      | Rééchelonnement : max **1 par défaut** + approbation du comité ([collections.md](collections.md) §9.4) — US-O-27 ; radiation : proposition → comité (**double validation**) → hors bilan ([collections.md](collections.md) §7) — US-O-31 |

---

## 7. Onboarding opérateur (console plateforme) — `SC-PF-03/04`

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ asuka console  ▸ Opérateurs ▸ Onboarding                              👤 Admin │
├──────────────────────────────────────────────────────────────────────────────┤
│ OPÉRATEUR : Caisses Solidaires du Sénégal · Demande #OP-2026-018             │
│ Pays : Sénégal · Devise fonctionnelle : FCFA · Langues : FR, EN              │
│ Statut : en configuration (environnement isolé créé)                         │
│                                                                              │
│ ── WIZARD D'ONBOARDING (10 étapes — sauvegardable) ────────────────────    │
│   1  Identité & localisation ........ ✓  nom légal, pays, fuseau            │
│   2  Devises & langues .............. ✓  FCFA + GNF · FR, EN                │
│   3  Structure organisationnelle .... ✓  siège + 3 agences                  │
│   4  Profils & rôles ................ ✓  profils pré-configurés chargés     │
│ ▸ 5  Catalogue de produits ......... ⏳  en cours                            │
│   6  Paramètres financiers .......... ○  SYSCOHADA, seuils, provisions      │
│   7  Intégrations ................... ○  sandbox (test) avant production    │
│   8  Branding ....................... ○  logo, couleurs, nom d'affichage    │
│   9  Utilisateurs initiaux .......... ○  super admin, direction, comptable  │
│  10  Import de données .............. ○  migration clients & contrats       │
│                                                                              │
│ ── 5 · CATALOGUE DE PRODUITS ────────────────────────────────────────────    │
│   Produits standards :                                                       │
│   ☑ Crédit individuel     [ Configurer ]  taux, frais, assurance liée       │
│   ☑ Épargne libre         [ Configurer ]  dépôt min., préavis               │
│   ☐ Crédit de groupe solidaire               (activable)                    │
│   ☐ Tontine                                  (activable)                    │
│   [+ Créer un produit personnalisé]                                          │
│                                                                              │
│   [ ← Étape 4 ]   [ Enregistrer & reprendre ]   [ Étape 6 → ]               │
│                                                                              │
│ VALIDATION PLATEFORME (onboarding hybride)                                   │
│   ✓ Tenant créé et provisionné · accès super admin opérateur actif          │
│   ⏳ Mise en production : après recette (étapes 1–10 complètes)              │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Légende des zones

| Zone                      | Contenu & interactions                                                              | Règles / décisions actées                                                                                                                                                                 |
| ------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **En-tête opérateur**     | Identité, pays/devise/langues, statut du tenant                                     | **Onboarding hybride** : la création du tenant est **validée/assistée par la plateforme**, le wizard est en ligne ([multi-tenant.md](multi-tenant.md) §7.2) — US-P-01                     |
| **Étapes du wizard**      | 10 étapes avec états ✓ / ⏳ / ○                                                     | **Sauvegardable et reprenable**, non bloquant ([multi-tenant.md](multi-tenant.md) §3.2) — US-P-02                                                                                         |
| **Étape active**          | Exemple : catalogue de produits — activation des standards + produits personnalisés | Produits non activés **invisibles** pour les équipes et clients ([products.md](products.md) §9.1) — US-P-06                                                                               |
| **Navigation**            | Précédent / Enregistrer & reprendre / Suivant                                       | Chaque étape est enregistrable ([multi-tenant.md](multi-tenant.md) §3.2) — US-P-02                                                                                                        |
| **Validation plateforme** | Environnement isolé créé, accès super admin opérateur provisionné                   | **Isolation stricte** par tenant ([multi-tenant.md](multi-tenant.md) §2) — US-P-23 ; le super admin ne voit **jamais les données métier** des clients (US-P-25)                           |
| **Mise en production**    | Passage « actif » après recette, démarrage de la facturation                        | US-P-11 ; étapes obligatoires (devise, structure) à compléter avant mise en production ([multi-tenant.md](multi-tenant.md) §3.2) — US-P-02, US-P-08 (intégrations en **sandbox** d'abord) |

---

## 8. Espace client — `SC-CL-03` (mobile)

```text
┌────────────────────────────────┐
│ 12:30   [Opérateur IMF]   🔔 🔒│   ← branding opérateur + notifications
│                                │
│  Bonjour, Aminata 👋            │
│  Compte n° 00-4567-12          │
│                                │
│  ┌ ÉPARGNE ──────────────────┐ │
│  │ Solde : 850 000 FCFA       │ │
│  │ +2,4 % ce trimestre        │ │
│  └───────────────────────────┘ │
│  ┌ CRÉDIT #2456 ─────────────┐ │
│  │ Encours : 1 050 000 FCFA   │ │
│  │ Prochaine échéance         │ │
│  │ 25/08 · 92 500 FCFA        │ │
│  │ [ ▶ Payer maintenant ]     │ │
│  └───────────────────────────┘ │
│                                │
│  Échéances du mois              │
│  ▓▓▓▓▓▓▓▓░░░░  3 / 5 payées    │
│                                │
│  Actions rapides                │
│  [Payer] [Déposer] [Demander]  │
│                                │
│  ⏰ CNI expire dans 3 mois      │
│  [ Renouveler ma pièce ]       │
│                                │
├────────────────────────────────┤
│  🏠    📅    💳    👤           │   ← tab bar : Accueil / Échéancier /
│                                │     Paiements / Profil
└────────────────────────────────┘
```

### Légende des zones (version web équivalente : même contenu en layout 3 colonnes)

| Zone                  | Contenu & interactions                                     | Règles / décisions actées                                                                                                                                                  |
| --------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **En-tête**           | Nom de l'opérateur (branding), notifications, verrouillage | White-label par opérateur ([multi-tenant.md](multi-tenant.md) §4)                                                                                                          |
| **Cartes positions**  | Solde d'épargne, encours de crédit, prochaine échéance     | Consultation complète ([client-portal.md](client-portal.md) §3) ; clic → détails                                                                                           |
| **Payer maintenant**  | Remboursement en ligne (mobile money, carte, virement)     | Remboursement + dépôt d'épargne **en ligne dès la v1** ([client-portal.md](client-portal.md) §8.2) ; **agrégateur de paiements** ([integrations.md](integrations.md) §8.1) |
| **Échéances du mois** | Progression des paiements, relances                        | Rappels SMS/WhatsApp J−3/J−1 ([notifications.md](notifications.md) §7.1)                                                                                                   |
| **Actions rapides**   | Payer, déposer, demander un crédit                         | Simulation transparente TEG/TAEG, consentement tracé ([security.md](security.md) §8.2)                                                                                     |
| **Alerte pièce**      | CNI proche d'expiration                                    | **Alerte + blocage** des opérations sensibles si expirée ([document-management.md](document-management.md) §9.2)                                                           |
| **Tab bar**           | Accueil / Échéancier / Paiements / Profil                  | Actions sensibles (profil, coordonnées) → **OTP** ([security.md](security.md) §8.1)                                                                                        |

---

## 9. Tournées & prospects — `SC-MO-02` (mobile agent)

```text
┌────────────────────────────────┐
│ 08:12   [Opérateur IMF]   📶 👤 │   ← indicateur réseau + profil agent
│                                │
│  Tournée — Aujourd'hui          │
│  Zone : Marché Sandaga          │
│  Objectif : 8 prospects         │
│  Progression : ▓▓▓░░ 3 / 8      │
│                                │
│  Prospects de ma zone           │
│  ┌──────────────────────────┐   │
│  │ F. Ndiaye · Marchande    │   │
│  │ Activité : commerce      │   │
│  │ Besoin : crédit 300 000  │   │
│  │ Source : ratissage       │   │
│  │ [Fiche]  [📷 Pièces]     │   │
│  └──────────────────────────┘   │
│  ┌──────────────────────────┐   │
│  │ M. Gueye · Électricien   │   │
│  │ Besoin : épargne         │   │
│  │ Source : parrainage      │   │
│  │ [Fiche]  [📷 Pièces]     │   │
│  └──────────────────────────┘   │
│                                │
│  [+ Nouveau prospect]          │
│  ⚠ 2 fiches hors-ligne ⚡       │
│  [ Synchroniser ]               │
│                                │
├────────────────────────────────┤
│  🏠    👥    💳    ⚙️           │   ← tab bar : Accueil / Prospects /
│                                │     Encaissements / Plus
└────────────────────────────────┘
```

### Légende des zones

| Zone                    | Contenu & interactions                                          | Règles / décisions actées                                                                                                                              |
| ----------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **En-tête mobile**      | Heure, opérateur (white-label), indicateur réseau, profil agent | Apps Flutter paramétrées par tenant à l'exécution ([multi-tenant.md](multi-tenant.md) §4)                                                              |
| **Tournée du jour**     | Zone de ratissage, objectif, progression                        | Campagnes de prospection : **zones cibles, objectifs par agent**, suivi des résultats ([client-lifecycle.md](client-lifecycle.md) §2)                  |
| **Liste des prospects** | Fiches de la zone : activité, besoin exprimé, source            | Fiche prospect : nom, contact, zone, activité, besoin, **source**, agent référent ([client-lifecycle.md](client-lifecycle.md) §2)                      |
| **Actions fiche**       | Ouvrir la fiche, téléverser les pièces d'identité               | Pièces uploadées **hors-ligne** ; OCR + gel des avoirs à la synchronisation ([document-management.md](document-management.md) §9.1) — US-C-01, US-C-02 |
| **Nouveau prospect**    | Création de fiche sur le terrain                                | Saisie **hors-ligne** synchronisée ([integrations.md](integrations.md) §2.3)                                                                           |
| **Synchronisation**     | Bouton avec compteur d'éléments en attente                      | Mode hors-ligne : enregistrement en attente, **confirmation à la synchronisation** ([integrations.md](integrations.md) §2.3)                           |
| **Tab bar**             | Accueil / Prospects / Encaissements / Plus                      | Menu **dynamique** filtré par permissions ([actors.md](actors.md) §6)                                                                                  |

---

## 10. Encaissements hors-ligne — `SC-MO-03` (mobile agent)

```text
┌────────────────────────────────┐
│ 09:35   [Opérateur IMF]  📴 ⚡  │   ← mode hors-ligne (sans réseau)
│                                │
│  Encaissement — Hors-ligne     │
│                                │
│  Client   [ Diallo Aminata ▾ ] │
│  Type     (•) Échéance crédit  │
│           ( ) Épargne          │
│           ( ) Tontine          │
│  Échéance  #5 · 92 500 FCFA    │
│  Intérêts de retard ..... 0    │
│  Montant  [ 92 500 ] FCFA      │
│                                │
│  ⚠ Enregistré en attente       │
│  → reçu provisoire P-042       │
│  → n° définitif à la synchro   │
│                                │
│  [ Enregistrer & continuer ]   │
│                                │
│  FILE D'ATTENTE (3)            │
│  ⏳ P-042 · Diallo · 92 500    │
│  ⏳ P-041 · Sarr · épargne 50k │
│  ⏳ P-040 · Fall · tontine 25k │
│  [ Synchroniser ]              │
│                                │
├────────────────────────────────┤
│  🏠    👥    💳    ⚙️           │
└────────────────────────────────┘
```

### Légende des zones

| Zone                | Contenu & interactions                                                              | Règles / décisions actées                                                                                                                                                                               |
| ------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **En-tête**         | Mode hors-ligne visible (pas de réseau)                                             | Mode hors-ligne : les paiements sont enregistrés en attente ([integrations.md](integrations.md) §2.3)                                                                                                   |
| **Saisie**          | Client, type (échéance / épargne / cotisation tontine), montant, intérêts de retard | Imputation **exacte** + intérêts de retard calculés ([cash-management.md](cash-management.md) §4.2) — US-O-02 ; cotisation de tontine ([products.md](products.md) §6)                                   |
| **Reçu provisoire** | Numéro provisoire local, n° définitif à la synchronisation                          | Le numéro de reçu **définitif** est attribué à la synchronisation ([cash-management.md](cash-management.md) §8)                                                                                         |
| **File d'attente**  | Liste des opérations en attente de synchronisation                                  | **Idempotence** — pas de double débit à la synchro ([integrations.md](integrations.md) §2.3)                                                                                                            |
| **Synchronisation** | Déclenchement manuel/auto à la reconnexion                                          | Paiements **confirmés à la synchronisation**, conflits gérés ([integrations.md](integrations.md) §2.3) ; la complexité hors-ligne est un risque majeur à prototyper tôt ([planning.md](planning.md) §7) |

---

## 11. Caisse & opérations (desktop) — `SC-DK-01`

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ asuka  ▸ Caisse ▸ Opérations (desktop)                               👤 Caissier │
├──────────────────────────────────────────────────────────────────────────────┤
│ CAISSE : Caisse principale · Agence Dakar · Jour n° 247 · 12/08/2026        │
│ Devise : [ FCFA ▾ ] · Solde : 8 450 000 · Plafond op. : 2 000 000           │
│                                                                              │
│ ┌─ NOUVELLE OPÉRATION ─────────────────┐  ┌─ RACCOURCIS ────────────────┐   │
│ │ Type   (•) Encaisser  ( ) Décaisser  │  │ [ Échéance ] [ Épargne ]    │   │
│ │ Client [ Diallo Aminata ▾ ]          │  │ [ Tontine ]  [ Retrait ]    │   │
│ │ Échéance #5 · 92 500 FCFA            │  │ [ Transfert ][ Dépôt banque]│   │
│ │ Montant [ 92 500 ] FCFA              │  │ ⚠ Plafond caisse dépassé —  │   │
│ │ OTP requis si décaissement           │  │   dépôt banque requis       │   │
│ │ [ Enregistrer → reçu n° 1043 ]       │  └────────────────────────────┘   │
│ └──────────────────────────────────────┘                                  │
│                                                                              │
│ ── MULTIDEVISE ────────────────────────────────────────────────────────    │
│   FCFA .... 8 450 000   GNF .... 2 350 000 (taux 1 FCFA ≈ 4,8 GNF)         │
│   Écart de change du jour : − 12 500 (comptabilisé)                         │
│                                                                              │
│ Dernières opérations (aujourd'hui)                                          │
│   #1042 · 12:31 · ENCAIS · Fall      · cotisation tontine · 50 000 FCFA    │
│   #1041 · 12:05 · DÉCAIS · Kane      · retrait épargne    · 75 000 FCFA    │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Légende des zones

| Zone                   | Contenu & interactions                                                               | Règles / décisions actées                                                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **En-tête caisse**     | Caisse, agence, jour, devise, solde, plafond d'opération                             | Plafond d'opération (ex. 2 000 000 FCFA) : au-delà → chèque/virement et/ou **double validation** ([cash-management.md](cash-management.md) §3)                                    |
| **Nouvelle opération** | Saisie rapide type/client/montant, contrôle 2ᵉ personne + OTP pour les décaissements | **Contrôle d'une 2ᵉ personne + OTP** ([security.md](security.md) §8.1) ; reçu numéroté continu par caisse/jour ([cash-management.md](cash-management.md) §4.2) — US-O-02, US-O-03 |
| **Raccourcis**         | Actions rapides ; alerte plafond de caisse dépassé                                   | **Plafond de caisse bloquant** pour les encaissements espèces jusqu'au dépôt ([cash-management.md](cash-management.md) §3) — US-O-04                                              |
| **Multidevise**        | Soldes par devise, taux configuré par l'opérateur, écart de change comptabilisé      | Une caisse peut contenir **plusieurs devises** ; conversion au taux configuré, écarts comptabilisés ([cash-management.md](cash-management.md) §9.1) — US-O-07                     |
| **Opérations du jour** | Journal des reçus émis du jour                                                       | Traçabilité horodatée (utilisateur, terminal) ([cash-management.md](cash-management.md) §8)                                                                                       |

---

## 12. Rapports hors-ligne (desktop) — `SC-DK-03`

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ asuka  ▸ Rapports (hors-ligne)                                       👤 Caissier │
├──────────────────────────────────────────────────────────────────────────────┤
│ Période : [ 12/08/2026 ▾ ] · Caisse principale · Généré hors-ligne ✓        │
│                                                                              │
│ ┌─ ÉTATS DU JOUR ─────────────────┐  ┌─ RECOUVREMENT ──────────────────┐   │
│ │ Encaissements ........ 8 450 000 │  │ PAR 30 ............... 4,1 %   │   │
│ │ Décaissements ........ 3 200 000 │  │ Taux de recouvrement . 96,3 %  │   │
│ │ Échéances payées ..... 42 / 46   │  │ Impayés J+1→30 ....... 8       │   │
│ │ Épargnes déposées .... 12        │  │ Impayés J+30→90 ...... 3       │   │
│ │ Transferts ........... 2         │  │ Impayés J+90+ ........ 1       │   │
│ └──────────────────────────────────┘  └────────────────────────────────┘   │
│                                                                              │
│ ── PV DE CAISSE (clôture validée) ──────────────────────────────────────    │
│   Théorique 4 750 000 · Compté 4 750 000 · Écart 0 · PV n° 247 généré       │
│   [ Voir le PV ]  [ Exporter PDF ]  [ Exporter Excel ]                       │
│                                                                              │
│ ⚠ Document généré localement — synchronisé à la reconnexion                  │
│   [ Synchroniser ]  [ Planifier un rapport ]                                  │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Légende des zones

| Zone                 | Contenu & interactions                                         | Règles / décisions actées                                                                                                                        |
| -------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **En-tête**          | Période, caisse, statut « généré hors-ligne »                  | Rapports **disponibles hors-ligne** (desktop) ([screens.md](screens.md) §6)                                                                      |
| **États du jour**    | Encaissements, décaissements, échéances, épargnes, transferts  | Données issues du **PV de caisse** de la clôture ([cash-management.md](cash-management.md) §6.1) — US-O-11                                       |
| **Recouvrement**     | PAR 30, taux de recouvrement, impayés par tranche d'ancienneté | Indicateurs : PAR 30 < 5 %, recouvrement > 95 % ([collections.md](collections.md) §6) ; KPI ventilables — US-O-34                                |
| **PV de caisse**     | Synthèse théorique / compté / écart, export                    | PV de caisse **consultable et exportable** ([cash-management.md](cash-management.md) §6.1) — US-O-11                                             |
| **Export & synchro** | PDF / Excel, planification, synchronisation différée           | Exports **journalisés** ([reporting.md](reporting.md) §7) ; génération hors-ligne puis synchronisation ([integrations.md](integrations.md) §2.3) |

---

## 13. Direction visuelle (pour l'implémentation)

> Principes généraux à appliquer aux 79 écrans (détail dans [screens.md](screens.md)).

| Élément           | Recommandation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Langage**       | UI SaaS haut de gamme (refonte « CloudBoard ») : beaucoup d'espace, hiérarchie claire, états visibles (validé / en attente / en alerte)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Couleurs**      | Thème **sombre par défaut**, bascule clair/sombre persistée (localStorage). Couleurs pilotées par des **rôles sémantiques** (`--canvas`, `--surface`, `--elevated`, `--ink`, `--muted`, `--faint`, `--hairline`) définis deux fois dans `apps/web/src/styles/tokens.css` (`:root` = clair, `[data-theme='dark']` = sombre). Les composants n'écrivent QUE des rôles (`bg-surface`, `text-ink`) et suivent le thème automatiquement. Sidebar et fonds « hero » en dégradé de marque. **Accent par opérateur** (`--brand-*`, white-label) ; vert = succès, orange = alerte, rouge = erreur/blocage. Les teintes sémantiques ont une variante light assombrie pour tenir le contraste AA sur fond clair. |
| **Typographie**   | Inter (corps) + **Space Grotesk** (display : titres, grands chiffres) ; chiffres tabulaires pour les montants (alignement des colonnes financières)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Données**       | Montants en devise de l'opérateur, format localisé ; dates au format local ; états avec icônes + libellés (pas seulement la couleur)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Accessibilité** | Contrastes AA, libellés de boutons explicites (« Valider le KYC », pas « OK »), focus visibles                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **Responsive**    | Back-office : sidebar → barre supérieure sur tablette ; espace client : mobile-first (Flutter) avec variante web                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Menus**         | Navigation **dynamique** filtrée par permissions ([actors.md](actors.md) §6) — un écran unique sert plusieurs rôles avec des données scopées                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
