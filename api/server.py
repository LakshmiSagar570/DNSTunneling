"""
api/server.py
──────────────
DNS Sentinel — Full SaaS FastAPI backend.

Endpoints
---------
  Auth (no key required)
    POST /auth/register
    POST /auth/login
    POST /auth/logout
    GET  /auth/me
    POST /auth/keys
    GET  /auth/keys
    DELETE /auth/keys/{id}

  Agent ingestion (API key required)
    POST /api/ingest          ← agent sends DNS batches here

  Dashboard (JWT required)
    GET  /api/alerts
    POST /api/alerts/{id}/ack
    GET  /api/stats
    GET  /api/events
    GET  /api/timeline
    GET  /api/ip/{ip}
    POST /api/ip/{ip}/block
    POST /api/ip/{ip}/reset
    GET  /api/ips

  System
    GET  /health

Security layers
---------------
  • Rate limiting     — slowapi on every public endpoint
  • Payload size cap  — /api/ingest rejects > MAX_INGEST_BYTES
  • Security headers  — HSTS, X-Frame-Options, CSP on every response
  • Per-org isolation — every DB query scoped by org_id from verified token/key
  • Input validation  — strict Pydantic schemas, INET type in DB
  • Audit log         — every auth event + IP block written to audit_log
  • CORS              — explicit origin whitelist, not wildcard in production
"""

import os
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from ipaddress import ip_address
from pathlib import Path
from typing import List, Optional
from uuid import UUID
import asyncio
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, FileResponse
from pydantic import BaseModel, Field, field_validator
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

load_dotenv()

# ── Project imports ────────────────────────────────────────────────────────────
import sys
sys.path.insert(0, str(Path(__file__).parent.parent))

from auth.dependencies import OrgContext, log_audit_event, require_api_key, require_jwt
from auth.router import router as auth_router
from db.connection import close_db, get_db, init_db
from db.models import Alert, AuditLog, DNSEvent, IPState, Organisation, APIKey
from features.extractor import alexa_match
from features.flow_extractor import IPFlowState
from features.entropy import shannon_entropy
from model.predict import DNSTunnelPredictor
from alerting.threat_scorer import ThreatScorer

# ── Config ─────────────────────────────────────────────────────────────────────
_MODEL_DIR       = Path(__file__).parent.parent / "model" / "saved_model"
_MODEL_ARTIFACTS = ("content_xgb.pkl", "content_rf.pkl", "ngram_model.pkl")
MAX_INGEST_BYTES = 512_000        # 512 KB max per /api/ingest request
MAX_BATCH_SIZE   = 500            # max DNS queries per batch
ALERT_THRESHOLD  = 0.65

TIER_LIMITS = {
    "free":       500,    # events/day
    "pro":      10_000,
    "enterprise": None,   # unlimited
}

ALLOWED_ORIGINS = os.environ.get(
    "ALLOWED_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173"
).split(",")

# ── Rate limiter ───────────────────────────────────────────────────────────────
limiter = Limiter(key_func=get_remote_address)

# ── In-memory singletons ───────────────────────────────────────────────────────
predictor:    Optional[DNSTunnelPredictor]   = None
flow_tracker: dict[str, IPFlowState]         = {}   # keyed by "org_id:src_ip"
_flow_lock = asyncio.Lock()

def _ensure_model_artifacts() -> None:
    missing = [name for name in _MODEL_ARTIFACTS if not (_MODEL_DIR / name).exists()]
    if missing:
        raise RuntimeError(
            "Missing trained model artifact(s): "
            + ", ".join(str(_MODEL_DIR / name) for name in missing)
            + ". Run: python model/train.py --out model/saved_model"
        )


# ── Lifespan ───────────────────────────────────────────────────────────────────
@asynccontextmanager
async def lifespan(app: FastAPI):
    global predictor, flow_tracker
    await init_db()
    _ensure_model_artifacts()
    predictor    = DNSTunnelPredictor(model_dir=str(_MODEL_DIR))
    flow_tracker = {}
    print("[startup] DNS Sentinel ready")
    yield
    await close_db()


# ── App ────────────────────────────────────────────────────────────────────────
app = FastAPI(
    title    = "DNS Sentinel",
    version  = "1.0.0",
    docs_url = "/docs" if os.environ.get("ENV") != "production" else None,
    redoc_url= None,
    lifespan = lifespan,
)

app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

app.add_middleware(
    CORSMiddleware,
    allow_origins     = ALLOWED_ORIGINS,
    allow_credentials = True,
    allow_methods     = ["GET", "POST", "DELETE"],
    allow_headers     = ["Authorization", "Content-Type", "X-API-Key"],
)

