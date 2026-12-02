"""Predictions, SHAP explanations and counterfactuals (PRD §7 steps 2 and 4).

One request can assess many products for the same person, because the
eligibility dashboard evaluates the whole catalogue at once.
"""

from __future__ import annotations

import logging
import os
import time
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FuturesTimeout
from typing import Literal

import numpy as np
import pandas as pd
from pydantic import BaseModel, Field

from .registry import ModelSet, get_models
from .schema import ACTIONABLE, LABELS, RAW_COLUMNS, emi, to_frame

log = logging.getLogger("loanscope.predict")
# DiCE prints progress bars through tqdm; keep service logs clean.
os.environ.setdefault("TQDM_DISABLE", "1")

APPROVAL_TARGET = 0.60
# Never show certainty: calibrated probabilities are reported within [2%, 98%].
PROB_FLOOR, PROB_CEIL = 0.02, 0.98
# Product attributes are not about the person, so they are left out of user-facing factors.
NOT_PERSONAL = {"base_rate", "product_family", "secured"}
LOW_PD, HIGH_PD = 0.05, 0.15
DICE_BUDGET_SECONDS = 0.8
_dice_pool = ThreadPoolExecutor(max_workers=2)


# ---------------------------------------------------------------------------
# Request / response
# ---------------------------------------------------------------------------
class ApplicantInput(BaseModel):
    monthly_income: float = Field(ge=0)
    other_income: float = Field(0, ge=0)
    monthly_expenses: float | None = Field(None, ge=0)
    existing_emi: float | None = Field(None, ge=0, description="Defaults to the report's total_existing_emi")
    dependants: int = Field(0, ge=0, le=20)
    years_in_job: float = Field(0, ge=0, le=60)
    employment_type: str
    residence_type: str = "rented"


class ProductInput(BaseModel):
    slug: str
    family: Literal["personal", "business", "home", "lap", "vehicle", "two_wheeler", "gold", "education", "micro"]
    min_amount: float = Field(ge=0)
    max_amount: float = Field(gt=0)
    min_tenure_months: int = Field(ge=1)
    max_tenure_months: int = Field(ge=1)
    base_rate_min: float = Field(gt=0)
    base_rate_max: float = Field(gt=0)
    max_foir: float = Field(gt=0, le=1)
    secured: bool = False
    requested_amount: float | None = Field(None, gt=0)
    requested_tenure_months: int | None = Field(None, ge=1)


class PredictRequest(BaseModel):
    applicant: ApplicantInput
    report_features: dict[str, float | int | bool | None]
    products: list[ProductInput] = Field(min_length=1, max_length=80)
    explain: bool = True
    counterfactuals: bool = True


class Factor(BaseModel):
    feature: str
    label: str
    value: float | str | None
    impact: float


class Change(BaseModel):
    feature: str
    label: str
    from_value: float | None
    to_value: float


class Counterfactual(BaseModel):
    changes: list[Change]
    approval_prob: float
    source: Literal["search", "dice"]


class ProductPrediction(BaseModel):
    slug: str
    approval_prob: float
    default_prob: float
    risk_band: Literal["low", "medium", "high"]
    requested_amount: float
    requested_tenure_months: int
    max_safe_amount: float
    recommended_amount: float
    recommended_tenure: int
    predicted_rate: float
    new_emi: float
    foir_after: float
    shap: dict[str, list[Factor]] = Field(default_factory=lambda: {"positive": [], "negative": []})
    counterfactuals: list[Counterfactual] = Field(default_factory=list)


class PredictResponse(BaseModel):
    model_version: str
    predictions: list[ProductPrediction]
    latency_ms: int


# ---------------------------------------------------------------------------
# Building rows
# ---------------------------------------------------------------------------
TYPICAL_MONTHS = {
    "personal": 8,
    "business": 12,
    "home": 60,
    "lap": 40,
    "vehicle": 12,
    "two_wheeler": 2,
    "gold": 3,
    "education": 15,
    "micro": 2,
}
TYPICAL_TENURE = {"home": 240, "lap": 120, "education": 84, "vehicle": 60, "two_wheeler": 24, "gold": 12, "micro": 12}


