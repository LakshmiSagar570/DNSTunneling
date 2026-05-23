
import pyshark
import pandas as pd
from features.extractor import extract_features


def read_pcap(filepath: str, label: int = -1) -> pd.DataFrame:
    """
    Parse a PCAP file, extract features from every DNS query.
    label: 0 = benign, 1 = tunnel, 2 = exfiltration, -1 = unknown
    """
    cap = pyshark.FileCapture(
        filepath,
        display_filter="dns",
        keep_packets=False
    )

    records = []

    for pkt in cap:
        try:
            dns = pkt.dns

            # Only process query packets (not responses)
            if dns.flags_response == "0":
                continue

            domain      = str(dns.qry_name)
            query_type  = str(dns.qry_type)
            resp_size   = int(pkt.length)
            ttl         = int(dns.resp_ttl) if hasattr(dns, "resp_ttl") else 300

            features = extract_features(
                domain=domain,
                query_type=query_type,
                response_size=resp_size,
                ttl=ttl,
            )

            features["domain"] = domain
            features["label"]  = label
            records.append(features)

        except AttributeError:
            continue  # Packet missing expected DNS fields, skip

    cap.close()

    return pd.DataFrame(records)


if __name__ == "__main__":
    import sys

    if len(sys.argv) < 2:
        print("Usage: python capture/pcap_reader.py <file.pcap> [label]")
        sys.exit(1)

    pcap_path = sys.argv[1]
    label     = int(sys.argv[2]) if len(sys.argv) > 2 else -1

    df = read_pcap(pcap_path, label=label)
    print(f"Parsed {len(df)} DNS records")
    print(df[["domain", "entropy", "query_length", "label"]].head(20))

    out = pcap_path.replace(".pcap", "_features.csv")
    df.to_csv(out, index=False)
    print(f"Saved to {out}")
=======
# capture/pcap_capture.py
"""
Offline PCAP analysis using Scapy.
Reads a .pcap / .pcapng file, extracts all DNS queries, and either
POSTs them to the FastAPI /predict endpoint or runs in dry-run mode.

Usage
-----
    python capture/pcap_capture.py --file capture.pcap
    python capture/pcap_capture.py --file capture.pcap --api http://localhost:8000
    python capture/pcap_capture.py --file capture.pcap --dry-run
    python capture/pcap_capture.py --file capture.pcap --out results.json
"""

import argparse
import json
import time
from collections import defaultdict, deque
from datetime import datetime
from pathlib import Path

import requests
from scapy.all import DNS, DNSQR, IP, IPv6, PcapReader

# ── Per-IP sliding window (same logic as live_capture) ───────────────────────
_WINDOW_SECS = 30

def _shannon_entropy(s: str) -> float:
    from collections import Counter
    import math
    if not s:
        return 0.0
    counts = Counter(s)
    n = len(s)
    return -sum((c / n) * math.log2(c / n) for c in counts.values())


def _apex(domain: str) -> str:
    parts = domain.strip(".").split(".")
    return ".".join(parts[-2:]) if len(parts) >= 2 else domain


class _IPState:
    """Per-IP sliding window state, keyed to PCAP packet timestamps."""

    def __init__(self):
        self.window: deque = deque()   # (ts, entropy, apex)
        self.burst:  list  = []        # timestamps in last 5s

    def update(self, ts: float, domain: str, entropy: float) -> dict:
        apex = _apex(domain)
        self.window.append((ts, entropy, apex))

        while self.window and ts - self.window[0][0] > _WINDOW_SECS:
            self.window.popleft()

        self.burst.append(ts)
        while self.burst and ts - self.burst[0] > 5:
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
            "query_rate_per_ip":      round(len(self.window) / _WINDOW_SECS, 4),
            "burst_score":            len(self.burst),
            "apex_concentration":     round(max(apex_counts.values()) / max(len(apexes), 1), 4),
        }


# ── PCAP reader ───────────────────────────────────────────────────────────────

QTYPE_MAP = {1: "A", 28: "AAAA", 5: "CNAME", 15: "MX", 16: "TXT", 10: "NULL"}


