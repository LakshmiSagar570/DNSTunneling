"""
features/entropy.py
─────────────────────
Centralized logic for Shannon entropy and character N-gram probabilities.
"""

import math
import re
from collections import Counter

# ── N-gram language model ──────────────────────────────────────────────────────

_BIGRAM_MODEL: dict = {}


def train_ngram_model(domain_list: list) -> None:
    """
    Build a character bigram probability model from benign domain strings.
    Legitimate domains follow English phonotactics; tunnel payloads (base64/hex)
    produce near-uniform bigram distribution with very low log-probability.
    Call once at API startup with the Alexa/Tranco domain list.
    """
    global _BIGRAM_MODEL
    counts: Counter = Counter()
    total = 0
    for domain in domain_list:
        clean = re.sub(r"[^a-z]", "", domain.lower())
        for i in range(len(clean) - 1):
            counts[clean[i : i + 2]] += 1
            total += 1
    if total == 0:
        return
    _BIGRAM_MODEL = {bg: cnt / total for bg, cnt in counts.items()}
    print(f"[ngram] Trained on {len(domain_list):,} domains · {len(_BIGRAM_MODEL)} bigrams")


def ngram_score(s: str) -> float:
    """
    Mean log-probability under bigram model.
    Benign: ~-2 to -4 | Tunnel: ~-8 to -14
    Returns 0.0 if model not yet trained.
    """
    if not _BIGRAM_MODEL:
        return 0.0
    clean = re.sub(r"[^a-z]", "", s.lower())
    if len(clean) < 2:
        return 0.0
    log_prob, count = 0.0, 0
    for i in range(len(clean) - 1):
        log_prob += math.log(_BIGRAM_MODEL.get(clean[i : i + 2], 1e-7))
        count    += 1
    return round(log_prob / max(count, 1), 4)


# ── Shannon Entropy ─────────────────────────────────────────────────────────────

def shannon_entropy(s: str) -> float:
    """Calculate the Shannon entropy of a string."""
    if not s:
        return 0.0
    counts = Counter(s)
    n = len(s)
    return -sum((c / n) * math.log2(c / n) for c in counts.values())
