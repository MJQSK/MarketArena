#!/usr/bin/env bash
# Atomic WAL-safe daily SQLite backup for MarketArena (keeps last 14 days, min 3 backups)
set -euo pipefail
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
umask 077

BACKUP_DIR="/opt/marketarena-backups"
LOCK_FILE="/var/lock/marketarena-backup.lock"
STAMP="$(date +%Y%m%d-%H%M%S)"
TMP_IN_CONTAINER="/app/data/.backup-${STAMP}.sqlite"
OUT_FILE="${BACKUP_DIR}/marketarena-${STAMP}.sqlite"

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

exec 9>"${LOCK_FILE}"
flock -n 9 || { echo "Backup already running, skipping."; exit 0; }

cleanup() {
  docker exec marketarena rm -f "${TMP_IN_CONTAINER}" >/dev/null 2>&1 || true
  rm -f "${OUT_FILE}" >/dev/null 2>&1 || true
}
trap cleanup EXIT

# Verify DB exists and is non-empty before backing up
docker exec marketarena node -e "
  const fs = require('node:fs');
  const p = '/app/data/marketarena.sqlite';
  if (!fs.existsSync(p) || fs.statSync(p).size < 4096) {
    console.error('Source SQLite DB missing or empty; aborting backup.');
    process.exit(1);
  }
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(p);
  db.exec('PRAGMA busy_timeout = 10000;');
  db.exec(\"VACUUM INTO '${TMP_IN_CONTAINER}'\");
  db.close();
  const checkDb = new DatabaseSync('${TMP_IN_CONTAINER}');
  const res = checkDb.prepare('PRAGMA integrity_check;').get();
  checkDb.close();
  if (!res || Object.values(res)[0] !== 'ok') {
    console.error('Backup integrity_check failed:', res);
    process.exit(1);
  }
"

docker cp "marketarena:${TMP_IN_CONTAINER}" "${OUT_FILE}"
gzip -f "${OUT_FILE}"
chmod 600 "${OUT_FILE}.gz"
trap - EXIT
docker exec marketarena rm -f "${TMP_IN_CONTAINER}" >/dev/null 2>&1 || true

# Prune backups older than 14 days only if at least 3 backups remain
TOTAL="$(find "${BACKUP_DIR}" -maxdepth 1 -name 'marketarena-*.sqlite.gz' | wc -l)"
if [ "${TOTAL}" -gt 3 ]; then
  find "${BACKUP_DIR}" -maxdepth 1 -name 'marketarena-*.sqlite.gz' -mtime +14 -delete
fi
echo "Backup verified & saved: ${OUT_FILE}.gz"
