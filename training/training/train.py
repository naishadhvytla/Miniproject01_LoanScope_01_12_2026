"""Train every LoanScope model, evaluate it and write versioned artefacts.

    python -m training.train                      # synthetic data (default)
    python -m training.train --data lendingclub   # after downloading (see DATA.md)
    python -m training.train --rows 40000 --trials 15

For each task: compare LogReg/linear baseline, RandomForest, XGBoost, LightGBM
and CatBoost by cross-validation; tune the winner with Optuna; calibrate
classifiers (isotonic); evaluate on a held-out test set; write
models/<version>/{*.joblib, metrics.json, metadata.json, model_card_*.md,
fairness_report.md}.
"""

import argparse
import json
import platform
import time
import warnings
from datetime import UTC, datetime
from pathlib import Path

import joblib
import numpy as np
import optuna
import pandas as pd
from catboost import CatBoostClassifier, CatBoostRegressor
from lightgbm import LGBMClassifier, LGBMRegressor
from sklearn.calibration import CalibratedClassifierCV
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import IsolationForest, RandomForestClassifier, RandomForestRegressor
from sklearn.frozen import FrozenEstimator
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.model_selection import KFold, StratifiedKFold, cross_val_score, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from xgboost import XGBClassifier, XGBRegressor

from app.models.schema import ACTIONABLE, CATEGORICAL, DERIVED, MODEL_NUMERIC, RAW_COLUMNS, DerivedFeatures

from . import cards, datasets
from .evaluate import classification_metrics, regression_metrics
from .fairness import fairness_audit

warnings.filterwarnings("ignore")
optuna.logging.set_verbosity(optuna.logging.WARNING)

ROOT = Path(__file__).resolve().parents[1]
MODELS_DIR = ROOT / "models"
SEED = 42
APPROVAL_THRESHOLD = 0.60  # PRD §7 step 3
ANOMALY_FEATURES = [
    "credit_score",
    "credit_utilisation",
    "active_accounts",
    "dpd_30_plus_12m",
    "dpd_30_plus_24m",
    "dpd_90_plus_24m",
    "written_off_count",
    "settled_count",
    "enquiries_6m",
    "credit_age_months",
]


