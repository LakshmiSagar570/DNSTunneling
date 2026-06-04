"""
simulation/tunnel_pcap_gen.py
──────────────────────────────
Generates synthetic DNS tunnel + benign PCAP files for offline testing,
model evaluation, and dashboard demos — without needing a live network.

Output PCAPs are compatible with:
  • capture/pcap_capture.py  (replay through API)
  • capture/pcap_reader.py   (feature extraction)
  • Wireshark / tshark

Traffic classes generated
--------------------------
  label=0  BENIGN   — realistic CDN / update / lookup domains
  label=1  TUNNEL   — base64/hex subdomains over attacker C2 zones
  label=2  DoH      — DNS-over-HTTPS fallback pattern (long TXT/NULL queries)

Usage
-----
    # Mixed PCAP (default 1000 packets, ~35% benign):
    python simulation/tunnel_pcap_gen.py

    # Custom size and output:
    python simulation/tunnel_pcap_gen.py --packets 5000 --out data/pcaps/test.pcap

    # Separate PCAP per label (useful for labelled eval sets):
    python simulation/tunnel_pcap_gen.py --split --out data/pcaps/

    # Benign-only or tunnel-only:
    python simulation/tunnel_pcap_gen.py --mode benign --packets 2000
    python simulation/tunnel_pcap_gen.py --mode tunnel --packets 2000

    # Burst mode (simulates rapid exfil from one IP — triggers state machine):
    python simulation/tunnel_pcap_gen.py --mode burst --packets 300

    # Dry run — print domains only, no PCAP written:
    python simulation/tunnel_pcap_gen.py --dry-run --packets 20
"""

import argparse
import base64
import os
import pathlib
import random
import string
import struct
import time
from typing import List, Optional

# ── Scapy import (graceful fallback for environments without it) ───────────────
try:
    from scapy.all import (
        DNS, DNSQR, IP, IPv6, UDP,
        Ether, wrpcap, Raw,
    )
    HAS_SCAPY = True
except ImportError:
    HAS_SCAPY = False

# ── Config ────────────────────────────────────────────────────────────────────
DEFAULT_PACKETS   = 1000
BENIGN_RATIO      = 0.35   # fraction of mixed traffic that is benign
DOH_RATIO         = 0.08   # fraction of mixed traffic that is DoH-style

# Realistic source IP pools
ATTACKER_IPS  = [f"10.0.{random.randint(0,3)}.{random.randint(2,254)}"
                 for _ in range(8)]
BENIGN_IPS    = [f"192.168.1.{i}" for i in range(10, 60)]
DOH_IPS       = [f"172.16.{random.randint(0,2)}.{random.randint(2,50)}"
                 for _ in range(4)]

# Real-looking resolver / gateway IPs
DNS_SERVERS = ["8.8.8.8", "1.1.1.1", "9.9.9.9", "208.67.222.222"]

# Attacker C2 zones
C2_ZONES = [
    "tunnel.c2server.net",
    "exfil.darkzone.io",
    "cmd.stealthy.xyz",
    "data.outbound.me",
    "pipe.covert.cc",
    "dns.c2infra.ru",
]

# Realistic benign domains
BENIGN_DOMAINS = [
    "update.googleapis.com",
    "safebrowsing.googleapis.com",
    "clients1.google.com",
    "connectivitycheck.gstatic.com",
    "ocsp.digicert.com",
    "crl.microsoft.com",
    "settings-win.data.microsoft.com",
    "watson.telemetry.microsoft.com",
    "cdn.jsdelivr.net",
    "fastly.net",
    "api.github.com",
    "codeload.github.com",
    "pypi.org",
    "files.pythonhosted.org",
    "deb.debian.org",
    "security.ubuntu.com",
    "ntp.ubuntu.com",
    "www.bing.com",
    "login.microsoftonline.com",
    "s3.amazonaws.com",
    "cloudfront.net",
    "akamaiedge.net",
    "azure.com",
    "office365.com",
    "windows.com",
]

# ── Payload generators ────────────────────────────────────────────────────────

def _rand_b64(n_bytes: int = 18) -> str:
    raw = bytes(random.getrandbits(8) for _ in range(n_bytes))
    return base64.b64encode(raw).decode().rstrip("=").replace("/", "-").replace("+", "_")


def _rand_hex(n_bytes: int = 12) -> str:
    return bytes(random.getrandbits(8) for _ in range(n_bytes)).hex()


def _rand_alpha(length: int) -> str:
    return "".join(random.choices(string.ascii_lowercase, k=length))


def _rand_alphanum(length: int) -> str:
    return "".join(random.choices(string.ascii_lowercase + string.digits, k=length))


