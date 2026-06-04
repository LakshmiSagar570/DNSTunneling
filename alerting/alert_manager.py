"""
alerting/alert_manager.py
─────────────────────────
Persists prediction events to SQLite and fires alerts when
the tunnel probability exceeds ALERT_THRESHOLD (default 0.85).

Schema
------
events      – every prediction (one row per domain/IP query)
alerts      – rows where score >= threshold (denormalized for fast reads)

Usage
-----
    from alerting.alert_manager import AlertManager
    am = AlertManager()
    am.log_event(ip="1.2.3.4", domain="evil.tunnel.com",
                 score=0.92, label=1, shap_top3=[...])
"""

import sqlite3
import threading
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional, Tuple

# ── Configuration ──────────────────────────────────────────────────────────────
ALERT_THRESHOLD: float = 0.85
DB_PATH: Path = Path(__file__).parent.parent / "data" / "alerts.db"
DB_PATH.parent.mkdir(parents=True, exist_ok=True)

# ── DDL ────────────────────────────────────────────────────────────────────────
_SCHEMA = """
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;

CREATE TABLE IF NOT EXISTS events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    ts          TEXT    NOT NULL,               -- ISO-8601 UTC
    src_ip      TEXT    NOT NULL,
    domain      TEXT    NOT NULL,
    score       REAL    NOT NULL,               -- tunnel probability 0-1
    label       INTEGER NOT NULL,               -- 0=benign 1=tunnel
    model_used  TEXT    NOT NULL DEFAULT 'ensemble',
    shap_feat1  TEXT,
    shap_val1   REAL,
    shap_feat2  TEXT,
    shap_val2   REAL,
    shap_feat3  TEXT,
    shap_val3   REAL
);

CREATE INDEX IF NOT EXISTS idx_events_ip  ON events(src_ip);
CREATE INDEX IF NOT EXISTS idx_events_ts  ON events(ts);
CREATE INDEX IF NOT EXISTS idx_events_score ON events(score DESC);

CREATE TABLE IF NOT EXISTS alerts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id    INTEGER NOT NULL REFERENCES events(id),
    ts          TEXT    NOT NULL,
    src_ip      TEXT    NOT NULL,
    domain      TEXT    NOT NULL,
    score       REAL    NOT NULL,
    severity    TEXT    NOT NULL,               -- LOW / MEDIUM / HIGH / CRITICAL
    acknowledged INTEGER NOT NULL DEFAULT 0,   -- 0=open 1=acked
    notes       TEXT
);

CREATE INDEX IF NOT EXISTS idx_alerts_ip   ON alerts(src_ip);
CREATE INDEX IF NOT EXISTS idx_alerts_ack  ON alerts(acknowledged);
"""


def _severity(score: float) -> str:
    if score >= 0.97:
        return "CRITICAL"
    if score >= 0.92:
        return "HIGH"
    if score >= 0.85:
        return "MEDIUM"
    return "LOW"


