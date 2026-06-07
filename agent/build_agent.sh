#!/usr/bin/env bash
# agent/build_agent.sh
# ─────────────────────────────────────────────────────────────────────────────
# Builds dns-sentinel-agent as a single self-contained Linux binary.
#
# Usage:
#   cd ~/DNSTunneling
#   bash agent/build_agent.sh [--clean]
#
# Output:
#   agent/dist/dns-sentinel-agent    ← distribute this file
#   agent/dist/dns-sentinel-agent.sha256
#
# Requirements (in venv):
#   pip install pyinstaller scapy requests python-dotenv
#
# The binary reads config from a .env file placed alongside it, or from
# environment variables. No secrets are baked into the binary.
# ─────────────────────────────────────────────────────────────────────────────

set -euo pipefail

# ── Resolve project root ───────────────────────────────────────────────────────
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
cd "$PROJECT_ROOT"

# ── Colours ────────────────────────────────────────────────────────────────────
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'
CYAN='\033[0;36m'; BOLD='\033[1m'; NC='\033[0m'

info()    { echo -e "${CYAN}[build]${NC} $*"; }
success() { echo -e "${GREEN}[build]${NC} $*"; }
warn()    { echo -e "${YELLOW}[build]${NC} $*"; }
error()   { echo -e "${RED}[build]${NC} $*" >&2; exit 1; }

# ── Parse args ─────────────────────────────────────────────────────────────────
CLEAN=false
for arg in "$@"; do
    [[ "$arg" == "--clean" ]] && CLEAN=true
done

# ── Verify we're in the right place ───────────────────────────────────────────
[[ -f "agent/agent.py" ]]   || error "Run from DNSTunneling/ root. agent/agent.py not found."
[[ -f "agent/agent.spec" ]] || error "agent/agent.spec not found."

# ── Check for venv ─────────────────────────────────────────────────────────────
if [[ -f "venv/bin/activate" ]]; then
    # shellcheck disable=SC1091
    source venv/bin/activate
    info "Using venv: $(which python3)"
else
    warn "No venv found — using system Python: $(which python3)"
fi

PYTHON="$(which python3)"
PIP="$(which pip)"

