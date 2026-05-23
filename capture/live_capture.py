# capture/live_capture.py
"""
Live DNS capture using Scapy.
Sniffs DNS queries on a given interface, extracts features, and
POSTs each query to the FastAPI /predict endpoint in real time.

Usage
-----
    sudo python capture/live_capture.py --iface eth0
    sudo python capture/live_capture.py --iface eth0 --api http://localhost:8000
    sudo python capture/live_capture.py --iface eth0 --dry-run
"""

import argparse
import json
import time
from collections import defaultdict, deque
from datetime import datetime

import requests
from scapy.all import DNS, DNSQR, IP, IPv6, UDP, sniff

# ── Per-IP sliding window state ───────────────────────────────────────────────
_WINDOW_SECS  = 30
_ip_windows: dict[str, deque] = defaultdict(lambda: deque())   # ip → deque of (ts, entropy, domain)
_ip_burst:   dict[str, list]  = defaultdict(list)              # ip → list of timestamps (last 5s)

# ── Helpers ───────────────────────────────────────────────────────────────────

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


def _window_features(src_ip: str, domain: str, entropy: float) -> dict:
    now = time.time()
    win = _ip_windows[src_ip]

    # Add current event
    win.append((now, entropy, _apex(domain)))

    # Evict entries older than 30s
    while win and now - win[0][0] > _WINDOW_SECS:
        win.popleft()

    # Burst: events in last 5s
    burst_win = _ip_burst[src_ip]
    burst_win.append(now)
    while burst_win and now - burst_win[0] > 5:
        burst_win.pop(0)

    timestamps = [e[0] for e in win]
    entropies  = [e[1] for e in win]
    apexes     = [e[2] for e in win]

    queries_per_30s        = len(win)
    unique_domains_per_30s = len(set(apexes))
    mean_entropy_per_30s   = round(sum(entropies) / max(len(entropies), 1), 4)
    query_rate_per_ip      = round(len(timestamps) / _WINDOW_SECS, 4)
    burst_score            = len(burst_win)

    apex_counts = defaultdict(int)
    for a in apexes:
        apex_counts[a] += 1
    apex_concentration = round(max(apex_counts.values()) / max(len(apexes), 1), 4)

    return {
        "queries_per_30s":        queries_per_30s,
        "unique_domains_per_30s": unique_domains_per_30s,
        "mean_entropy_per_30s":   mean_entropy_per_30s,
        "query_rate_per_ip":      query_rate_per_ip,
        "burst_score":            burst_score,
        "apex_concentration":     apex_concentration,
    }


# ── Packet handler ────────────────────────────────────────────────────────────

def _make_handler(api_url: str, dry_run: bool, verbose: bool):
    def handler(pkt):
        # Must be a DNS query (QR=0) with a question record
        if not (pkt.haslayer(DNS) and pkt.haslayer(DNSQR)):
            return
        dns = pkt[DNS]
        if dns.qr != 0:          # 0 = query, 1 = response
            return

        # Extract source IP
        if pkt.haslayer(IP):
            src_ip = pkt[IP].src
        elif pkt.haslayer(IPv6):
            src_ip = pkt[IPv6].src
        else:
            src_ip = "0.0.0.0"

        # Extract domain and query type
        domain    = pkt[DNSQR].qname.decode("utf-8", errors="replace").strip(".")
        qtype_int = pkt[DNSQR].qtype
        qtype_map = {1:"A", 28:"AAAA", 5:"CNAME", 15:"MX", 16:"TXT", 10:"NULL"}
        qtype_str = qtype_map.get(qtype_int, "OTHER")

        entropy = round(_shannon_entropy(domain), 4)
        win     = _window_features(src_ip, domain, entropy)

        payload = {
            "domain": domain,
            "src_ip": src_ip,
        }

        if dry_run:
            print(
                f"[DRY-RUN] {datetime.now().strftime('%H:%M:%S')} "
                f"{src_ip:<18} {qtype_str:<6} {domain}"
            )
            return

        try:
            resp = requests.post(
                f"{api_url}/predict",
                json=payload,
                timeout=2.0,
            )
            resp.raise_for_status()
            data = resp.json()

            verdict = data.get("verdict", "?")
            score   = data.get("score", 0.0)
            state   = data.get("ip_state", {}).get("state", "?")

            flag = "🚨" if verdict == "TUNNEL" else "  "
            if verbose or verdict == "TUNNEL":
                print(
                    f"{flag} {datetime.now().strftime('%H:%M:%S')} "
                    f"{src_ip:<18} {qtype_str:<6} "
                    f"score={score:.4f} state={state:<12} {domain}"
                )
        except requests.exceptions.Timeout:
            print(f"[WARN] API timeout for {domain}")
        except requests.exceptions.ConnectionError:
            print(f"[ERROR] Cannot reach API at {api_url} — is the server running?")
        except Exception as e:
            print(f"[ERROR] {e}")

    return handler


# ── Entry point ───────────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(description="Live DNS tunnel capture")
    parser.add_argument("--iface",   default="eth0",               help="Network interface to sniff")
    parser.add_argument("--api",     default="http://localhost:8000", help="FastAPI base URL")
    parser.add_argument("--dry-run", action="store_true",          help="Print packets, don't call API")
    parser.add_argument("--verbose", action="store_true",          help="Print all packets (not just tunnels)")
    parser.add_argument("--filter",  default="udp port 53",        help="BPF filter (default: udp port 53)")
    args = parser.parse_args()

    print(f"[live_capture] Sniffing on {args.iface}  filter='{args.filter}'")
    print(f"[live_capture] API → {args.api}  dry_run={args.dry_run}")
    print("[live_capture] Press Ctrl+C to stop.\n")

    handler = _make_handler(api_url=args.api, dry_run=args.dry_run, verbose=args.verbose)

    sniff(
        iface=args.iface,
        filter=args.filter,
        prn=handler,
        store=False,       # don't accumulate packets in memory
    )


if __name__ == "__main__":
    main()