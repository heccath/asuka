#!/usr/bin/env bash
# =============================================================================
# Restauration PostgreSQL (SP0-T6) — PITR jusqu'à une cible donnée.
# À exécuter dans un conteneur postgres NEUF (data dir vide).
#
# Usage :
#   BACKUP_DIR=/backups/base/20260811_023000 RESTORE_TARGET='2026-08-11 08:12:00'
#   ./scripts/backup/pg-restore.sh
#
# ⚠️ Procédure testée mensuellement en staging (cible RTO 4 h).
# =============================================================================
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:?BACKUP_DIR requis (pg_basebackup -Ft -z)}"
RESTORE_TARGET="${RESTORE_TARGET:?RESTORE_TARGET requis (ex: 2026-08-11 08:12:00)}"
DATA_DIR="${DATA_DIR:-/var/lib/postgresql/data}"
WAL_DIR="${WAL_DIR:-/backups/wal}"

echo "→ Nettoyage du data dir (postgres ARRÊTÉ requis)"
rm -rf "${DATA_DIR}/*"

echo "→ Extraction de la base ${BACKUP_DIR}"
tar -xzf "${BACKUP_DIR}/base.tar.gz" -C "${DATA_DIR}"
[ -f "${BACKUP_DIR}/pg_wal.tar.gz" ] && tar -xzf "${BACKUP_DIR}/pg_wal.tar.gz" -C "${DATA_DIR}"

# PostgreSQL ≥ 12 : recovery.conf a disparu → postgresql.auto.conf + recovery.signal
echo "→ Configuration du recovery (target ${RESTORE_TARGET})"
cat >> "${DATA_DIR}/postgresql.auto.conf" <<EOF
restore_command = 'cp ${WAL_DIR}/%f %p'
recovery_target_time = '${RESTORE_TARGET}'
recovery_target_action = 'promote'
EOF
: > "${DATA_DIR}/recovery.signal"

echo "✅ Redémarrez postgres — la restauration s'applique puis promeut la base."
echo "   Vérif : SELECT pg_is_in_recovery(); puis contrôles métier (recette)."
