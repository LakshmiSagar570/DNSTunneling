"""
model/train.py
──────────────
Trains the DNS Tunnel Detector ensemble:
  • XGBoost  (content_xgb.pkl)
  • RandomForest (content_rf.pkl)
  • Character bigram language model (ngram_model.pkl)

Data sources expected under data/raw/:
  • top-1m_transco.csv      — Tranco top-1M  (label = 0, benign)
  • majestic_million.csv    — Majestic 1M    (label = 0, benign)
  • threatfox_domains.csv   — ThreatFox IOCs (label = 2, exfil/C2)
  • doh_domains/            — DoH tunnel zip extracted CSVs (label = 1, tunnel)

Council improvements included
------------------------------
  ✓ SMOTE-NC  — oversamples minority classes on mixed categorical/numerical
                features so the classifier never trains on a 95% benign skew
  ✓ Class weighting — XGBoost scale_pos_weight + RF class_weight='balanced'
                as a first-pass fix before SMOTE-NC kicks in
  ✓ N-gram model training — bigram model trained on benign domains and saved
                so predict.py can inject it at inference time
  ✓ Train/val/test split with stratification
  ✓ Cross-validation on training fold before final fit
  ✓ Saves benchmark.json immediately after training

Usage
-----
    cd ~/DNSTunneling && source venv/bin/activate

    # Full train (reads data/raw/, saves to model/saved_model/):
    python model/train.py

    # Custom data dir:
    python model/train.py --data data/raw --out model/saved_model

    # Skip SMOTE (faster, less balanced):
    python model/train.py --no-smote

    # Quick smoke-test on 5000 rows:
    python model/train.py --max-rows 5000
"""

import argparse
import json
import pathlib
import sys
import warnings
from typing import Optional

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import classification_report, f1_score
from sklearn.model_selection import StratifiedKFold, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
import xgboost as xgb

warnings.filterwarnings("ignore", category=UserWarning)
warnings.filterwarnings("ignore", category=FutureWarning)

# ── Paths ──────────────────────────────────────────────────────────────────────
_HERE      = pathlib.Path(__file__).parent
_PROJECT   = _HERE.parent
_DATA_RAW  = _PROJECT / "data" / "raw"
_DATA_PROC = _PROJECT / "data" / "processed"
_MODEL_DIR = _HERE / "saved_model"

# ── Feature columns (must stay in sync with predict.py / evaluate.py) ─────────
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
    "alexa_match",
    "label_length_ratio",
    "entropy_x_length",
    "digit_entropy",
]

# Categorical feature indices for SMOTE-NC
# (binary/integer features that shouldn't be interpolated)
_CATEGORICAL_IDX = [
    CONTENT_FEATURES.index("has_ip_pattern"),
    CONTENT_FEATURES.index("has_hex_token"),
    CONTENT_FEATURES.index("alexa_match"),
    CONTENT_FEATURES.index("query_type") if "query_type" in CONTENT_FEATURES else -1,
]
CATEGORICAL_IDX = [i for i in _CATEGORICAL_IDX if i >= 0]

CLASS_NAMES = {0: "BENIGN", 1: "TUNNEL", 2: "DoH"}


# ── Data loading ───────────────────────────────────────────────────────────────

def _load_csv_domains(path: pathlib.Path, label: int,
                      max_rows: Optional[int] = None) -> list[str]:
    """Read a CSV and return a list of domain strings."""
    domains = []
    try:
        df = pd.read_csv(path, header=0, dtype=str)
        # Try common column names
        for col in ["domain", "Domain", "hostname", "url", "ioc_value"]:
            if col in df.columns:
                domains = df[col].dropna().tolist()
                break
        if not domains:
            # Fallback: assume second column is domain (Tranco/Majestic format)
            domains = df.iloc[:, 1].dropna().tolist()
    except Exception as e:
        print(f"[warn] Could not read {path.name}: {e}")
        return []

    if max_rows:
        domains = domains[:max_rows]

    print(f"[data]  {path.name:<40}  {len(domains):>8,} domains  label={label}")
    return domains


