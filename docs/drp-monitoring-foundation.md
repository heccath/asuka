# Socle DRP & monitoring (SP0-T6 / SP0-T7)

> Livrables du sprint 0 : scripts de sauvegarde/restauration, stack Prometheus,
> 3 alertes N1 — et **cibles à signer PO** (fiche : [sprint0-decisions.md](sprint0-decisions.md)).

## 1. Socle DRP (SP0-T6)

| Élément              | Livrable                                                               | Emplacement                                                     |
| -------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------- |
| Sauvegarde PITR      | `pg_basebackup -Ft -z` journalière + WAL archiving continu (RPO 5 min) | [scripts/backup/pg-backup.sh](../scripts/backup/pg-backup.sh)   |
| Restauration         | Recovery ciblé (`recovery_target_time`) + promotion                    | [scripts/backup/pg-restore.sh](../scripts/backup/pg-restore.sh) |
| Conservation         | Base : 35 jours ; mensuel : 13 mois ; WAL : 70 jours                   | (script)                                                        |
| Test de restauration | **Mensuel en staging**, automatique (à brancher en CI nightly)         | [test-strategy.md](test-strategy.md) §4                         |
| Cibles v1 proposées  | **RPO 5 min / RTO 4 h** — à signer PO                                  | [sprint0-decisions.md](sprint0-decisions.md) §2                 |

## 2. Socle monitoring (SP0-T7)

| Élément         | Livrable                                                | Emplacement                                                              |
| --------------- | ------------------------------------------------------- | ------------------------------------------------------------------------ |
| Collecte        | Prometheus + postgres-exporter + Grafana                | [docker/monitoring/](../docker/monitoring/docker-compose.monitoring.yml) |
| 3 alertes N1    | `ApiDown`, `PostgresDown`, `DiskSpaceLow`               | [alert.rules.yml](../docker/monitoring/alert.rules.yml)                  |
| Logs structurés | Convention : JSON sur stdout, `@repo/logger` en Phase 0 | [architecture.md](architecture.md) §4                                    |
| Dashboard ops   | Grafana « base » (dispo, latence, espace)               | à configurer en Phase 0                                                  |

## 3. Reste à faire en Phase 0 (Sprint 1)

- Exporter `/metrics` applicatif (API) + redis_exporter ;
- Alertmanager (email/Telegram) ;
- Playbook d'incident N1 (runbook) ;
- Journalisation d'accès + métriques métier (encours, file `sync_queue`).
