# Modèle de données — Schéma PostgreSQL

## 1. Objectif

Ce document **fige le schéma de base de données PostgreSQL** (entités, relations,
clés, index, contraintes) qui implémente les 112 user stories
([client](user-stories.md), [back-office](user-stories-backoffice.md),
[plateforme](user-stories-platform.md)) et les 79 écrans
([screens.md](screens.md)). Il détaille et complète la vue préliminaire du
[Glossaire](glossary.md) §8.

> ⚠️ Ce schéma est une **cible de conception v1** : il sera raffiné au sprint 0
> (migrations Prisma/Drizzle, index de performance, jeux de test). Les types SQL
> sont **PostgreSQL 16** (voir [architecture.md](architecture.md) §7).

## 2. Principes de conception

| #   | Principe                         | Application                                                                                                                                                                                                                                                                             |
| --- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Multi-tenant : base partagée** | Une seule base ; **toutes les tables racines** portent `tenant_id` (les tables enfants l'héritent par chaîne FK ; dénormalisation recommandée pour le RLS — §13). Isolation logique stricte — [multi-tenant.md](multi-tenant.md) §7.1. Bascule possible vers base dédiée (US-P-27, v2). |
| 2   | **Scopage par structure**        | Les entités clients/contrats/caisses portent `structure_id` (siège / agence / point de service) — scopage par entité ([actors.md](actors.md) §2).                                                                                                                                       |
| 3   | **Montants en NUMERIC**          | Tous les montants : `NUMERIC(19,2)` — jamais de `FLOAT` (argent). Devise stockée par opération (`currency`).                                                                                                                                                                            |
| 4   | **Identifiants UUID**            | Clés primaires `UUID` (v4). Les identifiants métier (n° contrat, n° reçu, n° compte) sont des **séquences distinctes** par tenant.                                                                                                                                                      |
| 5   | **Audit trail inmodifiable**     | Table `audit_log` en écriture seule ([security.md](security.md) §3). Aucune suppression physique sur les données financières (soft delete).                                                                                                                                             |
| 6   | **Champs système**               | `created_at`, `updated_at` (`timestamptz`), `created_by`, `updated_by` (FK `users`), `deleted_at` (soft delete) sur toutes les tables métier.                                                                                                                                           |
| 7   | **Contraintes métier en base**   | CHECK pour les invariants (montants ≥ 0, équilibre des écritures), UNIQUE pour les numérotations, FK avec `ON DELETE RESTRICT`.                                                                                                                                                         |
| 8   | **États par statut**             | Les cycles de vie (contrat, dossier, caisse, écriture) sont modélisés par un champ `status` + `status_history` (traçabilité des transitions).                                                                                                                                           |
| 9   | **Enums PostgreSQL**             | Types `ENUM` pour les valeurs stables (type d'opération, statut…) ; `TEXT` + CHECK pour les valeurs configurables par opérateur.                                                                                                                                                        |
| 10  | **Hors-ligne (mobile agent)**    | Les opérations hors-ligne sont identifiées par un `client_uuid` (idempotence) et passent par `sync_queue` ([integrations.md](integrations.md) §2.3).                                                                                                                                    |
| 11  | **Versionnage des produits**     | Les contrats conservent une **copie des paramètres** du produit au moment de la souscription ([products.md](products.md) §7).                                                                                                                                                           |
| 12  | **Horodatage / traçabilité**     | Chaque opération sensible enregistre `approved_by` (2ᵉ personne) et `otp_verified_at` (décision [security.md](security.md) §8.1).                                                                                                                                                       |

### 2.1 Conventions de nommage

- Tables au **pluriel** : `clients`, `contracts`, `cash_operations` ;
- Clés étrangères : `<table>_id` (ex. `contract_id`) ; clés primaires : `id` ;
- Colonnes de type enum : suffixe `_type` ou `_status` ;
- Colonnes monétaires : `amount`, `balance`, `principal`, `interest` (+ `_currency`) ;
- Index : `idx_<table>_<colonne(s)>`.

## 3. Vue d'ensemble (diagramme ER)

```
tenants ──┬── structures ──────┬── cash_registers ──┬── cash_operations ──┐
          │                    │                    │                     │
          │                    ├── users ──┬── roles                    │
          │                    │           ├── user_groups              │
          │                    │           └── user_delegations         │
          │                    │                                        │
          │                    ├── campaigns ── campaign_targets        │
          │                    │                                        │
          │                    └── savings_accounts ── savings_transactions │
          │                                                            │
          ├── products ────────┬── product_fees                        │
          │                    └── product_parameters                  │
          │                                                            │
          ├── prospects ───────┴── clients ────────┬── client_documents │
          │      │                                 ├── kyc_checks       │
          │      └── loan_applications ──┬── committee_votes           │
          │                              └── application_decisions      │
          │                                                            │
          ├── contracts ────┬── loan_schedules ───┬── installments      │
          │                 │                     ├── repayments        │
          │                 ├── guarantees                            │
          │                 ├── solidary_groups ── group_members        │
          │                 ├── tontines ──── tontine_sessions ──┐      │
          │                 │                   └─ tontine_contributions│
          │                 ├── tontine_members                         │
          │                 ├── insurances (assurance crédit)           │
          │                 └── reschedulings (rééchelonnement)         │
          │                                                            │
          ├── chart_accounts ── journal_entries ── journal_lines ──┐    │
          │                     (contre-passations, provisions)    │    │
          │                     fixed_assets · accounting_periods  │    │
          │                                                            │
          ├── arrears ── collection_actions ── litigation_cases ──┐    │
          │              (rééchelonnements, radiations, garanties) │    │
          │                                                            │
          ├── notifications · notification_templates · deliveries      │
          ├── aml_alerts · sanctioned_persons · aml_declarations       │
          ├── report_definitions · report_runs                        │
          └── audit_log · sync_queue · otp_codes · feature_flags       │
                                                                        ▼
                                        ┌──────────────────────────────┐
                                        │  journal_lines (comptabilité) │
                                        │  ← générées par les opérations│
                                        └──────────────────────────────┘
```

> Chaque ligne pointillée `──┴──` indique une relation **1‑N**. Toutes les tables
> métier portent `tenant_id` (omis sur le diagramme pour la lisibilité).

## 4. Domaine 1 — Plateforme & tenancy

### 4.1 `tenants` (opérateurs / IMF)

| Colonne         | Type         | Contraintes / notes                                                                                   |
| --------------- | ------------ | ----------------------------------------------------------------------------------------------------- |
| `id`            | UUID         | PK                                                                                                    |
| `code`          | VARCHAR(20)  | UNIQUE — code court de l'opérateur                                                                    |
| `name`          | VARCHAR(120) | NOT NULL — nom légal                                                                                  |
| `country`       | CHAR(2)      | NOT NULL — ISO 3166                                                                                   |
| `base_currency` | CHAR(3)      | NOT NULL — devise fonctionnelle                                                                       |
| `status`        | ENUM         | `essai` / `actif` / `suspendu` / `sortie` (US-P-22)                                                   |
| `config`        | JSONB        | Branding, langues, seuils, feature flags, **état du wizard d'onboarding** (US-P-02, US-P-13, US-P-14) |
| `created_at`…   | timestamptz  | Champs système                                                                                        |

> **Stories** : US-P-01, US-P-03, US-P-11, US-P-22, US-P-25.

### 4.2 `tenant_feature_flags`

| Colonne      | Type        | Notes                                            |
| ------------ | ----------- | ------------------------------------------------ |
| `id`         | UUID        | PK                                               |
| `tenant_id`  | UUID        | FK → `tenants`                                   |
| `flag_key`   | VARCHAR(80) | UNIQUE (tenant_id, flag_key)                     |
| `enabled`    | BOOLEAN     | Décision [multi-tenant.md](multi-tenant.md) §7.4 |
| `updated_by` | UUID        | FK → `users` — tracé (US-P-17)                   |

### 4.3 `billing_invoices` & `billing_line_items`

| Table                | Colonnes clés                                                                                                                       |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `billing_invoices`   | `id`, `tenant_id`, `period` (mois), `status` (émise/payée/partielle), `amount`, `amount_paid` — US-P-19, US-P-21                    |
| `billing_line_items` | `invoice_id` FK, `type` (abonnement / SMS / transactions), `qty`, `unit_price`, `amount`, `structure_id` (SMS par agence) — US-P-20 |

### 4.4 `otp_codes`

| Colonne       | Type        | Notes                                                 |
| ------------- | ----------- | ----------------------------------------------------- |
| `id`          | UUID        | PK                                                    |
| `user_id`     | UUID        | FK → `users` (ou client)                              |
| `purpose`     | VARCHAR(40) | `décaissement`, `clôture_écart`, `modif_coordonnées`… |
| `code_hash`   | VARCHAR(64) | Hash du code (jamais en clair)                        |
| `expires_at`  | timestamptz | NOT NULL                                              |
| `verified_at` | timestamptz | NULL jusqu'à vérification                             |
| `attempts`    | SMALLINT    | Limite d'essais                                       |

> **Stories** : toutes les actions sensibles — décision [security.md](security.md) §8.1.

---

## 5. Domaine 2 — Organisation & accès

### 5.1 `structures` (siège / agence / point de service)

| Colonne     | Type         | Notes                                               |
| ----------- | ------------ | --------------------------------------------------- |
| `id`        | UUID         | PK                                                  |
| `tenant_id` | UUID         | FK → `tenants`                                      |
| `parent_id` | UUID         | FK → `structures` (NULL pour le siège) — hiérarchie |
| `type`      | ENUM         | `siège` / `agence` / `point_de_service`             |
| `name`      | VARCHAR(120) | NOT NULL                                            |
| `zone`      | VARCHAR(80)  | Zone de rattachement (agence par zone — US-C-04)    |

> **Stories** : US-P-04 (structure), scopage [actors.md](actors.md) §2.

### 5.2 `users`

| Colonne         | Type         | Notes                                                         |
| --------------- | ------------ | ------------------------------------------------------------- |
| `id`            | UUID         | PK                                                            |
| `tenant_id`     | UUID         | FK → `tenants` (NULL pour super admin plateforme)             |
| `structure_id`  | UUID         | FK → `structures` — entité de rattachement unique             |
| `level`         | ENUM         | `plateforme` / `opérateur` / `organisation` / `client`        |
| `email`         | VARCHAR(160) | UNIQUE (tenant_id, email) — comptes plateforme : scope global |
| `phone`         | VARCHAR(20)  | UNIQUE (tenant_id, phone) — comptes plateforme : scope global |
| `password_hash` | VARCHAR(255) | NOT NULL                                                      |
| `status`        | ENUM         | `actif` / `désactivé` / `suspendu`                            |
| `mfa_enabled`   | BOOLEAN      | Par défaut true pour les rôles sensibles                      |

> **Stories** : US-P-12 (utilisateurs, validation hiérarchique), US-P-09 (création initiale).

### 5.3 `roles`, `role_permissions`, `permission_groups`, `user_groups`

| Table               | Colonnes clés                                                                                                                                        |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `roles`             | `id`, `tenant_id`, `code`, `name`, `is_template` (profils pré-configurés — US-P-05), `parent_id` (héritage)                                          |
| `role_permissions`  | `role_id` FK, `module` (VARCHAR), `action` (lire/créer/modifier/supprimer/approuver/exécuter/exporter/configurer) — UNIQUE (role_id, module, action) |
| `permission_groups` | `id`, `tenant_id`, `name` (ex. « Guichet », « Comité de crédit » — [actors.md](actors.md) §4.2)                                                      |
| `user_groups`       | `user_id` FK, `group_id` FK — UNIQUE (user_id, group_id)                                                                                             |

> La mécanique d'évaluation (rôles + groupes + permissions directes) est dans
> [actors.md](actors.md) §5.3. **Stories** : US-P-05, US-P-12.

### 5.4 `user_delegations`

| Colonne      | Type        | Notes            |
| ------------ | ----------- | ---------------- |
| `id`         | UUID        | PK               |
| `grantor_id` | UUID        | FK → `users`     |
| `grantee_id` | UUID        | FK → `users`     |
| `starts_at`  | timestamptz | NOT NULL         |
| `ends_at`    | timestamptz | NOT NULL         |
| `revoked_at` | timestamptz | NULL — révocable |

> Décision [actors.md](actors.md) §9.2 — délégation temporaire tracée.

---

## 6. Domaine 3 — Clients & parcours

### 6.1 `prospects` → `clients`

| Colonne                    | Type         | Notes                                                                                                   |
| -------------------------- | ------------ | ------------------------------------------------------------------------------------------------------- |
| `id`                       | UUID         | PK                                                                                                      |
| `tenant_id`                | UUID         | FK → `tenants`                                                                                          |
| `structure_id`             | UUID         | FK → `structures` — agence par zone (US-C-04)                                                           |
| `type`                     | ENUM         | `personne_physique` / `personne_morale`                                                                 |
| `first_name` / `last_name` | VARCHAR      | Nom (ou raison sociale)                                                                                 |
| `phone`                    | VARCHAR(20)  | UNIQUE par tenant                                                                                       |
| `email`                    | VARCHAR(160) |                                                                                                         |
| `status`                   | ENUM         | `prospect` / `prospect_qualifié` / `client` / `clôturé` / `refusé` (US-C-01, US-C-05, US-C-07, US-C-44) |
| `kyc_status`               | ENUM         | `à_valider` / `validé` / `pièces_demandées` / `bloqué` (US-C-05 → 07)                                   |
| `kyc_validated_at`         | timestamptz  | Date de validation KYC                                                                                  |
| `aml_checked_at`           | timestamptz  | Dernier contrôle gel des avoirs (US-C-03)                                                               |
| `relationship_end`         | DATE         | Fin de relation (purge KYC 5 ans — US-C-44)                                                             |

> Les pièces KYC sont conservées **5 ans après la fin de relation** puis purgées
> (décision [security.md](security.md) §8.3).

### 6.2 `client_documents`

| Colonne         | Type         | Notes                                                          |
| --------------- | ------------ | -------------------------------------------------------------- |
| `id`            | UUID         | PK                                                             |
| `client_id`     | UUID         | FK → `clients`                                                 |
| `document_type` | ENUM         | `cni`, `passeport`, `justificatif_revenus`, `contrat`, `reçu`… |
| `storage_ref`   | VARCHAR(255) | Référence du fichier (S3/stockage chiffré)                     |
| `ocr_data`      | JSONB        | Données OCR extraites (US-C-02, US-C-05)                       |
| `valid_until`   | DATE         | Expiration (blocage si expirée — US-C-06, US-C-13)             |
| `status`        | ENUM         | `à_vérifier` / `valide` / `illisible` / `expiré`               |

> **Stories** : US-C-02, US-C-05, US-C-06, US-C-14, US-C-24.

### 6.3 `kyc_checks`

| Colonne       | Type        | Notes                                        |
| ------------- | ----------- | -------------------------------------------- |
| `id`          | UUID        | PK                                           |
| `client_id`   | UUID        | FK → `clients`                               |
| `checked_by`  | UUID        | FK → `users`                                 |
| `decision`    | ENUM        | `validé` / `refusé` / `pièces_demandées`     |
| `motif`       | TEXT        | Motif du refus (tracé, opposable — US-C-07)  |
| `aml_status`  | ENUM        | `ok` / `gel` / `vigilance_renforcée` / `ppe` |
| `decision_at` | timestamptz | NOT NULL                                     |

### 6.4 `campaigns` & `campaign_targets`

| Table              | Colonnes clés                                                                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `campaigns`        | `id`, `tenant_id`, `name`, `zone`, `starts_at`, `ends_at`, `status`                                                                                           |
| `campaign_targets` | `campaign_id` FK, `structure_id` FK, `agent_id` FK, `objective` (int), `achieved` (int) — objectifs par agent ([client-lifecycle.md](client-lifecycle.md) §2) |

### 6.5 `loan_applications`

| Colonne             | Type          | Notes                                                                                                         |
| ------------------- | ------------- | ------------------------------------------------------------------------------------------------------------- |
| `id`                | UUID          | PK                                                                                                            |
| `client_id`         | UUID          | FK → `clients`                                                                                                |
| `product_id`        | UUID          | FK → `products`                                                                                               |
| `amount_requested`  | NUMERIC(19,2) | Montant demandé                                                                                               |
| `duration`          | SMALLINT      | Mois (ou périodes)                                                                                            |
| `status`            | ENUM          | `brouillon` / `soumise` / `en_évaluation` / `en_comité` / `approuvée` / `refusée` / `compléments` / `annulée` |
| `pre_qualification` | JSONB         | RND, endettement — **indicatif** (US-C-15, US-C-19)                                                           |
| `submitted_at`      | timestamptz   |                                                                                                               |
| `consent_version`   | VARCHAR(20)   | Version du contrat acceptée (US-C-16)                                                                         |
| `consent_at`        | timestamptz   | Horodatage du consentement — tracé                                                                            |

> **Stories** : US-C-13 → 17, US-C-19 → 22.

### 6.6 `committee_votes` & `application_decisions`

| Table                   | Colonnes clés                                                                                                              |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `committee_votes`       | `application_id` FK, `voter_id` FK, `vote` (`pour`/`contre`/`abstention`), `comment`, `voted_at` — US-C-21                 |
| `application_decisions` | `application_id` FK, `decided_by` FK, `approved_by` FK (2ᵉ personne, US-C-20), `otp_verified_at`, `decision`, `decided_at` |

### 6.7 `complaints` (réclamations)

| Colonne               | Type         | Notes                                                |
| --------------------- | ------------ | ---------------------------------------------------- |
| `id`                  | UUID         | PK                                                   |
| `client_id`           | UUID         | FK → `clients`                                       |
| `subject`             | VARCHAR(120) |                                                      |
| `status`              | ENUM         | `ouverte` / `en_traitement` / `résolue` / `clôturée` |
| `resolution_deadline` | DATE         | Délais contractuels                                  |

---

## 7. Domaine 4 — Produits & contrats

### 7.1 `products`

| Colonne      | Type         | Notes                                                                                                 |
| ------------ | ------------ | ----------------------------------------------------------------------------------------------------- |
| `id`         | UUID         | PK                                                                                                    |
| `tenant_id`  | UUID         | FK → `tenants`                                                                                        |
| `code`       | VARCHAR(40)  | UNIQUE (tenant_id, code)                                                                              |
| `name`       | VARCHAR(120) | NOT NULL                                                                                              |
| `type`       | ENUM         | `credit_individuel` / `credit_groupe` / `credit_micro_entreprise` / `epargne` / `tontine` / `compose` |
| `currencies` | TEXT[]       | Devises autorisées                                                                                    |
| `status`     | ENUM         | `actif` / `suspendu` / `archivé` (US-P-15)                                                            |
| `version`    | INTEGER      | Versionnement du produit ([products.md](products.md) §7)                                              |

> **Stories** : US-P-06, US-P-15.

### 7.2 `product_parameters` & `product_fees`

| Table                | Colonnes clés                                                                                                                                                                                                           |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `product_parameters` | `product_id` FK, `key` (montant_min, durée_max, taux_mode, amortissement, épargne_préalable, apport_rééchelonnement…), `value` JSONB — UNIQUE (product_id, key)                                                         |
| `product_fees`       | `product_id` FK, `fee_type` (dossier, assurance, administration, pénalité_retard, frais_contentieux…), `mode` (pourcentage/forfait), `value` NUMERIC, `imputation` (client/IMF — [collections.md](collections.md) §9.2) |

### 7.3 `contracts`

| Colonne                           | Type          | Notes                                                                        |
| --------------------------------- | ------------- | ---------------------------------------------------------------------------- |
| `id`                              | UUID          | PK                                                                           |
| `tenant_id`                       | UUID          | FK → `tenants`                                                               |
| `client_id`                       | UUID          | FK → `clients`                                                               |
| `product_id`                      | UUID          | FK → `products`                                                              |
| `structure_id`                    | UUID          | FK → `structures`                                                            |
| `contract_no`                     | VARCHAR(40)   | Séquence par tenant (UNIQUE tenant_id, contract_no)                          |
| `type`                            | ENUM          | `credit` / `epargne` / `credit_epargne` (produit composé)                    |
| `status`                          | ENUM          | `actif` / `soldé` / `impayé` / `contentieux` / `radié` / `clôturé` (US-C-43) |
| `amount`                          | NUMERIC(19,2) | Montant du capital (crédit)                                                  |
| `currency`                        | CHAR(3)       | Devise du contrat                                                            |
| `interest_rate`                   | NUMERIC(7,4)  | Copie du taux à la souscription                                              |
| `params_snapshot`                 | JSONB         | **Copie** des paramètres produit (versionnage — §2.11)                       |
| `issued_at`                       | DATE          | Date de décaissement (US-C-25)                                               |
| `maturity_date`                   | DATE          | Fin de contrat                                                               |
| `insurance_ref`                   | UUID          | FK → `insurances` (assurance liée — US-C-17, US-C-28)                        |
| `approved_by` / `otp_verified_at` | —             | Double validation + OTP (US-C-20)                                            |

> **Stories** : US-C-23 → 25, US-C-28, US-C-43, US-O-18 (liens garanties).

### 7.4 `loan_schedules` & `installments`

| Table            | Colonnes clés                                                                                                                                                                                                                                                               |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `loan_schedules` | `id`, `contract_id` FK, `type` (initial / rééchelonné / moratoire), `generated_at`, `generated_by` — US-C-25, US-O-27                                                                                                                                                       |
| `installments`   | `schedule_id` FK, `due_date` DATE, `principal` NUMERIC, `interest` NUMERIC, `fees` NUMERIC, `total` NUMERIC, `status` (`à_venir` / `payée` / `partielle` / `impayée` / `suspendue`), `paid_amount` NUMERIC, `paid_at` timestamptz, `grace_until` DATE (moratoire — US-C-34) |

### 7.5 `repayments`

| Colonne             | Type          | Notes                                                                        |
| ------------------- | ------------- | ---------------------------------------------------------------------------- |
| `id`                | UUID          | PK                                                                           |
| `contract_id`       | UUID          | FK → `contracts`                                                             |
| `installment_id`    | UUID          | FK → `installments` (imputation « tombe juste »)                             |
| `amount`            | NUMERIC(19,2) | Montant payé                                                                 |
| `currency`          | CHAR(3)       |                                                                              |
| `channel`           | ENUM          | `guichet` / `mobile_money` / `carte` / `virement` / `hors_ligne`             |
| `excess_allocation` | ENUM          | `échéances_suivantes` / `compte_attente` (trop-perçu — US-O-02, US-C-30)     |
| `late_interest`     | NUMERIC(19,2) | Intérêts de retard calculés (US-C-32)                                        |
| `receipt_ref`       | VARCHAR(40)   | Reçu (guichet) ou n° transaction (en ligne)                                  |
| `client_uuid`       | UUID          | Idempotence hors-ligne (mobile agent — §2.10)                                |
| `sync_status`       | ENUM          | `en_attente` / `confirmé` (US-O-02, [integrations.md](integrations.md) §2.3) |

> **Stories** : US-C-29 → 33, US-C-35, US-O-02, US-O-13 (resaisie).

### 7.6 `guarantees`

| Colonne       | Type          | Notes                                                                                       |
| ------------- | ------------- | ------------------------------------------------------------------------------------------- |
| `id`          | UUID          | PK                                                                                          |
| `contract_id` | UUID          | FK → `contracts`                                                                            |
| `type`        | ENUM          | `caution` / `nantissement` / `hypothèque` / `épargne_garantie`                              |
| `description` | VARCHAR(255)  |                                                                                             |
| `valuation`   | NUMERIC(19,2) | Valorisation initiale                                                                       |
| `status`      | ENUM          | `constituée` / `en_mise_en_demeure` / `évaluée` / `réalisée` / `libérée` (US-C-43, US-O-30) |
| `realization` | JSONB         | Produit de vente, répartition solde/surplus (US-C-42)                                       |

> **Stories** : US-C-18, US-C-43, US-O-30, US-C-42.

### 7.7 Groupes solidaires — `solidary_groups`, `group_members`, `group_cycles`

| Table             | Colonnes clés                                                                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `solidary_groups` | `id`, `tenant_id`, `name`, `product_id` FK, `status`, `rules` JSONB (taille 3–20, rôles président/secrétaire/trésorier) — [products.md](products.md) §3 |
| `group_members`   | `group_id` FK, `client_id` FK, `role` (président…), `joined_at`, `left_at`, `status` — UNIQUE (group_id, client_id)                                     |
| `group_cycles`    | `group_id` FK, `cycle_no`, `start_at`, `end_at`, `amount_total`, `status` (cycles croissants — §3.2)                                                    |

> **Stories** : US-C-40 (caution solidaire), US-O-28 (mobilisation J+21).

### 7.8 Tontines — `tontines`, `tontine_members`, `tontine_sessions`, `tontine_contributions`

| Table                   | Colonnes clés                                                                                                                                                                                                   |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tontines`              | `id`, `tenant_id`, `name`, `type` (rotative/accumulation/enchères/mixte), `periodicity`, `contribution` NUMERIC, `cycle_length`, `management` (`imf` / `autogérée` — [products.md](products.md) §6.4), `status` |
| `tontine_members`       | `tontine_id` FK, `client_id` FK, `rotation_order` SMALLINT, `status`                                                                                                                                            |
| `tontine_sessions`      | `tontine_id` FK, `session_no`, `date`, `pot_amount` NUMERIC, `winner_id` (rotative), `status`                                                                                                                   |
| `tontine_contributions` | `session_id` FK, `member_id` FK, `amount` NUMERIC, `cash_operation_id` FK, `penalty` NUMERIC (impayés de cotisation — §6.4), `status`                                                                           |

> **Stories** : encaissements de cotisation (US-O-02), tontine (US-C-35), produits §6.

### 7.9 `savings_accounts` & `savings_transactions`

| Table                  | Colonnes clés                                                                                                                                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `savings_accounts`     | `id`, `tenant_id`, `client_id` FK, `product_id` FK, `account_no` (séquence tenant), `balance` NUMERIC, `blocked_amount` NUMERIC (épargne préalable/garantie verrouillée — US-C-25, US-C-28), `interest_rate` NUMERIC, `status` |
| `savings_transactions` | `account_id` FK, `type` (dépôt/retrait/intérêts_créditeurs/transfert), `amount` NUMERIC, `channel`, `receipt_ref`, `preavis_ok` BOOLEAN (retrait — US-O-03), `client_uuid`, `sync_status`                                      |

> **Stories** : US-C-35, US-C-36 (transfert interne), US-O-03 (retrait).

### 7.10 `insurances` (assurance crédit)

| Colonne       | Type          | Notes                                                                     |
| ------------- | ------------- | ------------------------------------------------------------------------- |
| `id`          | UUID          | PK                                                                        |
| `tenant_id`   | UUID          | FK → `tenants`                                                            |
| `contract_id` | UUID          | FK → `contracts` (assurance liée au contrat)                              |
| `product_id`  | UUID          | FK → `products`                                                           |
| `client_id`   | UUID          | FK → `clients`                                                            |
| `premium`     | NUMERIC(19,2) | Prime (prélevée sur le décaissement par défaut — US-C-28)                 |
| `coverage`    | JSONB         | Garanties, plafonds — [ancillary-services.md](ancillary-services.md) §6.2 |
| `status`      | ENUM          | `active` / `échéance` / `résiliée`                                        |
| `started_at`  | DATE          |                                                                           |
| `ends_at`     | DATE          |                                                                           |

> **Stories** : US-C-17 (souscription), US-C-28 (prime prélevée sur décaissement).

---

## 8. Domaine 5 — Caisse & trésorerie

### 8.1 `cash_registers`

| Colonne          | Type          | Notes                                                                            |
| ---------------- | ------------- | -------------------------------------------------------------------------------- |
| `id`             | UUID          | PK                                                                               |
| `tenant_id`      | UUID          | FK → `tenants`                                                                   |
| `structure_id`   | UUID          | FK → `structures` — une caisse = une structure                                   |
| `type`           | ENUM          | `principale` / `agence` / `point_service` / `mobile`                             |
| `name`           | VARCHAR(80)   | NOT NULL                                                                         |
| `currencies`     | TEXT[]        | Multidevise dans une même caisse ([cash-management.md](cash-management.md) §9.1) |
| `fund_floor`     | NUMERIC(19,2) | Fonds de caisse minimum (§3)                                                     |
| `cash_cap`       | NUMERIC(19,2) | **Plafond de caisse** — au-delà, encaissements espèces bloqués (§3, US-O-04)     |
| `op_cap`         | NUMERIC(19,2) | **Plafond d'opération** — au-delà, double validation (§3, US-O-03)               |
| `responsible_id` | UUID          | FK → `users` (responsable désigné)                                               |
| `status`         | ENUM          | `fermée` / `ouverte` (US-O-01)                                                   |

### 8.2 `cash_operations`

| Colonne            | Type          | Notes                                                                                    |
| ------------------ | ------------- | ---------------------------------------------------------------------------------------- |
| `id`               | UUID          | PK                                                                                       |
| `tenant_id`        | UUID          | FK → `tenants`                                                                           |
| `register_id`      | UUID          | FK → `cash_registers`                                                                    |
| `operation_date`   | DATE          | Jour de caisse (numérotation par caisse et par jour)                                     |
| `type`             | ENUM          | `encaissement` / `décaissement` / `dépôt_banque` / `retrait_banque` / `transfert` (§4.1) |
| `category`         | ENUM          | `échéance` / `épargne` / `tontine` / `caution` / `frais` / `crédit` / `autre`            |
| `amount`           | NUMERIC(19,2) | NOT NULL                                                                                 |
| `currency`         | CHAR(3)       | Devise de l'opération (multidevise)                                                      |
| `exchange_rate`    | NUMERIC(19,6) | Taux configuré (conversion — §9.1)                                                       |
| `client_id`        | UUID          | FK → `clients` (NULLABLE)                                                                |
| `contract_id`      | UUID          | FK → `contracts` (imputation)                                                            |
| `account_id`       | UUID          | FK → `savings_accounts` (retraits/dépôts)                                                |
| `counterpart_user` | UUID          | FK → `users` — **2ᵉ personne** (contrôle)                                                |
| `otp_verified_at`  | timestamptz   | OTP pour actions sensibles (US-O-03, [security.md](security.md) §8.1)                    |
| `status`           | ENUM          | `enregistrée` / `en_attente_double_validation` / `validée` / `resaisie` / `annulée`      |
| `receipt_no`       | VARCHAR(40)   | **Reçu numéroté** — UNIQUE (tenant, register, operation_date, receipt_no) (§4.2)         |
| `client_uuid`      | UUID          | Idempotence hors-ligne (§2.10)                                                           |
| `sync_status`      | ENUM          | `en_attente` / `confirmé` — n° définitif attribué à la synchro (US-O-13, §8)             |
| `resaisie_flag`    | BOOLEAN       | Opération « resaisi » (mode papier — US-O-13)                                            |

> Chaque opération génère les **écritures comptables** correspondantes
> ([accounting.md](accounting.md) §3) — lien dans `journal_entries.source_ref`.

> **Stories** : US-O-01 → 07, US-C-26, US-C-32, US-C-35.

### 8.3 `cash_transfers`

| Colonne         | Type          | Notes                                              |
| --------------- | ------------- | -------------------------------------------------- |
| `id`            | UUID          | PK                                                 |
| `from_register` | UUID          | FK → `cash_registers`                              |
| `to_register`   | UUID          | FK → `cash_registers`                              |
| `amount`        | NUMERIC(19,2) |                                                    |
| `currency`      | CHAR(3)       |                                                    |
| `transport_ref` | VARCHAR(80)   | Référence de transport (n° sac, transporteur — §5) |
| `status`        | ENUM          | `émis` / `en_transit` / `réceptionné` / `clôturé`  |
| `received_by`   | UUID          | FK → `users` — contrôle de réception               |
| `received_at`   | timestamptz   | Alerte si non réceptionné sous X jours (US-O-06)   |

### 8.4 `cash_closures` & `cash_counts`

| Table                    | Colonnes clés                                                                                                                                                                                                                                                                                                           |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cash_closures`          | `id`, `register_id` FK, `closure_date`, `journal_no` (jour n°), `theoretical_balance` NUMERIC (calcul auto — §6.1), `counted_balance` NUMERIC, `discrepancy` NUMERIC, `status` (`brouillon` / `soumise` / `validée`), `validated_by` FK, `otp_verified_at`, `pv_no` — UNIQUE (register_id, closure_date) — US-O-08 → 11 |
| `cash_counts`            | `closure_id` FK, `denomination` NUMERIC, `quantity` INTEGER, `amount` NUMERIC — **comptage par coupures obligatoire** (§9.2, US-O-08)                                                                                                                                                                                   |
| `discrepancy_procedures` | `closure_id` FK, `type` (`excédent` / `déficit`), `procedure_status` (`ouverte` / `en_entretien` / `régularisée`), `pv_ref`, `otp_verified_at` — **règle stricte** (§9.3, US-O-09, US-O-10)                                                                                                                             |

### 8.5 `transit_accounts`

| Colonne     | Type          | Notes                                  |
| ----------- | ------------- | -------------------------------------- |
| `id`        | UUID          | PK                                     |
| `tenant_id` | UUID          | FK → `tenants`                         |
| `name`      | VARCHAR(80)   | Ex. « dépôts banque non confirmés »    |
| `balance`   | NUMERIC(19,2) | Doit être soldé à la clôture (US-O-12) |
| `status`    | ENUM          | `en_attente` / `soldé` / `anormal`     |

### 8.6 `sync_queue` (file d'attente hors-ligne)

| Colonne        | Type        | Notes                                                        |
| -------------- | ----------- | ------------------------------------------------------------ |
| `id`           | UUID        | PK                                                           |
| `tenant_id`    | UUID        | FK → `tenants`                                               |
| `device_id`    | VARCHAR(80) | Appareil de l'agent                                          |
| `entity_type`  | VARCHAR(40) | `repayment`, `savings_txn`, `prospect`, `collection_action`… |
| `entity_uuid`  | UUID        | `client_uuid` (idempotence)                                  |
| `payload`      | JSONB       | Données de l'opération                                       |
| `status`       | ENUM        | `en_attente` / `traitée` / `en_conflit`                      |
| `processed_at` | timestamptz |                                                              |

> **Stories** : US-O-13, US-C-30, [integrations.md](integrations.md) §2.3 (idempotence,
> conflits). Le numéro de reçu définitif est attribué à la synchronisation.

---

## 9. Domaine 6 — Comptabilité

### 9.1 `chart_accounts` (plan comptable)

| Colonne     | Type         | Notes                                                            |
| ----------- | ------------ | ---------------------------------------------------------------- |
| `id`        | UUID         | PK                                                               |
| `tenant_id` | UUID         | FK → `tenants`                                                   |
| `code`      | VARCHAR(20)  | Codification SYSCOHADA 6 chiffres — UNIQUE (tenant_id, code)     |
| `label`     | VARCHAR(160) | Intitulé                                                         |
| `class`     | SMALLINT     | 1 → 8 (classes SYSCOHADA — [accounting.md](accounting.md) §2.1)  |
| `type`      | ENUM         | `actif` / `passif` / `charge` / `produit` / `hors_bilan`         |
| `is_system` | BOOLEAN      | Compte pré-chargé non supprimable                                |
| `is_hidden` | BOOLEAN      | Masquage par opérateur (référentiel libre — §8.1)                |
| `analytics` | JSONB        | Sous-comptes par agence/produit (comptabilité analytique — §8.2) |

> **Stories** : US-O-14, US-O-16, US-O-17, US-P-07 (SYSCOHADA pré-chargé).

### 9.2 `journal_entries` & `journal_lines`

| Table             | Colonnes clés                                                                                                                                                                                                                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `journal_entries` | `id`, `tenant_id`, `journal` (caisse/banque/opérations_diverses/à_nouveaux), `entry_no` (séquence), `entry_date`, `source_type` (cash_operation, repayment, savings_txn, manual…), `source_id` UUID, `status` (`brouillon` / `validée` / `contre_passée`), `created_by`, `validated_by`, `validated_at` |
| `journal_lines`   | `entry_id` FK, `account_id` FK, `debit` NUMERIC(19,2), `credit` NUMERIC(19,2), `amount_currency` CHAR(3), `structure_id` FK (analytique) — **équilibre débit = crédit** (CHECK par entry — US-O-16, US-O-17)                                                                                            |

> **Stories** : US-O-14 (écritures auto), US-O-15 (contre-passation), US-O-16 (saisie
> manuelle), US-O-17 (balance), US-O-21 (états + FEC).

> **Migration 0011 (SP10-T1)** : index unique partiel `uq_journal_entries_source`
> sur `(tenant_id, source_type, source_id)` — garantit en base **une opération =
> une pièce** (retry / double exécution) ; les pièces manuelles (source NULL) ne
> sont pas concernées.

### 9.3 bis Rapprochement bancaire — `bank_accounts`, `bank_statements`, `bank_statement_lines`, `reconciliation_items` (migration 0011, US-O-18)

| Table                   | Colonnes clés                                                                                                                            | RLS                                          |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `bank_accounts`         | `account_no` (UNIQUE tenant), `bank_name`, `label`, `chart_account_id` FK → classe 5 (521000), `is_active`                                 | tenant                                       |
| `bank_statements`       | `bank_account_id` FK, `period_start/end`, `opening_balance`, `closing_balance`, `status` (`importe`/`en_rapprochement`/`valide`), `imported_by`, `validated_by` | tenant                     |
| `bank_statement_lines`  | `statement_id` FK (CASCADE), `line_date`, `label`, `amount` (± sens), `ref`, `balance_after` ; index unique `(statement_id, line_date, amount, COALESCE(ref,''))` | enfant scopé par le parent (statement) |
| `reconciliation_items` | `statement_line_id` (UNIQUE), `entry_id` FK → `journal_entries` (NULL = écart), `status` (`lettre`/`en_attente`/`ecart`/`justifie`), `justification` (obligatoire pour écart), `matched_by/at` | tenant |

> Import CSV `date;libellé;montant;réf` → auto-lettrage (montant + fenêtre J±7)
> → écarts justifiés → validation du relevé (tous écarts traités).

### 9.3 `accounting_periods` (exercice & mois)

| Colonne                         | Type        | Notes                                                                                     |
| ------------------------------- | ----------- | ----------------------------------------------------------------------------------------- |
| `id`                            | UUID        | PK                                                                                        |
| `tenant_id`                     | UUID        | FK → `tenants`                                                                            |
| `year`                          | SMALLINT    | Exercice                                                                                  |
| `month`                         | SMALLINT    | 1–12 (NULL pour clôture annuelle)                                                         |
| `status`                        | ENUM        | `ouverte` / `clôturée` / `rouverte` / `verrouillée`                                       |
| `reopened_by` / `reopen_reason` | —           | **Réouverture contrôlée** (chef comptable — [accounting.md](accounting.md) §8.5, US-O-19) |
| `closed_by`                     | UUID        | FK → `users`                                                                              |
| `closed_at`                     | timestamptz |                                                                                           |

> **Stories** : US-O-19 (clôture mensuelle souple), US-O-20 (annuelle verrouillante).

### 9.4 `fixed_assets` (immobilisations)

| Colonne                   | Type          | Notes                                                                                 |
| ------------------------- | ------------- | ------------------------------------------------------------------------------------- |
| `id`                      | UUID          | PK                                                                                    |
| `tenant_id`               | UUID          | FK → `tenants`                                                                        |
| `name`                    | VARCHAR(120)  |                                                                                       |
| `acquisition_value`       | NUMERIC(19,2) |                                                                                       |
| `acquisition_date`        | DATE          | Migration 0012 (US-O-22)                                                              |
| `depreciation_mode`       | ENUM          | `linéaire` / `dégressif` (UEMOA : ×1,5 ≤ 4 ans · ×2 5-6 ans · ×2,5 > 6 ans)          |
| `useful_life`             | SMALLINT      | Durée (mois)                                                                          |
| `net_book_value`          | NUMERIC(19,2) | Valeur nette comptable (mise à jour à chaque dotation)                                |
| `chart_account_id`        | UUID          | FK → `chart_accounts` — compte 2xxx (migration 0012)                                  |
| `depreciation_account_id` | UUID          | FK → `chart_accounts` — compte 281/283 (migration 0012)                               |
| `status`                  | ENUM          | `en_service` / `cede` / `sorti`                                                       |
| `disposal_date`           | DATE          | Cession (migration 0012)                                                              |
| `disposal_value`          | NUMERIC(19,2) | Produit de cession                                                                    |
| `sold_to`                 | VARCHAR(120)  | Acquéreur                                                                            |

> **Stories** : US-O-22 (amortissement automatique). Journal mensuel :
> `asset_depreciations` (idempotent par `(asset_id, period)` — migration 0012),
> dotation postée D 681 | C 281/283, cession D 281/283 + D 471 ± résultat | C 2xxx.

### 9.4 bis `asset_depreciations` (journal des amortissements — migration 0012)

| Colonne      | Type          | Notes                                        |
| ------------ | ------------- | -------------------------------------------- |
| `id`         | UUID          | PK                                           |
| `tenant_id`  | UUID          | FK → `tenants` (RLS tenant)                  |
| `asset_id`   | UUID          | FK → `fixed_assets` (CASCADE)                |
| `period`     | DATE          | 1er du mois doté — UNIQUE `(asset_id, period)` |
| `amount`     | NUMERIC(19,2) | Dotation du mois                              |
| `cumulative` | NUMERIC(19,2) | Cumul des amortissements                     |

### 9.5 `provisions` (dépréciation des créances)

| Colonne            | Type          | Notes                                                                       |
| ------------------ | ------------- | --------------------------------------------------------------------------- |
| `id`               | UUID          | PK                                                                          |
| `tenant_id`        | UUID          | FK → `tenants`                                                              |
| `period`           | DATE          | Mois de calcul (1er du mois)                                                |
| `category`         | ENUM          | `saine` / `sous_surveillance` / `douteuse` / `compromise`                   |
| `rate`             | NUMERIC(7,4)  | Taux appliqué (1 % sain + catégories — [collections.md](collections.md) §5) |
| `base_amount`      | NUMERIC(19,2) | Capital restant dû de la catégorie                                          |
| `provision_amount` | NUMERIC(19,2) | Montant de la dotation                                                      |
| `status`           | ENUM          | `calculee` / `validee` / `ajustee` — ajustement justifié (US-O-23)          |
| `justification`    | TEXT          | Migration 0012 — obligatoire pour ajuster                                   |
| `validated_by`     | UUID          | FK → `users`                                                                |
| `adjusted_by`      | UUID          | FK → `users` (migration 0012)                                               |

> **Stories** : US-O-23, [accounting.md](accounting.md) §5 (annexe créances).
> Dotation/reprise comptabilisée à la validation : D 691 | C 491 (dotation),
> D 491 | C 791 (reprise) — migration 0012.

---

## 10. Domaine 7 — Recouvrement

### 10.1 `arrears` (impayés)

| Colonne            | Type        | Notes                                                                     |
| ------------------ | ----------- | ------------------------------------------------------------------------- |
| `id`               | UUID        | PK                                                                        |
| `contract_id`      | UUID        | FK → `contracts`                                                          |
| `installment_id`   | UUID        | FK → `installments`                                                       |
| `due_date`         | DATE        | NOT NULL                                                                  |
| `days_overdue`     | SMALLINT    | Jours de retard (J+1, J+30, J+90 — [collections.md](collections.md) §2)   |
| `status`           | ENUM        | `sous_surveillance` / `douteuse` / `compromise` / `régularisé`            |
| `collection_score` | SMALLINT    | **Scoring indicatif** 0–100 (jamais automatique — §9.1, US-O-24, US-C-38) |
| `next_action`      | VARCHAR(40) | Prochaine action du plan d'escalade                                       |
| `next_action_at`   | DATE        |                                                                           |

### 10.2 `collection_actions` (relances tracées)

| Colonne       | Type        | Notes                                                                              |
| ------------- | ----------- | ---------------------------------------------------------------------------------- |
| `id`          | UUID        | PK                                                                                 |
| `arrear_id`   | UUID        | FK → `arrears`                                                                     |
| `action_type` | ENUM        | `sms` / `appel` / `lettre` / `visite` / `mobilisation_caution` / `mise_en_demeure` |
| `executed_by` | UUID        | FK → `users`                                                                       |
| `result`      | TEXT        | Réponse, engagement, prochaine action (US-O-25)                                    |
| `executed_at` | timestamptz | NOT NULL                                                                           |
| `channel_ref` | VARCHAR(80) | Référence notification / lettre                                                    |

> Plan d'action automatique J+1 → J+90+ ([collections.md](collections.md) §3, US-C-37).

### 10.3 `reschedulings` (rééchelonnement)

| Colonne                           | Type          | Notes                                                          |
| --------------------------------- | ------------- | -------------------------------------------------------------- |
| `id`                              | UUID          | PK                                                             |
| `contract_id`                     | UUID          | FK → `contracts`                                               |
| `requested_by`                    | UUID          | FK → `users`                                                   |
| `down_payment`                    | NUMERIC(19,2) | **Apport obligatoire** ([collections.md](collections.md) §4.1) |
| `new_schedule_id`                 | UUID          | FK → `loan_schedules`                                          |
| `counter`                         | SMALLINT      | **Compteur — max 1 par défaut** (§9.4, US-O-27)                |
| `status`                          | ENUM          | `demandée` / `approuvée` / `refusée` (auto si max atteint)     |
| `approved_by` / `otp_verified_at` | —             | Comité + décision tracée (US-C-39)                             |

### 10.4 `litigation_cases` & `litigation_events` (contentieux)

| Table               | Colonnes clés                                                                                                                                                                           |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `litigation_cases`  | `id`, `contract_id` FK, `opened_at` (J+30+), `opened_by` FK, `status` (`ouvert` / `avec_huissier` / `audience` / `clos`), `total_costs` NUMERIC, `recovered` NUMERIC — US-O-26, US-O-29 |
| `litigation_events` | `case_id` FK, `event_type` (mandat_huissier, audience, décision, saisie, vente…), `description`, `amount` NUMERIC, `event_at` timestamptz — chronologie complète                        |
| `litigation_costs`  | `case_id` FK, `cost_type` (huissier, avocat, justice), `amount` NUMERIC, `imputation` (`client` / `imf` — règle produit §9.2), `invoiced` BOOLEAN                                       |

> **Stories** : US-O-26, US-O-29, US-C-41 ; garanties US-O-30, US-C-42.

### 10.5 `write_offs` (radiation)

| Colonne                         | Type          | Notes                                                            |
| ------------------------------- | ------------- | ---------------------------------------------------------------- |
| `id`                            | UUID          | PK                                                               |
| `contract_id`                   | UUID          | FK → `contracts`                                                 |
| `proposed_by`                   | UUID          | FK → `users` (responsable recouvrement)                          |
| `approved_by` / `approved_by_2` | UUID          | **Double validation** ([collections.md](collections.md) §7)      |
| `otp_verified_at`               | timestamptz   |                                                                  |
| `amount`                        | NUMERIC(19,2) | Montant radié                                                    |
| `status`                        | ENUM          | `proposee` / `validee` / `rejetee` (migration 0013)               |
| `reason`                        | TEXT          | Motif obligatoire (min. 3 caractères) — US-O-31                  |
| `rejected_by` / `rejected_at`   | UUID / ts     | Traçabilité du rejet                                              |
| `off_balance_since`             | DATE          | Suivi **hors bilan** (engagements hors bilan)                    |
| `post_writeoff_recovered`       | NUMERIC(19,2) | Recouvrements après radiation (produits exceptionnels) — US-O-31 |

> **Stories** : US-O-31, US-C-42 (solde résiduel hors bilan). Écriture comptable
> D 651 | C 411 idempotente (`postEntry`), recouvrement post-radiation 531 | 771.

---

## 11. Domaine 8 — Reporting, notifications, conformité, audit

### 11.1 `report_definitions` & `report_runs`

| Table                | Colonnes clés                                                                                                                                                                                                                                                                         |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `report_definitions` | `id`, `tenant_id`, `name`, `type` (KPI, consolidé, réglementaire, social), `config` JSONB (filtres, périodicité), `recipients` TEXT[], `periodicity` ENUM (quotidien/hebdomadaire/mensuel/a_la_demande), `next_run_at`, `enabled`, `format` (csv) — migration 0013, US-O-38             |
| `report_runs`        | `definition_id` FK, `run_at`, `params` JSONB, `file_ref`, `created_by` — chaque génération **archivée** (US-O-38) ; la génération exécute le rapport et archive le run (`POST /reporting/definitions/:id/run`)            |

### 11.2 `notifications`, `notification_templates`, `notification_deliveries`

| Table                     | Colonnes clés                                                                                                                                                        |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `notification_templates`  | `id`, `tenant_id`, `code`, `channel` (sms/whatsapp/email/in_app), `body` TEXT, `variables` TEXT[]                                                                    |
| `notifications`           | `id`, `tenant_id`, `template_id` FK, `recipient_type` (client/agent/caissier…), `recipient_id` UUID, `context` JSONB, `status` (`planifiée` / `envoyée` / `échouée`) |
| `notification_deliveries` | `notification_id` FK, `channel`, `provider_ref`, `delivered_at`, `cost` NUMERIC (coûts par agence — US-P-20)                                                         |

> Rappels J−3/J−1, escalade J+1 ([notifications.md](notifications.md) §7.1, US-C-29, US-C-37).

### 11.3 Conformité LCB-FT — `sanctioned_persons`, `aml_alerts`, `aml_declarations`

| Table                | Colonnes clés                                                                                                                                                                                |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sanctioned_persons` | `id`, `source` (`abonnement` / `manuel`), `name`, `document_no`, `added_at`, `added_by` — décision [security.md](security.md) §8.4                                                           |
| `aml_alerts`         | `id`, `tenant_id`, `client_id` FK, `type` (gel, fractionnement, opération_anormale, ppe), `triggering_tx` UUID, `status` (`ouverte` / `analysée` / `déclarée` / `clôturée`), `analyst_id` FK |
| `aml_declarations`   | `id`, `tenant_id`, `alert_id` FK, `declared_to` VARCHAR(80) (CENTIF…), `declared_at`, `file_ref` — DOS (US-O-37)                                                                             |

> **Stories** : US-C-03 (gel à l'inscription), US-O-37 (états réglementaires).

### 11.4 `audit_log`

| Colonne            | Type        | Notes                                                  |
| ------------------ | ----------- | ------------------------------------------------------ |
| `id`               | BIGSERIAL   | PK (séquentiel — ordre d'audit)                        |
| `tenant_id`        | UUID        | FK → `tenants` (NULL pour plateforme)                  |
| `structure_id`     | UUID        | FK → `structures` (0006) — scopage par structure       |
| `user_id`          | UUID        | FK → `users` (ou `actor_type`/`actor_id` pour clients) |
| `action`           | VARCHAR(80) | Ex. `cash_operation.create`, `kyc.validate`            |
| `entity_type`      | VARCHAR(40) | Table concernée                                        |
| `entity_id`        | UUID        | Enregistrement concerné                                |
| `before` / `after` | JSONB       | Données avant/après                                    |
| `terminal`         | VARCHAR(80) | Appareil, version de l'app                             |
| `created_at`       | timestamptz | **Écriture seule** — aucune UPDATE/DELETE autorisée    |

**Écriture** : uniquement via `app_audit(...)` (0003/0006) — fonction SECURITY
DEFINER qui pose `tenant_id`, `structure_id`, `user_id`, `before`/`after`
(JSONB) et `terminal`. Le service applicatif `src/db/audit.ts` (`auditWrite`)
dérive tenant/structure/acteur du **contexte de requête** (`app_current_*`,
posés par le middleware tenant — 0006).

**Immutabilité (0006, DoD SP2-T1)** : trigger `trg_audit_log_immutable`
(BEFORE UPDATE/DELETE) → `RAISE EXCEPTION` — même pour le rôle admin. Seul le
**mode maintenance** (`app.audit_maintenance = 'on'`, réservé aux recettes)
ouvre la porte : `asuka_app` n'a de toute façon ni UPDATE ni DELETE (0002).
Index : `(tenant_id, created_at DESC)` et `(structure_id, created_at DESC)`.

> **Stories** : US-C-45 (audit trail), [security.md](security.md) §3.

### 11.5 `status_history`

| Colonne       | Type        | Notes                                                                             |
| ------------- | ----------- | --------------------------------------------------------------------------------- |
| `id`          | UUID        | PK                                                                                |
| `entity_type` | VARCHAR(40) | `contracts`, `loan_applications`, `cash_closures`…                                |
| `entity_id`   | UUID        |                                                                                   |
| `from_status` | VARCHAR(40) |                                                                                   |
| `to_status`   | VARCHAR(40) |                                                                                   |
| `changed_by`  | UUID        | FK → `users`                                                                      |
| `changed_at`  | timestamptz | Traçabilité des transitions (décision [client-lifecycle.md](client-lifecycle.md)) |

---

## 11.6 Domaine 9 — Plateforme & onboarding (`tenant_wizard_steps`, fonctions `app_platform_*`)

> **✅ Sprint 16** (US-P-01 → 06, migration 0014) :

`tenant_wizard_steps` (progression du wizard 10 étapes, sauvegardable) :

| Colonne        | Type        | Notes                                                    |
| -------------- | ----------- | -------------------------------------------------------- |
| id             | uuid PK     |                                                          |
| tenant_id      | uuid FK     | tenants(id), ON DELETE CASCADE, RLS tenant              |
| step_key       | varchar(40) | une des 10 étapes (multi-tenant.md §3.2)                 |
| status         | varchar(12) | a_faire / en_cours / fait                                |
| data           | jsonb       | contenu de l'étape (devises, structures, produits…)      |
| completed_at   | timestamptz | posé quand status = fait                                 |
| updated_at     | timestamptz |                                                          |
| UNIQUE         | (tenant_id, step_key) | idempotence des upserts                          |

Rôles templates plateforme (`roles.tenant_id IS NULL, is_template = true`) :
référentiel des 8 profils pré-configurés (US-P-05) — cloné dans chaque tenant
par la création, avec la matrice de permissions du seed 0003.

Fonctions SQL `SECURITY DEFINER` (le super admin plateforme n'a pas de tenant —
la RLS FORCE rend les tables invisibles, pattern `app_audit`/`app_user_permissions`) :

| Fonction                          | Rôle                                                    |
| --------------------------------- | ------------------------------------------------------- |
| `app_platform_is_superadmin`      | compte plateforme + rôle plateforme super_admin         |
| `app_platform_has_permission`     | permission (module, action) via `app_user_permissions`  |
| `app_platform_create_tenant`      | tenant essai + siège + rôles clonés + produits + admin  |
| `app_platform_list_tenants`       | liste des tenants (console plateforme)                  |
| `app_platform_get_tenant`         | détail tenant (structures, wizard, produits)            |
| `app_platform_update_tenant_status` | essai → actif/suspendu/sortie                         |
| `app_platform_wizard_list`        | étapes du wizard (admin plateforme ou opérateur)        |
| `app_platform_wizard_upsert`      | progression d'une étape (upsert, reprenable)             |

> **✅ Sprint 17** (US-P-07 → 10, migration 0015) : `app_platform_update_tenant_status`
> refuse la mise en production tant que les 10 étapes du wizard ne sont pas
> « fait » (US-P-11) — cf. [integrations.md](integrations.md) §6-7.

## 11.7 Domaine 10 — Intégrations & imports (`integration_*`, `import_*`)

> **✅ Sprint 17** (US-P-07 → 10, migration 0015) :

`integration_providers` (catalogue partagé, lecture seule via RLS) :

| Colonne        | Type        | Notes                                                    |
| -------------- | ----------- | ------------------------------------------------------- |
| id             | uuid PK     |                                                          |
| code           | varchar(40) | WAVE, ORANGE_MONEY, MTN_MOMO, AGGREGATOR, BANK_WS, SMS_GW, EMAIL_SMTP |
| name           | varchar(120)|                                                          |
| category       | varchar(20) | mobile_money / banque / sms / email                      |
| is_aggregator  | bool        | agrégateur multi-opérateurs (décision actée §8.1)       |

`integration_configs` (configuration par opérateur — **secrets chiffrés** app-side) :

| Colonne             | Type        | Notes                                                    |
| ------------------- | ----------- | ------------------------------------------------------- |
| id                  | uuid PK     |                                                          |
| tenant_id           | uuid FK     | tenants(id) CASCADE, RLS tenant, UNIQUE (tenant, provider, env) |
| provider_id         | uuid FK     | integration_providers(id)                                |
| environment         | varchar(12) | sandbox / production (sandbox par défaut)                |
| status              | varchar(12) | configured → tested → active / suspended                 |
| credentials         | jsonb       | secrets AES-256-GCM `iv:tag:cipher` — jamais exposés     |
| merchant_code       | varchar(60) | numéro marchand / compte technique (clair)               |
| thresholds / fees   | jsonb       | seuils d'opération, frais de transaction                 |
| sandbox_validated_at | timestamptz | test sandbox validé — prérequis à l'activation (§7)     |

`import_jobs` / `import_errors` (imports de migration initiale, US-P-10) :

| Colonne      | Type        | Notes                                                    |
| ------------ | ----------- | ------------------------------------------------------- |
| import_jobs  | —           | traçabilité : qui/quand, fichier, compteurs, rapport jsonb |
| status       | varchar(12) | en_cours / termine / partiel / echec                     |
| import_errors | —          | ligne/colonne/message/raw_row — **aucune ligne invalide importée** |

API : `/api/v1/integrations/*` (providers, configs, test, activate, suspend —
gate `parametrage.configurer`) et `/api/v1/imports/*` (clients CSV, historique,
rapport — gate `clients.creer`/`clients.lire`).

## 11.8 Domaine 11 — Facturation & portail (`billing_*`, migration 0016)

> **✅ Sprint 19 livré** (US-P-19 → 21, migration 0016) :

`billing_payments` (règlements de facture, US-P-21) :

| Colonne     | Type        | Notes                                                    |
| ----------- | ----------- | ------------------------------------------------------- |
| id          | uuid PK     |                                                          |
| invoice_id  | uuid FK     | billing_invoices(id) ON DELETE CASCADE                   |
| tenant_id   | uuid FK     | tenants(id) — dénormalisé pour la RLS                    |
| amount      | numeric(19,2) | > 0 — sur-paiement refusé                                |
| method      | varchar(30) | mobile_money / virement / especes / carte                |
| reference   | varchar(120) | référence de rapprochement                               |
| paid_at     | timestamptz |                                                          |
| received_by | uuid FK     | users(id) — qui a enregistré le règlement                |

- `billing_invoices` : **1 facture par tenant × période** (idempotence US-P-19),
  statut `emise → partielle → payee` ; lignes dans `billing_line_items`
  (abonnement, sms, transactions par structure) ;
- **RLS corrigée (0016 §1bis)** : `billing_line_items` accepte désormais
  `structure_id IS NULL` (lignes globales abonnement/SMS) en plus du scopage
  structure de la migration 0005 ;
- **Tarifs** : `tenants.config.billing` (abonnement, sms, transaction) avec
  défauts socle (250 000 F / 25 F / 15 F) ;
- **RBAC** : module `facturation` (lire/exporter/executer/configurer) pour
  super_admin, dg, comptable — templates plateforme + tenant DEMO ;
- API : `/api/v1/billing/*` (factures, consommation, règlements),
  `/api/v1/portal/*` (branding, paramètres, flags, utilisateurs),
  `/api/v1/products/*` (catalogue versionné).

## 11.9 Domaine 12 — Supervision & support (`support_sessions`, migration 0017)

> **✅ Sprint 20 livré** (US-P-25/26, migration 0017) :

`support_sessions` (accès d'assistance temporaire et tracé — US-P-26) :

| Colonne    | Type        | Notes                                                      |
| ---------- | ----------- | --------------------------------------------------------- |
| id         | uuid PK     |                                                           |
| tenant_id  | uuid FK     | tenants(id) ON DELETE CASCADE                             |
| opened_by  | uuid FK     | users(id) — agent support                                 |
| reason     | varchar(240)| motif / n° de ticket                                      |
| opened_at  | timestamptz |                                                           |
| expires_at | timestamptz | accès limité dans le temps (5 à 240 min)                  |
| closed_at  | timestamptz |                                                           |
| closed_by  | uuid FK     | users(id)                                                  |
| status     | varchar(12) | active / cloturee / expiree                               |

- **Aucun GRANT direct à asuka_app** : la table n'est accessible que via les
  fonctions SECURITY DEFINER (super admin ou rôle « support ») qui re-vérifient
  l'autorisation — jamais d'accès silencieux ;
- Rôle template plateforme **« support »** ajouté (lecture seule + module
  `support` lire/ouvrir/cloturer) ;
- **Supervision (US-P-25)** : `app_platform_supervision` — KPI par opérateur
  (compteurs uniquement, jamais les données métier des clients) ;
- **Santé tenant (SP20-T3)** : `app_platform_tenant_health` — activité 7 j, jobs
  d'import récents, sync en attente, sessions support actives ;
- API : `/api/v1/platform/supervision`, `/tenants/:id/health`,
  `/support-sessions` (POST, `:id/close`, GET) — console `/pf` onglets
  Supervision + Support ;
- Audit : `support.session_opened` / `support.session_closed` (before/after).

## 12. Matrice des stories ↔ tables

| Domaine                | Tables principales                                                                                                                                                                           | Stories clés                       |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| Plateforme             | `tenants`, `tenant_feature_flags`, `billing_invoices`, `billing_line_items`                                                                                                                  | US-P-01, 11, 19 → 22, 25           |
| Organisation           | `structures`, `users`, `roles`, `permission_groups`, `user_groups`, `user_delegations`                                                                                                       | US-P-04, 05, 09, 12                |
| Clients                | `prospects`/`clients`, `client_documents`, `kyc_checks`, `campaigns`, `loan_applications`, `committee_votes`, `complaints`                                                                   | US-C-01 → 22, 44                   |
| Produits & contrats    | `products`, `product_parameters`, `product_fees`, `contracts`, `loan_schedules`, `installments`, `repayments`, `guarantees`, `solidary_groups`, `tontines`, `savings_accounts`, `insurances` | US-C-23 → 36, 40, 43 ; US-P-06, 15 |
| Caisse                 | `cash_registers`, `cash_operations`, `cash_transfers`, `cash_closures`, `cash_counts`, `discrepancy_procedures`, `transit_accounts`, `sync_queue`                                            | US-O-01 → 13 ; US-C-26, 32         |
| Comptabilité           | `chart_accounts`, `journal_entries`, `journal_lines`, `accounting_periods`, `fixed_assets`, `provisions`                                                                                     | US-O-14 → 23                       |
| Recouvrement           | `arrears`, `collection_actions`, `reschedulings`, `litigation_cases`, `litigation_costs`, `write_offs`                                                                                       | US-O-24 → 32 ; US-C-37 → 42        |
| Reporting & transverse | `report_definitions`, `report_runs`, `notifications`, `aml_alerts`, `sanctioned_persons`, `audit_log`, `status_history`, `otp_codes`                                                         | US-O-33 → 40 ; US-C-45 ; US-O-37   |

> **≈ 70 tables** couvrent les 112 stories. Les écrans ([screens.md](screens.md)) s'appuient
> sur ces tables via les cas d'usage des wireframes ([wireframes.md](wireframes.md)).

## 13. Points de vigilance pour l'implémentation

1. **Isolation stricte** : tout accès passe par le tenant (RLS PostgreSQL ou middleware
   applicatif systématique — US-P-23, US-P-24) ; une tentative d'accès croisé est journalisée ;
   **dénormaliser `tenant_id` sur les tables enfants** (installments, journal_lines, arrears,
   cash_operations…) pour simplifier le RLS (principe §2.1) ;
2. **Numérotations** : séquences par tenant (contrats, comptes, reçus par caisse/jour,
   écritures) — implémentées via des tables de séquence ou `pg_sequences` partitionnées ;
3. **Équilibre comptable** : contrainte applicative + CHECK sur `journal_lines`
   (débit = crédit par écriture) — jamais de double saisie silencieuse ;
4. **Idempotence hors-ligne** : les `client_uuid` garantissent l'unicité des opérations
   synchronisées (pas de double débit) — index UNIQUE partiel (`client_uuid` WHERE
   `sync_status = 'confirmé'`) ;
5. **Gros volumes** : partitionnement prévu pour `journal_lines`, `audit_log`,
   `installments` et `cash_operations` dès que les volumes le justifient ;
6. **Migration / recette** : le sprint 0 fixera l'outil (Prisma/Drizzle), les jeux de
   données de référence (SYSCOHADA, profils pré-configurés, produits standards) et les
   tests de calculs financiers (voir [planning.md](planning.md) §7).

> 💡 **Prochaines actions** : valider ce schéma avec le consultant métier, lancer le
> **sprint 0** (outillage migrations, jeux de données de référence) et démarrer la
> **Phase 0** (socle : tenancy, RBAC, modèle de données) — voir
> [planning.md](planning.md) §4.1.