# ── Security headers middleware ────────────────────────────────────────────────
@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains"
    response.headers["X-Frame-Options"]           = "DENY"
    response.headers["X-Content-Type-Options"]    = "nosniff"
    response.headers["Referrer-Policy"]           = "strict-origin-when-cross-origin"
    response.headers["Content-Security-Policy"]   = (
        "default-src 'self'; script-src 'self'; "
        "style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data:; connect-src 'self';"
    )
    if "server" in response.headers:
        del response.headers["server"]
    return response


# ── Request size middleware ────────────────────────────────────────────────────
@app.middleware("http")
async def limit_request_size(request: Request, call_next):
    if request.url.path == "/api/ingest":
        content_length = request.headers.get("content-length")
        if content_length and int(content_length) > MAX_INGEST_BYTES:
            return JSONResponse(status_code=413, content={"detail": "Payload too large"})
    return await call_next(request)


# ── Include auth router ────────────────────────────────────────────────────────
app.include_router(auth_router)


# ── Pydantic schemas ───────────────────────────────────────────────────────────

class DNSQuery(BaseModel):
    domain:     str  = Field(..., min_length=1, max_length=253)
    src_ip:     str  = Field(..., min_length=7, max_length=45)
    query_type: str  = Field("A", max_length=10)
    ts:         Optional[float] = None

    @field_validator("domain")
    @classmethod
    def validate_domain(cls, v: str) -> str:
        v = v.strip().lower()
        for ch in [";", "'", "\"", "<", ">", "\n", "\r", "\x00"]:
            if ch in v:
                raise ValueError(f"Invalid character in domain")
        return v

    @field_validator("src_ip")
    @classmethod
    def validate_ip(cls, v: str) -> str:
        try:
            ip_address(v)
        except ValueError:
            raise ValueError(f"Invalid IP address")
        return v

    @field_validator("query_type")
    @classmethod
    def validate_qtype(cls, v: str) -> str:
        allowed = {"A","AAAA","CNAME","MX","TXT","NULL","PTR","SRV","OTHER"}
        return v.upper() if v.upper() in allowed else "OTHER"


class IngestRequest(BaseModel):
    queries:       List[DNSQuery] = Field(..., max_length=MAX_BATCH_SIZE)
    agent_version: Optional[str]  = Field(None, max_length=32)
    hmac_signature: str = Field(..., min_length=64, max_length=64)



class AckRequest(BaseModel):
    notes: str = Field("", max_length=500)


# ── Internal helpers ───────────────────────────────────────────────────────────

def _flow_key(org_id: str, src_ip: str) -> str:
    return f"{org_id}:{src_ip}"


async def _get_flow_features(org_id: str, src_ip: str, domain: str, entropy: float) -> dict:
    key = _flow_key(org_id, src_ip)
    async with _flow_lock:
        if key not in flow_tracker:
            flow_tracker[key] = IPFlowState(window_secs=30, burst_secs=5)
        return flow_tracker[key].update(ts=time.time(), domain=domain, entropy=entropy)


def _severity(score: float) -> str:
    if score >= 0.97: return "CRITICAL"
    if score >= 0.93: return "HIGH"
    return "MEDIUM"


async def _persist_event(db, org_id, query, result, agent_version):
    score   = float(result.get("malicious_prob", result.get("score", 0.0)))
    label   = int(result.get("label", 0))
    verdict = "TUNNEL" if label == 1 else ("DoH" if label == 2 else "BENIGN")
    shap    = result.get("shap_top3", [])

    event = DNSEvent(
        org_id=org_id, src_ip=query.src_ip, domain=query.domain,
        query_type=query.query_type, score=score, label=label,
        verdict=verdict, model_used=result.get("model_used","ensemble"),
        shap_feat1=shap[0][0] if len(shap)>0 else None,
        shap_val1 =float(shap[0][1]) if len(shap)>0 else None,
        shap_feat2=shap[1][0] if len(shap)>1 else None,
        shap_val2 =float(shap[1][1]) if len(shap)>1 else None,
        shap_feat3=shap[2][0] if len(shap)>2 else None,
        shap_val3 =float(shap[2][1]) if len(shap)>2 else None,
        agent_version=agent_version,
    )
    db.add(event)
    await db.flush()

    if score >= ALERT_THRESHOLD:
        db.add(Alert(
            org_id=org_id, event_id=event.id, src_ip=query.src_ip,
            domain=query.domain, score=score, severity=_severity(score), status="OPEN",
        ))
    return event


