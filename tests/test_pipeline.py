# tests/test_pipeline.py
"""
End-to-end pipeline tests for DNS Tunnel Detector.

Run
---
    cd ~/DNSTunneling && source venv/bin/activate
    pytest tests/test_pipeline.py -v

    # Skip slow model tests (no models loaded)
    pytest tests/test_pipeline.py -v -m "not slow"
"""

import math
import sqlite3
import tempfile
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

# ─────────────────────────────────────────────────────────────────────────────
# Fixtures
# ─────────────────────────────────────────────────────────────────────────────

@pytest.fixture
def tmp_db(tmp_path):
    """AlertManager backed by a temp SQLite DB — isolated per test."""
    from alerting.alert_manager import AlertManager
    return AlertManager(db_path=tmp_path / "test_alerts.db")


@pytest.fixture
def mock_predictor():
    """DNSTunnelPredictor with all joblib.load calls patched out."""
    with patch("model.predict.joblib.load") as mock_load, \
         patch("features.extractor._BIGRAM_MODEL", {}):

        mock_load.return_value = MagicMock(
            predict_proba=lambda X: [[0.1, 0.9]]
        )
        from model.predict import DNSTunnelPredictor
        predictor = DNSTunnelPredictor.__new__(DNSTunnelPredictor)
        predictor.content_xgb = MagicMock(predict_proba=lambda X: __import__("numpy").array([[0.05, 0.95]]))
        predictor.content_rf  = MagicMock(predict_proba=lambda X: __import__("numpy").array([[0.10, 0.90]]))
        predictor.ngram_model = {}
        predictor._explainer  = None

        import features.extractor as _ext
        _ext._BIGRAM_MODEL = {}

        yield predictor


# ─────────────────────────────────────────────────────────────────────────────
# 1. Feature extractor
# ─────────────────────────────────────────────────────────────────────────────

class TestExtractFeatures:

    def test_benign_domain_basic_shape(self):
        from features.extractor import extract_features
        f = extract_features("google.com")
        # Must contain all 21 legacy features
        required = [
            "query_length", "subdomain_length", "label_count", "entropy",
            "unique_char_ratio", "digit_ratio", "consonant_ratio", "query_type",
            "has_encoded_pattern", "response_size", "ttl_value", "query_rate_per_ip",
            "burst_score", "alexa_match", "ngram_score", "lexical_diversity",
            "vowel_deviation", "queries_per_30s", "unique_domains_per_30s",
            "mean_entropy_per_30s", "apex_concentration",
        ]
        for key in required:
            assert key in f, f"Missing feature: {key}"

    def test_benign_domain_content_features(self):
        from features.extractor import extract_features
        from model.predict import CONTENT_FEATURES
        f = extract_features("google.com")
        for key in CONTENT_FEATURES:
            assert key in f, f"Missing CONTENT_FEATURES key: {key}"

    def test_entropy_range(self):
        from features.extractor import extract_features
        f = extract_features("google.com")
        assert 0.0 <= f["entropy"] <= 6.0

    def test_high_entropy_tunnel_domain(self):
        from features.extractor import extract_features
        f_tunnel = extract_features("aHR0cHM6Ly9ldmlsLmNvbQ.tunnel.xyz")
        f_benign = extract_features("google.com")
        assert f_tunnel["entropy"] > f_benign["entropy"]

    def test_digit_ratio_bounds(self):
        from features.extractor import extract_features
        f = extract_features("123abc456.test.com")
        assert 0.0 <= f["digit_ratio"] <= 1.0

    def test_query_type_mapping(self):
        from features.extractor import extract_features
        assert extract_features("x.com", query_type="A")["query_type"]    == 0
        assert extract_features("x.com", query_type="TXT")["query_type"]  == 4
        assert extract_features("x.com", query_type="NULL")["query_type"] == 5
        assert extract_features("x.com", query_type="BOGUS")["query_type"]== 6

    def test_no_subdomain(self):
        from features.extractor import extract_features
        f = extract_features("google.com")
        assert f["subdomain_length"] == 0

    def test_subdomain_length(self):
        from features.extractor import extract_features
        f = extract_features("mail.google.com")
        assert f["subdomain_length"] == len("mail")

    def test_has_encoded_pattern(self):
        from features.extractor import extract_features
        f = extract_features("abcdefghijklmn.exfil.evil.com")
        assert f["has_encoded_pattern"] == 1

    def test_no_encoded_pattern_benign(self):
        from features.extractor import extract_features
        f = extract_features("mail.google.com")
        assert f["has_encoded_pattern"] == 0

    def test_apex_concentration_passthrough(self):
        from features.extractor import extract_features
        f = extract_features("x.com", apex_concentration=0.75)
        assert f["apex_concentration"] == 0.75

    def test_vowel_deviation_nonnegative(self):
        from features.extractor import extract_features
        f = extract_features("bcdfghjklmnpqrst.tunnel.com")
        assert f["vowel_deviation"] >= 0.0

    def test_alexa_match_loads_and_matches_known_domain(self, tmp_path):
        import features.extractor as _ext
        from features.extractor import alexa_match, load_alexa_set

        original = set(_ext.ALEXA_SET)
        top_domains = tmp_path / "top.csv"
        top_domains.write_text("1,google.com\n2,www.google.com\n3,github.com\n", encoding="utf-8")

        load_alexa_set([top_domains])
        assert alexa_match("google.com") == 1
        assert alexa_match("www.google.com") == 1
        assert alexa_match("xkqzjvwpfm.example") == 0

        _ext.ALEXA_SET.clear()
        _ext.ALEXA_SET.update(original)


