# Analyse : ce qui fait un ERP de microfinance et de tontine compétitif, et écarts d'Asuka

Date : 28 novembre 2026. Base de comparaison : l'état d'Asuka décrit dans [recapitulatif-fonctions.md](recapitulatif-fonctions.md).

Objectif : identifier les grandes lignes d'un ERP de gestion de microfinance et de tontine, puis lister ce qui manque à Asuka pour être compétitif sur ce produit.

## 1. Méthode et limites

- Recherche web en mode standard sur six angles : cœur bancaire open source (Apache Fineract), SaaS bancaire (Mambu), guides de systèmes d'information pour IMF/SACCO (CGAP, Intelligrow), applications de tontine (apps mobiles), cadre réglementaire UMOA (BCEAO), intégration mobile money.
- Les sources sont majoritairement des **pages commerciales et des blogs d'éditeurs**. Les listes de fonctionnalités sont donc des affirmations de vendeurs, pas des preuves. Elles sont signalées comme telles.
- **Non vérifié** : les règles prudentielles précises et les formats de reporting des SFD (la recherche n'a pas trouvé les textes officiels). Les points réglementaires ci-dessous sont à confirmer auprès de la BCEAO et de la cellule de supervision nationale avant décision.
- Les documentations officielles des opérateurs mobile money (Wave, Orange Money, MTN MoMo) n'ont pas été consultées. Les détails techniques sont à valider auprès de chaque portail développeur.

## 2. Ce que couvre un ERP de microfinance

### 2.1 Socle fonctionnel

Le cœur bancaire open source Apache Fineract, né de l'initiative Mifos pour la microfinance, couvre la gestion des clients, des portefeuilles de prêts et d'épargne, la comptabilité intégrée en temps réel et le reporting ([Apache Fineract](https://fineract.apache.org/)). Ses listes de produits citent les prêts de groupe avec responsabilité solidaire, les prêts de groupe avec suivi individuel, les prêts avec garants, les échéanciers variables, les comptes d'épargne obligatoire et volontaire, les dépôts à terme et les dépôts récurrents. Ces listes proviennent de documents anciens : à confirmer sur la documentation 1.x ([présentation Mifos](https://cwiki-test.apache.org/confluence/x/JI-5E)).

Le guide technique du CGAP sur les systèmes d'information recommande une analyse structurée : besoins fonctionnels par produit, besoins opérationnels, spécifications techniques, puis priorisation ([CGAP, Technical Guide Information Systems, 2012](https://www.cgap.org/sites/default/files/CGAP-Technical-Guide-Information-Systems-Jan-2012.pdf)). C'est la référence la plus neutre trouvée. Il distingue le SI de microfinance (MIS, orienté reporting) du cœur bancaire (crédits et dépôts).

Les éditeurs de SaaS listent un référentiel client unique (profil, ménage, KYC, appartenance à un groupe, historique des relations), la gestion de groupe (formation, adhésion, demandes, remboursements, responsabilité solidaire), les feuilles de collecte pour saisir en masse les remboursements d'un groupe ou d'un centre, l'épargne planifiée et l'épargne de groupe, et les intégrations avec la banque mobile, les passerelles de paiement et la comptabilité ([Intelligrow, core banking for MFIs](https://intelligrow.co/blog/core-banking-for-mfis)). Ces points sont cohérents avec le CGAP mais viennent d'un éditeur.

Pour les SACCO (coopératives d'épargne et de crédit), un éditeur insiste sur une plateforme conçue pour le modèle coopératif plutôt qu'un outil générique ([Intelligrow, core banking for SACCOs](https://intelligrow.co/blog/core-banking-for-saccos)). Mambu cite des clients SACCO en Eswatini qui personnalisent produits de prêt et d'épargne par coopérative, avec des données comptables à jour ([Mambu, ESASCCO](https://mambu.com/en/customer/esascco)). Le détail des fonctions de groupe chez Mambu n'a pas pu être confirmé dans les résultats.

### 2.2 Tontine (ROSCA) : ce que proposent les applications

Les applications de tontine (tontine, susu, ajo, tanda) digitalisent les mêmes mécanismes. Les fonctions revenant le plus souvent sont :

- **Cotisations automatisées** selon un calendrier choisi par le groupe, avec rappels avant échéance ([Bloom Money](https://apps.apple.com/gb/app/bloom-money/id6443395719)). Prélèvement par débit bancaire ou carte ([The SUSU App](https://apps.apple.com/app/id6748971171)).
- **Ordre de versement figé dès le départ**, pour qu'il ne change pas en cours de cycle ([The SUSU App](https://apps.apple.com/app/id6748971171)). Calendrier de versement convenu à l'avance ([Bloom Money](https://apps.apple.com/gb/app/bloom-money/id6443395719)).
- **Versement retenu tant que tous n'ont pas cotisé** (cité pour l'application yaNkap dans les résultats de recherche ; la fiche précise n'a pas été ouverte).
- **Statuts de cotisation** : en attente, payée, en retard, manquée. Chaque cycle a un bénéficiaire désigné et une échéance. Un membre qui manque une cotisation ne reçoit pas son versement tant qu'il n'a pas rattrapé ; des pénalités de retard peuvent s'appliquer. (Source : article de conception cité par la recherche, sans lien retrouvé.)
- **Visibilité partagée** : chaque membre voit qui a payé ([The SUSU App](https://apps.apple.com/app/id6748971171)).
- Les statuts, le bénéficiaire par cycle et la suspension du versement viennent d'un article de conception cité par la recherche ; son lien n'a pas été retrouvé, donc ce point reste à confirmer.
- **Frais prélevés au versement**, détaillés avant l'opération ([The SUSU App](https://apps.apple.com/app/id6748971171)). Certaines apps dégressives : Joola prend 7 % au premier versement, 6 % au deuxième, 5 % au troisième ([Joola](https://apps.apple.com/us/app/joola-app/id1529772092?l=en)).
- **Score de participation** qui donne accès à des positions de versement plus avancées ([Tanda](https://apps.apple.com/us/app/mytanda/id6448814068)). Mécanisme à utiliser avec prudence : il crée un avantage pour les membres réguliers.

Ces apps sont grand public et leurs chiffres sont des affirmations commerciales. Elles montrent toutefois les attentes des utilisateurs : prélèvement automatique, rappel, transparence du calendrier et des frais.

### 2.3 Mobile money et paiements

Les points de consensus dans les sources :

- **Agrégateur ou connexion directe.** Un agrégateur (PayFonte, pawaPay, Fyatu, cités par la recherche) donne un point d'accès unique à plusieurs opérateurs, avec réconciliation centralisée. Un éditeur estime les frais des agrégateurs entre 1,5 et 3 % contre 1 à 2 % en connexion directe à Wave ([Kolonell, réconciliation mobile money](https://kolonell.com/en/blog/mobile-money-reconciliation-webhooks-erp-accra-2026)). Chiffres à vérifier contrat par contrat.
- **Webhooks de confirmation.** Un éditeur indique que Wave, MTN MoMo et Moov déclenchent un webhook à chaque paiement confirmé. Le règlement d'Orange Money peut avoir un décalage (T+2 indiqué) ([Kolonell](https://kolonell.com/en/blog/mobile-money-reconciliation-webhooks-erp-accra-2026)).
- **Piège de la réconciliation** : enregistrer le montant brut alors que l'opérateur ne verse que le net.
- **Remboursement de prêt par mobile money** : le module Mifos/Beyonic prévoit un type de transaction `LOAN_REPAYMENT` ([gist Mifos/Beyonic](https://gist.github.com/abdurraufahmad/3debae8c0d497edef83807d6927bb4cf)).
- **Standard** : la GSMA publie une spécification d'API mobile money harmonisée et un rapport sur les difficultés d'intégration ([GSMA, Mobile Money API Industry Report](https://www.gsma.com/mobilefordevelopment/wp-content/uploads/2020/03/Mobile-Money-API-Industry-Report-Towards-Seamless-Integrations-1.pdf)).
- **Échelle** : un chiffre relevé dans les résultats de recherche indique 1,3 milliard de dollars de microprêts décaissés par MTN au premier semestre 2025, soit environ 20 dollars par prêt ([TechCabal, MTN MoMo](https://techcabal.com/2025/10/13/mtn-momo-eyes-simpler-cross-border-payments-after-2-1bn-surge/) ; le chiffre exact n'a pas été vérifié dans cet article). Si l'ordre de grandeur se confirme, le ticket moyen est très petit et l'encaissement mobile devient central pour la clientèle de microfinance.

### 2.4 Cadre réglementaire UMOA (Sénégal inclus)

- Les SFD de l'UMOA sont suivis par la BCEAO, qui publie des indicateurs trimestriels et annuels du secteur ([BCEAO, indicateurs au 30 septembre 2025](https://www.bceao.int/sites/default/files/2026-02/Indicateurs%20au%2030%20septembre%202025.pdf)). Pour le Sénégal, une édition récente recense 128 SFD ([BCEAO, indicateurs au 31 décembre 2024](https://bceao.int/sites/default/files/inline-files/Principaux%20indicateurs%20des%20SFD%20au%2031%20d%C3%A9cembre%202024.pdf)).
- La loi sénégalaise sur la réglementation bancaire est désormais la loi n° 2025-03 du 19 février 2025. Les établissements de microfinance peuvent y exercer certaines opérations bancaires dans les limites de leur propre réglementation ([Chambers, Banking Regulation 2026, Sénégal](https://practiceguides.chambers.com/practice-guides/banking-regulation-2026/senegal)).
- Le recueil des textes applicables aux SFD de l'UMOA date de 2011 ([BCEAO, recueil des textes SFD](https://edenpub.bceao.int/sites/default/files/2017-11/-recueil-des-textes-legaux-et-reglementaires-regissant-les-sfd-de-lumoa.pdf)) : il est sans doute en partie dépassé.
- Un rapport du FMI (2022) relève que la supervision hors site doit être mise à jour et que le système de reporting gagnerait à être consolidé ([FMI, UMOA 2022](https://imf.org/-/media/Files/Publications/CR/2022/English/1WAUEA2022008.ashx)).
- En novembre 2026, la BCEAO a lancé un appel d'offres pour actualiser son guide de transformation institutionnelle des IMF de l'UMOA ([BCEAO, DP n° DP Z00 DBA 0150 2026](https://www.bceao.int/sites/default/files/2026-11/Demande-de-Propositions-No_DP_Z00_DBA_0150_2026.pdf)). Signe que le cadre évolue.

**Conséquence pour le produit** : le besoin principal est un reporting conforme aux indicateurs SFD (encours, portefeuille à risque, provisions, nombre de clients, épargne collectée), exportable, avec historique. Les formats exacts restent à obtenir auprès de la BCEAO.

## 3. Positionnement d'Asuka face au référentiel

Légende : **Présent** = fonction en place et testée ; **Partiel** = fonction présente avec limites connues ; **Absent** = non trouvé dans l'inventaire.

| Capacité attendue                                                           | Référence                      | Asuka         | Commentaire                                                 |
| --------------------------------------------------------------------------- | ------------------------------ | ------------- | ----------------------------------------------------------- |
| Référentiel client, KYC                                                     | CGAP, Intelligrow              | Partiel       | Pièces d'identité sans upload (A1)                          |
| Crédit individuel, échéancier, décision et décaissement à double validation | Fineract                       | Présent       | Contrôles OTP séparés, échéancier et calendrier             |
| Crédit de groupe, responsabilité solidaire                                  | Fineract, Intelligrow          | Partiel       | Groupes présents ; mécanisme solidaire et suivi à valider   |
| Feuille de collecte de groupe (saisie en masse)                             | Intelligrow                    | Absent        | Non identifié dans l'inventaire                             |
| Calcul de TEG et intérêts d'abord                                           | Pratique usuelle               | Partiel       | TEG 13 % pour 24 % (A10), répartition des paiements (A13)   |
| Épargne à vue et à terme                                                    | Fineract                       | Partiel       | Dépôts, retraits, intérêts ; pas de dépôt à terme identifié |
| Épargne programmée (versements réguliers)                                   | CGAP, Fineract                 | Absent        | —                                                           |
| Épargne de groupe                                                           | CGAP                           | Absent        | —                                                           |
| Tontine : calendrier, sessions, calendrier                                  | Apps tontine                   | Présent       | Sessions et calendrier ; compte 418000                      |
| Tontine : statuts de cotisation, pénalités, suspension du versement         | Apps tontine                   | À vérifier    | Non identifié dans l'inventaire                             |
| Tontine : autogestion par les membres                                       | Apps tontine                   | Absent        | Gestion réservée au personnel                               |
| Recouvrement, relances, moratoires                                          | Intelligrow                    | Présent       | Jobs quotidiens, campagnes                                  |
| Provisions                                                                  | Pratique usuelle               | Présent       | Job mensuel ; méthode à valider                             |
| Garanties et garants                                                        | Fineract                       | Absent        | —                                                           |
| Assurance crédit ou décès                                                   | Pratique usuelle               | Absent        | —                                                           |
| Mobile money : encaissement et décaissement                                 | GSMA, agrégateurs              | Absent (flux) | Fournisseurs référencés, aucun flux                         |
| Webhooks de confirmation et réconciliation                                  | Kolonell                       | Absent        | —                                                           |
| Virements entre comptes                                                     | Fineract                       | Absent        | —                                                           |
| Caisse : ouverture, clôture, fonds                                          | Pratique usuelle               | Partiel       | Solde affiché à corriger (A15)                              |
| Comptabilité SYSCOHADA                                                      | Pratique UMOA                  | Présent       | Écritures automatiques                                      |
| Reporting SFD (BCEAO)                                                       | BCEAO                          | Partiel       | Reporting présent, conformité à valider                     |
| Portail client, consultation                                                | Intelligrow                    | Présent       | Encours à corriger (A14)                                    |
| Portail client, demande de crédit et paiement                               | Pratique courante              | Absent        | —                                                           |
| Rôles comité de crédit et risques                                           | Pratique usuelle               | Absent        | A5                                                          |
| Versions de produit utilisées dans le calcul                                | Fineract (produits versionnés) | Partiel       | Stockées, non utilisées dans le calcul                      |
| Console multi-établissements                                                | SaaS                           | Absent        | `/pf` non livré                                             |
| Audit des actions                                                           | Pratique usuelle               | Présent       | Journal, soft delete                                        |

## 4. Points qui manquent pour être compétitif

Priorisation : **P1** = bloque une utilisation réelle ou un contrôle réglementaire ; **P2** = différencie fortement sur le marché ; **P3** = confort ou extension.

### P1 : à traiter avant tout déploiement client

1. **Corriger les anomalies de recette** : A1 (pièces), A10 (TEG), A13 (répartition des paiements), A14 (encours portail), A15 (solde de caisse). Sans cela, les chiffres affichés aux clients et au régulateur sont faux.
2. **Reporting SFD conforme BCEAO** : indicateurs trimestriels et annuels, exports, historique. Préalable : obtenir le référentiel de reporting auprès de la BCEAO.
3. **Mobile money, encaissement** : au moins un agrégateur ou une connexion directe (Wave ou Orange Money, selon la clientèle), avec webhook de confirmation, file de réconciliation et règle sur le net/brut.
4. **Rôles comité de crédit et risques** (A5) et séparation instruction / décision, pour répondre aux exigences de gouvernance.
5. **Feuille de collecte de groupe** : saisie en masse des remboursements par groupe, indispensable au crédit solidaire.

### P2 : différenciation

6. **Épargne programmée et épargne de groupe** : plan d'épargne à versements réguliers, prélèvement automatique, échéancier.
7. **Tontine : règles de cycle** : statuts de cotisation (en attente, payée, en retard, manquée), suspension du versement en cas de retard, pénalités paramétrables, frais dégressifs ou fixes, ordre de passage figé et historique.
8. **Tontine : autogestion** par les membres (consultation, paiement mobile, rappels) pour réduire la charge de l'animateur.
9. **Portail client complet** : demande de crédit en ligne, paiement mobile money, relevé téléchargeable, notifications SMS.
10. **Garanties et garants** : suivi des garanties (biens, épargne bloquée, garants) avec couverture du prêt.
11. **Versions de produit** utilisées réellement dans le calcul (taux, frais, échéanciers), pour traiter les changements de conditions sans casser les contrats existants.
12. **Notifications réelles** : branchement effectif de SMS (`SMS_GW`) et e-mail (`EMAIL_SMTP`), avec modèles et journal d'envoi.

### P3 : extensions

13. **Assurance** crédit et décès, avec prime intégrée au décaissement.
14. **Virements** entre comptes et vers d'autres établissements.
15. **Multi-établissements SaaS** : une base par IMF, registre et création d'établissement (décidé dans [ADR-008](adr/ADR-008.md)). La console `/pf` n'est pas prévue dans la phase de démarrage.
16. **Intégration comptable export** (fichiers FEC ou équivalent) pour les cabinets d'expertise.
17. **Application client mobile** complète (aujourd'hui `mobile_client` couvre tableau de bord, paiement et synchronisation).
18. **Synchronisation hors ligne** étendue aux tontines et à l'épargne (aujourd'hui centrée sur l'agent de terrain).

## 5. Ce qu'il faut retenir

- Asuka couvre déjà le cœur : clients, crédit individuel à double validation, épargne, tontines avec calendrier, recouvrement, comptabilité SYSCOHADA, audit, multi-structure. C'est une base solide pour un ERP de microfinance.
- Les écarts majeurs sont : **l'encaissement mobile réel**, **le reporting BCEAO**, **le crédit de groupe opérationnel** (feuille de collecte, responsabilité solidaire), **l'épargne programmée** et **les règles de tontine en autonomie**.
- Les anomalies de recette sont à traiter en priorité, car elles touchent des chiffres présentés aux clients et à la direction.

## 6. Points à valider avant de décider

- Le référentiel exact de reporting SFD et les seuils prudentiels applicables au Sénégal (BCEAO, cellule de supervision).
- Les opérateurs à privilégier selon la clientèle cible (Wave, Orange Money, MTN MoMo) et le choix agrégateur ou direct.
- La politique de pénalités et de suspension des versements en tontine : elle doit être décidée par les utilisateurs de tontine, pas par le produit seul.
- La règle de frais dégressifs ou de score de participation : à valider juridiquement, car elle crée des avantages entre membres.

## 7. Sources

Fonctionnalités et cœur bancaire :

- [Apache Fineract](https://fineract.apache.org/)
- [Présentation Mifos / Fineract](https://cwiki-test.apache.org/confluence/x/JI-5E)
- [Mambu, clients et cas d'usage](https://mambu.com/en/customer/renmoney)
- [Mambu, ESASCCO](https://mambu.com/en/customer/esascco)

Guides de système d'information :

- [CGAP, Technical Guide Information Systems (2012)](https://www.cgap.org/sites/default/files/CGAP-Technical-Guide-Information-Systems-Jan-2012.pdf)
- [Intelligrow, core banking for MFIs](https://intelligrow.co/blog/core-banking-for-mfis)
- [Intelligrow, core banking for SACCOs](https://intelligrow.co/blog/core-banking-for-saccos)

Tontine :

- [Bloom Money](https://apps.apple.com/gb/app/bloom-money/id6443395719)
- [The SUSU App](https://apps.apple.com/app/id6748971171)
- [Joola](https://apps.apple.com/us/app/joola-app/id1529772092?l=en)
- [Tanda](https://apps.apple.com/us/app/mytanda/id6448814068)
- [yaNkap](https://apps.apple.com/app/id6754392382)

Mobile money :

- [Kolonell, réconciliation mobile money et webhooks] (blog d'éditeur, à traiter comme indicatif)(https://kolonell.com/en/blog/mobile-money-reconciliation-webhooks-erp-accra-2026)
- [GSMA, Mobile Money API Industry Report](https://www.gsma.com/mobilefordevelopment/wp-content/uploads/2020/03/Mobile-Money-API-Industry-Report-Towards-Seamless-Integrations-1.pdf)
- [gist Mifos/Beyonic](https://gist.github.com/abdurraufahmad/3debae8c0d497edef83807d6927bb4cf)
- [TechCabal, MTN MoMo](https://techcabal.com/2025/10/13/mtn-momo-eyes-simpler-cross-border-payments-after-2-1bn-surge/)

Réglementation UMOA et Sénégal :

- [BCEAO, indicateurs des SFD au 30 septembre 2025](https://www.bceao.int/sites/default/files/2026-02/Indicateurs%20au%2030%20septembre%202025.pdf)
- [BCEAO, principaux indicateurs des SFD au 31 décembre 2024](https://bceao.int/sites/default/files/inline-files/Principaux%20indicateurs%20des%20SFD%20au%2031%20d%C3%A9cembre%202024.pdf)
- [BCEAO, recueil des textes SFD (édition 2011)](https://edenpub.bceao.int/sites/default/files/2017-11/-recueil-des-textes-legaux-et-reglementaires-regissant-les-sfd-de-lumoa.pdf)
- [Chambers, Banking Regulation 2026, Sénégal](https://practiceguides.chambers.com/practice-guides/banking-regulation-2026/senegal)
- [FMI, UMOA 2022](https://imf.org/-/media/Files/Publications/CR/2022/English/1WAUEA2022008.ashx)
- [BCEAO, appel d'offres guide de transformation institutionnelle (2026)](https://www.bceao.int/sites/default/files/2026-11/Demande-de-Propositions-No_DP_Z00_DBA_0150_2026.pdf)