def _clamp(x: float, lo: float, hi: float) -> float:
    return float(min(max(x, lo), hi))


def default_request(a: ApplicantInput, p: ProductInput) -> tuple[float, int]:
    """When the user has not asked for a specific amount yet, assess a typical one."""
    income = a.monthly_income + a.other_income
    amount = p.requested_amount or _clamp(round(income * TYPICAL_MONTHS[p.family], -3), p.min_amount, p.max_amount)
    tenure = p.requested_tenure_months or int(
        _clamp(TYPICAL_TENURE.get(p.family, 60), p.min_tenure_months, p.max_tenure_months)
    )
    return float(amount), int(tenure)


def build_row(a: ApplicantInput, f: dict, p: ProductInput, amount: float, tenure: int) -> dict:
    existing = a.existing_emi if a.existing_emi is not None else float(f.get("total_existing_emi") or 0)
    return {
        "monthly_income": a.monthly_income,
        "other_income": a.other_income,
        "monthly_expenses": a.monthly_expenses if a.monthly_expenses is not None else a.monthly_income * 0.42,
        "existing_emi": existing,
        "dependants": a.dependants,
        "years_in_job": a.years_in_job,
        "credit_score": f.get("credit_score"),
        "credit_utilisation": f.get("credit_utilisation"),
        "active_accounts": f.get("active_accounts", 0),
        "total_outstanding": f.get("total_outstanding", 0),
        "dpd_30_plus_12m": f.get("dpd_30_plus_12m", 0),
        "dpd_30_plus_24m": f.get("dpd_30_plus_24m", 0),
        "max_dpd_24m": f.get("max_dpd_24m", 0),
        "dpd_90_plus_24m": f.get("dpd_90_plus_24m", 0),
        "written_off_count": f.get("written_off_count", 0),
        "settled_count": f.get("settled_count", 0),
        "enquiries_6m": f.get("enquiries_6m", 0),
        "enquiries_12m": f.get("enquiries_12m", 0),
        "credit_age_months": f.get("credit_age_months", 0),
        "secured_share": f.get("secured_share", 0),
        "recent_delinquency": float(bool(f.get("recent_delinquency"))),
        "requested_amount": amount,
        "tenure_months": tenure,
        "base_rate": p.base_rate_min,
        "secured": float(p.secured),
        "employment_type": a.employment_type,
        "residence_type": a.residence_type,
        "product_family": p.family,
    }


def risk_band(pd_prob: float) -> Literal["low", "medium", "high"]:
    if pd_prob < LOW_PD:
        return "low"
    return "medium" if pd_prob < HIGH_PD else "high"


def principal_from_emi(monthly: float, rate_pct: float, months: int) -> float:
    if monthly <= 0:
        return 0.0
    per_rupee = float(emi(np.array([1.0]), np.array([rate_pct]), np.array([months]))[0])
    return monthly / per_rupee


# ---------------------------------------------------------------------------
# SHAP
# ---------------------------------------------------------------------------
def _explainer(models: ModelSet):
    if "approval" not in models.explainers:
        import shap

        base = models.approval["base"]
        estimator = base.named_steps["model"]
        if models.approval["family"] in ("logistic_regression",):
            background = base.named_steps["prep"].transform(models.dice_sample[RAW_COLUMNS].head(200))
            models.explainers["approval"] = shap.LinearExplainer(estimator, background)
        else:
            models.explainers["approval"] = shap.TreeExplainer(estimator)
    return models.explainers["approval"]


def _original_feature(name: str, categorical: list[str]) -> str:
    if name.startswith("missingindicator_"):
        return name.removeprefix("missingindicator_")
    for c in categorical:
        if name.startswith(c + "_"):
            return c
    return name