def load_raw_domains(data_dir: pathlib.Path,
                     max_rows: Optional[int] = None) -> pd.DataFrame:
    """
    Load all raw domain lists, extract features, return a combined DataFrame.
    label: 0=benign, 1=tunnel, 2=DoH/exfil
    """
    sys.path.insert(0, str(_PROJECT))

    # Load Alexa set first (needed for alexa_match feature)
    from features.extractor import load_alexa_set, extract_features, alexa_match as _alexa_match
    from features.entropy import train_ngram_model, ngram_score

    alexa_paths = [
        data_dir / "top-1m_transco.csv",
        data_dir / "majestic_million.csv",
    ]
    print("[train] Loading Alexa/Tranco set for alexa_match feature...")
    alexa_set = load_alexa_set(alexa_paths)
    print(f"[train] Alexa set: {len(alexa_set):,} domains")

    # ── Collect domain lists ───────────────────────────────────────────────────
    all_domains: list[tuple[str, int]] = []

    benign_limit = (max_rows // 2) if max_rows else 300_000

    for csv_name in ["top-1m_transco.csv", "majestic_million.csv"]:
        path = data_dir / csv_name
        if path.exists():
            doms = _load_csv_domains(path, 0, max_rows=benign_limit // 2)
            all_domains.extend((d, 0) for d in doms)

    # ThreatFox — exfil/C2 IOCs (label=2)
    threatfox_path = data_dir / "threatfox_domains.csv"
    if threatfox_path.exists():
        doms = _load_csv_domains(threatfox_path, 2, max_rows=max_rows)
        all_domains.extend((d, 2) for d in doms)
    else:
        print(f"[warn]  {threatfox_path.name} not found — skipping DoH/exfil class")

    # DoH tunnel domains (label=1) — look for any CSV in a doh_domains/ subdir
    doh_dir = data_dir / "doh_domains"
    if doh_dir.exists():
        for csv_path in sorted(doh_dir.glob("*.csv")):
            doms = _load_csv_domains(csv_path, 1, max_rows=max_rows)
            all_domains.extend((d, 1) for d in doms)
    else:
        print(f"[warn]  {doh_dir} not found — tunnel class will be sparse")

    if not all_domains:
        raise RuntimeError(
            f"No domain data found in {data_dir}. "
            "Expected top-1m_transco.csv, majestic_million.csv, "
            "threatfox_domains.csv, and/or doh_domains/ subdirectory."
        )

    print(f"\n[train] Total raw domains: {len(all_domains):,}")

    # ── Train ngram model on benign domains ───────────────────────────────────
    benign_domains = [d for d, lbl in all_domains if lbl == 0]
    print(f"[train] Training character bigram model on "
          f"{len(benign_domains):,} benign domains...")
    train_ngram_model(benign_domains)

    # ── Feature extraction ────────────────────────────────────────────────────
    print("[train] Extracting features...")
    records = []
    for domain, label in all_domains:
        try:
            feats = extract_features(
                domain         = domain,
                alexa_match_val= _alexa_match(domain),
            )
            feats["label"] = label
            records.append(feats)
        except Exception:
            continue

    df = pd.DataFrame(records)
    print(f"[train] Feature matrix: {df.shape[0]:,} rows × {df.shape[1]} cols")

    label_dist = df["label"].value_counts().sort_index().to_dict()
    print(f"[train] Label distribution: "
          + "  ".join(f"{CLASS_NAMES.get(k,k)}={v:,}" for k, v in label_dist.items()))

    return df


def load_processed_csv(csv_path: pathlib.Path) -> pd.DataFrame:
    """Load a pre-built feature CSV (skips raw extraction)."""
    df = pd.read_csv(csv_path)
    missing = [c for c in CONTENT_FEATURES + ["label"] if c not in df.columns]
    if missing:
        raise ValueError(f"Processed CSV missing columns: {missing}")
    print(f"[train] Loaded processed CSV: {csv_path.name}  "
          f"({len(df):,} rows)")
    return df


# ── SMOTE-NC ───────────────────────────────────────────────────────────────────

def apply_smote_nc(X: np.ndarray, y: np.ndarray,
                   categorical_features: list[int]) -> tuple[np.ndarray, np.ndarray]:
    """
    Apply SMOTE-NC to balance class distribution.
    Falls back gracefully if imbalanced-learn is not installed.

    SMOTE-NC is used (not plain SMOTE) because several features are
    binary/categorical (has_ip_pattern, has_hex_token, alexa_match) and
    linear interpolation between them produces nonsensical values.
    """
    try:
        from imblearn.over_sampling import SMOTENC
    except ImportError:
        print("[warn]  imbalanced-learn not installed — skipping SMOTE-NC")
        print("        pip install imbalanced-learn")
        return X, y

    counts   = np.bincount(y)
    majority = counts.max()

    # Only oversample if minority class is < 40% of majority
    needs_smote = any(c < majority * 0.40 for c in counts if c > 0)
    if not needs_smote:
        print("[train] Class balance OK — skipping SMOTE-NC")
        return X, y

    # Need at least k_neighbors+1 samples per minority class
    min_count = min(c for c in counts if c > 0)
    k = min(5, min_count - 1)
    if k < 1:
        print("[warn]  Too few minority samples for SMOTE-NC — skipping")
        return X, y

    print(f"[train] Applying SMOTE-NC  (k_neighbors={k})  "
          f"before: {dict(enumerate(counts))}")
    try:
        sm       = SMOTENC(categorical_features=categorical_features,
                           k_neighbors=k, random_state=42)
        X_res, y_res = sm.fit_resample(X, y)
        new_counts   = np.bincount(y_res)
        print(f"[train] After SMOTE-NC: {dict(enumerate(new_counts))}")
        return X_res, y_res
    except Exception as e:
        print(f"[warn]  SMOTE-NC failed ({e}) — training without oversampling")
        return X, y


# ── Class weight helpers ───────────────────────────────────────────────────────

def _compute_scale_pos_weight(y: np.ndarray) -> float:
    """
    XGBoost scale_pos_weight for binary tunnel detection.
    = n_negative / n_positive (count of label=0 / count of label=1).
    Only meaningful for binary; for multiclass XGBoost handles it differently.
    """
    n_neg = (y == 0).sum()
    n_pos = (y == 1).sum()
    if n_pos == 0:
        return 1.0
    return round(n_neg / n_pos, 2)


def _sample_weights(y: np.ndarray) -> np.ndarray:
    """
    Per-sample weights inversely proportional to class frequency.
    Works for any number of classes; used for XGBoost fit() call.
    """
    counts = np.bincount(y)
    total  = len(y)
    weights = np.array([total / (len(counts) * counts[yi]) for yi in y])
    return weights


# ── Model builders ─────────────────────────────────────────────────────────────

def build_xgb(n_classes: int, scale_pos_weight: float = 1.0) -> xgb.XGBClassifier:
    params = dict(
        n_estimators      = 400,
        max_depth         = 7,
        learning_rate     = 0.08,
        subsample         = 0.85,
        colsample_bytree  = 0.80,
        min_child_weight  = 3,
        gamma             = 0.1,
        reg_alpha         = 0.05,
        reg_lambda        = 1.2,
        random_state      = 42,
        n_jobs            = -1,
        eval_metric       = "mlogloss" if n_classes > 2 else "logloss",
        use_label_encoder = False,
        verbosity         = 0,
    )
    if n_classes == 2:
        params["scale_pos_weight"] = scale_pos_weight
    else:
        params["objective"] = "multi:softprob"
        params["num_class"]  = n_classes

    return xgb.XGBClassifier(**params)


def build_rf(n_classes: int) -> RandomForestClassifier:
    return RandomForestClassifier(
        n_estimators = 300,
        max_depth    = None,
        min_samples_split = 4,
        min_samples_leaf  = 2,
        max_features      = "sqrt",
        class_weight      = "balanced",   # ← council fix: handles imbalance
        random_state      = 42,
        n_jobs            = -1,
    )


# ── Cross-validation ───────────────────────────────────────────────────────────

def cross_validate(model, X: np.ndarray, y: np.ndarray,
                   n_splits: int = 5, label: str = "") -> float:
    """Stratified K-fold CV, returns mean macro F1."""
    skf    = StratifiedKFold(n_splits=n_splits, shuffle=True, random_state=42)
    scores = []

    for fold, (train_idx, val_idx) in enumerate(skf.split(X, y), 1):
        X_tr, X_val = X[train_idx], X[val_idx]
        y_tr, y_val = y[train_idx], y[val_idx]
        model.fit(X_tr, y_tr)
        y_pred = model.predict(X_val)
        f1 = f1_score(y_val, y_pred, average="macro", zero_division=0)
        scores.append(f1)
        print(f"  [{label}] fold {fold}/{n_splits}  macro F1 = {f1:.4f}")

    mean_f1 = float(np.mean(scores))
    std_f1  = float(np.std(scores))
    print(f"  [{label}] CV mean = {mean_f1:.4f}  std = {std_f1:.4f}")
    return mean_f1


# ── Main training pipeline ────────────────────────────────────────────────────

def train(
    data_dir:    pathlib.Path = _DATA_RAW,
    out_dir:     pathlib.Path = _MODEL_DIR,
    processed_csv: Optional[pathlib.Path] = None,
    use_smote:   bool = True,
    run_cv:      bool = True,
    max_rows:    Optional[int] = None,
    test_size:   float = 0.15,
    val_size:    float = 0.10,
) -> dict:

    out_dir.mkdir(parents=True, exist_ok=True)
    _DATA_PROC.mkdir(parents=True, exist_ok=True)

    # ── Load data ──────────────────────────────────────────────────────────────
    if processed_csv and pathlib.Path(processed_csv).exists():
        df = load_processed_csv(pathlib.Path(processed_csv))
    else:
        df = load_raw_domains(data_dir, max_rows=max_rows)
        proc_out = _DATA_PROC / "features_all.csv"
        df.to_csv(proc_out, index=False)
        print(f"[train] Saved processed features → {proc_out}")

    # Drop rows with NaN
    before = len(df)
    df = df.dropna(subset=CONTENT_FEATURES + ["label"])
    if len(df) < before:
        print(f"[train] Dropped {before - len(df)} rows with NaN")

    X_all = df[CONTENT_FEATURES].astype(float).to_numpy()
    y_all = df["label"].astype(int).to_numpy()
    n_classes = len(np.unique(y_all))

    # ── Train / val / test split ───────────────────────────────────────────────
    X_trainval, X_test, y_trainval, y_test = train_test_split(
        X_all, y_all,
        test_size    = test_size,
        stratify     = y_all,
        random_state = 42,
    )
    val_fraction = val_size / (1.0 - test_size)
    X_train, X_val, y_train, y_val = train_test_split(
        X_trainval, y_trainval,
        test_size    = val_fraction,
        stratify     = y_trainval,
        random_state = 42,
    )

    print(f"\n[train] Split sizes — "
          f"train={len(X_train):,}  val={len(X_val):,}  test={len(X_test):,}")

    # ── Save test split for evaluate.py ───────────────────────────────────────
    test_df = pd.DataFrame(X_test, columns=CONTENT_FEATURES)
    test_df["label"] = y_test
    test_csv_path = _DATA_PROC / "test.csv"
    test_df.to_csv(test_csv_path, index=False)
    print(f"[train] Test CSV saved    → {test_csv_path}")

    # ── SMOTE-NC on training fold only ────────────────────────────────────────
    if use_smote:
        X_train_bal, y_train_bal = apply_smote_nc(
            X_train, y_train, CATEGORICAL_IDX
        )
    else:
        X_train_bal, y_train_bal = X_train, y_train

    # ── Sample weights for XGBoost (complement to SMOTE-NC) ───────────────────
    sample_w = _sample_weights(y_train_bal)
    spw      = _compute_scale_pos_weight(y_train_bal)
    print(f"[train] XGBoost scale_pos_weight = {spw}")

    # ── Cross-validation (on balanced training data) ───────────────────────────
    cv_results = {}
    if run_cv:
        print("\n[train] Cross-validation — XGBoost")
        xgb_cv_model = build_xgb(n_classes, scale_pos_weight=spw)
        cv_results["xgb_cv_macro_f1"] = cross_validate(
            xgb_cv_model, X_train_bal, y_train_bal, label="XGB"
        )

        print("\n[train] Cross-validation — RandomForest")
        rf_cv_model = build_rf(n_classes)
        cv_results["rf_cv_macro_f1"] = cross_validate(
            rf_cv_model, X_train_bal, y_train_bal, label="RF"
        )

    # ── Final training on full balanced train set ─────────────────────────────
    print("\n[train] Final training — XGBoost")
    xgb_model = build_xgb(n_classes, scale_pos_weight=spw)
    xgb_model.fit(
        X_train_bal, y_train_bal,
        sample_weight = sample_w,
        eval_set      = [(X_val, y_val)],
        verbose       = False,
    )

    print("[train] Final training — RandomForest")
    rf_model = build_rf(n_classes)
    rf_model.fit(X_train_bal, y_train_bal)

    # ── Validation metrics ────────────────────────────────────────────────────
    print("\n[train] Validation set metrics")
    print_separator("XGBoost")
    y_xgb_val = xgb_model.predict(X_val)
    print(classification_report(y_val, y_xgb_val,
                                 target_names=[CLASS_NAMES.get(i, str(i))
                                               for i in sorted(np.unique(y_all))],
                                 digits=4, zero_division=0))

    print_separator("RandomForest")
    y_rf_val = rf_model.predict(X_val)
    print(classification_report(y_val, y_rf_val,
                                 target_names=[CLASS_NAMES.get(i, str(i))
                                               for i in sorted(np.unique(y_all))],
                                 digits=4, zero_division=0))

    print_separator("Ensemble")
    p_ens_val = (xgb_model.predict_proba(X_val) + rf_model.predict_proba(X_val)) / 2
    y_ens_val = np.argmax(p_ens_val, axis=1)
    ens_f1_val = f1_score(y_val, y_ens_val, average="macro", zero_division=0)
    print(classification_report(y_val, y_ens_val,
                                 target_names=[CLASS_NAMES.get(i, str(i))
                                               for i in sorted(np.unique(y_all))],
                                 digits=4, zero_division=0))

    # ── Test set metrics ──────────────────────────────────────────────────────
    print_separator("TEST SET — Ensemble")
    p_ens_test = (xgb_model.predict_proba(X_test) + rf_model.predict_proba(X_test)) / 2
    y_ens_test = np.argmax(p_ens_test, axis=1)
    ens_f1_test = f1_score(y_test, y_ens_test, average="macro", zero_division=0)
    tunnel_f1_test = f1_score(y_test, y_ens_test, labels=[1],
                               average="macro", zero_division=0) if 1 in y_test else 0.0
    print(classification_report(y_test, y_ens_test,
                                 target_names=[CLASS_NAMES.get(i, str(i))
                                               for i in sorted(np.unique(y_all))],
                                 digits=4, zero_division=0))

    # ── Save models ───────────────────────────────────────────────────────────
    joblib.dump(xgb_model, out_dir / "content_xgb.pkl")
    joblib.dump(rf_model,  out_dir / "content_rf.pkl")
    print(f"\n[train] Saved content_xgb.pkl  → {out_dir}")
    print(f"[train] Saved content_rf.pkl   → {out_dir}")

    # Save ngram model (trained during load_raw_domains)
    import features.entropy as _ent
    if _ent._BIGRAM_MODEL:
        joblib.dump(_ent._BIGRAM_MODEL, out_dir / "ngram_model.pkl")
        print(f"[train] Saved ngram_model.pkl  → {out_dir} "
              f"({len(_ent._BIGRAM_MODEL):,} bigrams)")
    else:
        print("[warn]  ngram model is empty — was prepare_data run first?")

    # ── Benchmark JSON ────────────────────────────────────────────────────────
    benchmark = {
        "n_train":          int(len(X_train_bal)),
        "n_val":            int(len(X_val)),
        "n_test":           int(len(X_test)),
        "n_classes":        int(n_classes),
        "smote_nc":         use_smote,
        "scale_pos_weight": spw,
        "val_macro_f1":     round(float(ens_f1_val), 4),
        "test_macro_f1":    round(float(ens_f1_test), 4),
        "test_tunnel_f1":   round(float(tunnel_f1_test), 4),
        **cv_results,
    }
    bench_path = out_dir / "benchmark.json"
    with open(bench_path, "w") as f:
        json.dump(benchmark, f, indent=2)
    print(f"[train] Benchmark saved        → {bench_path}")

    print_separator()
    print(f"  val  macro F1  : {ens_f1_val:.4f}")
    print(f"  test macro F1  : {ens_f1_test:.4f}")
    print(f"  test tunnel F1 : {tunnel_f1_test:.4f}")
    print_separator()

    return benchmark


# ── Utilities ──────────────────────────────────────────────────────────────────

def print_separator(title: str = ""):
    width = 68
    if title:
        pad = (width - len(title) - 2) // 2
        print("\n" + "─" * pad + f" {title} " + "─" * pad)
    else:
        print("\n" + "─" * width)


# ── CLI ───────────────────────────────────────────────────────────────────────

def _parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="DNS Tunnel Detector — model training")
    p.add_argument("--data",       default=str(_DATA_RAW),
                   help="Raw data directory (default: data/raw/)")
    p.add_argument("--out",        default=str(_MODEL_DIR),
                   help="Output directory for saved models (default: model/saved_model/)")
    p.add_argument("--processed",  default=None,
                   help="Path to pre-built feature CSV — skips raw extraction")
    p.add_argument("--no-smote",   action="store_true",
                   help="Disable SMOTE-NC oversampling (faster, less balanced)")
    p.add_argument("--no-cv",      action="store_true",
                   help="Skip cross-validation (faster iteration)")
    p.add_argument("--max-rows",   type=int, default=None,
                   help="Cap rows per source file (useful for smoke-testing)")
    p.add_argument("--test-size",  type=float, default=0.15,
                   help="Fraction of data held out for testing (default: 0.15)")
    return p.parse_args()


if __name__ == "__main__":
    args = _parse_args()
    train(
        data_dir      = pathlib.Path(args.data),
        out_dir       = pathlib.Path(args.out),
        processed_csv = pathlib.Path(args.processed) if args.processed else None,
        use_smote     = not args.no_smote,
        run_cv        = not args.no_cv,
        max_rows      = args.max_rows,
        test_size     = args.test_size,
    )