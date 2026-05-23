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
=======
import csv
from collections import Counter
from pathlib import Path

ALEXA_SET: set[str] = set()

_DOMAIN_RE = re.compile(r"^[a-z0-9][a-z0-9.-]*[a-z0-9]$")


def normalize_domain(domain: str) -> str:
    domain = domain.lower().strip().strip(".")
    domain = re.sub(r"^https?://", "", domain)
    domain = domain.split("/", 1)[0].split(":", 1)[0]
    return domain.strip(".")


def load_alexa_set(paths: list[str | Path]) -> set[str]:
    global ALEXA_SET
    domains: set[str] = set()
    for path in paths:
        csv_path = Path(path)
        if not csv_path.exists():
            continue
        with csv_path.open(newline="", encoding="utf-8", errors="ignore") as fh:
            reader = csv.reader(fh)
            header = next(reader, None)
            if not header:
                continue

            header_lc = [col.strip().lower() for col in header]
            domain_idx = header_lc.index("domain") if "domain" in header_lc else 1

            # The Transco list has no header; treat the consumed first row as data.
            rows = [header] if header[0].strip().isdigit() else []
            rows.extend(reader)

            for row in rows:
                if len(row) <= domain_idx:
                    continue
                candidate = normalize_domain(row[domain_idx])
                if candidate and _DOMAIN_RE.fullmatch(candidate):
                    domains.add(candidate)

    ALEXA_SET.clear()
    ALEXA_SET.update(domains)
    return ALEXA_SET


def alexa_match(domain: str) -> int:
    normalized = normalize_domain(domain)
    if not normalized or not ALEXA_SET:
        return 0
    return int(normalized in ALEXA_SET)

# ── Bigram model (trained once from benign domain list) ────────────────────────
_BIGRAM_MODEL: dict = {}

def train_ngram_model(domain_list: list) -> None:
    global _BIGRAM_MODEL
    counts = Counter()
    total = 0
    for domain in domain_list:
        clean = re.sub(r"[^a-z]", "", domain.lower())
        for i in range(len(clean) - 1):
            counts[clean[i:i+2]] += 1
            total += 1
    _BIGRAM_MODEL = {bg: cnt / total for bg, cnt in counts.items()}
    print(f"[ngram] Trained on {len(domain_list)} domains, {len(_BIGRAM_MODEL)} bigrams")

def ngram_score(s: str) -> float:
    if not _BIGRAM_MODEL:
        return 0.0
    clean = re.sub(r"[^a-z]", "", s.lower())
    if len(clean) < 2:
        return 0.0
    log_prob, count = 0.0, 0
    for i in range(len(clean) - 1):
        log_prob += math.log(_BIGRAM_MODEL.get(clean[i:i+2], 1e-7))
        count += 1
    return round(log_prob / max(count, 1), 4)

# ── Core feature functions ─────────────────────────────────────────────────────
def shannon_entropy(s: str) -> float:
    if not s:
        return 0.0
    counts = Counter(s)
    n = len(s)
    return -sum((c/n) * math.log2(c/n) for c in counts.values())

def lexical_diversity(s: str) -> float:
    clean = re.sub(r"[^a-z0-9]", "", s.lower())
    if len(clean) < 3:
        return 0.0
    trigrams = [clean[i:i+3] for i in range(len(clean) - 2)]
    return round(len(set(trigrams)) / len(trigrams), 4)