# ─────────────────────────────────────────────────────────────────────────────
# 2. N-gram model
# ─────────────────────────────────────────────────────────────────────────────

class TestNgramModel:

    def test_ngram_score_zero_without_model(self):
        import features.extractor as _ext
        from features.extractor import ngram_score
        original = _ext._BIGRAM_MODEL
        _ext._BIGRAM_MODEL = {}
        result = ngram_score("google")
        _ext._BIGRAM_MODEL = original
        assert result == 0.0

    def test_train_ngram_populates_model(self):
        import features.extractor as _ext
        from features.extractor import train_ngram_model
        original = dict(_ext._BIGRAM_MODEL)
        train_ngram_model(["google", "facebook", "amazon", "twitter"])
        assert len(_ext._BIGRAM_MODEL) > 0
        _ext._BIGRAM_MODEL = original

    def test_ngram_score_negative_log_prob(self):
        import features.extractor as _ext
        from features.extractor import train_ngram_model, ngram_score
        original = dict(_ext._BIGRAM_MODEL)
        train_ngram_model(["google", "facebook", "amazon"] * 100)
        score = ngram_score("google")
        assert score < 0.0   # log-prob is always <= 0
        _ext._BIGRAM_MODEL = original

    def test_tunnel_domain_lower_ngram_than_benign(self):
        import features.extractor as _ext
        from features.extractor import train_ngram_model, ngram_score
        original = dict(_ext._BIGRAM_MODEL)
        train_ngram_model(["google", "facebook", "amazon", "twitter"] * 200)
        benign_score = ngram_score("google")
        tunnel_score = ngram_score("xkqzjvwpfm")   # uncommon bigrams
        assert tunnel_score < benign_score
        _ext._BIGRAM_MODEL = original


# ─────────────────────────────────────────────────────────────────────────────
# 3. AlertManager
# ─────────────────────────────────────────────────────────────────────────────

