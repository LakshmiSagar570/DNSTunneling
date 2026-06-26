from scapy.all import *
import random
import string

pkts = []

for i in range(100):
    sub = ''.join(random.choices(string.ascii_lowercase + string.digits, k=40))
    pkt = IP(dst="8.8.8.8") / UDP(dport=53) / DNS(
        rd=1,
        qd=DNSQR(qname=f"{sub}.example.com")
    )
    pkts.append(pkt)

wrpcap("dns_tunnel_sim.pcap", pkts)
