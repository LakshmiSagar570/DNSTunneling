"""
alerting/threat_scorer.py
─────────────────────────
Per-IP state machine:  CLEAN → SUSPICIOUS → CONFIRMED → BLOCKED

State transitions
-----------------
CLEAN       → SUSPICIOUS   when rolling score avg > SUSPICIOUS_THRESHOLD
SUSPICIOUS  → CONFIRMED    when rolling score avg > CONFIRMED_THRESHOLD
             OR consecutive high-score hits >= CONFIRM_STREAK
CONFIRMED   → BLOCKED      when the IP has been CONFIRMED for > BLOCK_AFTER_SEC
             OR the operator calls block_ip() explicitly

Any state   → CLEAN        via reset_ip() (manual whitelist / false-positive)

Rolling window: last WINDOW_SIZE predictions per IP are kept in memory.
State is also reflected back into the SQLite alerts table via AlertManager.
"""

import threading
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone, timedelta
from enum import Enum
from typing import Deque, Dict, Optional

from alerting.alert_manager import AlertManager

# ── Tuneable constants ────────────────────────────────────────────────────────
WINDOW_SIZE           = 20      # rolling window depth
SUSPICIOUS_THRESHOLD  = 0.60    # mean score to enter SUSPICIOUS
CONFIRMED_THRESHOLD   = 0.80    # mean score to enter CONFIRMED
CONFIRM_STREAK        = 5       # consecutive scores >= 0.85 → instant CONFIRMED
BLOCK_AFTER_SEC       = 300     # auto-BLOCK 5 min after CONFIRMED


class State(str, Enum):
    CLEAN      = "CLEAN"
    SUSPICIOUS = "SUSPICIOUS"
    CONFIRMED  = "CONFIRMED"
    BLOCKED    = "BLOCKED"


@dataclass
class IPRecord:
    ip: str
    state: State = State.CLEAN
    window: Deque[float] = field(default_factory=lambda: deque(maxlen=WINDOW_SIZE))
    streak: int = 0                         # consecutive high-score hits
    confirmed_at: Optional[datetime] = None
    blocked_at:   Optional[datetime] = None
    total_queries: int = 0
    flagged_queries: int = 0                # label==1 count

    @property
    def mean_score(self) -> float:
        return sum(self.window) / len(self.window) if self.window else 0.0

    def to_dict(self) -> dict:
        return {
            "ip":              self.ip,
            "state":           self.state.value,
            "mean_score":      round(self.mean_score, 4),
            "window_size":     len(self.window),
            "streak":          self.streak,
            "total_queries":   self.total_queries,
            "flagged_queries": self.flagged_queries,
            "confirmed_at":    self.confirmed_at.isoformat() if self.confirmed_at else None,
            "blocked_at":      self.blocked_at.isoformat()   if self.blocked_at   else None,
        }