# ---------------------------------------------------------------------------
# Pipelines
# ---------------------------------------------------------------------------
def preprocessor(scale: bool) -> Pipeline:
    numeric = [("impute", SimpleImputer(strategy="median", add_indicator=True))]
    if scale:
        numeric.append(("scale", StandardScaler()))
    columns = ColumnTransformer(
        [
            ("num", Pipeline(numeric), MODEL_NUMERIC),
            ("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), CATEGORICAL),
        ],
        verbose_feature_names_out=False,
    )
    return Pipeline([("derive", DerivedFeatures()), ("columns", columns)])


def build(estimator, scale: bool = False) -> Pipeline:
    return Pipeline([("prep", preprocessor(scale)), ("model", estimator)])


def classifier_candidates(pos_weight: float) -> dict:
    return {
        "logistic_regression": lambda: build(LogisticRegression(max_iter=2000, class_weight="balanced"), scale=True),
        "random_forest": lambda: build(
            RandomForestClassifier(
                n_estimators=200, min_samples_leaf=5, class_weight="balanced", n_jobs=-1, random_state=SEED
            )
        ),
        "xgboost": lambda: build(
            XGBClassifier(
                n_estimators=300,
                learning_rate=0.05,
                max_depth=5,
                scale_pos_weight=pos_weight,
                n_jobs=-1,
                random_state=SEED,
                verbosity=0,
            )
        ),
        "lightgbm": lambda: build(
            LGBMClassifier(
                n_estimators=300,
                learning_rate=0.05,
                num_leaves=31,
                scale_pos_weight=pos_weight,
                random_state=SEED,
                verbose=-1,
            )
        ),
        "catboost": lambda: build(
            CatBoostClassifier(
                iterations=300,
                learning_rate=0.08,
                depth=6,
                scale_pos_weight=pos_weight,
                random_seed=SEED,
                verbose=0,
                allow_writing_files=False,
                thread_count=-1,
            )
        ),
    }


def regressor_candidates() -> dict:
    return {
        "ridge": lambda: build(Ridge(alpha=1.0), scale=True),
        "random_forest": lambda: build(
            RandomForestRegressor(n_estimators=150, min_samples_leaf=5, n_jobs=-1, random_state=SEED)
        ),
        "xgboost": lambda: build(
            XGBRegressor(n_estimators=300, learning_rate=0.05, max_depth=6, n_jobs=-1, random_state=SEED, verbosity=0)
        ),
        "lightgbm": lambda: build(
            LGBMRegressor(n_estimators=300, learning_rate=0.05, num_leaves=31, random_state=SEED, verbose=-1)
        ),
        "catboost": lambda: build(
            CatBoostRegressor(
                iterations=300,
                learning_rate=0.08,
                depth=6,
                random_seed=SEED,
                verbose=0,
                allow_writing_files=False,
                thread_count=-1,
            )
        ),
    }


def tuned(name: str, params: dict, kind: str, pos_weight: float = 1.0) -> Pipeline:
    """Rebuild the winning family with Optuna's best parameters."""
    if kind == "classifier":
        if name == "lightgbm":
            return build(LGBMClassifier(**params, scale_pos_weight=pos_weight, random_state=SEED, verbose=-1))
        if name == "xgboost":
            return build(
                XGBClassifier(**params, scale_pos_weight=pos_weight, n_jobs=-1, random_state=SEED, verbosity=0)
            )
        if name == "catboost":
            return build(
                CatBoostClassifier(
                    **params, scale_pos_weight=pos_weight, random_seed=SEED, verbose=0, allow_writing_files=False
                )
            )
        if name == "random_forest":
            return build(RandomForestClassifier(**params, class_weight="balanced", n_jobs=-1, random_state=SEED))
        return build(LogisticRegression(**params, max_iter=2000, class_weight="balanced"), scale=True)
    if name == "lightgbm":
        return build(LGBMRegressor(**params, random_state=SEED, verbose=-1))
    if name == "xgboost":
        return build(XGBRegressor(**params, n_jobs=-1, random_state=SEED, verbosity=0))
    if name == "catboost":
        return build(CatBoostRegressor(**params, random_seed=SEED, verbose=0, allow_writing_files=False))
    if name == "random_forest":
        return build(RandomForestRegressor(**params, n_jobs=-1, random_state=SEED))
    return build(Ridge(**params), scale=True)


def search_space(trial: optuna.Trial, name: str) -> dict:
    if name in ("lightgbm",):
        return {
            "n_estimators": trial.suggest_int("n_estimators", 150, 500),
            "learning_rate": trial.suggest_float("learning_rate", 0.02, 0.15, log=True),
            "num_leaves": trial.suggest_int("num_leaves", 15, 63),
            "min_child_samples": trial.suggest_int("min_child_samples", 10, 80),
            "subsample": trial.suggest_float("subsample", 0.6, 1.0),
            "subsample_freq": 1,
            "colsample_bytree": trial.suggest_float("colsample_bytree", 0.6, 1.0),
            "reg_lambda": trial.suggest_float("reg_lambda", 1e-3, 10, log=True),
        }
    if name == "xgboost":
        return {
            "n_estimators": trial.suggest_int("n_estimators", 150, 500),
            "learning_rate": trial.suggest_float("learning_rate", 0.02, 0.15, log=True),
            "max_depth": trial.suggest_int("max_depth", 3, 8),
            "subsample": trial.suggest_float("subsample", 0.6, 1.0),
            "colsample_bytree": trial.suggest_float("colsample_bytree", 0.6, 1.0),
            "reg_lambda": trial.suggest_float("reg_lambda", 1e-3, 10, log=True),
        }
    if name == "catboost":
        return {
            "iterations": trial.suggest_int("iterations", 150, 500),
            "learning_rate": trial.suggest_float("learning_rate", 0.03, 0.2, log=True),
            "depth": trial.suggest_int("depth", 4, 8),
            "l2_leaf_reg": trial.suggest_float("l2_leaf_reg", 1, 10, log=True),
        }
    if name == "random_forest":
        return {
            "n_estimators": trial.suggest_int("n_estimators", 100, 300),
            "min_samples_leaf": trial.suggest_int("min_samples_leaf", 2, 20),
            "max_features": trial.suggest_float("max_features", 0.3, 1.0),
        }
    if name == "ridge":
        return {"alpha": trial.suggest_float("alpha", 1e-2, 100, log=True)}
    return {"C": trial.suggest_float("C", 1e-3, 10, log=True)}


# ---------------------------------------------------------------------------
# Training steps
# ---------------------------------------------------------------------------
def select_and_tune(X, y, kind: str, trials: int, pos_weight: float = 1.0, log=print) -> tuple[str, dict, dict]:
    cv = (
        StratifiedKFold(3, shuffle=True, random_state=SEED)
        if kind == "classifier"
        else KFold(3, shuffle=True, random_state=SEED)
    )
    scoring = "roc_auc" if kind == "classifier" else "r2"
    candidates = classifier_candidates(pos_weight) if kind == "classifier" else regressor_candidates()
    comparison = {}
    for name, make in candidates.items():
        t0 = time.time()
        scores = cross_val_score(make(), X, y, cv=cv, scoring=scoring, n_jobs=1)
        comparison[name] = {
            "cv_" + scoring: round(float(scores.mean()), 4),
            "cv_std": round(float(scores.std()), 4),
            "seconds": round(time.time() - t0, 1),
        }
        log(f"    {name:20s} {scoring}={scores.mean():.4f} ±{scores.std():.4f}")
    winner = max(comparison, key=lambda k: comparison[k]["cv_" + scoring])

    def objective(trial):
        model = tuned(winner, search_space(trial, winner), kind, pos_weight)
        return cross_val_score(model, X, y, cv=cv, scoring=scoring, n_jobs=1).mean()

    study = optuna.create_study(direction="maximize", sampler=optuna.samplers.TPESampler(seed=SEED))
    study.optimize(objective, n_trials=trials)
    log(f"    winner {winner}; tuned {scoring}={study.best_value:.4f} (untuned {comparison[winner]['cv_' + scoring]})")
    best = dict(study.best_params)
    if winner == "lightgbm":
        best["subsample_freq"] = 1
    return (
        winner,
        best,
        {
            "comparison": comparison,
            "winner": winner,
            "tuned_cv": round(float(study.best_value), 4),
            "best_params": best,
        },
    )


def train_classifier(df: pd.DataFrame, target: str, trials: int, log) -> tuple[dict, dict, pd.DataFrame]:
    X, y = df[RAW_COLUMNS], df[target].to_numpy()
    X_train, X_test, y_train, y_test, idx_train, idx_test = train_test_split(
        X, y, df.index, test_size=0.2, stratify=y, random_state=SEED
    )
    X_fit, X_cal, y_fit, y_cal = train_test_split(X_train, y_train, test_size=0.2, stratify=y_train, random_state=SEED)
    pos_weight = float((y_fit == 0).sum() / max((y_fit == 1).sum(), 1))
    winner, params, selection = select_and_tune(X_fit, y_fit, "classifier", trials, pos_weight, log)

    base = tuned(winner, params, "classifier", pos_weight).fit(X_fit, y_fit)
    # Isotonic calibration on data the model has not seen, so probabilities mean what they say.
    calibrated = CalibratedClassifierCV(FrozenEstimator(base), method="isotonic").fit(X_cal, y_cal)
    prob = calibrated.predict_proba(X_test)[:, 1]
    raw_prob = base.predict_proba(X_test)[:, 1]
    threshold = APPROVAL_THRESHOLD if target == "approved" else 0.5
    metrics = {
        "test": classification_metrics(y_test, prob, threshold),
        "test_uncalibrated_brier": round(float(np.mean((raw_prob - y_test) ** 2)), 4),
        "selection": selection,
        "rows": {"train": len(X_fit), "calibration": len(X_cal), "test": len(X_test)},
    }
    test_frame = df.loc[idx_test].assign(pred_prob=prob)
    return {"base": base, "calibrated": calibrated, "family": winner}, metrics, test_frame


def train_regressor(df: pd.DataFrame, target: str, transform: str, trials: int, log) -> tuple[dict, dict]:
    X = df[RAW_COLUMNS]
    y = np.log1p(df[target].clip(lower=0)) if transform == "log1p" else df[target]
    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=SEED)
    winner, params, selection = select_and_tune(X_train, y_train, "regressor", trials, log=log)
    model = tuned(winner, params, "regressor").fit(X_train, y_train)
    pred = model.predict(X_test)
    if transform == "log1p":
        metrics_model_space = regression_metrics(y_test, pred)
        metrics = {"test": regression_metrics(np.expm1(y_test), np.expm1(pred)), "test_log_space": metrics_model_space}
    else:
        metrics = {"test": regression_metrics(y_test, pred)}
    metrics |= {
        "selection": selection,
        "rows": {"train": len(X_train), "test": len(X_test)},
        "target_transform": transform,
    }
    return {"model": model, "family": winner}, metrics


