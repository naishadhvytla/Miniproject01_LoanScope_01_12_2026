"""Train LoanScope's models and export them as one JSON file the web app runs in Node.

Why JSON: the app runs on a small Voroa instance (512 MB, no Python), so the
models must be plain numbers. Model families were chosen from the earlier
five-way comparison (logistic regression, random forest, XGBoost, LightGBM,
CatBoost; see models/2026.12.02-synthetic/metrics.json):

  approval      XGBoost classifier + isotonic calibration  (exact TreeSHAP in Node)
  default risk  logistic regression + isotonic calibration (was the CV winner)
  safe amount   XGBoost regressor on the safe EMI share of income
  rate          XGBoost regressor
  anomaly       robust z-scores over report features (replaces Isolation Forest)

Protected attributes (gender, age, religion, caste) are never inputs; gender
and age are used only by the fairness audit.

    .venv/bin/python -m training.export_models --rows 40000

Writes lib/ml/models/current.json, test/fixtures/ml/parity.json (Python
outputs the Node code must reproduce) and models/<version>/ (metrics, model
cards, fairness report).
"""

from __future__ import annotations

import argparse
import json
import time
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import pandas as pd
import xgboost as xgb
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import train_test_split

from app.models.schema import CATEGORICAL, DERIVED, RAW_COLUMNS, RAW_NUMERIC, DerivedFeatures, emi
from training import datasets
from training.evaluate import classification_metrics, regression_metrics
from training.fairness import fairness_audit

ROOT = Path(__file__).resolve().parents[1]
REPO = ROOT.parent
SEED = 42
APPROVAL_THRESHOLD = 0.60
CATEGORIES = {
    "employment_type": ["salaried", "self_employed_professional", "self_employed_business", "student", "retired", "homemaker"],
    "residence_type": ["owned", "rented", "family"],
    "product_family": ["personal", "business", "home", "lap", "vehicle", "two_wheeler", "gold", "education", "micro"],
}
NUMERIC = RAW_NUMERIC + DERIVED
ANOMALY_FEATURES = [
    "credit_score", "credit_utilisation", "active_accounts", "dpd_30_plus_12m", "dpd_30_plus_24m",
    "dpd_90_plus_24m", "written_off_count", "settled_count", "enquiries_6m", "credit_age_months",
]


# ---------------------------------------------------------------------------
# Feature matrix (mirrored exactly by lib/ml/model.ts)
# ---------------------------------------------------------------------------
def base_matrix(raw: pd.DataFrame) -> tuple[np.ndarray, list[str]]:
    """Numeric + derived columns (NaN kept) followed by one-hot categories."""
    df = DerivedFeatures().transform(raw[RAW_COLUMNS])
    cols = [df[c].astype(float).to_numpy() for c in NUMERIC]
    names = list(NUMERIC)
    for cat, values in CATEGORIES.items():
        for v in values:
            cols.append((df[cat].astype(str) == v).astype(float).to_numpy())
            names.append(f"{cat}={v}")
    return np.column_stack(cols), names


class LinearPrep:
    """Median imputation + missing indicators + standardisation, for the linear model."""

    def fit(self, X: np.ndarray) -> "LinearPrep":
        self.medians = np.nanmedian(X, axis=0)
        self.medians = np.where(np.isnan(self.medians), 0.0, self.medians)
        self.indicator_cols = [i for i in range(X.shape[1]) if np.isnan(X[:, i]).any()]
        Z = self._fill(X)
        self.means = Z.mean(axis=0)
        self.stds = Z.std(axis=0)
        self.stds = np.where(self.stds < 1e-12, 1.0, self.stds)
        return self

    def _fill(self, X: np.ndarray) -> np.ndarray:
        filled = np.where(np.isnan(X), self.medians, X)
        indicators = np.column_stack([np.isnan(X[:, i]).astype(float) for i in self.indicator_cols]) if self.indicator_cols else np.empty((len(X), 0))
        return np.hstack([filled, indicators])

    def transform(self, X: np.ndarray) -> np.ndarray:
        return (self._fill(X) - self.means) / self.stds


# ---------------------------------------------------------------------------
# Export helpers
# ---------------------------------------------------------------------------
def export_xgb(model: xgb.XGBModel) -> dict:
    """Trees as flat arrays (children, split feature, threshold, default-left, leaf value, cover)."""
    raw = json.loads(model.get_booster().save_raw(raw_format="json"))
    learner = raw["learner"]
    base = learner["learner_model_param"]["base_score"]
    base_score = float(str(base).strip("[]").split(",")[0])
    trees = []
    for t in learner["gradient_booster"]["model"]["trees"]:
        trees.append({
            "left": t["left_children"],
            "right": t["right_children"],
            "feature": t["split_indices"],
            "threshold": t["split_conditions"],
            "default_left": [bool(x) for x in t["default_left"]],
            "cover": [round(float(c), 6) for c in t["sum_hessian"]],
        })
    objective = learner["objective"]["name"]
    margin = base_score
    if objective == "binary:logistic":
        margin = float(np.log(base_score / (1 - base_score)))
    return {"kind": "xgboost", "objective": objective, "base_margin": margin, "trees": trees}