TUNNEL_PATTERNS = [
    lambda: f"{_rand_b64(22)}.{random.choice(C2_ZONES)}",
    lambda: f"{_rand_b64(10)}.{_rand_b64(10)}.{random.choice(C2_ZONES)}",
    lambda: f"{_rand_hex(14)}.{random.choice(C2_ZONES)}",
    lambda: f"cmd-{_rand_hex(6)}.{_rand_alpha(4)}.{random.choice(C2_ZONES)}",
    lambda: f"{_rand_b64(8)}.{_rand_b64(8)}.{_rand_b64(8)}.{random.choice(C2_ZONES)}",
    lambda: f"{_rand_alphanum(40)}.{random.choice(C2_ZONES)}",
    lambda: f"{_rand_hex(8)}.{_rand_hex(8)}.{random.choice(C2_ZONES)}",
]

DOH_ZONES = ["doh.example.com", "dns.cloudflare-doh.com", "doh.opendns.com"]

DOH_PATTERNS = [
    # Long base64-encoded HTTPS payload disguised as TXT/NULL query
    lambda: f"{_rand_b64(30)}.{random.choice(DOH_ZONES)}",
    lambda: f"q{_rand_b64(20)}.{_rand_b64(10)}.{random.choice(DOH_ZONES)}",
    lambda: f"{_rand_alphanum(35)}.{random.choice(DOH_ZONES)}",
]


def make_tunnel_domain() -> str:
    return random.choice(TUNNEL_PATTERNS)()


def make_benign_domain() -> str:
    if random.random() < 0.7:
        return random.choice(BENIGN_DOMAINS)
    cdn = random.choice(["cdn", "static", "assets", "media", "img", "api"])
    tld = random.choice([".com", ".net", ".io", ".co", ".org"])
    return f"{cdn}.{_rand_alpha(random.randint(4, 9))}{tld}"


def make_doh_domain() -> str:
    return random.choice(DOH_PATTERNS)()


# ── Query type weights ────────────────────────────────────────────────────────
# (qtype_int, weight)
TUNNEL_QTYPES = [(16, 0.40), (10, 0.30), (1, 0.15), (28, 0.10), (5, 0.05)]  # TXT, NULL, A, AAAA, CNAME
BENIGN_QTYPES = [(1,  0.70), (28, 0.15), (5, 0.08), (15, 0.05), (16, 0.02)]  # A dominant
DOH_QTYPES    = [(16, 0.50), (10, 0.35), (28, 0.15)]                           # TXT/NULL heavy


def _weighted_qtype(weights) -> int:
    qtypes, probs = zip(*weights)
    return random.choices(qtypes, weights=probs, k=1)[0]


# ── Packet builders ───────────────────────────────────────────────────────────

def _build_dns_packet(
    src_ip:   str,
    dst_ip:   str,
    domain:   str,
    qtype:    int,
    ts:       float,
    src_port: Optional[int] = None,
) -> Optional[object]:
    """Build a single DNS query packet. Returns None if Scapy unavailable."""
    if not HAS_SCAPY:
        return None

    src_port = src_port or random.randint(1024, 65535)
    domain_b = (domain.rstrip(".") + ".").encode()

    pkt = (
        IP(src=src_ip, dst=dst_ip)
        / UDP(sport=src_port, dport=53)
        / DNS(rd=1, qd=DNSQR(qname=domain_b, qtype=qtype))
    )
    pkt.time = ts
    return pkt


# ── PCAP writer fallback (raw bytes, no Scapy) ────────────────────────────────

_PCAP_GLOBAL_HEADER = struct.pack(
    "<IHHiIII",
    0xA1B2C3D4,   # magic
    2, 4,          # version
    0,             # timezone
    0,             # sigfigs
    65535,         # snaplen
    1,             # link type: Ethernet
)


def _write_pcap_fallback(records: list, out_path: pathlib.Path):
    """
    Minimal PCAP writer that doesn't need Scapy.
    Writes bare DNS UDP payloads wrapped in fake Ethernet/IP/UDP headers.
    Enough to feed pcap_capture.py's DNS layer parser.
    """
    with open(out_path, "wb") as f:
        f.write(_PCAP_GLOBAL_HEADER)
        for ts, src_ip, dst_ip, domain, qtype in records:
            # Build minimal DNS query wire format
            tid   = random.randint(1, 65535)
            flags = 0x0100  # standard query, recursion desired
            qname = b""
            for label in domain.rstrip(".").split("."):
                lb = label.encode()
                qname += bytes([len(lb)]) + lb
            qname += b"\x00"
            dns_payload = struct.pack(">HHHHHH", tid, flags, 1, 0, 0, 0)
            dns_payload += qname + struct.pack(">HH", qtype, 1)  # QTYPE, QCLASS=IN

            # Fake UDP header
            src_port = random.randint(1024, 65535)
            udp = struct.pack(">HHHH", src_port, 53, 8 + len(dns_payload), 0)
            udp += dns_payload

            # Fake IP header (version=4, ihl=5, ttl=64, proto=17=UDP)
            total_len = 20 + len(udp)
            src_b = bytes(int(x) for x in src_ip.split("."))
            dst_b = bytes(int(x) for x in dst_ip.split("."))
            ip_hdr = struct.pack(">BBHHHBBH4s4s",
                                  0x45, 0, total_len, random.randint(1, 65535),
                                  0, 64, 17, 0, src_b, dst_b)

            # Fake Ethernet header (all zeros MACs, ethertype IPv4)
            eth = b"\x00" * 6 + b"\x00" * 6 + b"\x08\x00"
            frame = eth + ip_hdr + udp

            ts_sec  = int(ts)
            ts_usec = int((ts - ts_sec) * 1_000_000)
            f.write(struct.pack("<IIII", ts_sec, ts_usec, len(frame), len(frame)))
            f.write(frame)


