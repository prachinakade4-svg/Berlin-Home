#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# Hetzner CX22 (Ubuntu 24.04) — one-shot VPS bootstrap
# Run as root directly after SSH-ing into a fresh server:
#   bash <(curl -fsSL https://raw.githubusercontent.com/YOU/berlin-wohnung-bot/main/deploy/hetzner-setup.sh)
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/YOU/berlin-wohnung-bot.git}"
APP_USER="wohnung"
APP_DIR="/home/${APP_USER}/berlin-wohnung-bot"

echo "═══════════════════════════════════════════════════════════"
echo "  Berlin Wohnung Bot — VPS setup"
echo "═══════════════════════════════════════════════════════════"

# ── 1. System update ──────────────────────────────────────────────────────────
echo "[1/7] Updating apt..."
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get upgrade -y -qq

# ── 2. Docker ─────────────────────────────────────────────────────────────────
echo "[2/7] Installing Docker..."
if ! command -v docker &>/dev/null; then
    curl -fsSL https://get.docker.com | sh
fi
systemctl enable docker
systemctl start docker

# Docker Compose plugin (v2)
if ! docker compose version &>/dev/null; then
    apt-get install -y -qq docker-compose-plugin
fi

echo "  Docker $(docker --version)"
echo "  Compose $(docker compose version)"

# ── 3. Non-root user ──────────────────────────────────────────────────────────
echo "[3/7] Creating user '${APP_USER}'..."
if ! id "${APP_USER}" &>/dev/null; then
    useradd -m -s /bin/bash "${APP_USER}"
    echo "${APP_USER} ALL=(ALL) NOPASSWD:ALL" > "/etc/sudoers.d/${APP_USER}"
fi
usermod -aG docker "${APP_USER}"

# ── 4. Firewall ───────────────────────────────────────────────────────────────
echo "[4/7] Configuring ufw + fail2ban..."
apt-get install -y -qq ufw fail2ban

# Allow only SSH
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
echo "y" | ufw enable

# fail2ban — protect SSH
systemctl enable fail2ban
systemctl start fail2ban

# ── 5. Clone repo ─────────────────────────────────────────────────────────────
echo "[5/7] Cloning repo to ${APP_DIR}..."
if [ ! -d "${APP_DIR}/.git" ]; then
    sudo -u "${APP_USER}" git clone "${REPO_URL}" "${APP_DIR}"
else
    echo "  Repo already cloned — pulling latest..."
    sudo -u "${APP_USER}" git -C "${APP_DIR}" pull
fi

# ── 6. Environment ────────────────────────────────────────────────────────────
echo "[6/7] Setting up .env..."
ENV_FILE="${APP_DIR}/.env"
if [ ! -f "${ENV_FILE}" ]; then
    cp "${APP_DIR}/.env.example" "${ENV_FILE}"
    echo ""
    echo "  ┌────────────────────────────────────────────────────────┐"
    echo "  │  ACTION REQUIRED                                       │"
    echo "  │  Fill in your secrets in:                              │"
    echo "  │  ${ENV_FILE}"
    echo "  │                                                        │"
    echo "  │  Then run:                                             │"
    echo "  │  cd ${APP_DIR} && docker compose up -d │"
    echo "  └────────────────────────────────────────────────────────┘"
    echo ""
    read -rp "  Press ENTER when you've filled in .env, or Ctrl-C to exit and do it later: "
fi

# ── 7. Start services ─────────────────────────────────────────────────────────
echo "[7/7] Starting Docker Compose services..."
cd "${APP_DIR}"
sudo -u "${APP_USER}" docker compose pull --quiet || true
sudo -u "${APP_USER}" docker compose up -d --build

echo ""
echo "═══════════════════════════════════════════════════════════"
echo "  Setup complete!"
echo ""
echo "  View logs:   cd ${APP_DIR} && docker compose logs -f"
echo "  Stop:        docker compose down"
echo "  Restart:     docker compose restart"
echo ""
echo "  The bot is starting in DRY_RUN=true mode."
echo "  Watch logs for 24 h, then edit .env → DRY_RUN=false"
echo "  and run: docker compose restart auto-replier"
echo "═══════════════════════════════════════════════════════════"