def export_isotonic(iso: IsotonicRegression) -> dict:
    return {"x": [round(float(v), 8) for v in iso.X_thresholds_], "y": [round(float(v), 8) for v in iso.y_thresholds_]}


def fit_isotonic(prob_cal: np.ndarray, y_cal: np.ndarray) -> IsotonicRegression:
    return IsotonicRegression(out_of_bounds="clip", y_min=0.0, y_max=1.0).fit(prob_cal, y_cal)


# ---------------------------------------------------------------------------
# Training
# ---------------------------------------------------------------------------
def split3(frame: pd.DataFrame, target: str):
    y = frame[target].to_numpy()
    tr, te = train_test_split(frame.index, test_size=0.2, stratify=y, random_state=SEED)
    fit, cal = train_test_split(tr, test_size=0.2, stratify=frame.loc[tr, target], random_state=SEED)
    return fit, cal, te


def train_approval(frame: pd.DataFrame):
    X, _ = base_matrix(frame)
    y = frame["approved"].to_numpy()
    pos = {k: i for i, k in enumerate(frame.index)}
    fit, cal, te = split3(frame, "approved")
    ix = lambda idx: [pos[i] for i in idx]  # noqa: E731
    model = xgb.XGBClassifier(
        n_estimators=300, max_depth=4, learning_rate=0.08, subsample=0.9, colsample_bytree=0.9,
        min_child_weight=2, reg_lambda=1.0, tree_method="hist", random_state=SEED, n_jobs=4,
    ).fit(X[ix(fit)], y[ix(fit)])
    iso = fit_isotonic(model.predict_proba(X[ix(cal)])[:, 1], y[ix(cal)])
    prob = iso.predict(model.predict_proba(X[ix(te)])[:, 1])
    metrics = {"test": classification_metrics(y[ix(te)], prob, APPROVAL_THRESHOLD), "rows": {"train": len(fit), "calibration": len(cal), "test": len(te)}}
    test_frame = frame.loc[te].assign(pred_prob=prob)
    return model, iso, metrics, test_frame


def train_pd(frame: pd.DataFrame):
    X, _ = base_matrix(frame)
    y = frame["defaulted"].to_numpy()
    pos = {k: i for i, k in enumerate(frame.index)}
    fit, cal, te = split3(frame, "defaulted")
    ix = lambda idx: [pos[i] for i in idx]  # noqa: E731
    prep = LinearPrep().fit(X[ix(fit)])
    model = LogisticRegression(C=1.0, max_iter=2000, class_weight="balanced").fit(prep.transform(X[ix(fit)]), y[ix(fit)])
    iso = fit_isotonic(model.predict_proba(prep.transform(X[ix(cal)]))[:, 1], y[ix(cal)])
    prob = iso.predict(model.predict_proba(prep.transform(X[ix(te)]))[:, 1])
    metrics = {"test": classification_metrics(y[ix(te)], prob, 0.5), "rows": {"train": len(fit), "calibration": len(cal), "test": len(te)}}
    test_frame = frame.loc[te].assign(pred_prob=prob)
    return model, prep, iso, metrics, test_frame


def train_regressor(frame: pd.DataFrame, target: str):
    X, _ = base_matrix(frame)
    y = frame[target].to_numpy()
    tr, te = train_test_split(np.arange(len(frame)), test_size=0.2, random_state=SEED)
    model = xgb.XGBRegressor(
        n_estimators=300, max_depth=5, learning_rate=0.08, subsample=0.9, colsample_bytree=0.9,
        tree_method="hist", random_state=SEED, n_jobs=4,
    ).fit(X[tr], y[tr])
    pred = model.predict(X[te])
    return model, {"test": regression_metrics(y[te], pred), "rows": {"train": len(tr), "test": len(te)}}, (tr, te)


def safe_amount_check(model, frame: pd.DataFrame, te) -> dict:
    """Turn predicted EMI shares back into rupee amounts (as the app does) and compare."""
    test = frame.iloc[te]
    X, _ = base_matrix(test)
    ratio = np.clip(model.predict(X), 0, None)
    income = test["monthly_income"] + test["other_income"].fillna(0)
    per_rupee = emi(np.ones(len(test)), test["rate"].to_numpy(), test["tenure_months"].to_numpy())
    predicted = ratio * income / per_rupee
    return regression_metrics(test["safe_amount"], predicted) | {
        "median_abs_pct_error": round(float(np.median(np.abs(predicted - test["safe_amount"]) / test["safe_amount"].clip(lower=1000))), 4)
    }


