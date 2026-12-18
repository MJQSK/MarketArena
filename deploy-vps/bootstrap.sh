#!/usr/bin/env bash
# MarketArena One-Command Ubuntu VPS Bootstrap (Alibaba Cloud HK / AWS Lightsail / DigitalOcean)
set -euo pipefail

REPO_URL="https://github.com/MJQSK/MarketArena.git"
INSTALL_DIR="/opt/marketarena"

echo "=== MarketArena VPS Setup (Docker + Caddy HTTPS) ==="

if ! command -v docker >/dev/null 2>&1; then
  echo "[1/5] Installing Docker..."
  curl -fsSL https://get.docker.com | sh
  systemctl enable --now docker
else
  echo "[1/5] Docker already installed."
fi

if ! command -v git >/dev/null 2>&1; then
  apt-get update -y && apt-get install -y git
fi

echo "[2/5] Fetching MarketArena repository..."
if [ -d "${INSTALL_DIR}/.git" ]; then
  git -C "${INSTALL_DIR}" pull --ff-only
else
  git clone "${REPO_URL}" "${INSTALL_DIR}"
fi

cd "${INSTALL_DIR}/deploy-vps"

if [ ! -f .env ]; then
  echo "[3/5] Configuring domain & host password..."
  PUBLIC_IP="$(curl -fsSL --max-time 5 https://api.ipify.org || hostname -I | awk '{print $1}')"
  DEFAULT_DOMAIN="${PUBLIC_IP//./-}.sslip.io"
  read -r -p "Domain for MarketArena [${DEFAULT_DOMAIN}]: " INPUT_DOMAIN </dev/tty
  ARENA_DOMAIN="${INPUT_DOMAIN:-$DEFAULT_DOMAIN}"

  read -r -s -p "Strong password for 'teacher' host account (min 8 chars): " INPUT_PASS </dev/tty
  echo
  if [ "${#INPUT_PASS}" -lt 8 ]; then
    echo "Error: password must be at least 8 characters." >&2
    exit 1
  fi

  # Escape \, ", and $ for double-quoted Docker Compose .env safety
  SAFE_PASS="${INPUT_PASS//\\/\\\\}"
  SAFE_PASS="${SAFE_PASS//\"/\\\"}"
  SAFE_PASS="${SAFE_PASS//\$/\$\$}"
  umask 077
  printf 'ARENA_DOMAIN=%s\nMARKETARENA_HOST_PASSWORD="%s"\nMARKETARENA_SEED_DEMO=false\n' "${ARENA_DOMAIN}" "${SAFE_PASS}" > .env
  chmod 600 .env
else
  echo "[3/5] Existing .env found — keeping current configuration."
  ARENA_DOMAIN="$(awk -F= '/^ARENA_DOMAIN=/{print $2; exit}' .env)"
fi

echo "[4/5] Building and launching MarketArena + Caddy HTTPS..."
docker compose up -d --build

echo "[5/5] Installing daily 03:00 SQLite backup cron..."
chmod +x "${INSTALL_DIR}/deploy-vps/backup-sqlite.sh"
(crontab -l 2>/dev/null | grep -v "backup-sqlite.sh" || true; echo "0 3 * * * ${INSTALL_DIR}/deploy-vps/backup-sqlite.sh >> /var/log/marketarena-backup.log 2>&1") | crontab -

echo ""
echo "Checking container health..."
HEALTH_OK=0
for _ in $(seq 1 15); do
  if docker exec marketarena node -e "fetch('http://127.0.0.1:3470/api/health').then(async r=>{if(!r.ok)process.exit(1);console.log(await r.text());process.exit(0)}).catch(()=>process.exit(1))" 2>/dev/null; then
    HEALTH_OK=1
    break
  fi
  sleep 2
done
if [ "${HEALTH_OK}" -ne 1 ]; then
  echo "Warning: container health check did not pass within 30s. Inspect logs with: docker compose logs marketarena" >&2
  exit 1
fi
echo ""
echo "Done! Open: https://${ARENA_DOMAIN}"
echo "To update later: cd ${INSTALL_DIR} && git pull && cd deploy-vps && docker compose up -d --build"
