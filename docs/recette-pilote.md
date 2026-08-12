# Recette pilote (SP9-T2)

> Livrable du **Sprint 9** : recette terrain avec le 1ᵉʳ opérateur pilote — jeu de
> données réaliste (seed 0005), formation, scénarios de bout en bout, gestion
> des anomalies et sign-off du **DoD MVP** (une IMF opérationnelle sur crédit
> individuel, épargne, caisse et remboursements).

## 1. Objectif & périmètre

- **Objectif** : le pilote utilise le MVP sur son **cœur de métier** pendant une
  période d'observation (2 à 4 semaines) avant le passage en production v1-pilote.
- **Périmètre** : clients & KYC, demandes de crédit → évaluation → comité →
  octroi → décaissement, caisse (opérations, plafond, clôture), remboursements
  (guichet + mobile money), recouvrement (escalade des impayés), épargne.
- **Hors périmètre (v2)** : comptabilité complète (sprint 10–11), intégrations
  mobile money en production (sprint 17), espace client avancé.

## 2. Préparation de l'environnement de recette

### 2.1 Base de données

```bash
# Base locale (ou staging) : migrations + seeds (dont le jeu de données pilote)
yarn workspace @repo/database migrate
yarn workspace @repo/database seed   # 0001 → 0005 (PILOT1 créé)
```

Le seed `0005_pilot_demo.sql` crée le tenant **PILOT1 — IMF Soleil Microfinance**
avec : 3 structures (Siège + Agence Dakar + Agence Thiès), 7 utilisateurs,
produits MCI & Épargne, 7 clients (4 KYC validés), 3 contrats (actif / impayé /
soldé), 1 dossier en recouvrement, 2 comptes épargne, 3 caisses et des
opérations du jour.

### 2.2 Environnement applicatif

| Variable        | Valeur (recette)                  | Rôle                                  |
| --------------- | --------------------------------- | ------------------------------------- |
| `DATABASE_URL`  | `postgres://…/asuka`              | Connexion API                         |
| `CORS_ORIGINS`  | `https://recette.soleil.imf`      | Origines autorisées (hardening SP9-T1) |
| `METRICS_TOKEN` | jeton secret                      | Protection de `/metrics` (SP9-T3)     |
| `PORT`          | `4000`                            | API                                   |

### 2.3 Comptes de démonstration

| Rôle             | Identifiant           | Mot de passe      |
| ---------------- | --------------------- | ----------------- |
| Directeur général | `dg@soleil.imf`       | `Soleil2026!DG`   |
| Comptable        | `comptable@soleil.imf`| `Asuka2026!Pilote` |
| Caissier Siège   | `caissier@soleil.imf` | `Asuka2026!Pilote` |
| Caissier Dakar   | `caissier.dakar@soleil.imf` | `Asuka2026!Pilote` |
| Agent de crédit  | `agent@soleil.imf`    | `Asuka2026!Pilote` |
| Agent Thiès      | `agent.thies@soleil.imf` | `Asuka2026!Pilote` |
| Recouvrement     | `recouvrement@soleil.imf` | `Asuka2026!Pilote` |

> ⚠️ À changer dès la première connexion. En recette, l'OTP SMS est **simulé** :
> le code est visible dans les logs de l'API (ou contournable via les comptes de
> test selon la config d'environnement).

## 3. Scénarios de recette (bout en bout)

Chaque scénario est validé par un rôle précis. **Critère** : l'opération se
termine sans erreur et produit les traces attendues (audit, reçu, notification).

### S1 — Parcours client complet (agent de crédit + DG)
1. Inscrire un nouveau prospect (Cheikh Fall) et soumettre sa pièce CNI ;
2. Valider le KYC en tant que DG (vérification CNI, contrôle gel des avoirs) ;
3. Simuler un crédit (montant/durée → échéancier proposé) ;
4. Soumettre la demande avec consentement signé ;
5. Évaluer le dossier (5 C indicatifs, jamais bloquants) ;
6. Voter en comité, puis **décision à double validation** (2 personnes + OTP) ;
7. Octroyer le contrat (échéancier généré) et **décaisser au guichet**.

### S2 — Encaissements & caisse (caissier)
1. Ouvrir la caisse du jour (fonds initial) ;
2. Encaisser l'échéance d'Awa Ndiaye (contrat PILOT1-000001) au guichet —
   contrôle du reçu numéroté et de l'imputation sur la bonne échéance ;
3. Déposer une épargne sur le compte d'Awa (reçu) ;
4. Simuler une opération **au-delà du plafond** → statut « en attente de double
   validation », validation par une 2ᵉ personne + OTP ;
5. **Clôturer la caisse** : comptage des coupures vs solde théorique, écart nul →
   PV validé par le superviseur (+ OTP). En cas d'écart, procédure de contrôle.

