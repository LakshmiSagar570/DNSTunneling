"""
api/server.py
─────────────
FastAPI application exposing the DNS Tunnel Detector ML backend.

Endpoints
---------
POST /predict           – single domain or batch prediction
GET  /alerts            – open alerts from AlertManager
GET  /alerts/{id}/ack   – acknowledge an alert
GET  /stats             – global stats + state-machine summary
GET  /ip/{ip}           – per-IP state and history
POST /ip/{ip}/block     – manually block an IP
POST /ip/{ip}/reset     – reset IP to CLEAN
GET  /timeline          – bucketed event counts for the sparkline chart
GET  /health            – liveness probe

Run
---
    uvicorn api.server:app --reload --host 0.0.0.0 --port 8000
"""

import time
from pathlib import Path
from typing import List, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

# ── Project imports ────────────────────────────────────────────────────────────
import sys
sys.path.insert(0, str(Path(__file__).parent.parent))

from model.predict import DNSTunnelPredictor
from alerting.alert_manager import AlertManager
from alerting.threat_scorer import ThreatScorer

# ── App setup ──────────────────────────────────────────────────────────────────
app = FastAPI(
    title="DNS Tunnel Detector",
    description="ML-powered DNS tunnel detection API with real-time alerting",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],       # tighten for production
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Singletons (loaded once at startup) ───────────────────────────────────────
_MODEL_DIR = Path(__file__).parent.parent / "model" / "saved_model"

predictor: Optional[DNSTunnelPredictor] = None
alert_mgr: Optional[AlertManager]       = None
scorer:    Optional[ThreatScorer]       = None


@app.on_event("startup")
async def startup():
    global predictor, alert_mgr, scorer
    predictor = DNSTunnelPredictor(model_dir=str(_MODEL_DIR))
    alert_mgr = AlertManager()
    scorer    = ThreatScorer(alert_manager=alert_mgr)
    print("[startup] Models loaded ✓")


# ── Request / Response schemas ─────────────────────────────────────────────────

class PredictRequest(BaseModel):
    domain: str = Field(..., example="aHR0cHM6Ly9ldmlsLmNvbQ.tunnel.xyz")
    src_ip: str = Field("0.0.0.0", example="192.168.1.10")

class BatchPredictRequest(BaseModel):
    queries: List[PredictRequest]

class PredictResponse(BaseModel):
    domain: str
    src_ip: str
    label: int                  # 0=benign 1=tunnel
    score: float                # tunnel probability
    verdict: str                # BENIGN / TUNNEL
    model_used: str
    shap_top3: list
    ip_state: dict
    latency_ms: float

class AckRequest(BaseModel):
    notes: str = ""


# ── Endpoints ──────────────────────────────────────────────────────────────────

@app.get("/health")
def health():
    return {
        "status": "ok",
        "models_loaded": predictor is not None,
        "db_path": str(alert_mgr.db_path) if alert_mgr else None,
    }


@app.post("/predict", response_model=PredictResponse)
def predict_single(req: PredictRequest):
    if predictor is None:
        raise HTTPException(503, "Models not loaded")

    t0 = time.perf_counter()
    result = predictor.predict_domain(req.domain)
    latency = (time.perf_counter() - t0) * 1000

    score  = float(result.get("malicious_prob", result.get("score", 0.0)))
    label  = int(result.get("label", 0))
    shap3  = result.get("shap_top3", [])
    model  = result.get("model_used", "ensemble")

    ip_state = scorer.update(
        ip=req.src_ip,
        domain=req.domain,
        score=score,
        label=label,
        shap_top3=shap3,
        model_used=model,
    )

    return PredictResponse(
        domain=req.domain,
        src_ip=req.src_ip,
        label=label,
        score=score,
        verdict="TUNNEL" if label == 1 else "BENIGN",
        model_used=model,
        shap_top3=shap3,
        ip_state=ip_state,
        latency_ms=round(latency, 2),
    )


@app.post("/predict/batch")
def predict_batch(req: BatchPredictRequest):
    return [predict_single(q) for q in req.queries]


@app.get("/alerts")
def get_alerts(limit: int = Query(200, ge=1, le=1000)):
    return alert_mgr.get_open_alerts(limit=limit)


@app.post("/alerts/{alert_id}/ack")
def acknowledge_alert(alert_id: int, body: AckRequest = AckRequest()):
    ok = alert_mgr.acknowledge_alert(alert_id, notes=body.notes)
    if not ok:
        raise HTTPException(404, f"Alert {alert_id} not found")
    return {"acknowledged": True, "alert_id": alert_id}


@app.get("/stats")
def get_stats():
    db_stats   = alert_mgr.get_stats()
    ip_summary = scorer.summary()
    threats    = scorer.get_active_threats()
    return {
        **db_stats,
        "ip_summary": ip_summary,
        "active_threats": threats,
    }


@app.get("/timeline")
def get_timeline(
    hours:          int = Query(24,  ge=1,  le=168),
    bucket_minutes: int = Query(5,   ge=1,  le=60),
):
    return alert_mgr.get_timeline(hours=hours, bucket_minutes=bucket_minutes)


@app.get("/events")
def get_events(limit: int = Query(100, ge=1, le=500)):
    return alert_mgr.get_recent_events(limit=limit)


@app.get("/ip/{ip}")
def get_ip_state(ip: str):
    return scorer.get_state(ip)


@app.post("/ip/{ip}/block")
def block_ip(ip: str):
    return scorer.block_ip(ip)


@app.post("/ip/{ip}/reset")
def reset_ip(ip: str):
    return scorer.reset_ip(ip)


@app.get("/ips")
def list_ips(active_only: bool = Query(False)):
    if active_only:
        return scorer.get_active_threats()
    return scorer.get_all_states()