def read_pcap(path: str):
    """
    Generator — yields (timestamp, src_ip, domain, qtype_str) for every
    DNS query packet in the PCAP. Uses PcapReader for memory efficiency
    on large files.
    """
    with PcapReader(path) as reader:
        for pkt in reader:
            if not (pkt.haslayer(DNS) and pkt.haslayer(DNSQR)):
                continue
            if pkt[DNS].qr != 0:
                continue

            if pkt.haslayer(IP):
                src_ip = pkt[IP].src
            elif pkt.haslayer(IPv6):
                src_ip = pkt[IPv6].src
            else:
                src_ip = "0.0.0.0"

            domain    = pkt[DNSQR].qname.decode("utf-8", errors="replace").strip(".")
            qtype_int = pkt[DNSQR].qtype
            qtype_str = QTYPE_MAP.get(qtype_int, "OTHER")
            ts        = float(pkt.time)

            yield ts, src_ip, domain, qtype_str


# ── Analysis runner ───────────────────────────────────────────────────────────

def analyse(
    pcap_path: str,
    api_url:   str  = "http://localhost:8000",
    dry_run:   bool = False,
    verbose:   bool = False,
    out_path:  str  = None,
    rate_limit: float = 0.0,   # seconds between API calls — 0 = unlimited
) -> list[dict]:

    path = Path(pcap_path)
    if not path.exists():
        raise FileNotFoundError(f"PCAP not found: {pcap_path}")

    ip_states: dict[str, _IPState] = defaultdict(_IPState)
    results   = []
    total     = 0
    tunnels   = 0

    print(f"[pcap_capture] Reading {path.name}")
    print(f"[pcap_capture] API → {api_url}  dry_run={dry_run}\n")

    for ts, src_ip, domain, qtype_str in read_pcap(pcap_path):
        total += 1
        entropy = round(_shannon_entropy(domain), 4)
        ip_states[src_ip].update(ts, domain, entropy)

        ts_str = datetime.utcfromtimestamp(ts).strftime("%H:%M:%S")

        if dry_run:
            print(f"[DRY-RUN] {ts_str}  {src_ip:<18} {qtype_str:<6}  {domain}")
            results.append({
                "ts": ts, "src_ip": src_ip,
                "domain": domain, "qtype": qtype_str,
            })
            continue

        try:
            resp = requests.post(
                f"{api_url}/predict",
                json={"domain": domain, "src_ip": src_ip},
                timeout=3.0,
            )
            resp.raise_for_status()
            data = resp.json()

            verdict = data.get("verdict", "?")
            score   = data.get("score", 0.0)
            state   = data.get("ip_state", {}).get("state", "?")

            row = {
                "ts":       ts,
                "ts_str":   ts_str,
                "src_ip":   src_ip,
                "domain":   domain,
                "qtype":    qtype_str,
                "score":    score,
                "verdict":  verdict,
                "ip_state": state,
            }
            results.append(row)

            if verdict == "TUNNEL":
                tunnels += 1

            flag = "🚨" if verdict == "TUNNEL" else "  "
            if verbose or verdict == "TUNNEL":
                print(
                    f"{flag} {ts_str}  {src_ip:<18} {qtype_str:<6} "
                    f"score={score:.4f}  state={state:<12}  {domain}"
                )

            if rate_limit > 0:
                time.sleep(rate_limit)

        except requests.exceptions.Timeout:
            print(f"[WARN] Timeout — {domain}")
        except requests.exceptions.ConnectionError:
            print(f"[ERROR] Cannot reach API at {api_url}")
            break
        except Exception as e:
            print(f"[ERROR] {e}")

    # ── Summary ───────────────────────────────────────────────────────────────
    print(f"\n[pcap_capture] Done — {total} queries, {tunnels} tunnels detected")

    if out_path and results:
        out = Path(out_path)
        out.write_text(json.dumps(results, indent=2))
        print(f"[pcap_capture] Results written to {out}")

    return results


# ── Entry point ───────────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(description="Offline PCAP DNS tunnel analysis")
    parser.add_argument("--file",    required=True,                   help="Path to .pcap / .pcapng file")
    parser.add_argument("--api",     default="http://localhost:8000", help="FastAPI base URL")
    parser.add_argument("--dry-run", action="store_true",             help="Parse only, don't call API")
    parser.add_argument("--verbose", action="store_true",             help="Print all results, not just tunnels")
    parser.add_argument("--out",     default=None,                    help="Write JSON results to this file")
    parser.add_argument("--rate",    type=float, default=0.0,         help="Seconds between API calls (default: 0)")
    args = parser.parse_args()

    analyse(
        pcap_path  = args.file,
        api_url    = args.api,
        dry_run    = args.dry_run,
        verbose    = args.verbose,
        out_path   = args.out,
        rate_limit = args.rate,
    )


if __name__ == "__main__":
    main()

