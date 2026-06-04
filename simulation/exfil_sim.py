"""
simulation/exfil_sim.py
───────────────────────
Generates fake DNS tunnel traffic and sends it to the /predict API
endpoint so you can demo the dashboard in real time.

Usage
-----
    python simulation/exfil_sim.py                   # default settings
    python simulation/exfil_sim.py --rate 2 --ips 5  # 2 req/s, 5 attacker IPs
    python simulation/exfil_sim.py --burst            # 30-second burst mode

Two traffic classes are simulated:
  • Benign background — real-looking domains (CDN, update servers, analytics)
  • Tunnel traffic    — base64/hex subdomains, high entropy, long labels
"""

import argparse
import base64
import random
import string
import time
import threading
from typing import List
import urllib.request
import urllib.error
import json
import os
from dotenv import load_dotenv

load_dotenv("agent/.env")
API_KEY = os.environ.get("SENTINEL_API_KEY", "")

# ── Config ────────────────────────────────────────────────────────────────────
API_URL      = "http://127.0.0.1:8000/api/ingest"
BENIGN_RATIO = 0.35   # fraction of requests that are benign

# Realistic benign domains (CDN / telemetry / update endpoints)
BENIGN_DOMAINS = [
    "update.googleapis.com", "safebrowsing.googleapis.com",
    "clients1.google.com", "connectivitycheck.gstatic.com",
    "ocsp.digicert.com", "crl.microsoft.com",
    "settings-win.data.microsoft.com", "watson.telemetry.microsoft.com",
    "cdn.jsdelivr.net", "fastly.net",
    "api.github.com", "codeload.github.com",
    "pypi.org", "files.pythonhosted.org",
    "deb.debian.org", "security.ubuntu.com",
    "mirror.cern.ch", "ntp.ubuntu.com",
    "www.bing.com", "login.microsoftonline.com",
]

# Attacker-controlled C2 zones
C2_ZONES = [
    "tunnel.c2server.net", "exfil.darkzone.io", "cmd.stealthy.xyz",
    "data.outbound.me", "pipe.covert.cc", "dns.c2infra.ru",
]


# ── Payload generators ────────────────────────────────────────────────────────

def _rand_b64(n_bytes: int = 18) -> str:
    raw = bytes(random.getrandbits(8) for _ in range(n_bytes))
    return base64.b64encode(raw).decode().rstrip("=").replace("/", "-").replace("+", "_")


def _rand_hex(n_bytes: int = 12) -> str:
    return bytes(random.getrandbits(8) for _ in range(n_bytes)).hex()


def _rand_alpha(length: int) -> str:
    return "".join(random.choices(string.ascii_lowercase, k=length))


TUNNEL_PATTERNS = [
    lambda: f"{_rand_b64(22)}.{random.choice(C2_ZONES)}",
    lambda: f"{_rand_b64(10)}.{_rand_b64(10)}.{random.choice(C2_ZONES)}",
    lambda: f"{_rand_hex(14)}.{random.choice(C2_ZONES)}",
    lambda: f"cmd-{_rand_hex(6)}.{_rand_alpha(4)}.{random.choice(C2_ZONES)}",
    lambda: f"{_rand_b64(8)}.{_rand_b64(8)}.{_rand_b64(8)}.{random.choice(C2_ZONES)}",
    lambda: f"{''.join(random.choices(string.ascii_lowercase + string.digits, k=40))}.{random.choice(C2_ZONES)}",
]


def make_tunnel_domain() -> str:
    return random.choice(TUNNEL_PATTERNS)()


def make_benign_domain() -> str:
    if random.random() < 0.6:
        return random.choice(BENIGN_DOMAINS)
    # Generated CDN subdomain
    cdn = random.choice(["cdn", "static", "assets", "media", "img"])
    tld = random.choice([".com", ".net", ".io", ".co"])
    return f"{cdn}.{_rand_alpha(random.randint(4, 9))}{tld}"


# ── HTTP helpers ──────────────────────────────────────────────────────────────

def _post(url: str, payload: dict) -> dict:
    data = json.dumps(payload).encode()
    req  = urllib.request.Request(
        url, data=data, headers={"Content-Type": "application/json", "X-API-Key": API_KEY}, method="POST"
    )
    with urllib.request.urlopen(req, timeout=5) as resp:
        return json.loads(resp.read())


