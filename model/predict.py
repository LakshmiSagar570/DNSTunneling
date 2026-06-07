"""
model/predict.py
────────────────
Loads trained models and exposes DNSTunnelPredictor — the single
inference interface used by api/server.py.

Model files expected in the same directory as this file (model/):
    content_xgb.pkl
    content_rf.pkl
    ngram_model.pkl          ← bigram freq dict saved from training

Usage
-----
    from model.predict import DNSTunnelPredictor
    p = DNSTunnelPredictor()
    print(p.predict_domain("aHR0cHM6Ly9ldmlsLmNvbQ.tunnel.xyz"))
"""

import pathlib
import joblib
import pandas as pd
from typing import Optional

# ── Feature column order must match training exactly ──────────────────────────
CONTENT_FEATURES = [
    "domain_length",
    "subdomain_count",
    "digit_count",
    "special_char_count",
    "vowel_count",
    "unique_char_count",
    "digit_ratio",
    "hyphen_ratio",
    "consonant_count",
    "entropy",
    "longest_token_length",
    "avg_token_length",
    "has_ip_pattern",
    "has_hex_token",
    "ngram_score",
    "lexical_diversity",
    "vowel_deviation",
    "label_length_ratio",
    "entropy_x_length",
    "digit_entropy",
]

_MODEL_DIR = pathlib.Path(__file__).parent


