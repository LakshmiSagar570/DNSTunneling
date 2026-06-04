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
