#!/usr/bin/env bash
# agent/install.sh
# ─────────────────────────────────────────────────────────────────────────────
# Operator install script — run on the TARGET server (not the build machine).
#
# Usage:
#   # Copy binary and this script to target first, then:
#   sudo bash install.sh
#
# What it does:
#   1. Installs binary to /usr/local/bin/dns-sentinel-agent
#   2. Creates /etc/dns-sentinel/ config directory
#   3. Installs systemd service (auto-restart, hardened unit)
#   4. Prompts operator to fill in config if .env missing
#   5. Enables and starts the service
# ─────────────────────────────────────────────────────────────────────────────

set -euo pipefail

# ── Must run as root ───────────────────────────────────────────────────────────
[[ $EUID -eq 0 ]] || { echo "Run with sudo."; exit 1; }

# ── Paths ──────────────────────────────────────────────────────────────────────
BINARY_NAME="dns-sentinel-agent"
INSTALL_DIR="/usr/local/bin"
CONFIG_DIR="/etc/dns-sentinel"
SERVICE_NAME="dns-sentinel-agent"
SERVICE_FILE="/etc/systemd/system/${SERVICE_NAME}.service"
LOG_DIR="/var/log/dns-sentinel"

# ── Colours ────────────────────────────────────────────────────────────────────
GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'
BOLD='\033[1m'; NC='\033[0m'

info()    { echo -e "${CYAN}[install]${NC} $*"; }
success() { echo -e "${GREEN}[install]${NC} $*"; }
warn()    { echo -e "${YELLOW}[install]${NC} $*"; }

# ── Find binary (next to install.sh or current dir) ────────────────────────────
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BINARY=""
for candidate in "$SCRIPT_DIR/$BINARY_NAME" "$(pwd)/$BINARY_NAME" "/tmp/$BINARY_NAME"; do
    [[ -f "$candidate" ]] && { BINARY="$candidate"; break; }
done
[[ -n "$BINARY" ]] || {
    echo "ERROR: dns-sentinel-agent binary not found."
    echo "Copy the binary to the same directory as install.sh."
    exit 1
}

echo ""
echo -e "${BOLD}DNS Sentinel Agent — Installer${NC}"
echo "────────────────────────────────────"
info "Binary  : $BINARY"
info "Install : $INSTALL_DIR/$BINARY_NAME"
info "Config  : $CONFIG_DIR/.env"
info "Service : $SERVICE_FILE"
echo ""

# ── Stop existing service if running ──────────────────────────────────────────
if systemctl is-active --quiet "$SERVICE_NAME" 2>/dev/null; then
    info "Stopping existing service..."
    systemctl stop "$SERVICE_NAME"
fi

# ── Install binary ─────────────────────────────────────────────────────────────
info "Installing binary..."
install -m 755 "$BINARY" "$INSTALL_DIR/$BINARY_NAME"
success "Installed → $INSTALL_DIR/$BINARY_NAME"

# ── Create dedicated system user ───────────────────────────────────────────────
# Agent needs root for CAP_NET_RAW (packet capture).
# We grant the specific capability rather than running as full root.
if ! id -u sentinel-agent &>/dev/null; then
    info "Creating system user: sentinel-agent"
    useradd --system --no-create-home --shell /sbin/nologin sentinel-agent
fi

# ── Grant CAP_NET_RAW to binary (no full root needed at runtime) ───────────────
if command -v setcap &>/dev/null; then
    setcap cap_net_raw,cap_net_admin=eip "$INSTALL_DIR/$BINARY_NAME"
    success "Capabilities set: cap_net_raw,cap_net_admin"
else
    warn "setcap not found — agent will need to run as root."
    warn "Install libcap2-bin: apt install libcap2-bin"
fi

# ── Config directory ───────────────────────────────────────────────────────────
install -d -m 750 -o sentinel-agent -g sentinel-agent "$CONFIG_DIR"
install -d -m 755 "$LOG_DIR"