class TestAlertManager:

    def test_log_event_returns_int(self, tmp_db):
        event_id = tmp_db.log_event(
            ip="1.2.3.4", domain="evil.tunnel.com",
            score=0.92, label=1, shap_top3=[("entropy", 0.5)]
        )
        assert isinstance(event_id, int)
        assert event_id > 0

    def test_high_score_creates_alert(self, tmp_db):
        tmp_db.log_event(ip="1.2.3.4", domain="evil.tunnel.com",
                         score=0.92, label=1)
        alerts = tmp_db.get_open_alerts()
        assert len(alerts) == 1
        assert alerts[0]["domain"] == "evil.tunnel.com"

    def test_low_score_no_alert(self, tmp_db):
        tmp_db.log_event(ip="1.2.3.4", domain="google.com",
                         score=0.10, label=0)
        alerts = tmp_db.get_open_alerts()
        assert len(alerts) == 0

    def test_threshold_boundary(self, tmp_db):
        # Exactly at threshold — should fire
        tmp_db.log_event(ip="1.2.3.4", domain="edge.com",
                         score=0.85, label=1)
        assert len(tmp_db.get_open_alerts()) == 1

    def test_below_threshold_no_alert(self, tmp_db):
        tmp_db.log_event(ip="1.2.3.4", domain="edge.com",
                         score=0.8499, label=1)
        assert len(tmp_db.get_open_alerts()) == 0

    def test_acknowledge_alert(self, tmp_db):
        tmp_db.log_event(ip="1.2.3.4", domain="evil.com",
                         score=0.95, label=1)
        alert_id = tmp_db.get_open_alerts()[0]["id"]
        assert tmp_db.acknowledge_alert(alert_id, notes="handled") is True
        assert len(tmp_db.get_open_alerts()) == 0

    def test_acknowledge_nonexistent_returns_false(self, tmp_db):
        assert tmp_db.acknowledge_alert(9999) is False

    def test_severity_levels(self, tmp_db):
        cases = [
            (0.86, "MEDIUM"),
            (0.93, "HIGH"),
            (0.98, "CRITICAL"),
        ]
        for score, expected_severity in cases:
            tmp_db.log_event(ip="1.2.3.4", domain=f"test-{score}.com",
                             score=score, label=1)
        alerts = {a["score"]: a["severity"] for a in tmp_db.get_open_alerts()}
        assert alerts[0.86] == "MEDIUM"
        assert alerts[0.93] == "HIGH"
        assert alerts[0.98] == "CRITICAL"

    def test_get_stats_structure(self, tmp_db):
        tmp_db.log_event(ip="1.2.3.4", domain="evil.com",  score=0.92, label=1)
        tmp_db.log_event(ip="1.2.3.4", domain="google.com", score=0.10, label=0)
        stats = tmp_db.get_stats()
        assert stats["total_events"]  == 2
        assert stats["tunnel_events"] == 1
        assert stats["benign_events"] == 1
        assert stats["open_alerts"]   == 1
        assert "top_offending_ips" in stats

    def test_get_recent_events_limit(self, tmp_db):
        for i in range(10):
            tmp_db.log_event(ip="1.2.3.4", domain=f"domain{i}.com",
                             score=0.1, label=0)
        events = tmp_db.get_recent_events(limit=5)
        assert len(events) == 5

    def test_get_timeline_returns_list(self, tmp_db):
        tmp_db.log_event(ip="1.2.3.4", domain="evil.com", score=0.92, label=1)
        timeline = tmp_db.get_timeline(hours=24, bucket_minutes=5)
        assert isinstance(timeline, list)

    def test_shap_top3_stored(self, tmp_db):
        shap = [("entropy", 1.23), ("ngram_score", -0.45), ("digit_ratio", 0.78)]
        tmp_db.log_event(ip="1.2.3.4", domain="evil.com",
                         score=0.92, label=1, shap_top3=shap)
        events = tmp_db.get_recent_events(limit=1)
        assert events[0]["shap_feat1"] == "entropy"
        assert events[0]["shap_val1"]  == pytest.approx(1.23)

    def test_thread_safety(self, tmp_db):
        """Multiple threads logging simultaneously should not corrupt DB."""
        import threading
        errors = []

        def log_many():
            try:
                for i in range(20):
                    tmp_db.log_event(ip="10.0.0.1", domain=f"t{i}.com",
                                     score=0.5, label=0)
            except Exception as e:
                errors.append(e)

        threads = [threading.Thread(target=log_many) for _ in range(5)]
        for t in threads: t.start()
        for t in threads: t.join()

        assert errors == [], f"Thread errors: {errors}"
        stats = tmp_db.get_stats()
        assert stats["total_events"] == 100


# ─────────────────────────────────────────────────────────────────────────────
# 4. DNSTunnelPredictor (mocked models)
# ─────────────────────────────────────────────────────────────────────────────