def explain(models: ModelSet, frame: pd.DataFrame, top: int = 5) -> list[dict[str, list[Factor]]]:
    base = models.approval["base"]
    prep = base.named_steps["prep"]
    X = prep.transform(frame)
    names = list(prep.get_feature_names_out())
    values = _explainer(models).shap_values(X)
    values = np.asarray(values)
    if values.ndim == 3:  # (rows, features, classes) for some tree models
        values = values[:, :, 1]
    derived = prep.named_steps["derive"].transform(frame)
    categorical = ["employment_type", "residence_type", "product_family"]
    out = []
    for i in range(len(frame)):
        totals: dict[str, float] = {}
        for name, v in zip(names, values[i], strict=True):
            key = _original_feature(name, categorical)
            totals[key] = totals.get(key, 0.0) + float(v)
        factors = []
        for key, impact in totals.items():
            if key in NOT_PERSONAL:
                continue
            raw = derived.iloc[i].get(key)
            value = (
                None
                if raw is None or (isinstance(raw, float) and np.isnan(raw))
                else (raw if isinstance(raw, str) else round(float(raw), 4))
            )
            factors.append(Factor(feature=key, label=LABELS.get(key, key), value=value, impact=round(impact, 4)))
        positive = sorted([f for f in factors if f.impact > 0], key=lambda f: -f.impact)[:top]
        negative = sorted([f for f in factors if f.impact < 0], key=lambda f: f.impact)[:top]
        out.append({"positive": positive, "negative": negative})
    return out


# ---------------------------------------------------------------------------
# Counterfactuals
# ---------------------------------------------------------------------------
def _approval(models: ModelSet, rows: list[dict]) -> np.ndarray:
    return models.approval["calibrated"].predict_proba(to_frame(rows))[:, 1]


def search_counterfactuals(models: ModelSet, row: dict, p: ProductInput, limit: int = 3) -> list[Counterfactual]:
    """Fast, explainable search over one or two actionable changes at a time.

    Each candidate is a realistic action: borrow less, take longer, bring card
    use under 30%, close some existing EMIs, or wait out recent applications.
    """
    candidates: list[tuple[list[Change], dict]] = []

    def add(changes: list[Change]) -> None:
        new = dict(row)
        for c in changes:
            new[c.feature] = c.to_value
        candidates.append((changes, new))

    amount, tenure = float(row["requested_amount"]), int(row["tenure_months"])
    for share in (0.85, 0.7, 0.55, 0.4, 0.25):
        target = round(max(p.min_amount, amount * share), -3)
        if target < amount:
            add(
                [
                    Change(
                        feature="requested_amount", label=LABELS["requested_amount"], from_value=amount, to_value=target
                    )
                ]
            )
    for t in sorted(
        {
            p.max_tenure_months,
            min(p.max_tenure_months, tenure + 12),
            min(p.max_tenure_months, tenure + 24),
            min(p.max_tenure_months, tenure + 48),
        }
    ):
        if t > tenure:
            add([Change(feature="tenure_months", label=LABELS["tenure_months"], from_value=tenure, to_value=t)])
    util = row.get("credit_utilisation")
    if util is not None and not np.isnan(util) and util > 0.3:
        add([Change(feature="credit_utilisation", label=LABELS["credit_utilisation"], from_value=util, to_value=0.3)])
    if row["existing_emi"] > 0:
        for share in (0.5, 0.0):
            add(
                [
                    Change(
                        feature="existing_emi",
                        label=LABELS["existing_emi"],
                        from_value=row["existing_emi"],
                        to_value=round(row["existing_emi"] * share),
                    )
                ]
            )
    if row["enquiries_6m"] > 0:
        add([Change(feature="enquiries_6m", label=LABELS["enquiries_6m"], from_value=row["enquiries_6m"], to_value=0)])
    # Pairs: a smaller amount combined with each other single change.
    singles = list(candidates)
    for ch_a, _ in singles:
        if ch_a[0].feature != "requested_amount":
            continue
        for ch_b, _ in singles:
            if ch_b[0].feature != "requested_amount":
                add([*ch_a, *ch_b])

    if not candidates:
        return []
    probs = _approval(models, [c[1] for c in candidates])
    winners = [
        (changes, float(prob)) for (changes, _), prob in zip(candidates, probs, strict=True) if prob >= APPROVAL_TARGET
    ]
    # Prefer fewer and smaller changes: one change before two; for amount, the largest amount that works.
    winners.sort(key=lambda w: (len(w[0]), -sum(c.to_value for c in w[0] if c.feature == "requested_amount"), -w[1]))
    seen: set[tuple[str, ...]] = set()
    # A single change that works on its own makes any combination containing it redundant.
    winning_singles = {(w[0][0].feature, w[0][0].to_value) for w in winners if len(w[0]) == 1}
    out: list[Counterfactual] = []
    for changes, prob in winners:
        key = tuple(sorted(c.feature for c in changes))
        if key in seen:
            continue
        if len(changes) > 1 and any((c.feature, c.to_value) in winning_singles for c in changes):
            continue
        seen.add(key)
        out.append(Counterfactual(changes=changes, approval_prob=round(prob, 4), source="search"))
        if len(out) == limit:
            break
    return out


