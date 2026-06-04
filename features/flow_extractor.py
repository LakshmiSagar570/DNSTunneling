"""
features/flow_extractor.py
──────────────────────────
Stateful IP sliding-window flow tracking.
"""

from collections import defaultdict, deque
import threading
import time

def _apex(domain: str) -> str:
    parts = domain.strip(".").split(".")
    return ".".join(parts[-2:]) if len(parts) >= 2 else domain

class IPFlowState:
    """Per-IP sliding window state, keyed to timestamps."""

    def __init__(self, window_secs: int = 30, burst_secs: int = 5):
        self.window_secs = window_secs
        self.burst_secs  = burst_secs
        self.window: deque = deque()   # (ts, entropy, apex)
        self.burst:  list  = []        # timestamps in burst window
        self.lock = threading.Lock()

    def update(self, ts: float, domain: str, entropy: float) -> dict:
        """Adds a new query and returns the calculated flow features."""
        with self.lock:
            apex = _apex(domain)
            self.window.append((ts, entropy, apex))

            # Evict old packets from window
            while self.window and ts - self.window[0][0] > self.window_secs:
                self.window.popleft()

            # Evict old packets from burst
            self.burst.append(ts)
            while self.burst and ts - self.burst[0] > self.burst_secs:
                self.burst.pop(0)

            entropies  = [e[1] for e in self.window]
            apexes     = [e[2] for e in self.window]

            apex_counts = defaultdict(int)
            for a in apexes:
                apex_counts[a] += 1

            return {
                "queries_per_30s":        len(self.window),
                "unique_domains_per_30s": len(set(apexes)),
                "mean_entropy_per_30s":   round(sum(entropies) / max(len(entropies), 1), 4),
                "query_rate_per_ip":      round(len(self.window) / self.window_secs, 4),
                "burst_score":            len(self.burst),
                "apex_concentration":     round(max(apex_counts.values()) / max(len(apexes), 1), 4),
            }
