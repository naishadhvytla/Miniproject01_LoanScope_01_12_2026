"""Load trained model artefacts once per process.

Artefacts live in models/<version>/ (committed with the image, PRD §19), and
models/CURRENT names the version in use. MODEL_DIR overrides the folder.
"""

import json
import os
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

import joblib
import pandas as pd

DEFAULT_DIR = Path(__file__).resolve().parents[2] / "models"


class ModelsUnavailable(RuntimeError):
    """No trained models were found (run `python -m training.train`)."""


@dataclass
class ModelSet:
    version: str
    metadata: dict
    approval: dict
    default_risk: dict
    amount: dict
    rate: dict
    anomaly: dict
    dice_sample: pd.DataFrame
    explainers: dict = field(default_factory=dict)


@lru_cache(maxsize=1)
def get_models() -> ModelSet:
    base = Path(os.environ.get("MODEL_DIR", DEFAULT_DIR))
    current = base / "CURRENT"
    if not current.exists():
        raise ModelsUnavailable(f"no models in {base}")
    version = current.read_text().strip()
    folder = base / version
    try:
        return ModelSet(
            version=version,
            metadata=json.loads((folder / "metadata.json").read_text()),
            approval=joblib.load(folder / "approval.joblib"),
            default_risk=joblib.load(folder / "pd.joblib"),
            amount=joblib.load(folder / "amount.joblib"),
            rate=joblib.load(folder / "rate.joblib"),
            anomaly=joblib.load(folder / "anomaly.joblib"),
            dice_sample=pd.read_csv(folder / "dice_sample.csv.gz"),
        )
    except FileNotFoundError as exc:
        raise ModelsUnavailable(str(exc)) from exc


def models_available() -> bool:
    try:
        get_models()
        return True
    except ModelsUnavailable:
        return False