class AlertManager:
    """Thread-safe SQLite-backed event logger and alert generator."""

    def __init__(self, db_path: Path = DB_PATH, threshold: float = ALERT_THRESHOLD):
        self.db_path = db_path
        self.threshold = threshold
        self._lock = threading.Lock()
        self._init_db()

    # ── Internal helpers ───────────────────────────────────────────────────────

    @contextmanager
    def _conn(self):
        conn = sqlite3.connect(self.db_path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def _init_db(self):
        with self._lock, self._conn() as conn:
            conn.executescript(_SCHEMA)

    # ── Public API ─────────────────────────────────────────────────────────────

    def log_event(
        self,
        ip: str,
        domain: str,
        score: float,
        label: int,
        shap_top3: Optional[List[Tuple[str, float]]] = None,
        model_used: str = "ensemble",
    ) -> int:
        """
        Persist a prediction event.  If score >= threshold, also insert
        an alert row.  Returns the new event ID.
        """
        ts = datetime.now(timezone.utc).isoformat()
        top3 = (shap_top3 or [])[:3]
        # Pad to exactly 3 entries
        while len(top3) < 3:
            top3.append(("", 0.0))

        with self._lock, self._conn() as conn:
            cur = conn.execute(
                """
                INSERT INTO events
                    (ts, src_ip, domain, score, label, model_used,
                     shap_feat1, shap_val1, shap_feat2, shap_val2,
                     shap_feat3, shap_val3)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
                """,
                (
                    ts, ip, domain, score, label, model_used,
                    top3[0][0], top3[0][1],
                    top3[1][0], top3[1][1],
                    top3[2][0], top3[2][1],
                ),
            )
            event_id = cur.lastrowid

            if score >= self.threshold:
                conn.execute(
                    """
                    INSERT INTO alerts (event_id, ts, src_ip, domain, score, severity)
                    VALUES (?,?,?,?,?,?)
                    """,
                    (event_id, ts, ip, domain, score, _severity(score)),
                )

        return event_id

    # ── Query helpers (used by FastAPI endpoints) ──────────────────────────────

    def get_recent_events(self, limit: int = 100) -> List[dict]:
        with self._conn() as conn:
            rows = conn.execute(
                "SELECT * FROM events ORDER BY id DESC LIMIT ?", (limit,)
            ).fetchall()
        return [dict(r) for r in rows]

    def get_open_alerts(self, limit: int = 200) -> List[dict]:
        with self._conn() as conn:
            rows = conn.execute(
                """SELECT a.*, e.shap_feat1, e.shap_val1, e.shap_feat2, e.shap_val2,
                          e.shap_feat3, e.shap_val3
                   FROM alerts a
                   JOIN events e ON a.event_id = e.id
                   WHERE a.acknowledged = 0
                   ORDER BY a.id DESC LIMIT ?""",
                (limit,),
            ).fetchall()
        return [dict(r) for r in rows]

    def acknowledge_alert(self, alert_id: int, notes: str = "") -> bool:
        with self._lock, self._conn() as conn:
            cur = conn.execute(
                "UPDATE alerts SET acknowledged=1, notes=? WHERE id=?",
                (notes, alert_id),
            )
        return cur.rowcount > 0

    def get_stats(self) -> dict:
        with self._conn() as conn:
            total_events = conn.execute("SELECT COUNT(*) FROM events").fetchone()[0]
            tunnel_events = conn.execute(
                "SELECT COUNT(*) FROM events WHERE label=1"
            ).fetchone()[0]
            open_alerts = conn.execute(
                "SELECT COUNT(*) FROM alerts WHERE acknowledged=0"
            ).fetchone()[0]
            critical_alerts = conn.execute(
                "SELECT COUNT(*) FROM alerts WHERE severity='CRITICAL' AND acknowledged=0"
            ).fetchone()[0]
            top_ips = conn.execute(
                """SELECT src_ip, COUNT(*) AS cnt
                   FROM alerts WHERE acknowledged=0
                   GROUP BY src_ip ORDER BY cnt DESC LIMIT 5"""
            ).fetchall()

        return {
            "total_events": total_events,
            "tunnel_events": tunnel_events,
            "benign_events": total_events - tunnel_events,
            "open_alerts": open_alerts,
            "critical_alerts": critical_alerts,
            "top_offending_ips": [{"ip": r[0], "alert_count": r[1]} for r in top_ips],
        }

    def get_timeline(self, hours: int = 24, bucket_minutes: int = 5) -> List[dict]:
        """Return bucketed event counts for the sparkline chart."""
        with self._conn() as conn:
            rows = conn.execute(
                """
                SELECT
                    strftime('%Y-%m-%dT%H:%M', ts) AS bucket,
                    SUM(CASE WHEN label=1 THEN 1 ELSE 0 END) AS tunnels,
                    SUM(CASE WHEN label=0 THEN 1 ELSE 0 END) AS benign
                FROM events
                WHERE ts >= datetime('now', ?)
                GROUP BY bucket
                ORDER BY bucket
                """,
                (f"-{hours} hours",)
            ).fetchall()
        return [dict(r) for r in rows]