### S3 — Remboursement mobile money (caissier / client)
1. Encaisser un remboursement par **mobile money** (Ibrahima Sow — contrat
   PILOT1-000002) : vérifier le rapprochement et l'imputation sur l'échéance
   impayée ;
2. Tester un **trop-perçu** (montant > échéance) → allocation sur les échéances
   suivantes ;
3. Simuler un **remboursement anticipé** (devis du solde restant, régularisation).

### S4 — Recouvrement & escalade (agent de recouvrement + DG)
1. Consulter la file des impayés (l'échéance du 10/07 du contrat PILOT1-000002
   est en retard de 33 jours — statut « douteuse », prochaine action contentieux) ;
2. Exécuter une relance (appel) — action tracée avec résultat ;
3. Vérifier que le score de recouvrement est **indicatif** (aucun blocage
   automatique) ;
4. Déclencher le dossier de contentieux (action J+30) et le tracer.

### S5 — Tableau de bord DG (DG)
1. Consulter les indicateurs (encours, PAR 30, taux de recouvrement, caisses) ;
2. Exporter un état (CSV) et vérifier la trace d'audit de l'export ;
3. Contrôler la **clôture de la veille** (PV signés, écarts éventuels).

### S6 — Surveillance technique (admin)
1. Vérifier `/health` et `/api/v1/health/db` ;
2. Vérifier `/metrics` (avec `METRICS_TOKEN`) : `http_requests_total`,
   `http_request_duration_seconds`, `db_pool_total` ;
3. Vérifier les **logs structurés JSON** (une ligne par requête, `requestId`
   corrélé à la réponse `X-Request-Id`) ;
4. Tester le **rate limiting** (600 req/min global, 10/min sur login/OTP).

## 4. Formation

| Atelier        | Public                | Durée | Contenu                                                              |
| -------------- | --------------------- | ----- | -------------------------------------------------------------------- |
| A1 — Socle     | Tous                  | 2 h   | Connexion, profil, menu dynamique, principe des permissions           |
| A2 — Client    | Agents + caissiers    | 3 h   | Inscription, KYC, dossier client, pièces                              |
| A3 — Crédit    | Agents + comité + DG  | 3 h   | Simulation → évaluation → comité → décision → octroi → décaissement   |
| A4 — Caisse    | Caissiers + comptable | 3 h   | Opérations, plafonds, double validation, clôture, écarts              |
| A5 — Remb.     | Caissiers + recouvr.  | 2 h   | Encaissements, mobile money, anticipation, relances, escalade         |
| A6 — Pilotage  | DG + comptable        | 1 h   | Tableau de bord, exports, revue d'audit                               |

Supports : ce runbook + la démo naviguée sur le jeu de données du seed 0005
(chaque atelier reprend les scénarios de la §3 correspondants).

## 5. Gestion des anomalies

| Priorité | Définition                                          | Délai de traitement | Canal                       |
| -------- | --------------------------------------------------- | ------------------- | --------------------------- |
| **P0**   | Indisponibilité, perte de données, écriture fausse  | Immédiat            | Téléphone + ticket          |
| **P1**   | Fonction bloquante du cœur de métier                | 1 jour ouvré        | Ticket + téléphone          |
| **P2**   | Défaut contournable, erreur d'affichage             | 2–3 jours           | Ticket                      |
| **P3**   | Amélioration, cosmétique                            | Backlog             | Ticket / note               |

Tout défaut est **rejouable** (scénario + captures) et rattaché à un numéro de
recette. Les corrections P0/P1 suspendent la recette jusqu'à validation du
correctif en staging.

## 6. Checklist de recette (à cocher par rôle)

- [ ] S1 : prospect → KYC → simulation → demande → comité → octroi → décaissement
- [ ] S2 : ouverture caisse, encaissement avec reçu, dépôt épargne, plafond →
      double validation, clôture avec PV
- [ ] S3 : remboursement mobile money, trop-perçu, anticipation
- [ ] S4 : file des impayés, relance tracée, escalade contentieux
- [ ] S5 : tableau de bord DG, export audité
- [ ] S6 : health, metrics, logs JSON, rate limiting
- [ ] Aucun P0/P1 ouvert
- [ ] Périmètre MVP validé sur le cœur de métier (crédit individuel, épargne,
      caisse, remboursements)
- [ ] Sauvegardes actives + test de restauration en staging (SP9-T3)
- [ ] Dashboard ops actif (SP9-T3)

## 7. Sign-off

| Rôle            | Nom    | Date       | Signature |
| --------------- | ------ | ---------- | --------- |
| DG opérateur    |        |            |           |
| Responsable produit |     |            |           |
| Support technique |     |            |           |

> Le sign-off ouvre la **mise en production v1-pilote** (voir
> [deployment.md](deployment.md) §6) et la période d'observation avec monitoring
> actif ([monitoring-sla.md](monitoring-sla.md)).