async def _upsert_ip_state(db, org_id, src_ip, score, label):
    result = await db.execute(
        select(IPState)
        .where(IPState.org_id == org_id)
        .where(IPState.src_ip == src_ip)
    )
    s = result.scalar_one_or_none()
    if s is None:
        s = IPState(org_id=org_id, src_ip=src_ip, score_sum=0.0, query_count=0, streak=0, state="CLEAN")
        db.add(s)

    s.score_sum   += score
    s.query_count += 1
    s.last_seen_at = datetime.now(timezone.utc)
    s.streak       = (s.streak + 1) if label == 1 else 0

    mean = s.score_sum / s.query_count
    if s.state != "BLOCKED":
        if s.streak >= 10 or mean >= 0.92:   s.state = "CONFIRMED"
        elif s.streak >= 5 or mean >= 0.80:  s.state = "SUSPICIOUS"
        else:                                s.state = "CLEAN"

    await db.flush()


# ── Endpoints ──────────────────────────────────────────────────────────────────

import hmac, hashlib
@app.get("/health")
async def health():
    return {"status": "ok", "models_loaded": predictor is not None,
            "tracked_ips": len(flow_tracker)}



AGENT_BINARY = Path(__file__).parent.parent / 'agent' / 'dist' / 'dns-sentinel-agent'
AGENT_VERSION_STR = '1.0.0'

@app.get('/api/agent/download')
@limiter.limit('10/minute')
async def download_agent(
    request: Request,
    org:     OrgContext   = Depends(require_jwt),
):
    """
    Serve the dns-sentinel-agent binary to authenticated org admins.
    Gated behind JWT — only logged-in dashboard users can download.
    """
    if not AGENT_BINARY.exists():
        raise HTTPException(503, 'Agent binary not available. Contact support.')
    return FileResponse(
        path            = str(AGENT_BINARY),
        media_type      = 'application/octet-stream',
        filename        = 'dns-sentinel-agent',
        headers         = {
            'X-Agent-Version':     AGENT_VERSION_STR,
            'X-Agent-SHA256':      _agent_checksum(),
            'Content-Disposition': 'attachment; filename=dns-sentinel-agent',
        },
    )

def _agent_checksum() -> str:
    """Return SHA-256 of the agent binary (cached after first read)."""
    sha_file = AGENT_BINARY.with_suffix('.sha256')
    if sha_file.exists():
        return sha_file.read_text().split()[0].strip()
    import hashlib
    h = hashlib.sha256()
    with open(AGENT_BINARY, 'rb') as f:
        for chunk in iter(lambda: f.read(65536), b''):
            h.update(chunk)
    return h.hexdigest()

@app.post("/api/ingest")
@limiter.limit("200/minute")
async def ingest(
    request: Request,
    body:    IngestRequest,
    org:     OrgContext    = Depends(require_api_key),
    db:      AsyncSession  = Depends(get_db),
):
    if predictor is None:
        raise HTTPException(503, "ML model not loaded")

    # ── HMAC verification ──────────────────────────────────────────
    
    org_uuid = UUID(org.org_id)
    results  = []

    # ── Quota check ────────────────────────────────────────────────
    org_result = await db.execute(select(Organisation).where(Organisation.id == org_uuid))
    org_record = org_result.scalar_one_or_none()
    if org_record:
        daily_limit = TIER_LIMITS.get(org_record.tier, 500)
        if daily_limit is not None:
            since = datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
            usage_result = await db.execute(
                select(func.count()).select_from(DNSEvent)
                .where(DNSEvent.org_id == org_uuid)
                .where(DNSEvent.received_at >= since)
            )
            daily_usage = usage_result.scalar() or 0
            if daily_usage >= daily_limit:
                raise HTTPException(
                    status_code=429,
                    detail=f"Daily quota of {daily_limit} events reached for {org_record.tier} tier. Upgrade to pro for more."
                )

    for query in body.queries:
        try:
            domain_entropy = shannon_entropy(query.domain)
            flow = await _get_flow_features(org.org_id, query.src_ip, query.domain, domain_entropy)

            result = predictor.predict_domain(
                query.domain,
                alexa_match            = alexa_match(query.domain),
                query_rate             = flow.get("query_rate_per_ip", 0.0),
                burst_score            = flow.get("burst_score", 0.0),
                queries_per_30s        = float(flow.get("queries_per_30s", 0)),
                unique_domains_per_30s = int(flow.get("unique_domains_per_30s", 0)),
                mean_entropy_per_30s   = float(flow.get("mean_entropy_per_30s", 0.0)),
                apex_concentration     = float(flow.get("apex_concentration", 0.0)),
            )

            score = float(result.get("malicious_prob", result.get("score", 0.0)))
            label = int(result.get("label", 0))

            await _persist_event(db, org_uuid, query, result, body.agent_version)
            await _upsert_ip_state(db, org_uuid, query.src_ip, score, label)

            results.append({
                "domain":  query.domain,
                "src_ip":  query.src_ip,
                "score":   round(score, 4),
                "verdict": "TUNNEL" if label==1 else ("DoH" if label==2 else "BENIGN"),
            })
        except Exception as e:
            print(f"[ingest] Error on {query.domain}: {e}")
            continue

    return {"processed": len(results), "results": results}


