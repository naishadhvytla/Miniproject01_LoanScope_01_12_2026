"""Synthetic training data in LoanScope's unified feature schema.

Used when the public datasets (Lending Club, Home Credit, Kaggle Loan
Prediction) have not been downloaded, so the whole app works end to end.
The data is generated from a hidden "creditworthiness" factor `z` that the
models never see; every observed feature and outcome depends on `z` plus
noise, the way real credit data behaves.

Outcomes:
  approved     — did a lender approve? (rules + judgement, with noise)
  defaulted    — did the borrower go 90+ days past due within 12 months?
  rate         — interest rate charged (risk-based pricing inside the band)
  safe_amount  — the largest loan that keeps EMIs comfortably affordable
  safe_emi_ratio — the share of monthly income the new EMI can safely take

Protected attributes `gender` and `age` are generated for the fairness audit
only. They have NO direct effect on any outcome, so a fair model should show
small group differences.

This is NOT real borrower data. Its limits are documented in DATA.md.
"""

import numpy as np
import pandas as pd

from app.models.schema import EMPLOYMENT_TYPES, PRODUCT_FAMILIES, RESIDENCE_TYPES, emi

# Per product family: (base_rate_min, base_rate_max, max_foir, typical amount in months of income, tenure range)
PRODUCTS = {
    "personal": (10.5, 24.0, 0.50, 8, (12, 60)),
    "business": (14.0, 26.0, 0.55, 12, (12, 60)),
    "home": (8.25, 10.75, 0.60, 60, (120, 300)),
    "lap": (9.25, 14.0, 0.60, 40, (60, 180)),
    "vehicle": (8.75, 13.0, 0.55, 12, (24, 84)),
    "two_wheeler": (10.0, 22.0, 0.55, 2, (12, 36)),
    "gold": (8.5, 18.0, 0.70, 3, (3, 24)),
    "education": (8.5, 13.5, 0.50, 15, (36, 120)),
    "micro": (18.0, 26.0, 0.50, 2, (6, 24)),
}
PRODUCT_WEIGHTS = [0.32, 0.10, 0.14, 0.05, 0.10, 0.08, 0.10, 0.06, 0.05]
SECURED = {"home", "lap", "vehicle", "two_wheeler", "gold"}

EMPLOYMENT_WEIGHTS = [0.55, 0.10, 0.20, 0.05, 0.05, 0.05]
MEDIAN_INCOME = {
    "salaried": 45_000,
    "self_employed_professional": 85_000,
    "self_employed_business": 60_000,
    "student": 6_000,
    "retired": 28_000,
    "homemaker": 9_000,
}


def sigmoid(x):
    return 1.0 / (1.0 + np.exp(-x))


