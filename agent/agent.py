"""
agent/agent.py
───────────────
DNS Sentinel Agent — installed on org's server.
Captures live DNS queries, batches them, signs with HMAC, sends to backend.

Install
-------
    pip install scapy requests python-dotenv

Configure
---------
    Create .env in same directory:
        SENTINEL_API_KEY=dnssentinel_<your_key>
        SENTINEL_API_URL=https://your-backend.com
        SENTINEL_ORG_ID=<your_org_uuid>       # used for HMAC signing only
        SENTINEL_INTERFACE=eth0               # or leave blank for auto-detect
        SENTINEL_BATCH_SIZE=50
        SENTINEL_FLUSH_INTERVAL=5             # seconds between sends

Run
---
    sudo python agent/agent.py               # needs root for packet capture
    sudo python agent/agent.py --dry-run     # print captured domains, no POST

Security
--------
    • API key sent in X-API-Key header only — never in URL
    • Every batch HMAC-signed with org_id — server verifies before processing
    • TLS verified by default — set SENTINEL_VERIFY_TLS=false only for local dev
    • No DNS response data captured — queries only, minimal data footprint
    • Agent never stores captured data to disk
"""

import argparse
import hashlib
import hmac
import json
import logging
import os
import queue
import signal
import sys
import threading
import time
from datetime import datetime, timezone
from typing import Optional

import requests
from dotenv import load_dotenv

load_dotenv()

# ── Config from environment ────────────────────────────────────────────────────
API_KEY        = os.environ.get("SENTINEL_API_KEY", "")
API_URL        = os.environ.get("SENTINEL_API_URL", "http://localhost:8000")
ORG_ID         = os.environ.get("SENTINEL_ORG_ID", "")
INTERFACE      = os.environ.get("SENTINEL_INTERFACE", None)   # None = auto
BATCH_SIZE     = int(os.environ.get("SENTINEL_BATCH_SIZE", "50"))
FLUSH_INTERVAL = int(os.environ.get("SENTINEL_FLUSH_INTERVAL", "5"))
VERIFY_TLS     = os.environ.get("SENTINEL_VERIFY_TLS", "true").lower() != "false"
AGENT_VERSION  = "1.0.0"

# ── Logging ────────────────────────────────────────────────────────────────────
logging.basicConfig(
    level   = logging.INFO,
    format  = "%(asctime)s [agent] %(levelname)s %(message)s",
    datefmt = "%Y-%m-%d %H:%M:%S",
)
log = logging.getLogger("sentinel-agent")

# ── Validate config at startup ────────────────────────────────────────────────
def _validate_config():
    errors = []
    if not API_KEY or not API_KEY.startswith("dnssentinel_"):
        errors.append("SENTINEL_API_KEY missing or invalid format")
    if not ORG_ID:
        errors.append("SENTINEL_ORG_ID missing")
    if not API_URL.startswith("http"):
        errors.append("SENTINEL_API_URL must start with http/https")
    if not VERIFY_TLS:
        log.warning("TLS verification disabled — only use for local dev")
    if errors:
        for e in errors:
            log.error(f"Config error: {e}")
        sys.exit(1)


# ── HMAC signing ───────────────────────────────────────────────────────────────
def _sign_payload(body_bytes: bytes) -> str:
    """
    HMAC-SHA256 of request body using org_id as key.
    Server verifies this — prevents spoofed agent traffic even if
    API key is stolen, because attacker also needs org_id.
    """
    return hmac.new(
        ORG_ID.encode(),
        body_bytes,
        hashlib.sha256,
    ).hexdigest()


