# Point complet du système asuka — mécanismes existants & manquants

> **Statut** : carte de référence de TOUT le système (pas seulement les écarts).
> Légende : ✅ **en place** (branché API + UI) · 🔶 **partiel** (démo UI ou API
> seule) · ✗ **absent**. Les plans détaillés : `plan-amelioration.md` (fait),
> `plan-structures-agences.md` (à faire). Chaque phase du plan global ci-dessous
> référence ces documents.

## 1. Authentification & sessions

| Mécanisme | État | Où / note |
| --- | --- | --- |
| Login identifiant + mot de passe, MFA/OTP, verrouillage 5 échecs, logout avec révocation | ✅ | API auth + page `/login` |
| Connexion rapide dev (compte plateforme seul — plus de données seedées) + mode démo | ✅ | `/login` — création opérateurs via `/pf/operateurs` (migration 0026) |
| Sessions (jetons, révocation, historique) | ✅ | API `user_sessions` |
| **Réinitialisation de mot de passe en self-service** | ✅ | « Mot de passe oublié ? » sur `/login` — OTP + nouveau mot de passe, sessions révoquées (migration 0022) |

## 2. Rôles, permissions, utilisateurs

| Mécanisme | État | Où / note |
| --- | --- | --- |
| RBAC par module/action, héritage de rôles, menu serveur | ✅ | seeds 0003, `app_user_permissions` |
| Gestion des utilisateurs par le super admin (créer/désactiver, motif, DG inclus) | ✅ | `/pf/utilisateurs`, migration 0019 |
| Utilisateurs : création (agence + rôles), changement de rôles, désactivation | ✅ | `/bo/utilisateurs` branché API (test direction — `utilisateurs.configurer` DG) |
| **Éditeur de rôles & permissions (UI)** | ✅ | `/bo/roles` branché sur `/api/v1/roles` (P4) — créer, renommer, permissions, supprimer (template/membres protégés) |
| **Délégations par montant** (« valide selon délégation », actors.md) | ✗ | aucun mécanisme de délégation/seuils par rôle |

## 3. Multi-tenant & plateforme

| Mécanisme | État | Où / note |
| --- | --- | --- |
| Création d'opérateur + wizard 10 étapes, statuts (essai/actif/suspendu/sortie) | ✅ | `/pf/operateurs`, migration 0014 |
| Isolation RLS multi-tenant | ✅ | migrations 0002/0005 |
| Supervision (santé, KPI usage) + sessions support | ✅ | `/pf/supervision`, migration 0017 |
| Journal d'audit plateforme | ✅ | `/pf/audit`, migration 0020 |
| Facturation plateforme (abonnements, SMS, transactions) | ✅ | API billing (scopée tenant) |
| **Vue facturation console** (trans-tenant) | 🔶 | API tenant-scoped — v2 notée |
| **Gestion du wizard étape par étape pour un opérateur existant** | 🔶 | endpoints existent, UI console partielle |

## 4. Clients, KYC & gestion documentaire

| Mécanisme | État | Où / note |
| --- | --- | --- |
| Inscription prospect (publique), pièces + OCR, décision KYC, refus motivé, gel AML | ✅ | API kyc + web `/bo/prospects`, `/bo/clients` |
| Liste clients + dossier complet en modale (décision intégrée) | ✅ | `/bo/clients` |
| **Espace client (self-service)** : le client consulte ses contrats, échéances, opérations | ✅ | `/client` — connexion téléphone + OTP (migration 0023), portefeuille (contrats/échéances/épargne) |
| **Simulateur public de crédit** | ✅ | `/client/simulateur` — échéancier indicatif sans engagement |
| **Archivage documentaire** (validité, expiration, relance des pièces expirées) | 🔶 | index `valid_until` + blocage ; pas d'UI de relance/archivage |

## 5. Crédits (cœur métier)