# ── Generation logic ──────────────────────────────────────────────────────────

def generate_mixed(
    n_packets:    int,
    benign_ratio: float = BENIGN_RATIO,
    doh_ratio:    float = DOH_RATIO,
    base_ts:      float = None,
) -> list:
    """
    Generate a list of (ts, src_ip, dst_ip, domain, qtype, label) tuples.
    label: 0=benign, 1=tunnel, 2=DoH
    """
    base_ts = base_ts or time.time() - (n_packets * 0.1)
    records = []
    ts = base_ts

    for _ in range(n_packets):
        r = random.random()
        if r < benign_ratio:
            domain  = make_benign_domain()
            src_ip  = random.choice(BENIGN_IPS)
            qtype   = _weighted_qtype(BENIGN_QTYPES)
            label   = 0
        elif r < benign_ratio + doh_ratio:
            domain  = make_doh_domain()
            src_ip  = random.choice(DOH_IPS)
            qtype   = _weighted_qtype(DOH_QTYPES)
            label   = 2
        else:
            domain  = make_tunnel_domain()
            src_ip  = random.choice(ATTACKER_IPS)
            qtype   = _weighted_qtype(TUNNEL_QTYPES)
            label   = 1

        dst_ip = random.choice(DNS_SERVERS)
        ts    += random.uniform(0.01, 0.25)
        records.append((ts, src_ip, dst_ip, domain, qtype, label))

    return records


def generate_burst(
    n_packets: int,
    attacker_ip: Optional[str] = None,
    base_ts: float = None,
) -> list:
    """
    Rapid tunnel burst from a single IP — designed to trigger
    CLEAN → SUSPICIOUS → CONFIRMED → BLOCKED state transitions.
    """
    ip      = attacker_ip or random.choice(ATTACKER_IPS)
    base_ts = base_ts or time.time()
    records = []
    ts = base_ts

    for _ in range(n_packets):
        domain = make_tunnel_domain()
        qtype  = _weighted_qtype(TUNNEL_QTYPES)
        ts    += random.uniform(0.05, 0.20)   # fast — ~5-20 packets/sec
        records.append((ts, ip, random.choice(DNS_SERVERS), domain, qtype, 1))

    return records


def generate_single_label(n_packets: int, label: int, base_ts: float = None) -> list:
    """Generate a PCAP with only one label (0, 1, or 2)."""
    base_ts = base_ts or time.time() - (n_packets * 0.1)
    records = []
    ts = base_ts

    for _ in range(n_packets):
        if label == 0:
            domain = make_benign_domain()
            src_ip = random.choice(BENIGN_IPS)
            qtype  = _weighted_qtype(BENIGN_QTYPES)
        elif label == 2:
            domain = make_doh_domain()
            src_ip = random.choice(DOH_IPS)
            qtype  = _weighted_qtype(DOH_QTYPES)
        else:
            domain = make_tunnel_domain()
            src_ip = random.choice(ATTACKER_IPS)
            qtype  = _weighted_qtype(TUNNEL_QTYPES)

        ts += random.uniform(0.02, 0.30)
        records.append((ts, src_ip, random.choice(DNS_SERVERS), domain, qtype, label))

    return records


# ── Writers ───────────────────────────────────────────────────────────────────

def write_pcap(records: list, out_path: pathlib.Path):
    """Write records to a PCAP file using Scapy if available, fallback otherwise."""
    out_path.parent.mkdir(parents=True, exist_ok=True)

    if HAS_SCAPY:
        pkts = []
        for ts, src_ip, dst_ip, domain, qtype, *_ in records:
            pkt = _build_dns_packet(src_ip, dst_ip, domain, qtype, ts)
            if pkt:
                pkts.append(pkt)
        wrpcap(str(out_path), pkts)
    else:
        _write_pcap_fallback(
            [(r[0], r[1], r[2], r[3], r[4]) for r in records],
            out_path,
        )

    label_dist = {}
    for r in records:
        lbl = r[5] if len(r) > 5 else -1
        label_dist[lbl] = label_dist.get(lbl, 0) + 1

    names = {0: "benign", 1: "tunnel", 2: "DoH"}
    dist_str = "  ".join(f"{names.get(k,k)}={v}" for k, v in sorted(label_dist.items()))
    print(f"[pcap_gen] Wrote {len(records):>5} packets → {out_path}  ({dist_str})")