def safe_amount_check(model: Pipeline, frame: pd.DataFrame) -> dict:
    """Turn predicted EMI shares back into rupee amounts (as /predict does) and compare."""
    from app.models.schema import emi as emi_fn

    _, test = train_test_split(frame, test_size=0.2, random_state=SEED)
    ratio = np.clip(model.predict(test[RAW_COLUMNS]), 0, None)
    income = test["monthly_income"] + test["other_income"].fillna(0)
    per_rupee = emi_fn(np.ones(len(test)), test["rate"].to_numpy(), test["tenure_months"].to_numpy())
    predicted = ratio * income / per_rupee
    return regression_metrics(test["safe_amount"], predicted) | {
        "median_abs_pct_error": round(
            float(np.median(np.abs(predicted - test["safe_amount"]) / test["safe_amount"].clip(lower=1000))), 4
        )
    }


def train_anomaly(df: pd.DataFrame) -> tuple[dict, dict]:
    X = df[ANOMALY_FEATURES].copy()
    model = Pipeline(
        [
            ("impute", SimpleImputer(strategy="median", add_indicator=True)),
            ("forest", IsolationForest(n_estimators=200, contamination="auto", random_state=SEED)),
        ]
    ).fit(X)
    scores = -model.score_samples(X)  # higher = more unusual
    threshold = float(np.quantile(scores, 0.995))
    return {"model": model, "features": ANOMALY_FEATURES, "threshold": threshold}, {
        "threshold_q995": round(threshold, 4),
        "score_mean": round(float(scores.mean()), 4),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--data", default="synthetic", choices=["synthetic", "lendingclub", "homecredit", "kaggle"])
    parser.add_argument("--rows", type=int, default=40_000)
    parser.add_argument("--trials", type=int, default=15)
    parser.add_argument("--version", default=None)
    args = parser.parse_args()

    started = time.time()
    df, source = datasets.load(args.data, rows=args.rows, seed=SEED)
    version = args.version or f"{datetime.now(UTC):%Y.%m.%d}-{source}"
    out = MODELS_DIR / version
    out.mkdir(parents=True, exist_ok=True)
    print(f"Training LoanScope models {version} on {len(df):,} rows ({source})")

    sources = {}
    print("  approval model")
    frame, sources["approval"] = datasets.frame_for(df, "approved")
    approval, approval_metrics, approval_test = train_classifier(frame, "approved", args.trials, print)
    print("  default-risk (PD) model")
    frame, sources["default_risk"] = datasets.frame_for(df, "defaulted")
    pd_model, pd_metrics, pd_test = train_classifier(frame, "defaulted", args.trials, print)
    print("  safe-amount model")
    frame, sources["safe_amount"] = datasets.frame_for(df, "safe_emi_ratio")
    amount, amount_metrics = train_regressor(frame, "safe_emi_ratio", "none", max(5, args.trials // 2), print)
    amount_metrics["amount_space"] = safe_amount_check(amount["model"], frame)
    print("  rate model")
    frame, sources["rate"] = datasets.frame_for(df, "rate")
    rate, rate_metrics = train_regressor(frame, "rate", "none", max(5, args.trials // 2), print)
    print("  anomaly model")
    anomaly, anomaly_metrics = train_anomaly(df[df["_synthetic"]])
    print("  fairness audit")
    fairness = fairness_audit(approval_test, pd_test, approval_threshold=APPROVAL_THRESHOLD)

    joblib.dump(approval, out / "approval.joblib", compress=3)
    joblib.dump(pd_model, out / "pd.joblib", compress=3)
    joblib.dump(amount, out / "amount.joblib", compress=3)
    joblib.dump(rate, out / "rate.joblib", compress=3)
    joblib.dump(anomaly, out / "anomaly.joblib", compress=3)
    # A small, protected-attribute-free sample for DiCE's feature ranges.
    approval_frame, _ = datasets.frame_for(df, "approved")
    approval_frame[RAW_COLUMNS + ["approved"]].sample(2000, random_state=SEED).to_csv(
        out / "dice_sample.csv.gz", index=False
    )

    metrics = {
        "version": version,
        "data_source": source,
        "approval": approval_metrics,
        "default_risk": pd_metrics,
        "safe_amount": amount_metrics,
        "rate": rate_metrics,
        "anomaly": anomaly_metrics,
        "fairness": fairness["summary"],
    }
    (out / "metrics.json").write_text(json.dumps(metrics, indent=2))
    metadata = {
        "version": version,
        "trained_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "data_source": source,
        "task_data_sources": sources,
        "rows": len(df),
        "features": {"raw": RAW_COLUMNS, "derived": DERIVED, "actionable": ACTIONABLE},
        "excluded_protected_attributes": ["gender", "age", "religion", "caste"],
        "approval_threshold": APPROVAL_THRESHOLD,
        "risk_bands": {"low_below": 0.05, "high_from": 0.15},
        "families": {
            "approval": approval["family"],
            "default_risk": pd_model["family"],
            "safe_amount": amount["family"],
            "rate": rate["family"],
        },
        "python": platform.python_version(),
        "training_seconds": round(time.time() - started, 1),
    }
    (out / "metadata.json").write_text(json.dumps(metadata, indent=2))
    cards.write_all(out, metadata, metrics, fairness)
    (MODELS_DIR / "CURRENT").write_text(version + "\n")
    print(f"Done in {metadata['training_seconds']}s -> {out.relative_to(ROOT)}")
    print(json.dumps({k: v["test"] for k, v in metrics.items() if isinstance(v, dict) and "test" in v}, indent=2))


if __name__ == "__main__":
    main()
