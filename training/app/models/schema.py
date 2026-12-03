"""The unified feature schema shared by training and prediction (PRD §13).

Every model sees exactly these columns. They come from three places:
  * the profile (income, expenses, employment, ...),
  * the credit report's derived features (app/features.py),
  * the loan being considered (product family, amount, tenure, base rate).

Protected attributes (gender, age, religion, caste) are deliberately NOT here.
They are used only by the fairness audit, never as model inputs.

Ratios that depend on the loan request (new EMI, FOIR after the loan,
loan-to-income) are computed INSIDE the model pipeline by `DerivedFeatures`,
so counterfactuals that change the amount or tenure stay consistent.
"""

import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator, TransformerMixin

RAW_NUMERIC = [
    "monthly_income",
    "other_income",
    "monthly_expenses",
    "existing_emi",
    "dependants",
    "years_in_job",
    "credit_score",  # NaN when the report has no score (thin file)
    "credit_utilisation",  # NaN when there is no open credit card
    "active_accounts",
    "total_outstanding",
    "dpd_30_plus_12m",
    "dpd_30_plus_24m",
    "max_dpd_24m",
    "dpd_90_plus_24m",
    "written_off_count",
    "settled_count",
    "enquiries_6m",
    "enquiries_12m",
    "credit_age_months",
    "secured_share",
    "recent_delinquency",
    "requested_amount",
    "tenure_months",
    "base_rate",
    "secured",
]
CATEGORICAL = ["employment_type", "residence_type", "product_family"]
DERIVED = ["new_emi", "foir_after", "loan_to_income"]
RAW_COLUMNS = RAW_NUMERIC + CATEGORICAL
MODEL_NUMERIC = RAW_NUMERIC + DERIVED

EMPLOYMENT_TYPES = [
    "salaried",
    "self_employed_professional",
    "self_employed_business",
    "student",
    "retired",
    "homemaker",
]
RESIDENCE_TYPES = ["owned", "rented", "family"]
PRODUCT_FAMILIES = ["personal", "business", "home", "lap", "vehicle", "two_wheeler", "gold", "education", "micro"]

# Features a borrower can realistically change. Counterfactuals only touch these
# (never income history, age, gender or other protected or fixed attributes).
ACTIONABLE = ["requested_amount", "tenure_months", "existing_emi", "credit_utilisation", "enquiries_6m"]

# Plain-language names for explanations (PRD §7 step 4).
LABELS: dict[str, str] = {
    "monthly_income": "Monthly income",
    "other_income": "Other income",
    "monthly_expenses": "Monthly expenses",
    "existing_emi": "EMIs you already pay",
    "dependants": "Dependants",
    "years_in_job": "Years in current job or business",
    "credit_score": "Credit score",
    "credit_utilisation": "Credit card usage",
    "active_accounts": "Open loan and card accounts",
    "total_outstanding": "Total amount owed",
    "dpd_30_plus_12m": "Late payments (30+ days) in the last year",
    "dpd_30_plus_24m": "Late payments (30+ days) in the last 2 years",
    "max_dpd_24m": "Longest payment delay in the last 2 years",
    "dpd_90_plus_24m": "Serious delays (90+ days)",
    "written_off_count": "Written-off accounts",
    "settled_count": "Settled accounts",
    "enquiries_6m": "Loan applications in the last 6 months",
    "enquiries_12m": "Loan applications in the last year",
    "credit_age_months": "Length of credit history",
    "secured_share": "Share of secured loans",
    "recent_delinquency": "A late payment in the last 6 months",
    "requested_amount": "Loan amount asked for",
    "tenure_months": "Loan tenure",
    "base_rate": "Product's base interest rate",
    "secured": "Loan backed by collateral",
    "new_emi": "EMI of this loan",
    "foir_after": "All EMIs as a share of income (with this loan)",
    "loan_to_income": "Loan amount compared with yearly income",
    "employment_type": "Employment type",
    "residence_type": "Where you live",
    "product_family": "Type of loan",
}


def emi(principal: np.ndarray, annual_rate_pct: np.ndarray, months: np.ndarray) -> np.ndarray:
    """Vectorised reducing-balance EMI (same formula as the web app's lib/finance)."""
    r = np.asarray(annual_rate_pct, dtype=float) / 1200.0
    n = np.maximum(np.asarray(months, dtype=float), 1.0)
    p = np.asarray(principal, dtype=float)
    growth = np.power(1.0 + r, n)
    with np.errstate(divide="ignore", invalid="ignore"):
        out = np.where(r > 0, p * r * growth / (growth - 1.0), p / n)
    return out


class DerivedFeatures(BaseEstimator, TransformerMixin):
    """Adds new_emi, foir_after and loan_to_income from the raw columns."""

    def fit(self, X: pd.DataFrame, y=None):  # noqa: ARG002 - sklearn signature
        return self

    def transform(self, X: pd.DataFrame) -> pd.DataFrame:
        X = X.copy()
        income = (X["monthly_income"].astype(float) + X["other_income"].fillna(0).astype(float)).clip(lower=1000.0)
        new_emi = emi(X["requested_amount"].to_numpy(), X["base_rate"].to_numpy(), X["tenure_months"].to_numpy())
        X["new_emi"] = new_emi
        X["foir_after"] = (X["existing_emi"].astype(float) + new_emi) / income
        X["loan_to_income"] = X["requested_amount"].astype(float) / (income * 12.0)
        return X

    def get_feature_names_out(self, input_features=None):  # noqa: ARG002
        return np.array(RAW_COLUMNS + DERIVED)


def to_frame(rows: list[dict]) -> pd.DataFrame:
    """Build a model-ready frame with the exact column order and types."""
    df = pd.DataFrame(rows)
    for col in RAW_NUMERIC:
        df[col] = pd.to_numeric(df.get(col), errors="coerce").astype(float)
    for col in CATEGORICAL:
        df[col] = df.get(col).astype(str)
    return df[RAW_COLUMNS]
