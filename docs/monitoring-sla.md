# Monitoring & SLA

## 1. Objectif & périmètre

Ce document définit la **supervision technique** de la plateforme asuka :
métriques, alerting, logs et **SLA** (niveaux de service) proposés aux
opérateurs. Il complète le [Reporting & BI](reporting.md) (métier) par la
supervision **technique et opérationnelle** (santé des services, disponibilité,
performance).

Périmètre couvert :

- **Métriques** : disponibilité, latence, saturation, file de synchro ;
- **Alerting** : règles, canaux, escalade (N1 → N2 → N3) ;
- **Logs** : centralisation, corrélation, rétention ;
- **SLA** : disponibilité cible, fenêtres de maintenance, pénalités, reporting ;
- **Observabilité** : traces, tableaux de bord, revues périodiques.

> Déjà acté : **monitoring** des intégrations (taux de réussite, latence,
> alertes) — [integrations.md](integrations.md) §7 ; alertes de seuil métier
> dès la v1 — [reporting.md](reporting.md) §9. Ce document couvre la couche
> technique transverse.

## 2. Métriques par composant

| Composant           | Métriques clés                                                                                                                                 |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| **API**             | Latence (p50/p95/p99), taux d'erreur (5xx, 4xx), requêtes/s, `/health`                                                                         |
| **PostgreSQL**      | Connexions actives, saturation (IO, CPU), taille, réplication (retard), sauvegardes OK/échec                                                   |
| **Redis**           | Mémoire, évictions, file de synchro (taille, âge du plus ancien), compteurs (reçus émis/jour)                                                  |
| **File de synchro** | Nombre d'opérations en attente/conflit/rejet, âge max, taux de synchro réussie au 1er essai, volume horaire                                    |
| **Web (Next.js)**   | Erreurs côté client (RUM), temps de chargement, disponibilité CDN                                                                              |
| **Objets (S3)**     | Taille, uploads échoués, erreurs de lecture, purge en retard                                                                                   |
| **Intégrations**    | Taux de réussite mobile money, latence fournisseurs, bascules de canal ([integrations.md](integrations.md) §7)                                 |
| **Mobile/Desktop**  | Taux de crash, synchro par appareil, conflits par appareil (rapportés par télémétrie — [mobile-agent-flutter.md](mobile-agent-flutter.md) §12) |

### 2.1 Métriques métier vs techniques

| Type           | Exemples                                                   | Consommateur                                  |
| -------------- | ---------------------------------------------------------- | --------------------------------------------- |
| **Métier**     | PAR 30, taux de recouvrement, encours, clôtures manquantes | DG, agences ([reporting.md](reporting.md) §2) |
| **Techniques** | Latence API, file de synchro, saturation DB, disponibilité | Équipe plateforme, ops                        |

> Les deux sont **complémentaires** : une alerte métier (clôture manquante) peut
> être causée par un incident technique (API down) — les tableaux de bord les
> rapprochent.
>
> ⚠️ Les opérations **côté appareil** restent légitimement en attente pendant
> les coupures réseau terrain (zones sans couverture) — l'alerte sur la file
> vise la file **serveur** (appareil connecté mais opération non traitée), pas
> les appareils hors-ligne par conception ([offline-sync.md](offline-sync.md) §5).

## 3. Alerting

### 3.1 Règles (exemples)

| Règle                              | Seuil                                                            | Criticité | Canal             |
| ---------------------------------- | ---------------------------------------------------------------- | --------- | ----------------- |
| **API down**                       | `/health` KO 3 fois / 5 min                                      | Critique  | Pager (N1), Slack |
| **Latence API p95**                | > 1 s pendant 10 min                                             | Élevée    | Slack, email      |
| **Taux d'erreur 5xx**              | > 1 % pendant 5 min                                              | Critique  | Pager (N1), Slack |
| **File de synchro bloquée**        | opération > 1 h en attente, **côté serveur** (appareil connecté) | Élevée    | Slack, email      |
| **Conflits en hausse**             | + 50 % vs moyenne 7 j                                            | Moyenne   | Slack (équipe)    |
| **Sauvegarde échouée**             | 1 échec                                                          | Critique  | Pager (N1)        |
| **Disque / mémoire**               | > 85 %                                                           | Élevée    | Slack, email      |
| **Échec intégration mobile money** | > 5 % sur 10 min                                                 | Élevée    | Pager (N2), Slack |

> ✅ **Sprint 9 (SP9-T3)** : l'API expose **`/metrics`** (Prometheus) — les
> alertes « API down », « taux d'erreur 5xx > 5 % » (`ApiErrorRateHigh`),
> « latence p95 > 1 s » (`ApiLatencyHigh`) et « burst d'erreurs »
> (`ApiErrorBurst`) sont configurées dans
> `docker/monitoring/alert.rules.yml` et scrapées par le job « api » de
> `prometheus.yml`. Endpoint protégé par `METRICS_TOKEN` si exposé publiquement.

### 3.2 Escalade

```
N1 (ops) ── non résolu 30 min ──► N2 (développeur on-call) ── 2 h ──► N3 (équipe complète)
   │                                                                │
   └─ communication opérateur (statut)                              └─ post-mortem (si incident majeur)
```

- **Canaux** : pager (astreinte), Slack/Teams (équipe), email (opérateurs) ;
- **Silencing** : pendant les fenêtres de maintenance planifiées (annoncées —
  §5.2) ;
- **Post-mortem** : pour tout incident critique — chronologie, cause, actions,
  suivi (archivé dans le registre des risques, [planning.md](planning.md) §7).

## 4. Logs & observabilité

