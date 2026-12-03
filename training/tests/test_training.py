import numpy as np
import pandas as pd

from app.models.schema import RAW_COLUMNS
from training.datasets import frame_for, map_homecredit, map_kaggle, map_lendingclub
from training.evaluate import classification_metrics, ks_statistic
from training.fairness import age_group, fairness_audit
from training.synthetic import generate


def test_synthetic_data_has_schema_targets_and_audit_attributes():
    df = generate(2000, seed=1)
    assert set(RAW_COLUMNS) <= set(df.columns)
    assert {"approved", "defaulted", "rate", "safe_amount", "safe_emi_ratio", "gender", "age"} <= set(df.columns)
    assert 0.3 < df.approved.mean() < 0.8 and 0.03 < df.defaulted.mean() < 0.25
    assert df.credit_score.dropna().between(300, 900).all()
    # Protected attributes have no direct effect: approval rates by gender are close.
    by_gender = df.groupby("gender").approved.mean()
    assert abs(by_gender["female"] - by_gender["male"]) < 0.05


def test_ks_and_metrics():
    y = np.array([0, 0, 1, 1])
    assert ks_statistic(y, np.array([0.1, 0.2, 0.8, 0.9])) == 1.0
    m = classification_metrics(y, np.array([0.1, 0.7, 0.8, 0.9]), 0.6)
    assert m["confusion_matrix"] == {"tn": 1, "fp": 1, "fn": 0, "tp": 2}


def test_fairness_audit_flags_a_biased_rule():
    rng = np.random.default_rng(0)
    n = 4000
    frame = pd.DataFrame(
        {
            "gender": rng.choice(["female", "male"], n),
            "age": rng.integers(21, 70, n),
            "approved": rng.integers(0, 2, n),
            "defaulted": rng.integers(0, 2, n),
        }
    )
    fair = frame.assign(pred_prob=rng.random(n))
    biased = frame.assign(pred_prob=np.where(frame.gender == "female", 0.3, 0.9))
    assert not fairness_audit(fair, fair, 0.6)["summary"]["gender"]["needs_investigation"]
    assert fairness_audit(biased, biased, 0.6)["summary"]["gender"]["needs_investigation"]
    assert list(age_group(pd.Series([25, 40, 55, 65]))) == ["21–30", "31–45", "46–60", "60+"]


def test_dataset_mappers_produce_the_unified_schema():
    lc = pd.DataFrame(
        {
            "annual_inc": [60000.0],
            "loan_amnt": [10000.0],
            "term": [" 36 months"],
            "fico_range_low": [700],
            "fico_range_high": [704],
            "revol_util": ["45.0%"],
            "open_acc": [5],
            "delinq_2yrs": [0],
            "inq_last_6mths": [1],
            "dti": [18.0],
            "pub_rec": [0],
            "emp_length": ["5 years"],
            "home_ownership": ["RENT"],
            "int_rate": ["12.5%"],
            "loan_status": ["Fully Paid"],
        }
    )
    hc = pd.DataFrame(
        {
            "AMT_INCOME_TOTAL": [270000.0],
            "AMT_CREDIT": [500000.0],
            "AMT_ANNUITY": [25000.0],
            "CNT_CHILDREN": [1],
            "DAYS_EMPLOYED": [-1000],
            "NAME_INCOME_TYPE": ["Working"],
            "NAME_HOUSING_TYPE": ["House / apartment"],
            "EXT_SOURCE_1": [0.5],
            "EXT_SOURCE_2": [0.6],
            "EXT_SOURCE_3": [0.7],
            "NAME_CONTRACT_TYPE": ["Cash loans"],
            "TARGET": [0],
            "CODE_GENDER": ["F"],
            "DAYS_BIRTH": [-12000],
        }
    )
    kg = pd.DataFrame(
        {
            "ApplicantIncome": [5000],
            "CoapplicantIncome": [1500.0],
            "LoanAmount": [128.0],
            "Loan_Amount_Term": [360.0],
            "Dependents": ["3+"],
            "Self_Employed": ["No"],
            "Credit_History": [1.0],
            "Loan_Status": ["Y"],
            "Gender": ["Male"],
        }
    )
    for mapped, target in (
        (map_lendingclub(lc), "defaulted"),
        (map_homecredit(hc), "defaulted"),
        (map_kaggle(kg), "approved"),
    ):
        assert set(RAW_COLUMNS) <= set(mapped.columns)
        assert mapped[target].notna().all()
    assert map_lendingclub(lc)["credit_score"].between(300, 900).all()
    assert map_kaggle(kg)["dependants"].iloc[0] == 3


def test_frame_for_prefers_real_labels_and_falls_back_to_synthetic():
    synth = generate(1200, seed=2).assign(_synthetic=True)
    real = synth.head(1100).assign(_synthetic=False, rate=np.nan)
    df = pd.concat([real, synth], ignore_index=True)
    assert frame_for(df, "approved")[1] == "real"
    assert frame_for(df, "rate")[1] == "synthetic"