def send_prediction(ip: str, domain: str, quiet: bool = False) -> None:
    try:
        import hashlib, hmac as _hmac
        org_id = os.environ.get("SENTINEL_ORG_ID", "")
        payload = {
            "queries": [{"domain": domain, "src_ip": ip, "query_type": "TXT"}],
            "agent_version": "sim-1.0",
        }
        body_bytes = json.dumps(payload, separators=(",", ":")).encode()
        signature  = _hmac.new(org_id.encode(), body_bytes, hashlib.sha256).hexdigest()
        payload["hmac_signature"] = signature
        result = _post(API_URL, payload)
        if not quiet:
            results = result.get("results", [{}])
            if results:
                verdict = results[0].get("verdict", "?")
                score   = results[0].get("score", 0)
                marker  = "🔴" if verdict == "TUNNEL" else "🟢"
                print(f"{marker} [{ip}] {domain[:55]:<55}  score={score:.3f}")
    except urllib.error.URLError as exc:
        print(f"⚠ API unreachable ({exc}). Is the server running?")
    except Exception as exc:
        print(f"⚠ Error: {exc}")


# ── Simulation modes ──────────────────────────────────────────────────────────

def run_continuous(
    attacker_ips: List[str],
    benign_ips:   List[str],
    rate:         float,
    duration:     float,
    quiet:        bool,
) -> None:
    """Send mixed traffic at `rate` requests/second for `duration` seconds."""
    interval = 1.0 / rate
    deadline = time.time() + duration
    sent     = 0

    print(f"[sim] Starting continuous simulation: rate={rate}/s  duration={duration}s")
    print(f"[sim] Attacker IPs: {attacker_ips}")
    print(f"[sim] API endpoint: {API_URL}\n")

    while time.time() < deadline:
        t_start = time.time()

        if random.random() < BENIGN_RATIO:
            ip     = random.choice(benign_ips)
            domain = make_benign_domain()
        else:
            ip     = random.choice(attacker_ips)
            domain = make_tunnel_domain()

        send_prediction(ip, domain, quiet=quiet)
        sent += 1

        sleep_for = interval - (time.time() - t_start)
        if sleep_for > 0:
            time.sleep(sleep_for)

    print(f"\n[sim] Done. Sent {sent} requests.")


def run_burst(attacker_ips: List[str], quiet: bool) -> None:
    """
    30-second burst: ramp up tunnel traffic from one attacker IP fast enough
    to trigger SUSPICIOUS → CONFIRMED → (auto-BLOCK) transitions.
    """
    ip = attacker_ips[0]
    print(f"[sim] BURST mode: hammering {ip} for 30s to trigger state machine\n")

    deadline = time.time() + 30
    while time.time() < deadline:
        domain = make_tunnel_domain()
        send_prediction(ip, domain, quiet=quiet)
        time.sleep(0.15)


def run_multi_threaded(
    attacker_ips: List[str],
    benign_ips:   List[str],
    rate:         float,
    duration:     float,
    quiet:        bool,
) -> None:
    """One thread per attacker IP for more realistic parallel exfil."""
    threads = []
    per_ip_rate = rate / len(attacker_ips)

    for ip in attacker_ips:
        t = threading.Thread(
            target=run_continuous,
            args=([ip], benign_ips, per_ip_rate, duration, quiet),
            daemon=True,
        )
        threads.append(t)
        t.start()

    for t in threads:
        t.join()


# ── CLI ────────────────────────────────────────────────────────────────────────

def _parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="DNS Tunnel Detector — exfiltration traffic simulator"
    )
    p.add_argument("--api",      default=API_URL,   help="FastAPI base URL")
    p.add_argument("--rate",     type=float, default=1.0,  help="Requests per second")
    p.add_argument("--duration", type=float, default=120,  help="Simulation duration (s)")
    p.add_argument("--ips",      type=int,   default=3,    help="Number of attacker IPs")
    p.add_argument("--burst",    action="store_true",       help="30s burst to trigger BLOCK")
    p.add_argument("--threads",  action="store_true",       help="Multi-threaded (one thread/IP)")
    p.add_argument("--quiet",    action="store_true",       help="Suppress per-request output")
    return p.parse_args()


if __name__ == "__main__":
    args = argparse.parse_args() if False else _parse_args()
    API_URL = args.api.rstrip("/")

    attacker_ips = [f"10.0.{random.randint(0,255)}.{random.randint(1,254)}"
                    for _ in range(args.ips)]
    benign_ips   = [f"192.168.1.{i}" for i in range(10, 30)]

    if args.burst:
        run_burst(attacker_ips, quiet=args.quiet)
    elif args.threads:
        run_multi_threaded(attacker_ips, benign_ips, args.rate, args.duration, args.quiet)
    else:
        run_continuous(attacker_ips, benign_ips, args.rate, args.duration, args.quiet)
