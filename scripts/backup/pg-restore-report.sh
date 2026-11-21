#!/usr/bin/env bash
# =============================================================================
# Rapport d'exercice de restauration (D10c) — alimente /bo/sauvegardes.
# À appeler à la fin de chaque exercice (mensuel, PRA) : écrit un fichier JSON
# dans ${BACKUP_DIR}/restore-reports/ ; l'API le lit, elle n'écrit jamais.
#
# Usage :
#   BACKUP_DIR=/backups STARTED_AT=2026-11-21T02:00:00Z FINISHED_AT=2026-11-21T02:42:00Z \
#   STATUS=reussi KIND=mensuel BACKUP_NAME=20261121_020000 CHECKS_PASSED=16 CHECKS_TOTAL=16 \
#   NOTES="Restauration sur base jetable" ./scripts/backup/pg-restore-report.sh
#
# STATUS : reussi | partiel | echec — KIND : mensuel | pra | ponctuel
# =============================================================================
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:?BACKUP_DIR requis}"
STARTED_AT="${STARTED_AT:?STARTED_AT requis (ISO 8601)}"
FINISHED_AT="${FINISHED_AT:?FINISHED_AT requis (ISO 8601)}"
STATUS="${STATUS:?STATUS requis (reussi|partiel|echec)}"
KIND="${KIND:-mensuel}"

case "${STATUS}" in reussi|partiel|echec) ;; *) echo "STATUS invalide" >&2; exit 1 ;; esac

OUT_DIR="${BACKUP_DIR}/restore-reports"
mkdir -p "${OUT_DIR}"
OUT="${OUT_DIR}/$(date -u +%Y%m%d_%H%M%S)-${KIND}.json"

# Échappe les guillemets et antislash des champs texte libres.
esc() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'; }

cat > "${OUT}" <<JSON
{
  "kind": "$(esc "${KIND}")",
  "startedAt": "$(esc "${STARTED_AT}")",
  "finishedAt": "$(esc "${FINISHED_AT}")",
  "status": "${STATUS}",
  "backupName": "$(esc "${BACKUP_NAME:-}")",
  "targetTime": "$(esc "${RESTORE_TARGET:-}")",
  "checks": { "passed": ${CHECKS_PASSED:-0}, "total": ${CHECKS_TOTAL:-0} },
  "notes": "$(esc "${NOTES:-}")"
}
JSON
echo "Rapport écrit : ${OUT}"