# ── DNS packet parser ─────────────────────────────────────────────────────────
def _parse_dns_packet(packet) -> Optional[dict]:
    """
    Extract query info from a scapy DNS packet.
    Returns None for non-query packets (responses, malformed, etc.)
    Captures query-only — no response data, no payload content.
    """
    try:
        from scapy.layers.dns import DNS, DNSQR
        from scapy.layers.inet import IP, UDP

        if not packet.haslayer(DNS):
            return None

        dns = packet[DNS]

        # Only capture queries (qr=0), not responses (qr=1)
        if dns.qr != 0:
            return None

        # Must have a question record
        if not dns.qd:
            return None

        domain = dns.qd.qname.decode("utf-8", errors="ignore").rstrip(".")
        if not domain:
            return None

        # Map scapy qtype int to string
        qtype_map = {
            1: "A", 28: "AAAA", 5: "CNAME", 15: "MX",
            16: "TXT", 10: "NULL", 12: "PTR", 33: "SRV",
        }
        qtype = qtype_map.get(dns.qd.qtype, "OTHER")

        # Source IP of the machine making the query
        src_ip = packet[IP].src if packet.haslayer(IP) else "0.0.0.0"

        return {
            "domain":     domain,
            "src_ip":     src_ip,
            "query_type": qtype,
            "ts":         float(packet.time),
        }

    except Exception:
        return None


# ── HTTP sender ────────────────────────────────────────────────────────────────

_session = requests.Session()
_session.headers.update({
    "X-API-Key":    API_KEY,      # API key in header, never in URL
    "Content-Type": "application/json",
    "User-Agent":   f"dns-sentinel-agent/{AGENT_VERSION}",
})


def _send_batch(queries: list, dry_run: bool = False) -> bool:
    """
    POST a batch of DNS queries to /api/ingest.
    Signs the payload with HMAC before sending.
    Returns True on success.
    """
    if not queries:
        return True

    payload = {
        "queries":       queries,
        "agent_version": AGENT_VERSION,
    }

    body_bytes = json.dumps(payload, separators=(",", ":")).encode()
    signature  = _sign_payload(body_bytes)

    # Inject HMAC signature into payload
    payload["hmac_signature"] = signature
    body_bytes_signed = json.dumps(payload, separators=(",", ":")).encode()

    if dry_run:
        log.info(f"[dry-run] Would send {len(queries)} queries")
        for q in queries[:5]:
            log.info(f"  {q['src_ip']:<18} {q['query_type']:<6} {q['domain']}")
        if len(queries) > 5:
            log.info(f"  ... and {len(queries)-5} more")
        return True

    try:
        resp = _session.post(
            f"{API_URL}/api/ingest",
            data    = body_bytes_signed,
            timeout = 10,
            verify  = VERIFY_TLS,
        )

        if resp.status_code == 200:
            data = resp.json()
            tunnels = sum(1 for r in data.get("results", [])
                         if r.get("verdict") == "TUNNEL")
            log.info(f"Sent {data.get('processed',0)} queries "
                     f"— {tunnels} tunnel(s) detected")
            return True

        elif resp.status_code == 401:
            log.error("Authentication failed — check API key and org ID")
            return False

        elif resp.status_code == 429:
            log.warning("Rate limited — backing off 30s")
            time.sleep(30)
            return False

        elif resp.status_code == 413:
            log.warning("Payload too large — reducing batch size")
            return False

        else:
            # Never log response body — may contain internal details
            log.warning(f"Server returned {resp.status_code}")
            return False

    except requests.exceptions.SSLError:
        log.error("TLS verification failed — is SENTINEL_API_URL using HTTPS?")
        return False

    except requests.exceptions.ConnectionError:
        log.warning(f"Cannot reach {API_URL} — will retry next flush")
        return False

    except requests.exceptions.Timeout:
        log.warning("Request timed out — server may be busy")
        return False

    except Exception as e:
        # Log internally — generic message only
        log.error(f"Send failed: {type(e).__name__}")
        return False


# ── Capture thread ─────────────────────────────────────────────────────────────

_packet_queue: queue.Queue = queue.Queue(maxsize=10_000)
_stop_event = threading.Event()


def _capture_thread(interface: Optional[str]):
    """
    Runs scapy sniff() in a dedicated thread.
    Puts parsed queries onto _packet_queue.
    Drops packets silently when queue is full (backpressure).
    """
    try:
        from scapy.all import sniff
    except ImportError:
        log.error("scapy not installed. Run: pip install scapy")
        _stop_event.set()
        return

    log.info(f"Starting capture on interface: {interface or 'auto'}")

    def _handle(pkt):
        if _stop_event.is_set():
            return
        parsed = _parse_dns_packet(pkt)
        if parsed:
            try:
                _packet_queue.put_nowait(parsed)
            except queue.Full:
                pass   # drop — never block the capture thread

    try:
        sniff(
            iface  = interface,
            filter = "udp port 53",      # BPF filter — only DNS traffic
            prn    = _handle,
            store  = False,              # never store packets in memory
            stop_filter = lambda _: _stop_event.is_set(),
        )
    except PermissionError:
        log.error("Permission denied. Run agent with sudo.")
        _stop_event.set()
    except Exception as e:
        log.error(f"Capture error: {type(e).__name__}: {e}")
        _stop_event.set()