class TestDNSTunnelPredictor:

    def test_predict_domain_returns_required_keys(self, mock_predictor):
        result = mock_predictor.predict_domain("evil.tunnel.xyz")
        required = ["label", "malicious_prob", "score", "xgb_prob",
                    "rf_prob", "model_used", "shap_top3"]
        for key in required:
            assert key in result, f"Missing key: {key}"

    def test_label_is_0_or_1(self, mock_predictor):
        result = mock_predictor.predict_domain("google.com")
        assert result["label"] in (0, 1)

    def test_score_is_average_of_xgb_and_rf(self, mock_predictor):
        result = mock_predictor.predict_domain("test.com")
        expected = (result["xgb_prob"] + result["rf_prob"]) / 2
        assert result["score"] == pytest.approx(expected, abs=1e-4)

    def test_score_range(self, mock_predictor):
        result = mock_predictor.predict_domain("test.com")
        assert 0.0 <= result["score"] <= 1.0

    def test_model_used_is_ensemble(self, mock_predictor):
        result = mock_predictor.predict_domain("test.com")
        assert result["model_used"] == "ensemble"

    def test_predict_batch_length(self, mock_predictor):
        domains = ["google.com", "evil.tunnel.xyz", "github.com"]
        results = mock_predictor.predict_batch(domains, include_shap=False)
        assert len(results) == len(domains)

    def test_label_1_when_score_gte_05(self, mock_predictor):
        # mock returns 0.95 XGB + 0.90 RF → avg 0.925 → label 1
        result = mock_predictor.predict_domain("evil.com")
        assert result["label"] == 1

    def test_include_shap_false_returns_empty_list(self, mock_predictor):
        result = mock_predictor.predict_domain("test.com", include_shap=False)
        assert result["shap_top3"] == []


# ─────────────────────────────────────────────────────────────────────────────
# 5. Full pipeline integration (mocked models + real AlertManager)
# ─────────────────────────────────────────────────────────────────────────────

class TestPipelineIntegration:

    def test_tunnel_prediction_triggers_alert(self, mock_predictor, tmp_db):
        result = mock_predictor.predict_domain("evil.tunnel.xyz", include_shap=False)
        tmp_db.log_event(
            ip="10.0.0.1",
            domain="evil.tunnel.xyz",
            score=result["score"],
            label=result["label"],
            shap_top3=result["shap_top3"],
            model_used=result["model_used"],
        )
        alerts = tmp_db.get_open_alerts()
        # mock score is ~0.925 — above 0.85 threshold
        assert len(alerts) == 1
        assert alerts[0]["src_ip"] == "10.0.0.1"

    def test_benign_prediction_no_alert(self, tmp_db):
        # Manually simulate a low-score benign result
        tmp_db.log_event(
            ip="10.0.0.2",
            domain="google.com",
            score=0.03,
            label=0,
        )
        assert len(tmp_db.get_open_alerts()) == 0

    def test_multiple_ips_isolated(self, mock_predictor, tmp_db):
        for ip in ["10.0.0.1", "10.0.0.2", "10.0.0.3"]:
            result = mock_predictor.predict_domain("evil.tunnel.xyz", include_shap=False)
            tmp_db.log_event(ip=ip, domain="evil.tunnel.xyz",
                             score=result["score"], label=result["label"])

        stats = tmp_db.get_stats()
        assert stats["total_events"] == 3
        assert stats["open_alerts"]  == 3
        top_ips = {e["ip"] for e in stats["top_offending_ips"]}
        assert "10.0.0.1" in top_ips


# ─────────────────────────────────────────────────────────────────────────────
# 6. Slow tests — require actual saved models
# ─────────────────────────────────────────────────────────────────────────────

@pytest.mark.slow
class TestRealModels:

    @pytest.fixture(scope="class")
    def real_predictor(self):
        model_dir = Path(__file__).parent.parent / "model" / "saved_model"
        if not (model_dir / "content_xgb.pkl").exists():
            pytest.skip("Saved models not found — skipping real model tests")
        from model.predict import DNSTunnelPredictor
        return DNSTunnelPredictor(model_dir=str(model_dir))

    def test_known_benign(self, real_predictor):
        r = real_predictor.predict_domain("google.com")
        assert r["label"] == 0, f"Expected benign, got score={r['score']}"

    def test_known_tunnel(self, real_predictor):
        r = real_predictor.predict_domain("aHR0cHM6Ly9ldmlsLmNvbQ.tunnel.xyz")
        assert r["label"] == 1, f"Expected tunnel, got score={r['score']}"

    def test_shap_top3_populated(self, real_predictor):
        r = real_predictor.predict_domain("evil.tunnel.xyz", include_shap=True)
        assert len(r["shap_top3"]) == 3
        for feat, val in r["shap_top3"]:
            assert isinstance(feat, str)
            assert isinstance(val, float)

    def test_batch_all_have_scores(self, real_predictor):
        domains = ["google.com", "github.com", "aHR0cHM6Ly9ldmlsLmNvbQ.tunnel.xyz"]
        results = real_predictor.predict_batch(domains, include_shap=False)
        for r in results:
            assert 0.0 <= r["score"] <= 1.0