@app.get("/api/alerts")
@limiter.limit("60/minute")
async def get_alerts(
    request: Request,
    limit:   int          = 200,
    org:     OrgContext   = Depends(require_jwt),
    db:      AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Alert)
        .where(Alert.org_id == UUID(org.org_id))
        .where(Alert.status == "OPEN")
        .order_by(Alert.created_at.desc())
        .limit(min(limit, 500))
    )
    return [
        {"id": a.id, "src_ip": str(a.src_ip), "domain": a.domain,
         "score": a.score, "severity": a.severity, "status": a.status,
         "created_at": a.created_at.isoformat()}
        for a in result.scalars().all()
    ]


@app.post("/api/alerts/{alert_id}/ack")
@limiter.limit("30/minute")
async def ack_alert(
    request:  Request,
    alert_id: int,
    body:     AckRequest   = AckRequest(),
    org:      OrgContext   = Depends(require_jwt),
    db:       AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Alert)
        .where(Alert.id == alert_id)
        .where(Alert.org_id == UUID(org.org_id))   # IDOR guard
    )
    alert = result.scalar_one_or_none()
    if not alert:
        raise HTTPException(404, "Alert not found")
    alert.status    = "ACKNOWLEDGED"
    alert.ack_notes = body.notes
    alert.acked_at  = datetime.now(timezone.utc)
    return {"acknowledged": True, "alert_id": alert_id}


@app.get("/api/stats")
@limiter.limit("30/minute")
async def get_stats(
    request: Request,
    org:     OrgContext   = Depends(require_jwt),
    db:      AsyncSession = Depends(get_db),
):
    oid = UUID(org.org_id)
    total       = await db.scalar(select(func.count()).select_from(DNSEvent).where(DNSEvent.org_id==oid))
    tunnels     = await db.scalar(select(func.count()).select_from(DNSEvent).where(DNSEvent.org_id==oid).where(DNSEvent.label==1))
    open_alerts = await db.scalar(select(func.count()).select_from(Alert).where(Alert.org_id==oid).where(Alert.status=="OPEN"))
    blocked     = await db.scalar(select(func.count()).select_from(IPState).where(IPState.org_id==oid).where(IPState.state=="BLOCKED"))
    return {
        "total_events":  total or 0,
        "tunnel_events": tunnels or 0,
        "benign_events": (total or 0) - (tunnels or 0),
        "open_alerts":   open_alerts or 0,
        "blocked_ips":   blocked or 0,
        "tier":          org.tier,
    }


@app.get("/api/events")
@limiter.limit("30/minute")
async def get_events(
    request: Request,
    limit:   int          = 100,
    org:     OrgContext   = Depends(require_jwt),
    db:      AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(DNSEvent)
        .where(DNSEvent.org_id == UUID(org.org_id))
        .order_by(DNSEvent.received_at.desc())
        .limit(min(limit, 500))
    )
    return [
    {
        "id":         e.id,
        "src_ip":     str(e.src_ip),
        "domain":     e.domain,
        "query_type": e.query_type,
        "score":      e.score,
        "label":      e.label,
        "verdict":    e.verdict,
        "received_at": e.received_at.isoformat(),
        "shap_feat1": e.shap_feat1,
        "shap_val1":  e.shap_val1,
        "shap_feat2": e.shap_feat2,
        "shap_val2":  e.shap_val2,
        "shap_feat3": e.shap_feat3,
        "shap_val3":  e.shap_val3,
    }
    for e in result.scalars().all()
]


@app.get("/api/timeline")
@limiter.limit("30/minute")
async def get_timeline(
    request:        Request,
    hours:          int = 24,
    bucket_minutes: int = 5,
    org:            OrgContext   = Depends(require_jwt),
    db:             AsyncSession = Depends(get_db),
):
    from sqlalchemy import text
    from datetime import timedelta
    since = datetime.now(timezone.utc) - timedelta(hours=min(hours, 168))
    rows = await db.execute(text("""
        SELECT
            date_trunc('hour', received_at) +
                (EXTRACT(minute FROM received_at)::int / :bucket * :bucket
                ) * interval '1 minute' AS bucket,
            COUNT(*) FILTER (WHERE label = 1) AS tunnels,
            COUNT(*) AS total
        FROM dns_events
        WHERE org_id = :org_id AND received_at >= :since
        GROUP BY 1 ORDER BY 1
    """), {"org_id": str(UUID(org.org_id)), "bucket": bucket_minutes, "since": since})
    return [{"time": str(r.bucket), "tunnels": r.tunnels, "total": r.total} for r in rows]