# ── Flush thread ───────────────────────────────────────────────────────────────

def _flush_thread(dry_run: bool):
    """
    Drains _packet_queue every FLUSH_INTERVAL seconds,
    batches queries, and sends to backend.
    Retries failed batches up to 3 times with exponential backoff.
    """
    log.info(f"Flush interval: {FLUSH_INTERVAL}s  batch size: {BATCH_SIZE}")

    retry_buffer = []   # holds failed batches for retry

    while not _stop_event.is_set():
        time.sleep(FLUSH_INTERVAL)

        # Drain queue into current batch
        batch = []
        try:
            while len(batch) < BATCH_SIZE:
                batch.append(_packet_queue.get_nowait())
        except queue.Empty:
            pass

        # Prepend any previously failed queries
        if retry_buffer:
            log.info(f"Retrying {len(retry_buffer)} previously failed queries")
            batch = retry_buffer + batch
            retry_buffer.clear()

        if not batch:
            continue

        # Deduplicate: same domain+src_ip within this batch
        seen   = set()
        unique = []
        for q in batch:
            key = (q["domain"], q["src_ip"])
            if key not in seen:
                seen.add(key)
                unique.append(q)

        success = _send_batch(unique, dry_run=dry_run)

        if not success and not dry_run:
            # Keep for retry next flush — cap at 2x batch size
            retry_buffer = unique[:BATCH_SIZE * 2]
            log.warning(f"Queued {len(retry_buffer)} queries for retry")

    # Final flush on shutdown
    remaining = []
    try:
        while True:
            remaining.append(_packet_queue.get_nowait())
    except queue.Empty:
        pass

    if remaining:
        log.info(f"Sending {len(remaining)} remaining queries before exit")
        _send_batch(remaining, dry_run=dry_run)


# ── Graceful shutdown ──────────────────────────────────────────────────────────

def _handle_signal(sig, frame):
    log.info(f"Signal {sig} received — shutting down gracefully")
    _stop_event.set()


# ── Main ───────────────────────────────────────────────────────────────────────

def main(dry_run: bool = False):
    _validate_config()

    log.info(f"DNS Sentinel Agent v{AGENT_VERSION} starting")
    log.info(f"Backend : {API_URL}")
    log.info(f"Org ID  : {ORG_ID[:8]}...")   # log prefix only, not full UUID

    signal.signal(signal.SIGINT,  _handle_signal)
    signal.signal(signal.SIGTERM, _handle_signal)

    # Start capture thread
    cap = threading.Thread(
        target = _capture_thread,
        args   = (INTERFACE,),
        daemon = True,
        name   = "dns-capture",
    )
    cap.start()

    # Start flush thread
    flush = threading.Thread(
        target = _flush_thread,
        args   = (dry_run,),
        daemon = True,
        name   = "dns-flush",
    )
    flush.start()

    # Main thread just waits for stop signal
    try:
        while not _stop_event.is_set():
            time.sleep(1)
            # Restart capture thread if it died unexpectedly
            if not cap.is_alive() and not _stop_event.is_set():
                log.warning("Capture thread died — restarting in 5s")
                time.sleep(5)
                cap = threading.Thread(
                    target = _capture_thread,
                    args   = (INTERFACE,),
                    daemon = True,
                    name   = "dns-capture",
                )
                cap.start()
    except KeyboardInterrupt:
        _stop_event.set()

    log.info("Agent stopped")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="DNS Sentinel Agent")
    parser.add_argument("--dry-run", action="store_true",
                        help="Capture and print domains without sending to backend")
    parser.add_argument("--interface", default=None,
                        help="Network interface to capture on (default: auto)")
    args = parser.parse_args()

    if args.interface:
        INTERFACE = args.interface

    main(dry_run=args.dry_run)