| Mécanisme | État | Où / note |
| --- | --- | --- |
| Simulation, demande, évaluation (5C, RND), comité (votes), décision double validation + OTP, octroi, échéancier, décaissement (guichet / mobile money) | ✅ | API credits + `/bo/demandes`, `/bo/credits` |
| **Échéancier consultable en détail (tableau d'amortissement UI)** | 🔶 | échéancier en modale (contrat) — pas de page amortissement complète |
| **Garanties & sûretés** (UI de gestion des garanties par contrat) | 🔶 | `guarantees` en DB, DTO — pas d'UI dédiée |
| **Délégations de validation par montant** | ✗ | cf. §2 |

## 6. Caisse, remboursements, épargne

| Mécanisme | État | Où / note |
| --- | --- | --- |
| Caisse : ouverture, opérations, plafonds + double validation OTP, transferts, clôture + PV, écart | ✅ | API cash + `/bo/caisse` |
| Remboursements : imputation exacte, intérêts de retard, anticipation, moratoire, rééchelonnement | ✅ | API repayments + `/bo/remboursements` |
| Épargne : dépôt, transfert interne, **retrait**, **comptes & journal** | ✅ | API `savings/*` + `/bo/epargne` branché (P3) |
| **Groupes solidaires (cycle complet : constitution, caution, suivi)** | ✅ | API `/api/v1/groups` (constitution 3-20 membres, produit credit_groupe, membres, clôture) + `/bo/groupes` branché |
| Tontines : cycles, cotisations, levées | ✅ | API `tontines/*` + `/bo/tontines` branché (P2) |

## 7. Recouvrement & contentieux

| Mécanisme | État | Où / note |
| --- | --- | --- |
| Scan des impayés, plan d'escalade J+1 → J+30, relances tracées, score indicatif | ✅ | API collections + `/bo/recouvrement` |
| Contentieux, radiation, rééchelonnement, provisions | ✅ | API litigation + clôtures |

## 8. Comptabilité & reporting

| Mécanisme | État | Où / note |
| --- | --- | --- |
| Écritures automatiques (partie double), journal, contre-passation, saisie manuelle, rapprochement bancaire, clôtures mensuelle/annuelle, immobilisations, provisions, FEC, états financiers | ✅ | API accounting + `/bo/comptabilite` |
| Reporting : KPIs, consolidé multi-agences, LCB-FT, exports | ✅ | API reporting + `/bo/reporting` |
| **Reporting par agence** (filtre structure) | ✗ | cf. plan-structures-agences.md |

## 9. Structures & agences (mécanismes cibles — plan dédié)

| Mécanisme | État |
| --- | --- |
| Sélecteur d'agence + périmètre de consultation commutable (autorisé serveur) | ✗ |
| Filtres par agence sur les listes + dashboards/KPIs par agence | ✗ |
| CRUD structures branché sur l'API (créer/modifier/fermer) | ✗ |
| Gérer une agence : affecter un responsable, transférer des membres, fermer | ✗ |
| Contrôle « qui peut voir telle agence » (RLS existante, non exposée) | 🔶 |

→ **Plan : `plan-structures-agences.md` (phases S1-S6).**

## 10. Notifications, intégrations, imports

| Mécanisme | État | Où / note |
| --- | --- | --- |
| Moteur multi-canal (SMS/email/in-app/WhatsApp), templates, centre de notifications | ✅ | API notifications + `/bo/notifications` |
| Intégrations mobile money / SMS / email (sandbox → prod) | ✅ | API integrations |
| Imports (migration initiale) | ✅ | API imports |
| **Campagnes de relance programmées (UI)** | 🔶 | moteur + templates ; pas d'UI de campagne |

## 11. Paramétrage & configuration

| Mécanisme | État | Où / note |
| --- | --- | --- |
| Produits (CRUD, statut, versionnage) branchés API | ✅ | `/bo/parametrage` |
| Paramètres du tenant (devise, fuseau, seuil) branchés API | ✅ | `/api/v1/tenant/settings` |
| Structures / agences : création, fermeture avec motif, transfert de membre, caisses rattachées | ✅ | `/bo/agences` branché API (S4.3/S5.2) |
| Règles métier (plafonds, relances, escalade) | 🔶 | modales démo — pas de persistance |
| Branding / feature flags (portail) | ✅ | API portal + `/bo/portail` |

## 12. Applications mobiles / desktop

| Mécanisme | État | Où / note |
| --- | --- | --- |
| Socle offline (file d'attente, idempotence, orchestrateur 6 phases) | ✅ | `packages/offline_sync` |
| Apps mobile agent / client / desktop opérateur | ✅ | Flutter (pub) |
| **Sync réel avec l'API 4004 (branchement des apps sur les endpoints)** | 🔶 | mock sync uniquement — `packages/api-contracts` |

## 13. Sauvegarde, DRP, observabilité

| Mécanisme | État | Où / note |
| --- | --- | --- |
| Backups PostgreSQL/Redis, restauration, PITR, exercices | ✅ | `scripts/backup` |
| Métriques Prometheus, alertes, SLA | ✅ | `/metrics` + compose monitoring |
| **Tableau de bord de supervision interne (UI sauvegardes/DRP)** | ✗ | scripts uniquement |

## Synthèse des écarts

| # | Écart majeur | Plan |
| --- | --- | --- |
| E1 | Structures & agences (consultation, filtres, gestion) | plan-structures-agences.md — S1-S3, S4.2, S4.3, S5.1-S5.3, S6 faits ✅ ; S4.1 partiel (périmètre serveur validé, listes démo non filtrées) |
| E2 | Groupes solidaires + tontines (API complète) | ✅ fait (P2 tontines + groupes solidaires) |
| E3 | Épargne complète (retrait, comptes, journaux) | ✅ fait (P3) |
| E4 | Éditeur de rôles & permissions | ✅ fait (P4) |
| E5 | Délégations par montant | ✅ fait (P5 — migration 0021, UI /bo/roles) |
| E6 | Espace client self-service + simulateur public | ✅ fait (P6) |
| E7 | Réinitialisation de mot de passe | ✅ fait (P7) |
| E8 | Vue facturation console + wizard par opérateur | v2 (noté) |
| E9 | UI sauvegardes/DRP + campagnes de relance | v2 |

## Plan global (ordre proposé)

1. **P1 — Structures & agences** (S1-S6 du plan dédié) — débloque le périmètre de
   consultation du DG, demandé par le métier.
2. **P2 — Groupes & tontines** : API modules (constitution, cycles, levées,
   caution solidaire) + branchement des pages démo.
3. **P3 — Épargne complète** : retraits, comptes, journaux par client.
4. **P4 — RBAC éditeur** : créer des rôles, éditer les permissions (super admin /
   DG selon la matrice), propagation aux menus.
5. **P5 — Délégations** : seuils de validation par rôle et par agence.
6. **P6 — Espace client** : application self-service (contrats, échéances,
   opérations, simulateur public).
7. **P7 — Divers v2** : réinitialisation de mot de passe, facturation console,
   wizard pas à pas, UI DRP, campagnes.

> Chaque plan P2 → P7 suivra le même format : point, règles cibles, phases avec
> critères de fin, validation lint/typecheck/tests/E2E, un commit par phase.
> Règle permanente : tout mécanisme est **visible à l'écran, tracé (audit) et
> testé** — pas de fonctionnalité silencieuse.
