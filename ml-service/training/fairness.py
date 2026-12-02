"""Fairness audit with Fairlearn (PRD §12 #14, §13).

Gender and age are NOT model inputs. This audit checks whether the models'
outcomes still differ across those groups (for example through features that
correlate with them, such as income or employment type).

Reported for the approval model at the decision threshold:
  * selection rate, true positive rate and false positive rate per group
  * demographic parity difference and ratio (gap in approval rates)
  * equalised odds difference (largest gap in TPR or FPR)
And for the default-risk model: predicted vs actual default rate per group
(a calibration check: is risk over- or under-stated for any group?).

Rule of thumb used in the report: a demographic parity ratio below 0.8
(the "four-fifths rule") or a difference above 0.1 needs investigation.
"""

import numpy as np
import pandas as pd
from fairlearn.metrics import (
    MetricFrame,
    demographic_parity_difference,
    demographic_parity_ratio,
    equalized_odds_difference,
    false_positive_rate,
    selection_rate,
    true_positive_rate,
)

AGE_BINS = [0, 30, 45, 60, 200]
AGE_LABELS = ["21–30", "31–45", "46–60", "60+"]


def age_group(age: pd.Series) -> pd.Series:
    return pd.cut(age, bins=AGE_BINS, labels=AGE_LABELS, right=True).astype(str)


def _round(d: dict) -> dict:
    return {k: (round(float(v), 4) if isinstance(v, int | float | np.floating) else v) for k, v in d.items()}


def _audit_approval(frame: pd.DataFrame, attr: pd.Series, threshold: float) -> dict:
    y_true = frame["approved"].astype(int)
    y_pred = (frame["pred_prob"] >= threshold).astype(int)
    mf = MetricFrame(
        metrics={
            "selection_rate": selection_rate,
            "true_positive_rate": true_positive_rate,
            "false_positive_rate": false_positive_rate,
        },
        y_true=y_true,
        y_pred=y_pred,
        sensitive_features=attr,
    )
    by_group = {str(g): _round(row.to_dict()) for g, row in mf.by_group.iterrows()}
    counts = attr.value_counts().to_dict()
    for g in by_group:
        by_group[g]["count"] = int(counts.get(g, 0))
    return {
        "by_group": by_group,
        "demographic_parity_difference": round(
            float(demographic_parity_difference(y_true, y_pred, sensitive_features=attr)), 4
        ),
        "demographic_parity_ratio": round(float(demographic_parity_ratio(y_true, y_pred, sensitive_features=attr)), 4),
        "equalized_odds_difference": round(
            float(equalized_odds_difference(y_true, y_pred, sensitive_features=attr)), 4
        ),
    }


def _audit_pd(frame: pd.DataFrame, attr: pd.Series) -> dict:
    grouped = frame.assign(_g=attr.values).groupby("_g")
    return {
        str(g): {
            "predicted_default_rate": round(float(d["pred_prob"].mean()), 4),
            "actual_default_rate": round(float(d["defaulted"].mean()), 4),
            "count": int(len(d)),
        }
        for g, d in grouped
    }


def fairness_audit(approval_test: pd.DataFrame, pd_test: pd.DataFrame, approval_threshold: float) -> dict:
    result: dict = {"approval": {}, "default_risk": {}, "summary": {}}
    for name, getter in (("gender", lambda f: f["gender"].astype(str)), ("age_group", lambda f: age_group(f["age"]))):
        if name == "gender" and ("gender" not in approval_test or approval_test["gender"].isna().all()):
            continue
        if name == "age_group" and ("age" not in approval_test or approval_test["age"].isna().all()):
            continue
        a = approval_test.dropna(subset=["gender" if name == "gender" else "age"])
        audit = _audit_approval(a, getter(a), approval_threshold)
        result["approval"][name] = audit
        p = pd_test.dropna(subset=["gender" if name == "gender" else "age"])
        result["default_risk"][name] = _audit_pd(p, getter(p))
        flagged = audit["demographic_parity_ratio"] < 0.8 or audit["demographic_parity_difference"] > 0.1
        result["summary"][name] = {
            "demographic_parity_difference": audit["demographic_parity_difference"],
            "demographic_parity_ratio": audit["demographic_parity_ratio"],
            "equalized_odds_difference": audit["equalized_odds_difference"],
            "needs_investigation": bool(flagged),
        }
    return result