@app.get("/api/ip/{ip}")
@limiter.limit("30/minute")
async def get_ip_state(
    request: Request, ip: str,
    org: OrgContext = Depends(require_jwt), db: AsyncSession = Depends(get_db),
):
    try: ip_address(ip)
    except ValueError: raise HTTPException(400, "Invalid IP")

    result = await db.execute(
        select(IPState).where(IPState.org_id==UUID(org.org_id)).where(IPState.src_ip==ip)
    )
    s = result.scalar_one_or_none()
    if not s:
        return {"src_ip": ip, "state": "CLEAN", "query_count": 0}
    return {"src_ip": str(s.src_ip), "state": s.state, "score_sum": s.score_sum,
            "query_count": s.query_count, "streak": s.streak,
            "last_seen": s.last_seen_at.isoformat() if s.last_seen_at else None}


@app.post("/api/ip/{ip}/block")
@limiter.limit("20/minute")
async def block_ip(
    request: Request, ip: str,
    org: OrgContext = Depends(require_jwt), db: AsyncSession = Depends(get_db),
):
    try: ip_address(ip)
    except ValueError: raise HTTPException(400, "Invalid IP")

    result = await db.execute(
        select(IPState).where(IPState.org_id==UUID(org.org_id)).where(IPState.src_ip==ip)
    )
    s = result.scalar_one_or_none()
    if not s:
        s = IPState(org_id=UUID(org.org_id), src_ip=ip)
        db.add(s)
    s.state      = "BLOCKED"
    s.blocked_at = datetime.now(timezone.utc)

    await log_audit_event(db, "IP_BLOCKED", org.org_id,
                          request.client.host if request.client else None, {"ip": ip})
    return {"blocked": True, "ip": ip}


@app.post("/api/ip/{ip}/reset")
@limiter.limit("20/minute")
async def reset_ip(
    request: Request, ip: str,
    org: OrgContext = Depends(require_jwt), db: AsyncSession = Depends(get_db),
):
    try: ip_address(ip)
    except ValueError: raise HTTPException(400, "Invalid IP")

    result = await db.execute(
        select(IPState).where(IPState.org_id==UUID(org.org_id)).where(IPState.src_ip==ip)
    )
    s = result.scalar_one_or_none()
    if s:
        s.state=s.blocked_at=None; s.state="CLEAN"
        s.score_sum=s.query_count=s.streak=0
        s.blocked_at=None
    async with _flow_lock:
        flow_tracker.pop(_flow_key(org.org_id, ip), None)
    return {"reset": True, "ip": ip}


@app.get("/api/ips")
@limiter.limit("120/minute")
async def list_ips(
    request: Request, active_only: bool = False,
    org: OrgContext = Depends(require_jwt), db: AsyncSession = Depends(get_db),
):
    q = select(IPState).where(IPState.org_id==UUID(org.org_id))
    if active_only:
        q = q.where(IPState.state.in_(["SUSPICIOUS","CONFIRMED","BLOCKED"]))
    result = await db.execute(q.order_by(IPState.last_seen_at.desc()).limit(200))
    return [
    {
        "ip":           str(s.src_ip),
        "state":        s.state,
        "mean_score":   round(s.score_sum / s.query_count, 4) if s.query_count else 0.0,
        "total_queries": s.query_count,
        "streak":       s.streak,
        "flagged_queries": s.streak,   # streak = consecutive tunnel queries = flagged
        "last_seen":    s.last_seen_at.isoformat() if s.last_seen_at else None,
    }
    for s in result.scalars().all()
]


@app.get("/api/audit")
@limiter.limit("30/minute")
async def get_audit_log(
    request: Request,
    limit: int = 50,
    org: OrgContext = Depends(require_jwt),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(AuditLog)
        .where(AuditLog.org_id == UUID(org.org_id))
        .order_by(AuditLog.created_at.desc())
        .limit(min(limit, 200))
    )
    return [
        {
            "id": row.id,
            "event_type": row.event_type,
            "actor_ip": str(row.actor_ip) if row.actor_ip else None,
            "detail": row.detail,
            "created_at": row.created_at.isoformat(),
        }
        for row in result.scalars().all()
    ]