# ── Write .env if not present ──────────────────────────────────────────────────
ENV_FILE="$CONFIG_DIR/.env"
if [[ ! -f "$ENV_FILE" ]]; then
    info "No .env found. Creating from template..."
    cat > "$ENV_FILE" << 'EOF'
# DNS Sentinel Agent — edit and fill in your values
SENTINEL_API_KEY=dnssentinel_REPLACE_ME
SENTINEL_API_URL=https://REPLACE_ME.your-backend.com
SENTINEL_ORG_ID=REPLACE_ME_UUID

# Optional
# SENTINEL_INTERFACE=eth0
# SENTINEL_BATCH_SIZE=50
# SENTINEL_FLUSH_INTERVAL=5
# SENTINEL_VERIFY_TLS=true
EOF
    chmod 640 "$ENV_FILE"
    chown sentinel-agent:sentinel-agent "$ENV_FILE"
    warn ""
    warn "  ┌────────────────────────────────────────────────────────────┐"
    warn "  │  ACTION REQUIRED: Fill in your config before starting.     │"
    warn "  │  Edit: $ENV_FILE    │"
    warn "  └────────────────────────────────────────────────────────────┘"
    warn ""
    NEEDS_CONFIG=true
else
    success "Config file already exists: $ENV_FILE"
    NEEDS_CONFIG=false
fi

# ── Install systemd service ────────────────────────────────────────────────────
info "Installing systemd service..."
cat > "$SERVICE_FILE" << EOF
[Unit]
Description=DNS Sentinel Agent
Documentation=https://github.com/your-org/dns-sentinel
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=60
StartLimitBurst=5

[Service]
Type=simple
User=sentinel-agent
Group=sentinel-agent

# Load config from /etc/dns-sentinel/.env
EnvironmentFile=${CONFIG_DIR}/.env

ExecStart=${INSTALL_DIR}/${BINARY_NAME}
ExecReload=/bin/kill -HUP \$MAINPID

# Auto-restart on crash — not on deliberate stop (systemctl stop)
Restart=on-failure
RestartSec=10s

# Hardening
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadOnlyPaths=/
ReadWritePaths=${LOG_DIR}

# Logging — journald captures stdout/stderr automatically
StandardOutput=journal
StandardError=journal
SyslogIdentifier=dns-sentinel-agent

# Give agent time to flush remaining queries on shutdown
TimeoutStopSec=15

[Install]
WantedBy=multi-user.target
EOF

chmod 644 "$SERVICE_FILE"
success "Service file: $SERVICE_FILE"

# ── Reload systemd ─────────────────────────────────────────────────────────────
systemctl daemon-reload
success "systemd daemon reloaded"

# ── Enable service ─────────────────────────────────────────────────────────────
systemctl enable "$SERVICE_NAME"
success "Service enabled (starts on boot)"

# ── Start or remind operator ───────────────────────────────────────────────────
echo ""
if $NEEDS_CONFIG; then
    echo -e "${BOLD}Next steps:${NC}"
    echo -e "  1. Edit config:   ${YELLOW}nano $ENV_FILE${NC}"
    echo -e "  2. Start agent:   ${YELLOW}systemctl start $SERVICE_NAME${NC}"
    echo -e "  3. Check logs:    ${YELLOW}journalctl -u $SERVICE_NAME -f${NC}"
else
    info "Starting service..."
    systemctl start "$SERVICE_NAME"
    sleep 2
    if systemctl is-active --quiet "$SERVICE_NAME"; then
        success "Agent is running!"
        echo ""
        journalctl -u "$SERVICE_NAME" -n 10 --no-pager
    else
        warn "Agent failed to start. Check: journalctl -u $SERVICE_NAME -n 30"
    fi
fi

echo ""
echo -e "${BOLD}Useful commands:${NC}"
echo -e "  Status  : systemctl status $SERVICE_NAME"
echo -e "  Logs    : journalctl -u $SERVICE_NAME -f"
echo -e "  Stop    : systemctl stop $SERVICE_NAME"
echo -e "  Restart : systemctl restart $SERVICE_NAME"
echo -e "  Dry-run : sudo $INSTALL_DIR/$BINARY_NAME --dry-run"
echo ""