def write_label_csv(records: list, out_path: pathlib.Path):
    """
    Write a companion CSV with (domain, label) for use as ground-truth
    when evaluating pcap_capture.py output.
    """
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with open(out_path, "w") as f:
        f.write("ts,src_ip,domain,qtype,label\n")
        qtype_names = {1:"A", 28:"AAAA", 5:"CNAME", 15:"MX", 16:"TXT", 10:"NULL"}
        for ts, src_ip, dst_ip, domain, qtype, label in records:
            f.write(f"{ts:.3f},{src_ip},{domain},{qtype_names.get(qtype,'OTHER')},{label}\n")
    print(f"[pcap_gen] Labels CSV   → {out_path}")


# ── CLI ───────────────────────────────────────────────────────────────────────

def _parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="DNS Tunnel Detector — synthetic PCAP generator"
    )
    p.add_argument("--packets",  type=int,   default=DEFAULT_PACKETS,
                   help=f"Total DNS packets to generate (default: {DEFAULT_PACKETS})")
    p.add_argument("--mode",     default="mixed",
                   choices=["mixed", "benign", "tunnel", "doh", "burst"],
                   help="Traffic class to generate (default: mixed)")
    p.add_argument("--out",      default=None,
                   help="Output path (.pcap file) or directory if --split is used")
    p.add_argument("--split",    action="store_true",
                   help="Write separate PCAPs per label (benign/tunnel/doh)")
    p.add_argument("--csv",      action="store_true",
                   help="Also write a companion ground-truth CSV")
    p.add_argument("--dry-run",  action="store_true",
                   help="Print generated domains without writing any files")
    p.add_argument("--seed",     type=int,   default=None,
                   help="Random seed for reproducible output")
    return p.parse_args()


if __name__ == "__main__":
    args = _parse_args()

    if args.seed is not None:
        random.seed(args.seed)

    # ── Resolve output path ────────────────────────────────────────────────────
    if args.out:
        out_base = pathlib.Path(args.out)
    else:
        default_dir = pathlib.Path(__file__).parent.parent / "data" / "pcaps"
        out_base = default_dir / f"dns_{args.mode}.pcap"

    # ── Generate records ───────────────────────────────────────────────────────
    mode = args.mode
    n    = args.packets

    if mode == "mixed":
        records = generate_mixed(n)
    elif mode == "benign":
        records = generate_single_label(n, label=0)
    elif mode == "tunnel":
        records = generate_single_label(n, label=1)
    elif mode == "doh":
        records = generate_single_label(n, label=2)
    elif mode == "burst":
        records = generate_burst(n)
    else:
        records = generate_mixed(n)

    # ── Dry run ────────────────────────────────────────────────────────────────
    if args.dry_run:
        label_names = {0: "BENIGN", 1: "TUNNEL", 2: "DoH"}
        qtype_names = {1:"A", 28:"AAAA", 5:"CNAME", 15:"MX", 16:"TXT", 10:"NULL"}
        print(f"[dry-run] {len(records)} records (showing first 30):\n")
        print(f"  {'Label':<8}  {'src_ip':<18}  {'qtype':<6}  domain")
        print("  " + "-" * 72)
        for ts, src_ip, dst_ip, domain, qtype, label in records[:30]:
            lname = label_names.get(label, str(label))
            qname = qtype_names.get(qtype, str(qtype))
            print(f"  {lname:<8}  {src_ip:<18}  {qname:<6}  {domain}")
        sys.exit(0)

    # ── Split mode ─────────────────────────────────────────────────────────────
    if args.split:
        out_dir = out_base if out_base.suffix == "" else out_base.parent
        for label, name in [(0, "benign"), (1, "tunnel"), (2, "doh")]:
            subset = [r for r in records if r[5] == label]
            if not subset:
                continue
            pcap_path = out_dir / f"dns_{name}.pcap"
            write_pcap(subset, pcap_path)
            if args.csv:
                write_label_csv(subset, out_dir / f"dns_{name}_labels.csv")
    else:
        # ── Single PCAP ───────────────────────────────────────────────────────
        if out_base.is_dir():
            out_base = out_base / f"dns_{mode}.pcap"
        write_pcap(records, out_base)
        if args.csv:
            write_label_csv(records, out_base.with_suffix(".csv"))

    import sys