def dice_counterfactuals(models: ModelSet, row: dict, p: ProductInput) -> list[Counterfactual]:
    import dice_ml

    sample = models.dice_sample.copy()
    data = dice_ml.Data(
        dataframe=sample,
        continuous_features=[
            c for c in RAW_COLUMNS if c not in ("employment_type", "residence_type", "product_family")
        ],
        outcome_name="approved",
    )
    model = dice_ml.Model(model=models.approval["calibrated"], backend="sklearn")
    query = to_frame([row])
    ranges = {
        "requested_amount": [float(p.min_amount), float(row["requested_amount"])],
        "tenure_months": [float(row["tenure_months"]), float(p.max_tenure_months)],
        "existing_emi": [0.0, float(row["existing_emi"])],
        "enquiries_6m": [0.0, float(row["enquiries_6m"])],
    }
    varying = [f for f in ACTIONABLE if f != "credit_utilisation" or not pd.isna(row.get("credit_utilisation"))]
    if "credit_utilisation" in varying:
        ranges["credit_utilisation"] = [0.0, float(row["credit_utilisation"])]
    explainer = dice_ml.Dice(data, model, method="random")
    result = explainer.generate_counterfactuals(
        query,
        total_CFs=3,
        desired_class=1,
        features_to_vary=varying,
        permitted_range=ranges,
        stopping_threshold=APPROVAL_TARGET,
        random_seed=42,
    )
    frame = result.cf_examples_list[0].final_cfs_df
    if frame is None or frame.empty:
        return []
    out = []
    for _, cf in frame.iterrows():
        changes = [
            Change(
                feature=f,
                label=LABELS[f],
                from_value=None if pd.isna(row.get(f)) else float(row[f]),
                to_value=round(float(cf[f]), 4),
            )
            for f in varying
            if not pd.isna(cf[f]) and not np.isclose(float(cf[f]), float(row[f]) if not pd.isna(row.get(f)) else -1)
        ]
        if changes:
            prob = float(_approval(models, [{**row, **{c.feature: c.to_value for c in changes}}])[0])
            if prob >= APPROVAL_TARGET:
                out.append(Counterfactual(changes=changes, approval_prob=round(prob, 4), source="dice"))
    return out