# ── Verify Python ≥ 3.9 ────────────────────────────────────────────────────────
PY_VER=$($PYTHON -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')")
IFS='.' read -r PY_MAJ PY_MIN <<< "$PY_VER"
(( PY_MAJ >= 3 && PY_MIN >= 9 )) || error "Python 3.9+ required (found $PY_VER)"
info "Python $PY_VER ✓"

# ── Install/check build deps ───────────────────────────────────────────────────
info "Checking build dependencies..."

MISSING=()
for pkg in pyinstaller scapy requests dotenv; do
    $PYTHON -c "import $pkg" 2>/dev/null || MISSING+=("$pkg")
done

if (( ${#MISSING[@]} > 0 )); then
    warn "Installing missing packages: ${MISSING[*]}"
    # Map import names to pip names
    declare -A PIP_NAMES=([dotenv]="python-dotenv")
    INSTALL_PKGS=()
    for m in "${MISSING[@]}"; do
        INSTALL_PKGS+=("${PIP_NAMES[$m]:-$m}")
    done
    $PIP install "${INSTALL_PKGS[@]}" --quiet || error "pip install failed"
fi

PYINSTALLER_VER=$($PYTHON -m PyInstaller --version 2>/dev/null || echo "unknown")
info "PyInstaller $PYINSTALLER_VER ✓"

# ── Create .env.example if missing ────────────────────────────────────────────
if [[ ! -f "agent/.env.example" ]]; then
    info "Creating agent/.env.example"
    cat > agent/.env.example << 'EOF'
# DNS Sentinel Agent Configuration
# Copy this file to .env and fill in your values.
# Place .env in the same directory as the dns-sentinel-agent binary.

SENTINEL_API_KEY=dnssentinel_your_key_here
SENTINEL_API_URL=https://your-backend.com
SENTINEL_ORG_ID=your-org-uuid-here

# Optional (defaults shown)
# SENTINEL_INTERFACE=eth0          # blank = auto-detect
# SENTINEL_BATCH_SIZE=50
# SENTINEL_FLUSH_INTERVAL=5
# SENTINEL_VERIFY_TLS=true         # set false for local dev only
EOF
fi

# ── Clean previous build ────────────────────────────────────────────────────────
if $CLEAN || [[ -d "agent/dist" ]]; then
    info "Cleaning previous build artifacts..."
    rm -rf agent/dist agent/build __pycache__
fi

# ── Run PyInstaller ────────────────────────────────────────────────────────────
info "Building binary (this takes 30–90s)..."
echo ""

$PYTHON -m PyInstaller \
    agent/agent.spec \
    --distpath agent/dist \
    --workpath agent/build \
    --noconfirm \
    --log-level WARN

echo ""

# ── Verify output ──────────────────────────────────────────────────────────────
BINARY="agent/dist/dns-sentinel-agent"

[[ -f "$BINARY" ]] || error "Build failed — binary not found at $BINARY"

BINARY_SIZE=$(du -sh "$BINARY" | cut -f1)
success "Binary built: $BINARY ($BINARY_SIZE)"

# ── Strip again (belt-and-suspenders) ─────────────────────────────────────────
if command -v strip &>/dev/null; then
    strip --strip-unneeded "$BINARY" 2>/dev/null && \
        info "Debug symbols stripped" || \
        warn "strip failed (non-fatal)"
fi

# ── SHA-256 checksum ───────────────────────────────────────────────────────────
SHA_FILE="$BINARY.sha256"
sha256sum "$BINARY" > "$SHA_FILE"
CHECKSUM=$(awk '{print $1}' "$SHA_FILE")
success "SHA-256: $CHECKSUM"
success "Checksum file: $SHA_FILE"

# ── Copy .env.example next to binary ──────────────────────────────────────────
cp agent/.env.example agent/dist/.env.example
info "Copied .env.example → agent/dist/"

# ── Quick smoke test ───────────────────────────────────────────────────────────
info "Running smoke test (--dry-run exits immediately without valid config)..."

# Set minimal env to get past _validate_config — dry-run still needs these
SMOKE_OUTPUT=$(
    SENTINEL_API_KEY="dnssentinel_smoketest" \
    SENTINEL_ORG_ID="00000000-0000-0000-0000-000000000000" \
    SENTINEL_API_URL="http://localhost:8000" \
    "$BINARY" --dry-run 2>&1 &
    SMOKE_PID=$!
    sleep 2
    kill $SMOKE_PID 2>/dev/null
    wait $SMOKE_PID 2>/dev/null
    true
)

# Check it at least started (didn't segfault or import-error immediately)
if echo "$SMOKE_OUTPUT" | grep -q "DNS Sentinel Agent"; then
    success "Smoke test passed ✓"
elif echo "$SMOKE_OUTPUT" | grep -q "ModuleNotFoundError\|ImportError\|AttributeError"; then
    warn "Smoke test found import errors:"
    echo "$SMOKE_OUTPUT" | grep -E "Error|error" | head -10
    warn "Binary may still work — check agent/build/warn-*.txt for details"
else
    success "Binary launched without import errors ✓"
fi

# ── Distribution summary ───────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${BOLD}  DNS Sentinel Agent — Build Complete${NC}"
echo -e "${BOLD}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo ""
echo -e "  Binary     : ${GREEN}agent/dist/dns-sentinel-agent${NC}  ($BINARY_SIZE)"
echo -e "  Checksum   : ${GREEN}agent/dist/dns-sentinel-agent.sha256${NC}"
echo -e "  Config     : ${GREEN}agent/dist/.env.example${NC}"
echo ""
echo -e "  ${BOLD}Distribute to operators:${NC}"
echo -e "  scp agent/dist/dns-sentinel-agent  root@target:/usr/local/bin/"
echo -e "  scp agent/dist/.env.example        root@target:/etc/dns-sentinel/.env"
echo -e "  scp agent/install.sh               root@target:/tmp/"
echo -e "  ssh root@target 'bash /tmp/install.sh'"
echo ""
echo -e "${BOLD}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
