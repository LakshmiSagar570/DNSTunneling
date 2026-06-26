"""
capture/pcap_reader.py
───────────────────────
Parse a PCAP file and extract DNS queries for ML scoring.
Uses Scapy (no tshark/pyshark dependency).

Usage:
    python capture/pcap_reader.py <file.pcap>
"""

from typing import List, Optional
from pathlib import Path


def read_pcap_queries(filepath: str) -> List[dict]:
    """
    Parse a PCAP file, extract DNS query packets.
    Returns list of dicts with: domain, src_ip, query_type, ts
    Only captures queries (qr=0), not responses.
    """
    from scapy.all import rdpcap
    from scapy.layers.dns import DNS, DNSQR
    from scapy.layers.inet import IP

    path = Path(filepath)
    if not path.exists():
        raise FileNotFoundError(f"PCAP not found: {filepath}")
    if path.stat().st_size > 50 * 1024 * 1024:  # 50MB cap
        raise ValueError("PCAP file too large (max 50MB)")

    packets = rdpcap(str(path))

    qtype_map = {
        1:"A", 28:"AAAA", 5:"CNAME", 15:"MX",
        16:"TXT", 10:"NULL", 12:"PTR", 33:"SRV",
    }

    queries = []
    for pkt in packets:
        try:
            if not pkt.haslayer(DNS):
                continue
            dns = pkt[DNS]
            if dns.qr != 0:          # 0 = query, 1 = response
                continue
            if not dns.qd:
                continue
            domain = dns.qd.qname.decode("utf-8", errors="ignore").rstrip(".")
            if not domain:
                continue
            qtype  = qtype_map.get(dns.qd.qtype, "OTHER")
            src_ip = pkt[IP].src if pkt.haslayer(IP) else "0.0.0.0"
            queries.append({
                "domain":     domain,
                "src_ip":     src_ip,
                "query_type": qtype,
                "ts":         float(pkt.time),
            })
        except Exception:
            continue

    return queries
