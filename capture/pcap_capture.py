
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
from datetime import datetime
from pathlib import Path

import requests
from scapy.all import DNS, DNSQR, IP, IPv6, PcapReader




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

    results   = []
    total     = 0
    tunnels   = 0

    print(f"[pcap_capture] Reading {path.name}")
    print(f"[pcap_capture] API → {api_url}  dry_run={dry_run}\n")

    for ts, src_ip, domain, qtype_str in read_pcap(pcap_path):
        total += 1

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