def generate(n: int = 40_000, seed: int = 42) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    z = rng.normal(0, 1, n)  # hidden creditworthiness

    # Protected attributes: audit only, no direct effect on outcomes.
    gender = rng.choice(["female", "male"], n, p=[0.45, 0.55])
    age = np.clip(rng.normal(36, 10, n), 21, 70).round()

    employment = rng.choice(EMPLOYMENT_TYPES, n, p=EMPLOYMENT_WEIGHTS)
    median = np.array([MEDIAN_INCOME[e] for e in employment])
    income = np.round(median * np.exp(rng.normal(0.15 * z, 0.55, n)), -2)
    other_income = np.where(rng.random(n) < 0.2, np.round(income * rng.uniform(0.05, 0.3, n), -2), 0.0)
    expenses = np.round(income * np.clip(rng.normal(0.42, 0.12, n), 0.1, 0.9), -2)
    dependants = rng.poisson(1.3, n).clip(0, 8)
    residence = rng.choice(RESIDENCE_TYPES, n, p=[0.35, 0.40, 0.25])
    years_in_job = np.where(
        np.isin(employment, ["student", "homemaker"]), 0.0, np.clip(rng.gamma(2.2, 2.0, n) + 0.3 * z, 0, 35).round(1)
    )

    # Credit report features
    has_score = rng.random(n) < 0.88
    credit_score = np.where(has_score, np.clip(np.round(720 + 70 * z + rng.normal(0, 25, n)), 300, 900), np.nan)
    active_accounts = np.where(has_score, rng.poisson(np.clip(2.2 + 0.4 * z, 0.3, None)), 0)
    has_card = has_score & (rng.random(n) < 0.6)
    credit_utilisation = np.where(has_card, np.clip(rng.beta(2, 4, n) + 0.18 * np.clip(-z, 0, None), 0, 1.2), np.nan)
    existing_emi = np.round(
        income * np.where(active_accounts > 0, rng.beta(2, 7, n) + 0.05 * np.clip(-z, 0, None), 0), -1
    )
    total_outstanding = np.round(existing_emi * rng.uniform(15, 45, n), -2)
    late_rate = np.exp(-1.8 - 1.3 * z)
    dpd_30_12 = np.where(has_score, rng.poisson(late_rate), 0)
    dpd_30_24 = dpd_30_12 + np.where(has_score, rng.poisson(late_rate * 0.8), 0)
    dpd_90_24 = np.where(dpd_30_24 > 0, rng.binomial(dpd_30_24, np.clip(0.25 - 0.1 * z, 0.02, 0.6)), 0)
    max_dpd = np.where(
        dpd_90_24 > 0, 90 + rng.integers(0, 3, n) * 30, np.where(dpd_30_24 > 0, 30 + rng.integers(0, 2, n) * 30, 0)
    )
    written_off = (rng.random(n) < sigmoid(-5.5 - 1.6 * z)).astype(int)
    settled = (rng.random(n) < sigmoid(-4.5 - 1.2 * z)).astype(int)
    enq6 = rng.poisson(np.clip(0.9 - 0.35 * z, 0.1, None))
    enq12 = enq6 + rng.poisson(0.8, n)
    credit_age = np.where(has_score, np.clip(rng.gamma(2.5, 22, n) + 8 * z, 3, 360).round(), 0)
    secured_share = np.where(active_accounts > 0, rng.beta(1.5, 2.5, n), 0.0)
    recent_delinquency = ((dpd_30_12 > 0) & (rng.random(n) < 0.6)).astype(int)

    # The loan being asked for
    family = rng.choice(PRODUCT_FAMILIES, n, p=PRODUCT_WEIGHTS)
    rate_min = np.array([PRODUCTS[f][0] for f in family])
    rate_max = np.array([PRODUCTS[f][1] for f in family])
    max_foir = np.array([PRODUCTS[f][2] for f in family])
    typical = np.array([PRODUCTS[f][3] for f in family])
    t_lo = np.array([PRODUCTS[f][4][0] for f in family])
    t_hi = np.array([PRODUCTS[f][4][1] for f in family])
    tenure = np.round(rng.uniform(t_lo, t_hi) / 6) * 6
    tenure = np.maximum(tenure, t_lo)
    requested = np.round(income * typical * np.exp(rng.normal(0, 0.45, n)), -3).clip(10_000, None)
    secured = np.isin(family, list(SECURED)).astype(int)
    base_rate = rate_min

    # ---------------- outcomes ----------------
    total_income = income + other_income
    new_emi = emi(requested, base_rate, tenure)
    foir_after = (existing_emi + new_emi) / np.maximum(total_income, 1000)
    score_or_thin = np.where(np.isnan(credit_score), 650, credit_score)

    # Default within 12 months: driven by hidden quality, affordability and history.
    pd_logit = (
        -3.1
        - 1.05 * z
        + 2.2 * np.clip(foir_after - 0.45, -0.3, 1.5)
        + 0.35 * dpd_30_12
        + 0.6 * written_off
        + 0.2 * enq6
        - 0.5 * secured
        + 0.15 * np.where(np.isin(employment, ["student", "homemaker"]), 1, 0)
        + rng.normal(0, 0.35, n)
    )
    defaulted = (rng.random(n) < sigmoid(pd_logit)).astype(int)

    # Lender decision: sees the observable features, not z.
    approve_logit = (
        0.018 * (score_or_thin - 690)
        - 5.0 * np.clip(foir_after - max_foir, 0, None)
        - 1.2 * np.clip(foir_after - max_foir + 0.1, 0, None)
        - 0.75 * dpd_30_12
        - 1.8 * written_off
        - 0.9 * settled
        - 0.25 * np.clip(enq6 - 2, 0, None)
        + 0.5 * secured
        + 0.12 * np.log1p(credit_age / 12)
        - 0.6 * np.isnan(credit_score) * (1 - secured)
        + 0.6
        + rng.normal(0, 0.6, n)
    )
    approved = (approve_logit > 0).astype(int)

    # Risk-based pricing inside the product's band.
    risk = sigmoid(-0.02 * (score_or_thin - 700) + 0.6 * dpd_30_12 + 1.5 * (foir_after - 0.4) + rng.normal(0, 0.3, n))
    rate = np.round(rate_min + (rate_max - rate_min) * np.clip(risk, 0, 1), 2)

    # Safe amount: the loan at which all EMIs reach a risk-adjusted FOIR limit.
    risk_factor = np.clip(1.0 - 1.6 * sigmoid(pd_logit), 0.35, 1.0)
    affordable_emi = np.clip(total_income * max_foir * risk_factor - existing_emi, 0, None)
    r = rate / 1200.0
    growth = np.power(1 + r, tenure)
    safe_amount = np.round(affordable_emi * (growth - 1) / (r * growth), -3)

    return pd.DataFrame(
        {
            "monthly_income": income,
            "other_income": other_income,
            "monthly_expenses": expenses,
            "existing_emi": existing_emi,
            "dependants": dependants.astype(float),
            "years_in_job": years_in_job,
            "credit_score": credit_score,
            "credit_utilisation": credit_utilisation.round(4),
            "active_accounts": active_accounts.astype(float),
            "total_outstanding": total_outstanding,
            "dpd_30_plus_12m": dpd_30_12.astype(float),
            "dpd_30_plus_24m": dpd_30_24.astype(float),
            "max_dpd_24m": max_dpd.astype(float),
            "dpd_90_plus_24m": dpd_90_24.astype(float),
            "written_off_count": written_off.astype(float),
            "settled_count": settled.astype(float),
            "enquiries_6m": enq6.astype(float),
            "enquiries_12m": enq12.astype(float),
            "credit_age_months": credit_age,
            "secured_share": secured_share.round(4),
            "recent_delinquency": recent_delinquency.astype(float),
            "requested_amount": requested,
            "tenure_months": tenure,
            "base_rate": base_rate,
            "secured": secured.astype(float),
            "employment_type": employment,
            "residence_type": residence,
            "product_family": family,
            # outcomes
            "approved": approved,
            "defaulted": defaulted,
            "rate": rate,
            "safe_amount": safe_amount,
            # What the safe-amount model learns: the share of income this new EMI can safely take.
            "safe_emi_ratio": np.round(affordable_emi / np.maximum(total_income, 1000), 4),
            # audit-only attributes (never model inputs)
            "gender": gender,
            "age": age,
        }
    )


if __name__ == "__main__":
    df = generate(5000)
    print(df.describe(include="all").T[["mean", "min", "max"]].head(40))
    print("approval rate", df.approved.mean().round(3), "default rate", df.defaulted.mean().round(3))