| Exigence              | Implémentation                                                                                                                                                    |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Logs structurés**   | JSON (niveaux, corrélation `request_id`), version de l'app, tenant, structure. ✅ **Sprint 9** : une ligne JSON par requête (ts, requestId, method, path, status, durationMs, tenant, user, ip) + erreurs 5xx structurées (`apps/api/src/middleware/hardening.ts`)                                                                                    |
| **Centralisation**    | Collector unique + stockage central (rétention : 30 j actifs, 1 an archivé)                                                                                       |
| **Corrélation**       | Traces distributées (API → DB → Redis → intégrations) via `trace_id`                                                                                              |
| **Audit vs logs**     | L'**audit** (qui/quoi) reste dans `audit_log` PostgreSQL (écriture seule — [database-schema.md](database-schema.md) §11.4) ; les **logs** techniques sont séparés |
| **Sécurité des logs** | Pas de secrets/mot de passe dans les logs ; accès restreint                                                                                                       |

> Les logs techniques ne **remplacent pas** l'audit métier : un incident de
> sécurité (ex. accès suspect) est analysé dans l'audit, corrélé aux logs
> techniques via les identifiants de session.

## 5. SLA (niveaux de service)

### 5.1 Engagements (objectifs v1)

| Indicateur            | Cible                                                         | Fenêtre de mesure | Note                                                               |
| --------------------- | ------------------------------------------------------------- | ----------------- | ------------------------------------------------------------------ |
| **Disponibilité API** | ≥ 99,5 %                                                      | Mensuel           | Fenêtres de maintenance exclues                                    |
| **Disponibilité web** | ≥ 99,5 %                                                      | Mensuel           | —                                                                  |
| **RPO**               | ≤ 15 min                                                      | —                 | Voir [backup-disaster-recovery.md](backup-disaster-recovery.md) §2 |
| **RTO**               | ≤ 4 h                                                         | —                 | Incident majeur (PRA)                                              |
| **Latence API p95**   | ≤ 1 s                                                         | Mensuel           | Hors mobile money (réseau tiers)                                   |
| **Synchro mobile**    | ≥ 99 % des opérations synchronisées < 5 min après reconnexion | Mensuel           | Cible de santé terrain                                             |

> Ces engagements sont des **objectifs** à affiner avec l'opérateur au sprint 0
> (volume, budget, contrats de service).

### 5.2 Fenêtres de maintenance

- **Fenêtre hebdomadaire** : dimanche 02:00–04:00 UTC (basse activité — marché
  de l'opérateur) ;
- **Annonce** : 7 jours à l'avance aux opérateurs (email, espace opérateur) ;
- **Bannière** : le portail opérateur affiche la maintenance planifiée.

### 5.3 Reporting du SLA

- **Mensuel** : disponibilité atteinte, incidents, temps de résolution,
  exclusions de maintenance — rapport envoyé aux opérateurs ;
- **Tolérances** : une panne du **fournisseur mobile money** est imputée au
  fournisseur (pas au SLA plateforme) ;
- **Pénalités** : à définir contractuellement (remise d'abonnement, crédits) —
  hors périmètre technique.

> **✅ Sprint 20 livré (SP20-T3 — socle)** : supervision plateforme implémentée —
> `GET /api/v1/platform/supervision` (KPI par opérateur, jamais de données métier)
> et `GET /api/v1/platform/tenants/:id/health` (activité 7 j, jobs d'import,
> sync en attente, sessions support) — [multi-tenant.md](multi-tenant.md) §5.1 ;
> endpoint `/health` + `/api/v1/health/db` déjà en place (SP9).
>
> **✅ Mesure SLA automatisée (SP20-T3)** : script `yarn sla:measure` (depuis
> `apps/api`) — sondes `/health`, calcul disponibilité + latence p50/p95/p99 +
> écart-type, comparaison aux cibles (dispo ≥ 99,5 %, p95 ≤ 1 s), rapport
> markdown archivé dans `docs/reports/`.
>
> **Première mesure (12/08/2026, API locale)** : **disponibilité 100 % ·
> latence p95 = 5,3 ms · 0 échec · SLA respecté** — rapport
> [reports/sla-2026-08-12.md](reports/sla-2026-08-12.md). À relancer sur la
> fenêtre mensuelle complète dès l'exploitation réelle (objectif 1ᵉʳ mois).

## 6. Tableaux de bord & revues

| Vue                   | Audience          | Contenu                                                                                                                |
| --------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Vue en temps réel** | Ops               | Santé des services, file de synchro, alertes actives, intégrations                                                     |
| **Vue opérateur**     | Équipe plateforme | SLA par opérateur, incidents, latence, capacité                                                                        |
| **Vue santé terrain** | Équipe produit    | Synchro par appareil, conflits, taux de réussite au 1er essai ([mobile-agent-flutter.md](mobile-agent-flutter.md) §12) |
| **Revue mensuelle**   | Tous              | Tendances, incidents majeurs, capacité, actions                                                                        |

> **Revue mensuelle de capacité** : consommation DB/Redis/objets, tendances de
> volume (clients, opérations, synchro) — décision de dimensionnement
> ([architecture.md](architecture.md) §10).

## 7. Matrice de référence

| Référence                                                  | Sujet                                     |
| ---------------------------------------------------------- | ----------------------------------------- |
| [integrations.md](integrations.md) §7                      | Monitoring des fournisseurs et continuité |
| [reporting.md](reporting.md) §2, §9                        | Métriques métier, alertes de seuil        |
| [backup-disaster-recovery.md](backup-disaster-recovery.md) | RPO/RTO, sauvegardes, PRA                 |
| [offline-sync.md](offline-sync.md) §8                      | File de synchro, Redis                    |
| [mobile-agent-flutter.md](mobile-agent-flutter.md) §12     | Télémétrie mobile, santé terrain          |
| [deployment.md](deployment.md)                             | Déploiement, `/health`, environnements    |