def train_anomaly(df: pd.DataFrame) -> dict:
    X = df[ANOMALY_FEATURES].astype(float)
    med = X.median()
    mad = (X - med).abs().median().replace(0, np.nan).fillna((X - med).abs().mean()).replace(0, 1.0)
    z = ((X.fillna(med) - med) / (1.4826 * mad)).abs()
    score = np.sort(z.to_numpy(), axis=1)[:, -3:].mean(axis=1)
    return {
        "features": ANOMALY_FEATURES,
        "medians": [round(float(v), 6) for v in med],
        "scales": [round(float(1.4826 * v), 6) for v in mad],
        "threshold": round(float(np.quantile(score, 0.995)), 6),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--data", default="synthetic", choices=["synthetic", "lendingclub", "homecredit", "kaggle"])
    parser.add_argument("--rows", type=int, default=40_000)
    args = parser.parse_args()
    started = time.time()

    df, source = datasets.load(args.data, rows=args.rows, seed=SEED)
    version = f"{datetime.now(UTC):%Y.%m.%d}-{source}-json"
    out = ROOT / "models" / version
    out.mkdir(parents=True, exist_ok=True)
    print(f"Training {version} on {len(df):,} rows")

    sources: dict[str, str] = {}
    frame_a, sources["approval"] = datasets.frame_for(df, "approved")
    approval, approval_iso, approval_metrics, approval_test = train_approval(frame_a)
    print("  approval", approval_metrics["test"]["roc_auc"])
    frame_p, sources["default_risk"] = datasets.frame_for(df, "defaulted")
    pd_model, pd_prep, pd_iso, pd_metrics, pd_test = train_pd(frame_p)
    print("  default risk", pd_metrics["test"]["roc_auc"])
    frame_s, sources["safe_amount"] = datasets.frame_for(df, "safe_emi_ratio")
    safe, safe_metrics, (_, safe_te) = train_regressor(frame_s, "safe_emi_ratio")
    safe_metrics["amount_space"] = safe_amount_check(safe, frame_s, safe_te)
    print("  safe amount r2", safe_metrics["test"]["r2"], "rupees r2", safe_metrics["amount_space"]["r2"])
    frame_r, sources["rate"] = datasets.frame_for(df, "rate")
    rate, rate_metrics, _ = train_regressor(frame_r, "rate")
    print("  rate r2", rate_metrics["test"]["r2"])
    anomaly = train_anomaly(df[df["_synthetic"]])
    fairness = fairness_audit(approval_test, pd_test, approval_threshold=APPROVAL_THRESHOLD)

    _, names = base_matrix(frame_a.head(1))
    bundle = {
        "version": version,
        "trained_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "data_source": source,
        "task_data_sources": sources,
        "excluded_protected_attributes": ["gender", "age", "religion", "caste"],
        "schema": {"numeric": NUMERIC, "raw_numeric": RAW_NUMERIC, "derived": DERIVED, "categories": CATEGORIES, "vector": names},
        "approval_threshold": APPROVAL_THRESHOLD,
        "risk_bands": {"low_below": 0.05, "high_from": 0.15},
        "approval": export_xgb(approval) | {"calibration": export_isotonic(approval_iso)},
        "default_risk": {
            "kind": "logistic",
            "medians": [round(float(v), 8) for v in pd_prep.medians],
            "indicator_cols": pd_prep.indicator_cols,
            "means": [round(float(v), 10) for v in pd_prep.means],
            "stds": [round(float(v), 10) for v in pd_prep.stds],
            "coef": [round(float(v), 10) for v in pd_model.coef_[0]],
            "intercept": round(float(pd_model.intercept_[0]), 10),
            "calibration": export_isotonic(pd_iso),
        },
        "safe_amount": export_xgb(safe),
        "rate": export_xgb(rate),
        "anomaly": anomaly,
    }
    model_dir = REPO / "lib/ml/models"
    model_dir.mkdir(parents=True, exist_ok=True)
    (model_dir / "current.json").write_text(json.dumps(bundle, separators=(",", ":")))

    # Parity cases: Node must reproduce these numbers.
    sample = frame_a.sample(40, random_state=7)
    X, _ = base_matrix(sample)
    contribs = approval.get_booster().predict(xgb.DMatrix(X), pred_contribs=True)
    cases = []
    for i, (_, row) in enumerate(sample.iterrows()):
        raw = {c: (None if pd.isna(row[c]) else (row[c] if isinstance(row[c], str) else float(row[c]))) for c in RAW_COLUMNS}
        cases.append({
            "input": raw,
            "approval_raw": float(approval.predict_proba(X[i:i + 1])[:, 1][0]),
            "approval": float(approval_iso.predict(approval.predict_proba(X[i:i + 1])[:, 1])[0]),
            "approval_shap": [float(v) for v in contribs[i][:-1]],
            "approval_shap_bias": float(contribs[i][-1]),
            "default_risk": float(pd_iso.predict(pd_model.predict_proba(pd_prep.transform(X[i:i + 1]))[:, 1])[0]),
            "safe_ratio": float(safe.predict(X[i:i + 1])[0]),
            "rate": float(rate.predict(X[i:i + 1])[0]),
        })
    parity_dir = REPO / "test/fixtures/ml"
    parity_dir.mkdir(parents=True, exist_ok=True)
    (parity_dir / "parity.json").write_text(json.dumps({"version": version, "cases": cases}, indent=0))

    metrics = {
        "version": version,
        "data_source": source,
        "approval": approval_metrics,
        "default_risk": pd_metrics,
        "safe_amount": safe_metrics,
        "rate": rate_metrics,
        "anomaly": {"threshold": anomaly["threshold"]},
        "fairness": fairness["summary"],
        "training_seconds": round(time.time() - started, 1),
    }
    (out / "metrics.json").write_text(json.dumps(metrics, indent=2))
    (out / "fairness.json").write_text(json.dumps(fairness, indent=2))
    # A copy the web app reads for its model-monitoring page.
    (model_dir / "report.json").write_text(json.dumps({"metrics": metrics, "fairness": fairness}, indent=1))
    write_cards(out, bundle, metrics, fairness)
    (ROOT / "models" / "CURRENT").write_text(version + "\n")
    print(f"Done in {time.time() - started:.0f}s -> lib/ml/models/current.json ({(model_dir / 'current.json').stat().st_size // 1024} KB)")


def write_cards(out: Path, bundle: dict, metrics: dict, fairness: dict) -> None:
    def pct(v):
        return f"{v:.3f}"

    a, p, s, r = metrics["approval"]["test"], metrics["default_risk"]["test"], metrics["safe_amount"], metrics["rate"]["test"]
    rows = [
        "| Model | Family | Held-out result |",
        "|---|---|---|",
        f"| Approval | XGBoost + isotonic calibration | ROC-AUC {pct(a['roc_auc'])}, PR-AUC {pct(a['pr_auc'])}, KS {pct(a['ks'])}, Brier {pct(a['brier'])} |",
        f"| Default risk (PD) | Logistic regression + isotonic calibration | ROC-AUC {pct(p['roc_auc'])}, KS {pct(p['ks'])}, Brier {pct(p['brier'])} |",
        f"| Safe amount | XGBoost on safe EMI share | R² {pct(s['test']['r2'])} on the share; R² {pct(s['amount_space']['r2'])} in rupees, median error {s['amount_space']['median_abs_pct_error'] * 100:.1f}% |",
        f"| Rate | XGBoost | R² {pct(r['r2'])}, MAE {r['mae']:.2f} percentage points |",
        f"| Anomaly | Robust z-scores (top-3 mean) | threshold {bundle['anomaly']['threshold']} (99.5th percentile) |",
    ]
    fair = [f"| {k} | {v['demographic_parity_ratio']} | {v['demographic_parity_difference']} | {v['equalized_odds_difference']} | {'yes' if v['needs_investigation'] else 'no'} |" for k, v in fairness["summary"].items()]
    text = f"""# LoanScope models {bundle['version']}

Trained {bundle['trained_at']} on **{bundle['data_source']}** data. These numbers come from synthetic data and do not show real-world accuracy.

{chr(10).join(rows)}

Inputs: {len(bundle['schema']['vector'])} model features (income, expenses, EMIs, credit-report features, the loan asked for, product family). Protected attributes ({', '.join(bundle['excluded_protected_attributes'])}) are never inputs.

## Fairness audit (approval at {APPROVAL_THRESHOLD:.0%})

| Group | Parity ratio | Parity difference | Equalised odds difference | Needs investigation |
|---|---|---|---|---|
{chr(10).join(fair)}

A parity ratio below 0.8 or a difference above 0.1 needs investigation. Religion and caste are not in the data and cannot be audited.

## Limits

- Synthetic training data; retrain on real data (training/DATA.md) before relying on the numbers.
- Explanations are exact TreeSHAP values of the approval model, summed back to the original features.
- Indicative only: the lender makes the decision.
"""
    (out / "MODEL_CARD.md").write_text(text)


if __name__ == "__main__":
    main()
