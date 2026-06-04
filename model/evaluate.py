"""
model/evaluate.py
─────────────────
Full evaluation suite for the DNS Tunnel Detector ensemble.

Produces:
  • Classification report (precision / recall / F1 per class)
  • Confusion matrix (text + optional PNG)
  • ROC curve + AUC for each class (one-vs-rest)
  • Precision-Recall curve + AUC
  • Feature importance (XGBoost gain + RF mean-decrease-impurity)
  • SHAP summary plot (beeswarm, top-15 features)
  • Ensemble vs single-model comparison table
  • Per-threshold metrics table (for ops tuning)
  • Saves a JSON benchmark summary → model/saved_model/benchmark.json

Usage
-----
    # Basic (uses default saved_model path):
    python model/evaluate.py

    # Point to a specific test CSV:
    python model/evaluate.py --test data/processed/test.csv

    # Save all plots to a directory:
    python model/evaluate.py --test data/processed/test.csv --plots reports/

    # Quiet mode (JSON output only, no plots):
    python model/evaluate.py --quiet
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
from sklearn.metrics import (
    classification_report,
    confusion_matrix,
    f1_score,
    precision_recall_curve,
    precision_score,
    recall_score,
    roc_auc_score,
    roc_curve,
    average_precision_score,
)

warnings.filterwarnings("ignore", category=UserWarning)

# ── Paths ──────────────────────────────────────────────────────────────────────
_HERE        = pathlib.Path(__file__).parent
_PROJECT     = _HERE.parent
_MODEL_DIR   = _HERE / "saved_model"
_DATA_DIR    = _PROJECT / "data" / "processed"

# ── Feature columns (must match training order exactly) ───────────────────────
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

CLASS_NAMES = {0: "BENIGN", 1: "TUNNEL", 2: "DoH"}


# ── Loaders ───────────────────────────────────────────────────────────────────

def load_models(model_dir: pathlib.Path):
    """Load XGBoost, RandomForest, and ngram model from saved_model/."""
    xgb = joblib.load(model_dir / "content_xgb.pkl")
    rf  = joblib.load(model_dir / "content_rf.pkl")
    try:
        ngram = joblib.load(model_dir / "ngram_model.pkl")
    except FileNotFoundError:
        ngram = {}
        print("[warn] ngram_model.pkl not found — ngram_score feature will be 0")

    # Inject ngram model so features work correctly at eval time
    import features.entropy as _ent
    _ent._BIGRAM_MODEL = ngram

    print(f"[evaluate] Loaded XGBoost  : {type(xgb).__name__}")
    print(f"[evaluate] Loaded RF       : {type(rf).__name__}")
    print(f"[evaluate] ngram bigrams   : {len(ngram):,}")
    return xgb, rf, ngram


def load_test_data(csv_path: pathlib.Path) -> tuple[pd.DataFrame, np.ndarray]:
    """
    Load a test CSV that has CONTENT_FEATURES columns + a 'label' column.
    Returns (X_df, y_array).
    """
    df = pd.read_csv(csv_path)

    missing = [c for c in CONTENT_FEATURES if c not in df.columns]
    if missing:
        raise ValueError(f"Test CSV missing columns: {missing}")
    if "label" not in df.columns:
        raise ValueError("Test CSV must have a 'label' column")

    X = df[CONTENT_FEATURES].astype(float)
    y = df["label"].astype(int).to_numpy()
    print(f"[evaluate] Loaded {len(df):,} rows from {csv_path.name}  "
          f"(labels: {dict(zip(*np.unique(y, return_counts=True)))})")
    return X, y


# ── Inference helpers ─────────────────────────────────────────────────────────

def ensemble_proba(xgb, rf, X: pd.DataFrame) -> np.ndarray:
    """Average class probabilities from XGBoost and RandomForest."""
    p_xgb = xgb.predict_proba(X)
    p_rf  = rf.predict_proba(X)

    # Align column count (binary XGB returns 2-col; multiclass returns 3-col)
    n_classes = max(p_xgb.shape[1], p_rf.shape[1])
    def _pad(p, n):
        if p.shape[1] < n:
            pad = np.zeros((p.shape[0], n - p.shape[1]))
            return np.hstack([p, pad])
        return p

    p_xgb = _pad(p_xgb, n_classes)
    p_rf  = _pad(p_rf,  n_classes)
    return (p_xgb + p_rf) / 2


def ensemble_predict(proba: np.ndarray) -> np.ndarray:
    return np.argmax(proba, axis=1)


# ── Reporting ─────────────────────────────────────────────────────────────────

def print_separator(title: str = ""):
    width = 72
    if title:
        pad = (width - len(title) - 2) // 2
        print("\n" + "─" * pad + f" {title} " + "─" * pad)
    else:
        print("\n" + "─" * width)


def report_classification(y_true, y_pred, labels):
    print_separator("CLASSIFICATION REPORT")
    target_names = [CLASS_NAMES.get(l, str(l)) for l in sorted(labels)]
    print(classification_report(y_true, y_pred,
                                labels=sorted(labels),
                                target_names=target_names,
                                digits=4))


def report_confusion_matrix(y_true, y_pred, labels):
    print_separator("CONFUSION MATRIX")
    cm     = confusion_matrix(y_true, y_pred, labels=sorted(labels))
    names  = [CLASS_NAMES.get(l, str(l)) for l in sorted(labels)]
    width  = max(len(n) for n in names) + 2

    header = " " * width + "  ".join(f"{n:>{width}}" for n in names) + "  ← predicted"
    print(header)
    for row_name, row in zip(names, cm):
        print(f"{row_name:>{width}}" + "  ".join(f"{v:>{width}}" for v in row))
    return cm


def report_roc(y_true, proba, labels):
    print_separator("ROC AUC (one-vs-rest)")
    results = {}
    for i, cls in enumerate(sorted(labels)):
        if i >= proba.shape[1]:
            continue
        y_bin = (y_true == cls).astype(int)
        if y_bin.sum() == 0:
            continue
        try:
            auc = roc_auc_score(y_bin, proba[:, i])
            results[CLASS_NAMES.get(cls, str(cls))] = round(auc, 4)
        except Exception:
            pass

    for name, auc in results.items():
        bar = "█" * int(auc * 40)
        print(f"  {name:<10}  AUC = {auc:.4f}  {bar}")

    if len(labels) >= 2:
        try:
            macro_auc = roc_auc_score(y_true, proba,
                                      multi_class="ovr",
                                      average="macro",
                                      labels=sorted(labels))
            print(f"\n  macro-avg AUC = {macro_auc:.4f}")
            results["macro_avg"] = round(macro_auc, 4)
        except Exception:
            pass
    return results


def report_precision_recall(y_true, proba, labels):
    print_separator("PRECISION-RECALL AUC (one-vs-rest)")
    results = {}
    for i, cls in enumerate(sorted(labels)):
        if i >= proba.shape[1]:
            continue
        y_bin = (y_true == cls).astype(int)
        if y_bin.sum() == 0:
            continue
        try:
            ap = average_precision_score(y_bin, proba[:, i])
            results[CLASS_NAMES.get(cls, str(cls))] = round(ap, 4)
            bar = "█" * int(ap * 40)
            print(f"  {CLASS_NAMES.get(cls, str(cls)):<10}  AP = {ap:.4f}  {bar}")
        except Exception:
            pass
    return results


def report_threshold_table(y_true, proba, tunnel_class_idx: int = 1):
    """
    Per-threshold metrics for the TUNNEL class — useful for ops tuning
    (choosing the alert threshold, currently 0.85 in alert_manager.py).
    """
    print_separator("THRESHOLD TUNING TABLE  (TUNNEL class)")
    y_bin   = (y_true == 1).astype(int)
    if y_bin.sum() == 0 or tunnel_class_idx >= proba.shape[1]:
        print("  (skipped — no TUNNEL samples)")
        return {}

    scores  = proba[:, tunnel_class_idx]
    thresholds = [0.30, 0.40, 0.50, 0.60, 0.70, 0.80, 0.85, 0.90, 0.95, 0.97]

    print(f"  {'Threshold':>10}  {'Precision':>10}  {'Recall':>8}  {'F1':>8}  "
          f"{'TP':>6}  {'FP':>6}  {'FN':>6}")
    print("  " + "-" * 66)

    best_f1, best_thresh = 0.0, 0.85
    results = {}
    for t in thresholds:
        y_pred_t = (scores >= t).astype(int)
        tp = int(((y_pred_t == 1) & (y_bin == 1)).sum())
        fp = int(((y_pred_t == 1) & (y_bin == 0)).sum())
        fn = int(((y_pred_t == 0) & (y_bin == 1)).sum())
        p  = precision_score(y_bin, y_pred_t, zero_division=0)
        r  = recall_score(y_bin, y_pred_t, zero_division=0)
        f1 = f1_score(y_bin, y_pred_t, zero_division=0)
        marker = " ◄ current" if t == 0.85 else ""
        print(f"  {t:>10.2f}  {p:>10.4f}  {r:>8.4f}  {f1:>8.4f}  "
              f"{tp:>6}  {fp:>6}  {fn:>6}{marker}")
        results[t] = {"precision": round(p,4), "recall": round(r,4),
                      "f1": round(f1,4), "tp": tp, "fp": fp, "fn": fn}
        if f1 > best_f1:
            best_f1, best_thresh = f1, t

    print(f"\n  Best F1 threshold = {best_thresh:.2f}  (F1 = {best_f1:.4f})")
    return results


def report_feature_importance(xgb, rf):
    print_separator("FEATURE IMPORTANCE")

    # XGBoost gain-based
    try:
        xgb_imp = xgb.feature_importances_
    except Exception:
        xgb_imp = np.zeros(len(CONTENT_FEATURES))

    # RF mean-decrease impurity
    try:
        rf_imp = rf.feature_importances_
    except Exception:
        rf_imp = np.zeros(len(CONTENT_FEATURES))

    # Pad to same length
    n = len(CONTENT_FEATURES)
    xgb_imp = np.array(xgb_imp[:n] if len(xgb_imp) >= n else
                       list(xgb_imp) + [0.0]*(n-len(xgb_imp)))
    rf_imp  = np.array(rf_imp[:n]  if len(rf_imp)  >= n else
                       list(rf_imp)  + [0.0]*(n-len(rf_imp)))

    avg_imp = (xgb_imp + rf_imp) / 2
    order   = np.argsort(avg_imp)[::-1]

    print(f"  {'Feature':<28}  {'XGB':>8}  {'RF':>8}  {'Avg':>8}")
    print("  " + "-" * 58)
    for i in order:
        name = CONTENT_FEATURES[i]
        bar  = "█" * int(avg_imp[i] * 60)
        print(f"  {name:<28}  {xgb_imp[i]:>8.4f}  {rf_imp[i]:>8.4f}  "
              f"{avg_imp[i]:>8.4f}  {bar}")

    return {CONTENT_FEATURES[i]: round(float(avg_imp[i]), 4) for i in order}


def report_model_comparison(xgb, rf, X, y_true, labels):
    """Compare XGB alone vs RF alone vs ensemble."""
    print_separator("MODEL COMPARISON  (macro F1)")

    p_xgb   = xgb.predict_proba(X)
    p_rf    = rf.predict_proba(X)
    p_ens   = (p_xgb + p_rf) / 2

    y_xgb   = np.argmax(p_xgb, axis=1)
    y_rf    = np.argmax(p_rf,  axis=1)
    y_ens   = np.argmax(p_ens, axis=1)

    for name, y_pred in [("XGBoost alone", y_xgb),
                         ("RandomForest alone", y_rf),
                         ("Ensemble (avg)", y_ens)]:
        f1 = f1_score(y_true, y_pred, average="macro",
                      labels=sorted(labels), zero_division=0)
        bar = "█" * int(f1 * 40)
        print(f"  {name:<22}  macro F1 = {f1:.4f}  {bar}")

    return {
        "xgb_macro_f1": round(f1_score(y_true, y_xgb, average="macro",
                                        labels=sorted(labels), zero_division=0), 4),
        "rf_macro_f1":  round(f1_score(y_true, y_rf,  average="macro",
                                        labels=sorted(labels), zero_division=0), 4),
        "ens_macro_f1": round(f1_score(y_true, y_ens, average="macro",
                                        labels=sorted(labels), zero_division=0), 4),
    }


# ── Optional plot helpers (gracefully skip if matplotlib/shap not installed) ──

def _try_save_confusion_matrix_plot(cm, labels, out_dir: pathlib.Path):
    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        import matplotlib.colors as mcolors

        names = [CLASS_NAMES.get(l, str(l)) for l in sorted(labels)]
        fig, ax = plt.subplots(figsize=(6, 5))
        fig.patch.set_facecolor("#02020e")
        ax.set_facecolor("#02020e")

        im = ax.imshow(cm, cmap="Purples")
        ax.set_xticks(range(len(names)))
        ax.set_yticks(range(len(names)))
        ax.set_xticklabels(names, color="#d8e1f5")
        ax.set_yticklabels(names, color="#d8e1f5")
        ax.set_xlabel("Predicted", color="#06b6d4")
        ax.set_ylabel("True", color="#06b6d4")
        ax.set_title("Confusion Matrix", color="#7c6af7", fontsize=14)

        for i in range(len(names)):
            for j in range(len(names)):
                ax.text(j, i, str(cm[i, j]),
                        ha="center", va="center",
                        color="white" if cm[i,j] > cm.max()/2 else "#94a3b8",
                        fontsize=13)

        plt.colorbar(im, ax=ax)
        out = out_dir / "confusion_matrix.png"
        plt.tight_layout()
        plt.savefig(out, dpi=150, facecolor=fig.get_facecolor())
        plt.close()
        print(f"  [plot] Saved → {out}")
    except Exception as e:
        print(f"  [plot] Skipped confusion matrix plot ({e})")


def _try_save_roc_plot(y_true, proba, labels, out_dir: pathlib.Path):
    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt

        colors = ["#7c6af7", "#06b6d4", "#a855f7"]
        fig, ax = plt.subplots(figsize=(7, 5))
        fig.patch.set_facecolor("#02020e")
        ax.set_facecolor("#02020e")

        for i, cls in enumerate(sorted(labels)):
            if i >= proba.shape[1]:
                continue
            y_bin = (y_true == cls).astype(int)
            if y_bin.sum() == 0:
                continue
            fpr, tpr, _ = roc_curve(y_bin, proba[:, i])
            auc = roc_auc_score(y_bin, proba[:, i])
            ax.plot(fpr, tpr, color=colors[i % len(colors)], lw=2,
                    label=f"{CLASS_NAMES.get(cls, str(cls))} (AUC={auc:.3f})")

        ax.plot([0,1],[0,1], "--", color="#475569", lw=1)
        ax.set_xlabel("False Positive Rate", color="#d8e1f5")
        ax.set_ylabel("True Positive Rate",  color="#d8e1f5")
        ax.set_title("ROC Curves (one-vs-rest)", color="#7c6af7", fontsize=13)
        ax.tick_params(colors="#94a3b8")
        for spine in ax.spines.values():
            spine.set_edgecolor("#1e1e2e")
        ax.legend(facecolor="#090a1b", edgecolor="#7c6af7", labelcolor="#d8e1f5")

        out = out_dir / "roc_curves.png"
        plt.tight_layout()
        plt.savefig(out, dpi=150, facecolor=fig.get_facecolor())
        plt.close()
        print(f"  [plot] Saved → {out}")
    except Exception as e:
        print(f"  [plot] Skipped ROC plot ({e})")


def _try_save_shap_plot(xgb, X: pd.DataFrame, out_dir: pathlib.Path,
                        max_samples: int = 500):
    try:
        import shap
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt

        X_sample = X.iloc[:max_samples] if len(X) > max_samples else X
        explainer  = shap.TreeExplainer(xgb)
        shap_vals  = explainer.shap_values(X_sample)

        # For multiclass shap_values returns a list of arrays
        if isinstance(shap_vals, list):
            # Use TUNNEL class (index 1) for the summary
            sv = shap_vals[1] if len(shap_vals) > 1 else shap_vals[0]
        else:
            sv = shap_vals

        fig, ax = plt.subplots(figsize=(9, 6))
        plt.style.use("dark_background")
        shap.summary_plot(sv, X_sample, feature_names=CONTENT_FEATURES,
                          max_display=15, show=False, plot_type="dot",
                          color_bar=True)
        ax = plt.gca()
        ax.set_facecolor("#02020e")
        fig = plt.gcf()
        fig.patch.set_facecolor("#02020e")

        out = out_dir / "shap_summary.png"
        plt.tight_layout()
        plt.savefig(out, dpi=150, facecolor="#02020e", bbox_inches="tight")
        plt.close()
        print(f"  [plot] Saved → {out}")
    except Exception as e:
        print(f"  [plot] Skipped SHAP summary plot ({e})")


def _try_save_feature_importance_plot(xgb, rf, out_dir: pathlib.Path):
    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        import numpy as np

        xgb_imp = np.array(xgb.feature_importances_)
        rf_imp  = np.array(rf.feature_importances_)
        avg_imp = (xgb_imp + rf_imp) / 2
        order   = np.argsort(avg_imp)   # ascending for horizontal bar

        fig, ax = plt.subplots(figsize=(9, 7))
        fig.patch.set_facecolor("#02020e")
        ax.set_facecolor("#090a1b")

        y_pos   = np.arange(len(CONTENT_FEATURES))
        names   = [CONTENT_FEATURES[i] for i in order]

        ax.barh(y_pos, xgb_imp[order], color="#7c6af7", alpha=0.75, label="XGBoost")
        ax.barh(y_pos, rf_imp[order],  color="#06b6d4", alpha=0.55, label="RF",
                left=xgb_imp[order])

        ax.set_yticks(y_pos)
        ax.set_yticklabels(names, fontsize=9, color="#d8e1f5")
        ax.set_xlabel("Importance", color="#d8e1f5")
        ax.set_title("Feature Importance (XGB gain + RF MDI)", color="#7c6af7")
        ax.tick_params(colors="#94a3b8")
        for spine in ax.spines.values():
            spine.set_edgecolor("#1e1e2e")
        ax.legend(facecolor="#090a1b", edgecolor="#7c6af7", labelcolor="#d8e1f5")

        out = out_dir / "feature_importance.png"
        plt.tight_layout()
        plt.savefig(out, dpi=150, facecolor=fig.get_facecolor())
        plt.close()
        print(f"  [plot] Saved → {out}")
    except Exception as e:
        print(f"  [plot] Skipped feature importance plot ({e})")


# ── Benchmark JSON ─────────────────────────────────────────────────────────────

def save_benchmark(data: dict, model_dir: pathlib.Path):
    out = model_dir / "benchmark.json"
    with open(out, "w") as f:
        json.dump(data, f, indent=2)
    print(f"\n[evaluate] Benchmark saved → {out}")


# ── Main ──────────────────────────────────────────────────────────────────────

def evaluate(
    test_csv:  Optional[pathlib.Path] = None,
    model_dir: pathlib.Path           = _MODEL_DIR,
    plots_dir: Optional[pathlib.Path] = None,
    quiet:     bool                   = False,
) -> dict:
    """
    Run full evaluation.  Returns the benchmark dict.
    """
    # ── Resolve test CSV ──────────────────────────────────────────────────────
    if test_csv is None:
        candidates = [
            _DATA_DIR / "test.csv",
            _DATA_DIR / "test_features.csv",
        ]
        for c in candidates:
            if c.exists():
                test_csv = c
                break
        if test_csv is None:
            raise FileNotFoundError(
                "No test CSV found. Pass --test <path> or place test.csv in "
                f"{_DATA_DIR}"
            )

    # ── Load ──────────────────────────────────────────────────────────────────
    # Ensure project root is on sys.path for feature imports
    sys.path.insert(0, str(_PROJECT))
    xgb, rf, _ = load_models(model_dir)
    X, y_true  = load_test_data(pathlib.Path(test_csv))
    labels     = sorted(np.unique(y_true).tolist())

    proba   = ensemble_proba(xgb, rf, X)
    y_pred  = ensemble_predict(proba)

    # ── Reports ───────────────────────────────────────────────────────────────
    if not quiet:
        report_classification(y_true, y_pred, labels)
        cm = report_confusion_matrix(y_true, y_pred, labels)
        roc_results = report_roc(y_true, proba, labels)
        pr_results  = report_precision_recall(y_true, proba, labels)
        threshold_table = report_threshold_table(y_true, proba)
        feat_imp   = report_feature_importance(xgb, rf)
        model_comp = report_model_comparison(xgb, rf, X, y_true, labels)
    else:
        cm = confusion_matrix(y_true, y_pred, labels=labels)
        roc_results = {}
        pr_results  = {}
        threshold_table = {}
        feat_imp   = {}
        model_comp = {}

    # ── Summary metrics ───────────────────────────────────────────────────────
    macro_f1 = f1_score(y_true, y_pred, average="macro",
                        labels=labels, zero_division=0)
    tunnel_f1 = f1_score(y_true, y_pred, labels=[1],
                         average="macro", zero_division=0) if 1 in labels else 0.0

    benchmark = {
        "test_csv":        str(test_csv),
        "n_samples":       len(y_true),
        "label_dist":      {CLASS_NAMES.get(int(l), str(l)): int((y_true == l).sum())
                            for l in labels},
        "macro_f1":        round(float(macro_f1), 4),
        "tunnel_f1":       round(float(tunnel_f1), 4),
        "roc_auc":         roc_results,
        "avg_precision":   pr_results,
        "model_comparison": model_comp,
        "top_features":    dict(list(feat_imp.items())[:5]) if feat_imp else {},
        "threshold_table": {str(k): v for k, v in threshold_table.items()},
    }

    print_separator()
    print(f"  macro F1  : {macro_f1:.4f}")
    print(f"  tunnel F1 : {tunnel_f1:.4f}")
    print_separator()

    save_benchmark(benchmark, model_dir)

    # ── Plots ─────────────────────────────────────────────────────────────────
    if plots_dir is not None:
        plots_dir = pathlib.Path(plots_dir)
        plots_dir.mkdir(parents=True, exist_ok=True)
        print(f"\n[evaluate] Saving plots → {plots_dir}")
        _try_save_confusion_matrix_plot(cm, labels, plots_dir)
        _try_save_roc_plot(y_true, proba, labels, plots_dir)
        _try_save_feature_importance_plot(xgb, rf, plots_dir)
        _try_save_shap_plot(xgb, X, plots_dir)

    return benchmark


# ── CLI ───────────────────────────────────────────────────────────────────────

def _parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="DNS Tunnel Detector — model evaluation")
    p.add_argument("--test",      default=None,  help="Path to test CSV with features + label column")
    p.add_argument("--model-dir", default=str(_MODEL_DIR), help="Directory with saved .pkl models")
    p.add_argument("--plots",     default=None,  help="Directory to save plots (optional)")
    p.add_argument("--quiet",     action="store_true", help="Suppress printed reports; emit JSON only")
    return p.parse_args()


if __name__ == "__main__":
    args = _parse_args()
    evaluate(
        test_csv  = pathlib.Path(args.test) if args.test else None,
        model_dir = pathlib.Path(args.model_dir),
        plots_dir = pathlib.Path(args.plots) if args.plots else None,
        quiet     = args.quiet,
    )