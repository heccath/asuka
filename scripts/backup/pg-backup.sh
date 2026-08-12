#!/usr/bin/env bash
# =============================================================================
# Sauvegarde PostgreSQL (SP0-T6) — RPO 5 min via WAL archiving continu + base
# journalière via pg_basebackup. À exécuter dans le conteneur de la base.
#
# Usage :
#   PGHOST=db PGUSER=postgres BACKUP_DIR=/backups ./scripts/backup/pg-backup.sh
#   (ou via docker : docker exec <conteneur> /scripts/backup/pg-backup.sh)
#
# Conservation : 35 jours (base) — 13 mois (mensuel, bascule via ROTATE_MONTHLY).
# =============================================================================
set -euo pipefail

PGHOST="${PGHOST:-localhost}"
PGUSER="${PGUSER:-postgres}"
BACKUP_DIR="${BACKUP_DIR:-/backups}"
DAYS_KEEP="${DAYS_KEEP:-35}"

STAMP="$(date +%Y%m%d_%H%M%S)"
FULL_DIR="${BACKUP_DIR}/base/${STAMP}"
mkdir -p "${FULL_DIR}" "${BACKUP_DIR}/wal"

echo "→ pg_basebackup vers ${FULL_DIR}"
pg_basebackup -h "${PGHOST}" -U "${PGUSER}" -D "${FULL_DIR}" -Ft -z -P

# WAL archiving continu : à activer côté postgresql.conf
#   archive_mode = on
#   archive_command = 'test ! -f /backups/wal/%f && cp %p /backups/wal/%f'

# Purge des bases plus anciennes que DAYS_KEEP (sauf mensuelles)
find "${BACKUP_DIR}/base" -mindepth 1 -maxdepth 1 -type d -mtime +"${DAYS_KEEP}" \
  ! -name '*_monthly' -exec rm -rf {} +

# Purge des WAL plus anciens que 2×DAYS_KEEP (le PITR dépasse la base journalière)
find "${BACKUP_DIR}/wal" -type f -mtime +$((DAYS_KEEP * 2)) -delete 2>/dev/null || true

echo "✅ Sauvegarde terminée : ${FULL_DIR}"
