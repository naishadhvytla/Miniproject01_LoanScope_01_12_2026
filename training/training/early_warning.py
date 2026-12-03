"""EMI-miss early-warning model (PRD §9): the chance a borrower misses the next EMI.

Real repayment histories are not available for a student project, so the
model is trained on synthetic borrower histories whose behaviour follows
published patterns (past misses, lateness and a high EMI burden predict the
next miss). The numbers are illustrative; the pipeline is what matters.

Features are all things the app knows from its own tables:

  months_on_book        instalments that have fallen due so far
  missed_ratio          share of due instalments that were missed (overdue)
  late_ratio            share of paid instalments that were paid after the due date
  avg_days_late         average days late across paid instalments (capped at 60)
  partial_count         instalments currently only partly paid
  currently_overdue     1 if any instalment is overdue right now
  emi_to_income         this loan's EMI / monthly income
  default_prob          default risk from the eligibility model at application
  days_since_payment    days since the last payment (capped at 120)

No protected attributes are used. Model: standardised logistic regression
(small, explainable: each feature's contribution is coef * z).

    .venv/bin/python -m training.early_warning --rows 30000
"""

from __future__ import annotations

import argparse
import json
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, roc_auc_score
from sklearn.model_selection import train_test_split

FEATURES = [
    "months_on_book",
    "missed_ratio",
    "late_ratio",
    "avg_days_late",
    "partial_count",
    "currently_overdue",
    "emi_to_income",
    "default_prob",
    "days_since_payment",
]
ROOT = Path(__file__).resolve().parents[2]


def synthesise(n: int, seed: int = 7) -> tuple[np.ndarray, np.ndarray]:
    rng = np.random.default_rng(seed)
    # A hidden "financial stress" level drives both history and the next payment.
    stress = rng.beta(1.6, 5.0, n)
    months = rng.integers(1, 61, n)
    default_prob = np.clip(0.02 + 0.5 * stress + rng.normal(0, 0.04, n), 0.005, 0.95)
    emi_to_income = np.clip(0.12 + 0.45 * stress + rng.normal(0, 0.07, n), 0.03, 0.9)
    missed = rng.binomial(months, np.clip(stress * 0.35, 0, 1))
    missed_ratio = missed / months
    paid = np.maximum(months - missed, 0)
    late = rng.binomial(paid, np.clip(0.05 + stress * 0.6, 0, 1))
    late_ratio = np.where(paid > 0, late / np.maximum(paid, 1), 0.0)
    avg_days_late = np.clip(late_ratio * rng.gamma(2.0, 6.0 + 20 * stress), 0, 60)
    partial = rng.binomial(2, np.clip(stress * 0.3, 0, 1))
    overdue = (rng.random(n) < np.clip(stress * 0.5 + missed_ratio, 0, 1)).astype(float) * (missed > 0)
    days_since = np.clip(rng.gamma(2.0, 8.0, n) + 25 * overdue + 40 * stress, 0, 120)

    logit = (
        -3.2
        + 3.0 * missed_ratio
        + 1.6 * late_ratio
        + 0.03 * avg_days_late
        + 0.45 * partial
        + 1.3 * overdue
        + 2.2 * (emi_to_income - 0.35)
        + 2.5 * default_prob
        + 0.012 * days_since
        - 0.01 * months
        + rng.normal(0, 0.6, n)
    )
    y = (rng.random(n) < 1 / (1 + np.exp(-logit))).astype(int)
    X = np.column_stack([months, missed_ratio, late_ratio, avg_days_late, partial, overdue, emi_to_income, default_prob, days_since]).astype(float)
    return X, y


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--rows", type=int, default=30000)
    args = parser.parse_args()

    X, y = synthesise(args.rows)
    X_tr, X_te, y_tr, y_te = train_test_split(X, y, test_size=0.25, stratify=y, random_state=7)
    mean = X_tr.mean(axis=0)
    scale = X_tr.std(axis=0)
    scale[scale == 0] = 1.0
    model = LogisticRegression(max_iter=2000, class_weight="balanced")
    model.fit((X_tr - mean) / scale, y_tr)

    # class_weight shifts the intercept; refit it so probabilities stay calibrated.
    z_tr = ((X_tr - mean) / scale) @ model.coef_[0]
    lo, hi = -10.0, 10.0
    for _ in range(80):
        mid = (lo + hi) / 2
        if (1 / (1 + np.exp(-(z_tr + mid)))).mean() > y_tr.mean():
            hi = mid
        else:
            lo = mid
    intercept = (lo + hi) / 2

    p_te = 1 / (1 + np.exp(-(((X_te - mean) / scale) @ model.coef_[0] + intercept)))
    metrics = {
        "rows": int(args.rows),
        "positive_rate": round(float(y.mean()), 4),
        "roc_auc": round(float(roc_auc_score(y_te, p_te)), 4),
        "brier": round(float(brier_score_loss(y_te, p_te)), 4),
    }
    version = f"{datetime.now(UTC):%Y.%m.%d}-ew-synthetic"
    out = {
        "version": version,
        "features": FEATURES,
        "mean": [round(float(v), 6) for v in mean],
        "scale": [round(float(v), 6) for v in scale],
        "coef": [round(float(v), 6) for v in model.coef_[0]],
        "intercept": round(float(intercept), 6),
        "bands": {"medium": 0.15, "high": 0.35},
        "metrics": metrics,
    }
    path = ROOT / "lib/ml/models/early-warning.json"
    path.write_text(json.dumps(out, indent=2) + "\n")

    # Parity cases for the Node implementation.
    cases = [{"x": [round(float(v), 6) for v in X_te[i]], "p": round(float(p_te[i]), 6)} for i in range(20)]
    (ROOT / "test/fixtures/ml/early-warning-parity.json").write_text(json.dumps(cases, indent=2) + "\n")

    card_dir = ROOT / "training/models" / version
    card_dir.mkdir(parents=True, exist_ok=True)
    (card_dir / "metrics.json").write_text(json.dumps(metrics, indent=2) + "\n")
    (card_dir / "MODEL_CARD.md").write_text(
        f"""# Model card: EMI-miss early warning ({version})

**Purpose.** Estimate the chance that a borrower misses their next EMI, so LoanScope can nudge
them early and suggest restructuring options. It never changes a loan by itself.

**Model.** Logistic regression on standardised features, intercept recalibrated to the base rate.

**Data.** {args.rows:,} synthetic borrower histories (see `training/training/early_warning.py`).
No real personal data. Results describe the synthetic data only and are not evidence of
real-world accuracy.

**Features.** {", ".join(FEATURES)}. No protected attributes (gender, age, religion, caste).

**Held-out metrics.** ROC-AUC {metrics['roc_auc']}, Brier score {metrics['brier']},
positive rate {metrics['positive_rate']}.

**Bands.** low < 15%, medium 15–35%, high ≥ 35%.

**Limits.** Trained on simulated behaviour; retrain on real, consented repayment data before any
real use, and re-run a fairness audit then.
"""
    )
    print(json.dumps({"version": version, **metrics}))


if __name__ == "__main__":
    main()
