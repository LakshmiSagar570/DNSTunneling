# DNS Sentinel

**Real-time DNS tunneling detection platform**

![Python](https://img.shields.io/badge/Python-3.14-3776AB?style=flat-square&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-async-009688?style=flat-square&logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-TypeScript-61DAFB?style=flat-square&logo=react&logoColor=black)
![XGBoost](https://img.shields.io/badge/ML-XGBoost%20%2B%20RandomForest-FF6600?style=flat-square)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-asyncpg-4169E1?style=flat-square&logo=postgresql&logoColor=white)

*Detect DNS exfiltration and covert C2 channels in real time — before data leaves your network.*

</div>

---

## What is DNS Tunneling?

Attackers encode arbitrary data inside DNS queries to exfiltrate files, establish C2 channels, or bypass firewalls — all over port 53, which is almost never blocked. DNS Sentinel detects this by analyzing query entropy, subdomain structure, query rate, and behavioral patterns using a trained ML ensemble.

---

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│                    Target Server                        │
│  dns-sentinel-agent  (PyInstaller binary, no Python     │
│  required)  →  captures DNS queries via Scapy           │
│             →  HMAC-signs batches                       │
│             →  POSTs to /api/ingest                     │
└─────────────────┬───────────────────────────────────────┘
                  │  HTTPS + X-API-Key
                  ▼
┌─────────────────────────────────────────────────────────┐
│                 FastAPI Backend                         │
│                                                         │
│  /auth/*        JWT auth, API key management            │
│  /api/ingest    ML scoring pipeline                     │
│  /api/alerts    Alert retrieval                         │
│  /api/agent/download  Authenticated binary delivery     │
│                                                         │
│  ML Pipeline:                                           │
│  XGBoost + RandomForest ensemble (20 content features)  │
│  + flow model (query rate, burst score, apex conc.)     │
│  + SHAP explainability                                  │
└─────────────────┬───────────────────────────────────────┘
                  │  asyncpg
                  ▼
┌─────────────────────────────────────────────────────────┐
│              PostgreSQL                                 │
│  organisations · api_keys · dns_events                  │
│  alerts · ip_states · audit_log                         │
└─────────────────────────────────────────────────────────┘
                  ▲
                  │  JWT (httpOnly cookie)
┌─────────────────────────────────────────────────────────┐
│           React + TypeScript Dashboard                  │
│                                                         │
│  • Live event feed with TUNNEL / BENIGN verdicts        │
│  • Alert management with severity bucketing             │
│  • Per-IP threat state machine visualization            │
│  • SHAP feature importance panel                        │
│  • Timeline charts (Recharts)                           │
│  • Three.js network scene                               │
│  • API key management + agent binary download           │
│  • Audit log, tier quota bar, key rotation              │
└─────────────────────────────────────────────────────────┘
```

---

## ML Pipeline

| Model | Features | ROC-AUC | F1 |
|-------|----------|---------|-----|
| XGBoost + RF Ensemble | 20 content features (entropy, bigram, subdomain depth, label length, etc.) | 0.9647 | 0.9027 |
| Flow Model | Query rate, burst score, apex concentration, unique domains/30s | — | — |

**Detection threshold:** 0.65 — tuned to minimize false positives on CDN / cloud traffic.

**SHAP explainability:** every verdict ships with the top-3 features that drove the score, visible in the dashboard.

**Training data:** Tranco top-1M + Majestic Million (benign), ThreatFox IOC dump + DoH tunnel traffic (malicious), augmented with fake CDN traffic to reduce false positives.

---

## Features

**Backend**
- Async FastAPI with per-org isolation — every DB query scoped by `org_id`
- JWT authentication via httpOnly cookies (no localStorage)
- API key auth with HMAC-signed agent batches
- Rate limiting (slowapi), 512KB payload cap, strict Pydantic validation
- Per-IP threat state machine: `CLEAN → SUSPICIOUS → CONFIRMED → BLOCKED`
- Audit log on every auth event and IP block action
- Tier-based daily quota enforcement (free / pro / enterprise)
- Authenticated agent binary delivery — operators download directly from dashboard

**Agent**
- Single self-contained Linux binary (PyInstaller, no Python required on target)
- Scapy BPF capture on UDP/53 — queries only, zero response data stored
- HMAC-SHA256 request signing per batch
- Exponential backoff retry, graceful shutdown with final flush
- systemd service with `cap_net_raw` (no full root required at runtime)
- `--dry-run` mode for testing without sending to backend

**Dashboard**
- React + TypeScript + Vite
- Three.js animated network background
- Real-time event feed, alert management, IP block/reset controls
- Pre-filled agent `.env` download with org UUID + API key
- One-click agent binary download (streamed via axios blob)
- API key rotation UI, tier badge, usage quota bar

---

## Quick Start

### Prerequisites
- Python 3.9+
- PostgreSQL 14+
- Node.js 18+

### Backend

```bash
git clone https://github.com/LakshmiSagar570/DNSTunneling.git
cd DNSTunneling
python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt

# Configure database
cp .env.example .env
# Edit .env — set DATABASE_URL, SECRET_KEY, ALLOWED_ORIGINS

# Run migrations
psql -U postgres -d dns_sentinel -f db/migrations.sql

# Start server
uvicorn api.server:app --reload --host 0.0.0.0 --port 8000
```

### Dashboard

```bash
cd dashboard
npm install
cp .env.example .env.local   # set VITE_API_URL=http://localhost:8000
TMPDIR=/tmp npm run dev
```

### Agent (on target server)

```bash
# Download binary + install script from dashboard → Settings → Agent
sudo bash install.sh

# Edit config
sudo nano /etc/dns-sentinel/.env

# Start
sudo systemctl start dns-sentinel-agent
sudo journalctl -u dns-sentinel-agent -f
```

### Build agent binary from source

```bash
source venv/bin/activate
pip install pyinstaller
bash agent/build_agent.sh
# Output: agent/dist/dns-sentinel-agent
```

---

## Project Structure

```
DNSTunneling/
├── agent/                  # Deployable capture agent
│   ├── agent.py            # Scapy capture + HMAC batch sender
│   ├── agent.spec          # PyInstaller spec (Scapy hidden imports)
│   ├── build_agent.sh      # Build script → single ELF binary
│   └── install.sh          # Operator install (systemd + cap_net_raw)
├── api/
│   └── server.py           # FastAPI — ingest, alerts, stats, agent delivery
├── auth/
│   ├── router.py           # Register, login, logout, JWT, API keys
│   ├── dependencies.py     # require_jwt, require_api_key, OrgContext
│   └── api_keys.py         # Key hashing, validation
├── features/
│   ├── extractor.py        # 20 content features + alexa_match
│   ├── entropy.py          # Shannon entropy, bigram model
│   └── flow_extractor.py   # Per-IP sliding window flow features
├── model/
│   ├── predict.py          # DNSTunnelPredictor — ensemble + SHAP
│   ├── train.py            # Training pipeline
│   └── saved_model/        # .pkl files (gitignored — train in Colab)
├── alerting/
│   ├── alert_manager.py    # Alert persistence, threshold 0.65
│   └── threat_scorer.py    # IP state machine
├── db/
│   ├── models.py           # SQLAlchemy ORM models
│   ├── connection.py       # Async engine, session factory
│   └── migrations.sql      # Schema
├── capture/
│   ├── live_capture.py     # Scapy sliding window capture
│   └── pcap_capture.py     # Offline PCAP replay
├── simulation/
│   └── exfil_sim.py        # Test traffic generator + benchmark mode
├── dashboard/              # React + TypeScript + Vite
│   └── src/App.tsx         # Single-file dashboard (Three.js, Recharts)
└── tests/
    └── test_pipeline.py    # 40 tests — ML pipeline end-to-end
```

---

## Security Design

| Layer | Implementation |
|-------|---------------|
| Auth | JWT via httpOnly cookies, bcrypt password hashing |
| API key storage | SHA-256 hash only — raw key shown once at creation |
| Agent auth | `X-API-Key` header + HMAC-SHA256 batch signing |
| Transport | TLS verified by default, configurable per deployment |
| Org isolation | Every query scoped by `org_id` — no cross-tenant data access |
| Rate limiting | slowapi on all endpoints, 200/min on ingest |
| Input validation | Strict Pydantic schemas, PostgreSQL INET type for IPs |
| Binary delivery | JWT required — only authenticated org admins can download agent |
| Audit trail | Every auth event + IP block written to `audit_log` |

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Backend | FastAPI, SQLAlchemy (async), asyncpg |
| ML | XGBoost, scikit-learn, SHAP, pandas |
| Database | PostgreSQL |
| Frontend | React, TypeScript, Vite, Recharts, Three.js |
| Agent | Python + Scapy → PyInstaller ELF binary |
| Auth | JWT, bcrypt, HMAC-SHA256 |
| Infra | systemd, cap_net_raw, slowapi |

---

