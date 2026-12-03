"""Load training data in the unified schema (see DATA.md for downloads and limits).

Each public dataset only has SOME of LoanScope's outcomes:
  Lending Club (accepted + rejected)  -> approved, rate, defaulted
  Home Credit Default Risk            -> defaulted
  Kaggle Loan Prediction              -> approved
`load_for_task` returns the real dataset when it has that task's label and
falls back to synthetic data otherwise, so a full model set is always trained.
US/European amounts are converted to rupees at a fixed rate and rescaled;
bureau concepts that do not exist in a dataset are filled with neutral values.
"""

from pathlib import Path

import numpy as np
import pandas as pd

from app.models.schema import RAW_COLUMNS

from .synthetic import PRODUCTS, generate

RAW = Path(__file__).resolve().parent / "data" / "raw"
USD_TO_INR = 83.0
# Lending Club incomes are US-level; scale them to an Indian income distribution
# by matching medians (US ~ $65k/yr vs our salaried median ~ ₹45k/month).
LC_INCOME_SCALE = (45_000 * 12) / (65_000 * USD_TO_INR)

TASK_TARGET = {
    "approval": "approved",
    "default_risk": "defaulted",
    "safe_amount": "safe_amount",
    "rate": "rate",
    "anomaly": None,
}


def _neutral(df: pd.DataFrame) -> pd.DataFrame:
    """Fill schema columns a dataset does not have with neutral defaults."""
    defaults = {
        "other_income": 0.0,
        "monthly_expenses": np.nan,
        "existing_emi": 0.0,
        "dependants": 1.0,
        "years_in_job": 3.0,
        "credit_score": np.nan,
        "credit_utilisation": np.nan,
        "active_accounts": 1.0,
        "total_outstanding": 0.0,
        "dpd_30_plus_12m": 0.0,
        "dpd_30_plus_24m": 0.0,
        "max_dpd_24m": 0.0,
        "dpd_90_plus_24m": 0.0,
        "written_off_count": 0.0,
        "settled_count": 0.0,
        "enquiries_6m": 0.0,
        "enquiries_12m": 0.0,
        "credit_age_months": 36.0,
        "secured_share": 0.0,
        "recent_delinquency": 0.0,
        "secured": 0.0,
        "employment_type": "salaried",
        "residence_type": "rented",
        "product_family": "personal",
    }
    for col, value in defaults.items():
        if col not in df:
            df[col] = value
    if "base_rate" not in df:
        df["base_rate"] = df["product_family"].map(lambda f: PRODUCTS.get(f, PRODUCTS["personal"])[0])
    df["monthly_expenses"] = df["monthly_expenses"].fillna(df["monthly_income"] * 0.42)
    return df


def map_lendingclub(accepted: pd.DataFrame, rejected: pd.DataFrame | None = None) -> pd.DataFrame:
    a = pd.DataFrame()
    a["monthly_income"] = accepted["annual_inc"].astype(float) * USD_TO_INR * LC_INCOME_SCALE / 12
    a["requested_amount"] = accepted["loan_amnt"].astype(float) * USD_TO_INR * LC_INCOME_SCALE
    a["tenure_months"] = accepted["term"].astype(str).str.extract(r"(\d+)")[0].astype(float)
    # FICO (300–850) is mapped onto the CIBIL range (300–900).
    fico = (accepted["fico_range_low"].astype(float) + accepted["fico_range_high"].astype(float)) / 2
    a["credit_score"] = 300 + (fico - 300) * (600 / 550)
    a["credit_utilisation"] = accepted["revol_util"].astype(str).str.rstrip("%").astype(float) / 100
    a["active_accounts"] = accepted["open_acc"].astype(float)
    a["dpd_30_plus_24m"] = accepted["delinq_2yrs"].astype(float)
    a["dpd_30_plus_12m"] = (a["dpd_30_plus_24m"] / 2).round()
    a["enquiries_6m"] = accepted["inq_last_6mths"].astype(float)
    a["enquiries_12m"] = a["enquiries_6m"]
    a["existing_emi"] = accepted["dti"].astype(float) / 100 * a["monthly_income"]
    a["written_off_count"] = accepted.get("pub_rec", 0).astype(float)
    a["years_in_job"] = accepted["emp_length"].astype(str).str.extract(r"(\d+)")[0].astype(float).fillna(0)
    a["residence_type"] = (
        accepted["home_ownership"].map({"OWN": "owned", "MORTGAGE": "owned", "RENT": "rented"}).fillna("family")
    )
    a["rate"] = accepted["int_rate"].astype(str).str.rstrip("%").astype(float)
    a["defaulted"] = accepted["loan_status"].isin(["Charged Off", "Default", "Late (31-120 days)"]).astype(float)
    a["approved"] = 1.0
    a = _neutral(a)
    if rejected is not None and len(rejected):
        r = pd.DataFrame()
        r["requested_amount"] = rejected["Amount Requested"].astype(float) * USD_TO_INR * LC_INCOME_SCALE
        r["credit_score"] = 300 + (rejected["Risk_Score"].astype(float) - 300) * (600 / 550)
        r["monthly_income"] = np.nan
        dti = rejected["Debt-To-Income Ratio"].astype(str).str.rstrip("%").astype(float) / 100
        r["tenure_months"] = 36.0
        r["approved"] = 0.0
        r["defaulted"] = np.nan
        r["rate"] = np.nan
        r = _neutral(r)
        # Rejected applications have no income; infer one from the DTI-free median so FOIR is defined.
        r["monthly_income"] = a["monthly_income"].median()
        r["existing_emi"] = dti.clip(0, 1.5) * r["monthly_income"]
        a = pd.concat([a, r], ignore_index=True)
    return a