# ── Main extractor ─────────────────────────────────────────────────────────────
>>>>>>> 55bf86e (Except frontend designs, all tests passed)
def extract_features(
    domain: str,
    query_type: str = "A",
    response_size: int = 0,
    ttl: int = 300,
    query_rate: float = 0.0,
    burst_score: float = 0.0,
    alexa_match: int = 0,
<<<<<<< HEAD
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
=======
    queries_per_30s: float = 0.0,
    unique_domains_per_30s: int = 0,
    mean_entropy_per_30s: float = 0.0,
    apex_concentration: float = 0.0,
) -> dict:

    domain = normalize_domain(domain)
    labels = domain.split(".")
    subdomain = ".".join(labels[:-2]) if len(labels) > 2 else ""
    subdomain_clean = subdomain.replace(".", "")
    total_len = len(domain)

    digits    = re.findall(r"\d", domain)
    consonants= re.findall(r"[bcdfghjklmnpqrstvwxyz]", domain)
    vowels    = re.findall(r"[aeiou]", domain)
    unique_chars = set(domain.replace(".", ""))
    token_lengths = [len(label) for label in labels if label]
    entropy = round(shannon_entropy(domain), 4)
    digit_string = "".join(digits)

    qtype_map = {"A":0,"AAAA":1,"CNAME":2,"MX":3,"TXT":4,"NULL":5,"OTHER":6}
    qtype_int = qtype_map.get(query_type.upper(), 6)

    has_encoded = int(bool(re.search(r"[a-f0-9]{8,}|[a-z2-7]{12,}", subdomain_clean)))
    vowel_deviation = round(abs(len(vowels)/max(total_len,1) - 0.38), 4)

    return {
        # Saved content model feature schema.
        "domain_length":          total_len,
        "subdomain_count":        max(len(labels) - 2, 0),
        "digit_count":            len(digits),
        "special_char_count":     len(re.findall(r"[^a-z0-9.]", domain)),
        "vowel_count":            len(vowels),
        "unique_char_count":      len(unique_chars),
        "hyphen_ratio":           round(domain.count("-")/max(total_len,1), 4),
        "consonant_count":        len(consonants),
        "longest_token_length":   max(token_lengths, default=0),
        "avg_token_length":       round(sum(token_lengths)/max(len(token_lengths), 1), 4),
        "has_ip_pattern":         int(bool(re.search(r"\b(?:\d{1,3}\.){3}\d{1,3}\b", domain))),
        "has_hex_token":          int(any(re.fullmatch(r"[a-f0-9]{8,}", label) for label in labels)),
        "label_length_ratio":     round(max(token_lengths, default=0)/max(total_len,1), 4),
        "entropy_x_length":       round(entropy * total_len, 4),
        "digit_entropy":          round(shannon_entropy(digit_string), 4),
        # Legacy schema kept for capture scripts and older experiments.
        "query_length":           total_len,
        "subdomain_length":       len(subdomain),
        "label_count":            len(labels),
        "entropy":                entropy,
        "unique_char_ratio":      round(len(unique_chars)/max(total_len,1), 4),
        "digit_ratio":            round(len(digits)/max(total_len,1), 4),
        "consonant_ratio":        round(len(consonants)/max(total_len,1), 4),
        "query_type":             qtype_int,
        "has_encoded_pattern":    has_encoded,
        "response_size":          response_size,
        "ttl_value":              ttl,
        "query_rate_per_ip":      query_rate,
        "burst_score":            burst_score,
        "alexa_match":            alexa_match,
        # New 7
        "ngram_score":            ngram_score(subdomain if subdomain else domain),
        "lexical_diversity":      lexical_diversity(subdomain if subdomain else domain),
        "vowel_deviation":        vowel_deviation,
        "queries_per_30s":        queries_per_30s,
        "unique_domains_per_30s": unique_domains_per_30s,
        "mean_entropy_per_30s":   mean_entropy_per_30s,
        "apex_concentration":     apex_concentration,
    }

if __name__ == "__main__":
    cases = [
        ("google.com",                            "A"),
        ("mail.yahoo.com",                        "A"),
        ("AABBCCDD112233.tunnel.attacker.com",    "TXT"),
        ("aGVsbG8gd29ybGQ.exfil.evil.com",        "NULL"),
        ("euftrhnx.computationalgrid.com",        "A"),
    ]
    print(f"{'Domain':<48} {'Entropy':>8} {'N-gram':>8} {'LexDiv':>7}")
    print("-" * 76)
    for domain, qt in cases:
        f = extract_features(domain, query_type=qt)
        print(f"{domain:<48}  {f['entropy']:>8.4f}  {f['ngram_score']:>8.4f}  {f['lexical_diversity']:>7.4f}")