class ThreatScorer:
    """
    Maintains an in-memory map of IP → IPRecord and advances the state
    machine on every prediction event.

    Thread-safe: each update acquires a per-IP lock (striped locking).
    """

    def __init__(self, alert_manager: Optional[AlertManager] = None, num_locks: int = 16):
        self._records: Dict[str, IPRecord] = {}
        self._am = alert_manager or AlertManager()
        self._num_locks = num_locks
        self._locks = [threading.Lock() for _ in range(num_locks)]

    def _get_lock(self, ip: str) -> threading.Lock:
        lock_idx = hash(ip) % self._num_locks
        return self._locks[lock_idx]

    # ── Internal ───────────────────────────────────────────────────────────────

    def _get_or_create(self, ip: str) -> IPRecord:
        """Caller must hold the per-IP lock."""
        if ip not in self._records:
            self._records[ip] = IPRecord(ip=ip)
        return self._records[ip]

    def _advance(self, rec: IPRecord, score: float, label: int) -> Optional[str]:
        """
        Update record and compute state transition.
        Returns a human-readable transition message or None.
        """
        now = datetime.now(timezone.utc)
        rec.total_queries  += 1
        rec.flagged_queries += (1 if label == 1 else 0)
        rec.window.append(score)

        # Update high-score streak
        if score >= 0.85:
            rec.streak += 1
        else:
            rec.streak = 0

        prev_state = rec.state

        # Auto-BLOCK if been CONFIRMED too long
        if rec.state == State.CONFIRMED and rec.confirmed_at:
            elapsed = (now - rec.confirmed_at).total_seconds()
            if elapsed >= BLOCK_AFTER_SEC:
                rec.state      = State.BLOCKED
                rec.blocked_at = now
                return f"{rec.ip}: CONFIRMED → BLOCKED (auto, {elapsed:.0f}s elapsed)"

        # Normal forward transitions
        if rec.state == State.CLEAN:
            if rec.mean_score >= SUSPICIOUS_THRESHOLD and len(rec.window) >= 3:
                rec.state = State.SUSPICIOUS
                return f"{rec.ip}: CLEAN → SUSPICIOUS (mean={rec.mean_score:.3f})"

        if rec.state == State.SUSPICIOUS:
            if rec.mean_score >= CONFIRMED_THRESHOLD or rec.streak >= CONFIRM_STREAK:
                rec.state        = State.CONFIRMED
                rec.confirmed_at = now
                reason = (
                    f"streak={rec.streak}" if rec.streak >= CONFIRM_STREAK
                    else f"mean={rec.mean_score:.3f}"
                )
                return f"{rec.ip}: SUSPICIOUS → CONFIRMED ({reason})"

        # Escalate CONFIRMED regardless (already handled above for BLOCKED)
        return None

    # ── Public API ─────────────────────────────────────────────────────────────

    def update(self, ip: str, domain: str, score: float, label: int,
               shap_top3=None, model_used: str = "ensemble") -> dict:
        """
        Called on every prediction.  Logs to AlertManager and advances
        the IP state machine.  Returns the updated IPRecord dict.
        """
        # Log to DB first (always)
        self._am.log_event(ip=ip, domain=domain, score=score, label=label,
                           shap_top3=shap_top3, model_used=model_used)

        with self._get_lock(ip):
            rec = self._get_or_create(ip)
            transition_msg = self._advance(rec, score, label)
            result = rec.to_dict()

        if transition_msg:
            print(f"[ThreatScorer] {transition_msg}")

        return result

    def get_state(self, ip: str) -> dict:
        with self._get_lock(ip):
            rec = self._records.get(ip)
        return rec.to_dict() if rec else {"ip": ip, "state": State.CLEAN.value,
                                          "mean_score": 0, "window_size": 0,
                                          "streak": 0, "total_queries": 0,
                                          "flagged_queries": 0,
                                          "confirmed_at": None, "blocked_at": None}

    def get_all_states(self) -> list:
        # To get all states safely, we must acquire all locks in order
        for lock in self._locks:
            lock.acquire()
        try:
            return [r.to_dict() for r in self._records.values()]
        finally:
            for lock in reversed(self._locks):
                lock.release()

    def get_active_threats(self) -> list:
        """Return only SUSPICIOUS / CONFIRMED / BLOCKED IPs."""
        for lock in self._locks:
            lock.acquire()
        try:
            return [
                r.to_dict() for r in self._records.values()
                if r.state != State.CLEAN
            ]
        finally:
            for lock in reversed(self._locks):
                lock.release()

    def block_ip(self, ip: str) -> dict:
        """Manually escalate an IP to BLOCKED."""
        with self._get_lock(ip):
            rec = self._get_or_create(ip)
            rec.state      = State.BLOCKED
            rec.blocked_at = datetime.now(timezone.utc)
            result = rec.to_dict()
        print(f"[ThreatScorer] {ip}: manually BLOCKED")
        return result

    def reset_ip(self, ip: str) -> dict:
        """Reset an IP to CLEAN (false-positive / operator whitelist)."""
        with self._get_lock(ip):
            rec = self._get_or_create(ip)
            rec.state         = State.CLEAN
            rec.window.clear()
            rec.streak        = 0
            rec.confirmed_at  = None
            rec.blocked_at    = None
            result            = rec.to_dict()
        print(f"[ThreatScorer] {ip}: reset to CLEAN")
        return result

    def is_blocked(self, ip: str) -> bool:
        with self._get_lock(ip):
            rec = self._records.get(ip)
        return rec is not None and rec.state == State.BLOCKED

    def summary(self) -> dict:
        for lock in self._locks:
            lock.acquire()
        try:
            counts = {s: 0 for s in State}
            for rec in self._records.values():
                counts[rec.state] += 1
        finally:
            for lock in reversed(self._locks):
                lock.release()
        return {
            "total_ips":  len(self._records),
            "clean":      counts[State.CLEAN],
            "suspicious": counts[State.SUSPICIOUS],
            "confirmed":  counts[State.CONFIRMED],
            "blocked":    counts[State.BLOCKED],
        }
