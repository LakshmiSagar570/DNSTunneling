import threading
from alerting.threat_scorer import ThreatScorer, State

def test_striped_locking():
    ts = ThreatScorer(num_locks=16)
    threads = []
    
    def worker(ip):
        for _ in range(100):
            ts.update(ip, "evil.com", 0.9, 1)

    for i in range(10):
        t = threading.Thread(target=worker, args=(f"192.168.1.{i}",))
        threads.append(t)
        t.start()

    for t in threads:
        t.join()

    for i in range(10):
        state = ts.get_state(f"192.168.1.{i}")
        assert state["state"] in [State.CONFIRMED.value, State.BLOCKED.value]
        assert state["total_queries"] == 100