# ---------------------------------------------------------------------------
# Main entry
# ---------------------------------------------------------------------------
def predict(req: PredictRequest, use_dice: bool = True) -> PredictResponse:
    started = time.perf_counter()
    models = get_models()
    a, f = req.applicant, req.report_features
    requests = [default_request(a, p) for p in req.products]
    rows = [build_row(a, f, p, amt, ten) for p, (amt, ten) in zip(req.products, requests, strict=True)]
    frame = to_frame(rows)

    approval = np.clip(models.approval["calibrated"].predict_proba(frame)[:, 1], PROB_FLOOR, PROB_CEIL)
    default = np.clip(models.default_risk["calibrated"].predict_proba(frame)[:, 1], PROB_FLOOR, PROB_CEIL)
    raw_rate = models.rate["model"].predict(frame)
    emi_share = np.clip(models.amount["model"].predict(frame), 0, None)
    explanations = explain(models, frame) if req.explain else [None] * len(rows)
    derived = models.approval["base"].named_steps["prep"].named_steps["derive"].transform(frame)

    income = a.monthly_income + a.other_income
    out: list[ProductPrediction] = []
    for i, p in enumerate(req.products):
        row = rows[i]
        rate = round(_clamp(float(raw_rate[i]), p.base_rate_min, p.base_rate_max), 2)
        # FOIR constraint layer: the model's safe EMI, never above what the product's FOIR allows.
        foir_room = max(0.0, income * p.max_foir - row["existing_emi"])
        safe_emi = min(float(emi_share[i]) * income, foir_room)
        tenure = int(row["tenure_months"])
        max_safe = min(principal_from_emi(safe_emi, rate, tenure), p.max_amount)
        max_safe = float(np.floor(max_safe / 1000) * 1000)
        recommended = float(min(row["requested_amount"], max_safe))
        # Shortest tenure (in 6-month steps) whose EMI fits the safe EMI for the recommended amount.
        rec_tenure = p.max_tenure_months
        for t in range(p.min_tenure_months, p.max_tenure_months + 1, 6):
            if recommended > 0 and float(emi(np.array([recommended]), np.array([rate]), np.array([t]))[0]) <= safe_emi:
                rec_tenure = t
                break
        prediction = ProductPrediction(
            slug=p.slug,
            approval_prob=round(float(approval[i]), 4),
            default_prob=round(float(default[i]), 4),
            risk_band=risk_band(float(default[i])),
            requested_amount=row["requested_amount"],
            requested_tenure_months=tenure,
            max_safe_amount=max_safe,
            recommended_amount=recommended,
            recommended_tenure=int(rec_tenure),
            predicted_rate=rate,
            new_emi=round(float(derived.iloc[i]["new_emi"]), 2),
            foir_after=round(float(derived.iloc[i]["foir_after"]), 4),
        )
        if explanations[i] is not None:
            prediction.shap = explanations[i]
        if req.counterfactuals and prediction.approval_prob < APPROVAL_TARGET:
            cfs = search_counterfactuals(models, row, p)
            if use_dice and len(cfs) < 3:
                try:
                    future = _dice_pool.submit(dice_counterfactuals, models, row, p)
                    cfs += future.result(timeout=DICE_BUDGET_SECONDS)[: 3 - len(cfs)]
                except FuturesTimeout:
                    log.info("dice_timeout slug=%s", p.slug)
                except Exception:  # DiCE can fail to find any counterfactual; search results still stand
                    log.info("dice_failed slug=%s", p.slug)
            prediction.counterfactuals = cfs
        out.append(prediction)

    return PredictResponse(
        model_version=models.version, predictions=out, latency_ms=int((time.perf_counter() - started) * 1000)
    )


def warm_up() -> None:
    """Load models and build the SHAP explainer once, so the first user request is fast."""
    models = get_models()
    _explainer(models)
    sample = models.dice_sample[RAW_COLUMNS].head(2)
    models.approval["calibrated"].predict_proba(sample)
    models.default_risk["calibrated"].predict_proba(sample)
    explain(models, sample)


def anomaly_score(features: dict) -> tuple[float, float] | None:
    """Isolation Forest score for a report's features: (score, threshold); higher is more unusual."""
    try:
        models = get_models()
    except Exception:
        return None
    a = models.anomaly
    frame = pd.DataFrame([{k: (np.nan if features.get(k) is None else float(features.get(k))) for k in a["features"]}])
    score = float(-a["model"].score_samples(frame)[0])
    return round(score, 4), round(float(a["threshold"]), 4)
