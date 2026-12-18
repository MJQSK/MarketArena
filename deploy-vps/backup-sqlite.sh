#!/usr/bin/env bash
# Atomic WAL-safe daily SQLite backup for MarketArena (keeps last 14 backups)
set -euo pipefail

BACKUP_DIR="/opt/marketarena-backups"
STAMP="$(date +%Y%m%d-%H%M%S)"
TMP_IN_CONTAINER="/app/data/.backup-${STAMP}.sqlite"
OUT_FILE="${BACKUP_DIR}/marketarena-${STAMP}.sqlite"

mkdir -p "${BACKUP_DIR}"

docker exec marketarena node -e "
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync('/app/data/marketarena.sqlite');
  db.exec(\"VACUUM INTO '${TMP_IN_CONTAINER}'\");
  db.close();
"

docker cp "marketarena:${TMP_IN_CONTAINER}" "${OUT_FILE}"
docker exec marketarena rm -f "${TMP_IN_CONTAINER}"
gzip -f "${OUT_FILE}"

# Prune backups older than 14 days
find "${BACKUP_DIR}" -name "marketarena-*.sqlite.gz" -mtime +14 -delete
echo "Backup saved: ${OUT_FILE}.gz"
