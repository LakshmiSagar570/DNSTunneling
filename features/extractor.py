import math
import re
from collections import Counter


# ── Shannon entropy ────────────────────────────────────────────────────────────
def shannon_entropy(s: str) -> float:
    """Higher entropy = more random/encoded data. Tunneled domains score ~3.5–4.5+"""
    if not s:
        return 0.0
    counts = Counter(s)
    length = len(s)
    return -sum((c / length) * math.log2(c / length) for c in counts.values())


# ── Feature extraction ─────────────────────────────────────────────────────────
def extract_features(
    domain: str,
    query_type: str = "A",
    response_size: int = 0,
    ttl: int = 300,
    query_rate: float = 0.0,
    burst_score: float = 0.0,
    alexa_match: int = 0,
) -> dict:
    """
    Extract all 14 behavioral features from a single DNS query.
    Returns a flat dict ready for ML model input.
    """
    domain = domain.lower().strip(".")
    labels = domain.split(".")

    # Subdomain = everything except the last two labels (e.g. "google.com")
    subdomain = ".".join(labels[:-2]) if len(labels) > 2 else ""
    subdomain_clean = subdomain.replace(".", "")

    total_len = len(domain)
    alpha_chars = re.sub(r"[^a-z]", "", domain)

    consonants = re.findall(r"[bcdfghjklmnpqrstvwxyz]", domain)
    digits = re.findall(r"\d", domain)
    unique_chars = set(domain.replace(".", ""))

    # Encode query type as integer (TXT and NULL are top tunneling vectors)
    qtype_map = {"A": 0, "AAAA": 1, "CNAME": 2, "MX": 3, "TXT": 4, "NULL": 5, "OTHER": 6}
    qtype_int = qtype_map.get(query_type.upper(), qtype_map["OTHER"])

    # Does the subdomain look like encoded data? (base32/hex patterns)
    has_encoded_pattern = int(bool(re.search(r"[a-f0-9]{8,}|[a-z2-7]{12,}", subdomain_clean)))

    return {
        "query_length":        total_len,
        "subdomain_length":    len(subdomain),
        "label_count":         len(labels),
        "entropy":             round(shannon_entropy(domain), 4),
        "unique_char_ratio":   round(len(unique_chars) / max(total_len, 1), 4),
        "digit_ratio":         round(len(digits) / max(total_len, 1), 4),
        "consonant_ratio":     round(len(consonants) / max(total_len, 1), 4),
        "query_type":          qtype_int,
        "has_encoded_pattern": has_encoded_pattern,
        "response_size":       response_size,
        "ttl_value":           ttl,
        "query_rate_per_ip":   query_rate,
        "burst_score":         burst_score,
        "alexa_match":         alexa_match,
    }


# ── Quick sanity test ──────────────────────────────────────────────────────────
if __name__ == "__main__":
    test_cases = [
        ("google.com",                              "A"),
        ("mail.yahoo.com",                          "A"),
        ("AABBCCDDEE112233FFGG.tunnel.attacker.com","TXT"),
        ("aGVsbG8gd29ybGQ.exfil.evil.com",          "NULL"),
        ("update.windowsupdate.com",                "A"),
    ]

    print(f"{'Domain':<45} {'Entropy':>8}  {'Q-len':>6}  {'Type':>5}  {'Encoded':>8}")
    print("-" * 80)
    for domain, qtype in test_cases:
        f = extract_features(domain, query_type=qtype)
        print(
            f"{domain:<45}"
            f"  {f['entropy']:>8.4f}"
            f"  {f['query_length']:>6}"
            f"  {f['query_type']:>5}"
            f"  {f['has_encoded_pattern']:>8}"
        )