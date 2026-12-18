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
  PUBLIC_IP="$(curl -fsSL https://api.ipify.org || hostname -I | awk '{print $1}')"
  DEFAULT_DOMAIN="${PUBLIC_IP//./-}.sslip.io"
  read -r -p "Domain for MarketArena [${DEFAULT_DOMAIN}]: " INPUT_DOMAIN </dev/tty
  ARENA_DOMAIN="${INPUT_DOMAIN:-$DEFAULT_DOMAIN}"

  read -r -s -p "Strong password for 'teacher' host account: " INPUT_PASS </dev/tty
  echo
  if [ -z "${INPUT_PASS}" ]; then
    echo "Error: password cannot be empty." >&2
    exit 1
  fi

  cat > .env <<EOF
ARENA_DOMAIN=${ARENA_DOMAIN}
MARKETARENA_HOST_PASSWORD=${INPUT_PASS}
EOF
  chmod 600 .env
else
  echo "[3/5] Existing .env found — keeping current configuration."
  # shellcheck disable=SC1091
  source .env
fi

echo "[4/5] Building and launching MarketArena + Caddy HTTPS..."
docker compose up -d --build

echo "[5/5] Installing daily 03:00 SQLite backup cron..."
chmod +x "${INSTALL_DIR}/deploy-vps/backup-sqlite.sh"
(crontab -l 2>/dev/null | grep -v "backup-sqlite.sh" || true; echo "0 3 * * * ${INSTALL_DIR}/deploy-vps/backup-sqlite.sh >> /var/log/marketarena-backup.log 2>&1") | crontab -

echo ""
echo "Checking container health..."
sleep 4
docker exec marketarena node -e "fetch('http://127.0.0.1:3470/api/health').then(r=>r.text()).then(console.log)"
echo ""
echo "Done! Open: https://${ARENA_DOMAIN}"
echo "To update later: cd ${INSTALL_DIR} && git pull && cd deploy-vps && docker compose up -d --build"