def map_homecredit(app: pd.DataFrame) -> pd.DataFrame:
    h = pd.DataFrame()
    h["monthly_income"] = app["AMT_INCOME_TOTAL"].astype(float) / 12
    h["requested_amount"] = app["AMT_CREDIT"].astype(float)
    annuity = app["AMT_ANNUITY"].astype(float)
    h["tenure_months"] = (h["requested_amount"] / annuity.replace(0, np.nan)).clip(6, 360).fillna(60).round()
    h["dependants"] = app["CNT_CHILDREN"].astype(float)
    h["years_in_job"] = (-app["DAYS_EMPLOYED"].clip(upper=0) / 365).round(1)
    h["employment_type"] = (
        app["NAME_INCOME_TYPE"]
        .map(
            {
                "Working": "salaried",
                "Commercial associate": "self_employed_business",
                "Pensioner": "retired",
                "State servant": "salaried",
                "Student": "student",
                "Businessman": "self_employed_business",
            }
        )
        .fillna("salaried")
    )
    h["residence_type"] = (
        app["NAME_HOUSING_TYPE"]
        .map({"House / apartment": "owned", "Rented apartment": "rented", "With parents": "family"})
        .fillna("rented")
    )
    # External bureau scores (0–1) mapped onto 300–900 for the score column.
    ext = app[["EXT_SOURCE_1", "EXT_SOURCE_2", "EXT_SOURCE_3"]].mean(axis=1)
    h["credit_score"] = 300 + ext * 600
    h["enquiries_12m"] = app.get("AMT_REQ_CREDIT_BUREAU_YEAR", pd.Series(0, index=app.index)).fillna(0).astype(float)
    h["enquiries_6m"] = (h["enquiries_12m"] / 2).round()
    h["product_family"] = np.where(app["NAME_CONTRACT_TYPE"] == "Revolving loans", "personal", "personal")
    h["defaulted"] = app["TARGET"].astype(float)
    # Audit-only attributes
    h["gender"] = app["CODE_GENDER"].map({"F": "female", "M": "male"})
    h["age"] = (-app["DAYS_BIRTH"] / 365).round()
    return _neutral(h)


def map_kaggle(loans: pd.DataFrame) -> pd.DataFrame:
    k = pd.DataFrame()
    k["monthly_income"] = loans["ApplicantIncome"].astype(float)
    k["other_income"] = loans["CoapplicantIncome"].astype(float)
    k["requested_amount"] = loans["LoanAmount"].astype(float) * 1000  # dataset is in thousands
    k["tenure_months"] = loans["Loan_Amount_Term"].astype(float).fillna(360)
    k["dependants"] = (
        loans["Dependents"].astype(str).str.replace("+", "", regex=False).replace("nan", "0").astype(float)
    )
    k["employment_type"] = np.where(loans["Self_Employed"] == "Yes", "self_employed_business", "salaried")
    # Credit_History is 1 = meets guidelines, 0 = does not: a coarse stand-in for the score.
    k["credit_score"] = np.where(
        loans["Credit_History"] == 1, 740.0, np.where(loans["Credit_History"] == 0, 560.0, np.nan)
    )
    k["product_family"] = "home"
    k["secured"] = 1.0
    k["approved"] = (loans["Loan_Status"] == "Y").astype(float)
    k["gender"] = loans["Gender"].map({"Female": "female", "Male": "male"})
    return _neutral(k)


def _read_real(name: str) -> pd.DataFrame | None:
    try:
        if name == "lendingclub":
            accepted = pd.read_csv(RAW / "lendingclub" / "accepted_2007_to_2018Q4.csv.gz", low_memory=False)
            rejected_path = RAW / "lendingclub" / "rejected_2007_to_2018Q4.csv.gz"
            rejected = pd.read_csv(rejected_path, low_memory=False) if rejected_path.exists() else None
            return map_lendingclub(accepted.dropna(subset=["loan_status", "annual_inc"]), rejected)
        if name == "homecredit":
            return map_homecredit(pd.read_csv(RAW / "homecredit" / "application_train.csv"))
        if name == "kaggle":
            return map_kaggle(pd.read_csv(RAW / "kaggle-loan" / "train.csv"))
    except FileNotFoundError:
        return None
    return None


def load(name: str, rows: int, seed: int) -> tuple[pd.DataFrame, str]:
    """Return (frame, source). Synthetic rows carry `_synthetic=True`; when a real
    dataset is available its rows are added with `_synthetic=False`."""
    synthetic = generate(rows, seed).assign(_synthetic=True)
    if name == "synthetic":
        return synthetic, "synthetic"
    real = _read_real(name)
    if real is None:
        print(f"  {name} not found in {RAW}; using synthetic data (see DATA.md)")
        return synthetic, "synthetic"
    real = real.sample(min(rows, len(real)), random_state=seed).reset_index(drop=True)
    for target in ("approved", "defaulted", "rate", "safe_amount", "safe_emi_ratio"):
        if target not in real:
            real[target] = np.nan
    keep = (
        RAW_COLUMNS
        + ["approved", "defaulted", "rate", "safe_amount", "safe_emi_ratio"]
        + [c for c in ("gender", "age") if c in real]
    )
    return pd.concat([real[keep].assign(_synthetic=False), synthetic], ignore_index=True), name


def frame_for(df: pd.DataFrame, target: str, minimum: int = 1000) -> tuple[pd.DataFrame, str]:
    """Rows to train one task on: the real rows that carry this label when there
    are enough of them, otherwise the synthetic rows."""
    real = df[~df["_synthetic"] & df[target].notna()]
    if len(real) >= minimum:
        return real.reset_index(drop=True), "real"
    return df[df["_synthetic"]].reset_index(drop=True), "synthetic"