class DNSTunnelPredictor:
    """
    Ensemble predictor: averages XGBoost + RandomForest probabilities.
    Loads models once at instantiation; thread-safe for read-only inference.
    """

    def __init__(self, model_dir: Optional[str] = None):
        base = pathlib.Path(model_dir) if model_dir else _MODEL_DIR
        required = ["content_xgb.pkl", "content_rf.pkl", "ngram_model.pkl"]
        missing = [name for name in required if not (base / name).exists()]
        if missing:
            missing_list = ", ".join(missing)
            raise FileNotFoundError(
                f"Missing model artifact(s) in {base}: {missing_list}. "
                "Train the model first with: python model/train.py --out model/saved_model"
            )

        self.content_xgb  = joblib.load(base / "content_xgb.pkl")
        self.content_rf   = joblib.load(base / "content_rf.pkl")
        self.ngram_model  = joblib.load(base / "ngram_model.pkl")

        # Inject runtime lookup state into entropy module so derived features work.
        import features.entropy as _ent
        import features.extractor as _ext
        _ent._BIGRAM_MODEL = self.ngram_model
        project_root = pathlib.Path(__file__).resolve().parent.parent
        _pkl = project_root / "data" / "alexa_top10k.pkl"
        if _pkl.exists():
            import pickle
            with open(_pkl, "rb") as _f:
                self.alexa_set = pickle.load(_f)
            _ext.ALEXA_SET.update(self.alexa_set)
        else:
            self.alexa_set = _ext.load_alexa_set([
                project_root / "data" / "raw" / "top-1m_transco.csv",
                project_root / "data" / "raw" / "majestic_million.csv",
            ])

        print(f"[DNSTunnelPredictor] Models loaded from {base}")
        print(f"  content_xgb : {type(self.content_xgb).__name__}")
        print(f"  content_rf  : {type(self.content_rf).__name__}")
        print(f"  ngram model : {len(self.ngram_model):,} bigrams")
        print(f"  alexa set   : {len(self.alexa_set):,} domains")

        # Build SHAP explainer lazily on first use
        self._explainer = None

    # ── Internal helpers ───────────────────────────────────────────────────────

    def _get_explainer(self):
        if self._explainer is None:
            import shap
            self._explainer = shap.TreeExplainer(self.content_xgb)
        return self._explainer

    def _shap_top3(self, X_row: pd.DataFrame) -> list:
        """Return top-3 (feature_name, shap_value) pairs by absolute impact."""
        try:
            explainer   = self._get_explainer()
            shap_vals   = explainer.shap_values(X_row)[0]
            pairs       = sorted(
                zip(CONTENT_FEATURES, shap_vals),
                key=lambda x: abs(x[1]),
                reverse=True,
            )
            return [(f, round(float(v), 4)) for f, v in pairs[:3]]
        except Exception:
            return []

    def _build_feature_row(
        self,
        domain: str,
        query_type: str        = "A",
        response_size: int     = 0,
        ttl: int               = 300,
        query_rate: float      = 0.0,
        burst_score: float     = 0.0,
        alexa_match: Optional[int] = None,
        queries_per_30s: float = 0.0,
        unique_domains_per_30s: int   = 0,
        mean_entropy_per_30s: float   = 0.0,
        apex_concentration: float     = 0.0,
    ) -> pd.DataFrame:
        from features.extractor import alexa_match as infer_alexa_match
        from features.extractor import extract_features

        if alexa_match is None:
            alexa_match = infer_alexa_match(domain)

        feat_dict = extract_features(
            domain                 = domain,
            query_type             = query_type,
            response_size          = response_size,
            ttl                    = ttl,
            query_rate             = query_rate,
            burst_score            = burst_score,
            alexa_match_val        = alexa_match,
            queries_per_30s        = queries_per_30s,
            unique_domains_per_30s = unique_domains_per_30s,
            mean_entropy_per_30s   = mean_entropy_per_30s,
            apex_concentration     = apex_concentration,
        )

        return pd.DataFrame([[feat_dict[f] for f in CONTENT_FEATURES]], columns=CONTENT_FEATURES, dtype=float)

    def debug_feature_row(self, domain: str, **kwargs) -> dict:
        """Return inference diagnostics for one domain without SHAP overhead."""
        X = self._build_feature_row(domain, **kwargs)
        return {
            "columns": X.columns.tolist(),
            "columns_match_content_features": X.columns.tolist() == CONTENT_FEATURES,
            "features": X.iloc[0].to_dict(),
            "ngram_model_size": len(self.ngram_model),
            "alexa_set_size": len(getattr(self, "alexa_set", [])),
            "xgb_proba": self.content_xgb.predict_proba(X)[0].tolist(),
            "rf_proba": self.content_rf.predict_proba(X)[0].tolist(),
        }

    # ── Public API ─────────────────────────────────────────────────────────────

    def predict_domain(
        self,
        domain: str,
        query_type: str        = "A",
        response_size: int     = 0,
        ttl: int               = 300,
        query_rate: float      = 0.0,
        burst_score: float     = 0.0,
        alexa_match: Optional[int] = None,
        queries_per_30s: float = 0.0,
        unique_domains_per_30s: int   = 0,
        mean_entropy_per_30s: float   = 0.0,
        apex_concentration: float     = 0.0,
        include_shap: bool     = True,
    ) -> dict:
        """
        Run ensemble prediction on a single domain string.

        Returns
        -------
        {
            label          : 0 (benign) or 1 (tunnel),
            malicious_prob : ensemble probability 0-1,
            score          : same as malicious_prob,
            xgb_prob       : raw XGBoost probability,
            rf_prob        : raw RF probability,
            model_used     : 'ensemble',
            shap_top3      : [(feature, shap_value), ...] top 3 by |impact|,
        }
        """
        X = self._build_feature_row(
            domain                 = domain,
            query_type             = query_type,
            response_size          = response_size,
            ttl                    = ttl,
            query_rate             = query_rate,
            burst_score            = burst_score,
            alexa_match            = alexa_match,
            queries_per_30s        = queries_per_30s,
            unique_domains_per_30s = unique_domains_per_30s,
            mean_entropy_per_30s   = mean_entropy_per_30s,
            apex_concentration     = apex_concentration,
        )

        p_xgb = float(self.content_xgb.predict_proba(X)[0, 1])
        p_rf  = float(self.content_rf.predict_proba(X)[0, 1])
        score = (p_xgb + p_rf) / 2
        label = int(score >= 0.5)

        shap_top3 = self._shap_top3(X) if include_shap else []

        return {
            "label":          label,
            "malicious_prob": round(score, 4),
            "score":          round(score, 4),
            "xgb_prob":       round(p_xgb, 4),
            "rf_prob":        round(p_rf,  4),
            "model_used":     "ensemble",
            "shap_top3":      shap_top3,
        }

    def predict_batch(self, domains: list, **kwargs) -> list:
        """Predict a list of domain strings. Extra kwargs passed to predict_domain."""
        return [self.predict_domain(d, **kwargs) for d in domains]


# ── CLI quick-test ─────────────────────────────────────────────────────────────
if __name__ == "__main__":
    predictor = DNSTunnelPredictor()
    print()

    test_cases = [
        ("google.com",                                    0),
        ("github.com",                                    0),
        ("update.microsoft.com",                          0),
        ("aHR0cHM6Ly9ldmlsLmNvbQ.tunnel.xyz",            1),
        ("c2VjcmV0ZGF0YQ.exfil.darkzone.io",             1),
        ("xyzabc123456789deadbeef.c2server.net",          1),
    ]

    print(f"{'Domain':<50} {'True':>4}  {'Score':>6}  {'Verdict'}")
    print("-" * 75)
    for domain, true_label in test_cases:
        r = predictor.predict_domain(domain)
        verdict = "🔴 TUNNEL" if r["label"] == 1 else "🟢 BENIGN"
        top = r["shap_top3"][0] if r["shap_top3"] else ("?", 0)
        print(f"{domain:<50} {true_label:>4}  {r['score']:>6.4f}  {verdict}  [{top[0]}={top[1]}]")
