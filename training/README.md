# LoanScope training and reference pipeline

Python code that **trains** LoanScope's models and holds the **reference implementation** of credit-report reading. Nothing here runs in production: the web app runs the TypeScript port (`lib/reports`) and the exported JSON models (`lib/ml/models`), so there is no separate ML service to host.

What this folder is for:

- `training/`: synthetic data, model training and selection, fairness audit, model cards, and `export_models.py` / `early_warning.py`, which write the JSON models the web app loads.
- `app/`: the reference extraction pipeline. Its output on the sample PDFs is the parity fixture the TypeScript port is tested against (`test/fixtures/reports`).
- `samples/`: synthetic bureau-style PDFs used by tests and the e2e suite.

## How a report is processed

1. **Input**: the PDF bytes, max 10 MB, signature checked (`%PDF`, JPEG, PNG).
2. **Text**: PyMuPDF rebuilds each visual line from word positions (keeping "label  value" columns) and drops rotated text such as diagonal watermarks. Pages with no text layer, and image uploads, go through Tesseract OCR. Encrypted PDFs are opened with the user's password in memory only.
3. **Bureau**: CIBIL, CRIF, Experian or Equifax is detected from signature phrases; "Powered by …" reports are recorded as `aggregator`.
4. **Parsing**: a rule-based parser per layout (`app/extraction/parsers/`). When an LLM key is set, Claude Haiku also reads the report (JSON schema enforced where the API supports it, always validated by Pydantic; an invalid reply is dropped and the parser result is used alone). Only `claude-haiku-*` models are accepted. `LLM_BASE_URL` points the client at an Anthropic-compatible gateway instead of Anthropic directly. The two readings are merged with per-field confidence: agree 0.97, parser only 0.85, LLM only 0.75, disagree 0.40 (flagged).
5. **Features** (`app/features.py`): utilisation, outstanding, EMIs, DPD counts and maxima over 12/24 months, enquiries in 3/6/12 months, credit age, secured mix, write-offs/settlements, recent delinquency, thin file. Deterministic Python, never the LLM.
6. **Verification** (`app/verification.py`): name fuzzy match ≥ 85, DOB exact, PAN by keyed hash (full PAN) or visible digits (masked PAN), report ≤ 90 days old.
7. **Tamper signals** (`app/tamper.py`): PDF-editor producers, modified after creation, incremental saves, score font different from the rest of the file, score outside 300–900, totals not adding up. Browser "print to PDF" producers are normal for genuine downloads and are not flagged.
8. **Status**: `expired` if older than 90 days; `needs_review` on any critical flag, any file-tamper warning, OCR, or overall confidence < 0.8; `rejected` if unreadable, wrong/missing password or not a credit report; otherwise `analysed`.
9. **Insights**: score band, five factor cards and a prioritised improvement plan, computed from features. With an LLM key, a short AI summary rephrases those facts.

The full PAN and phone number never leave the pipeline: outputs contain only masked values.

### Known limitations

- **CRIF repayment timeline**: CRIF marks on-time months with coloured icons that have no text, so only explicit DPD numbers and "not reported" can be read. The LLM reading does not see the icons either.
- **Experian / Equifax**: the rule-based parser handles the common "Label: value" layout (and our samples). Real layouts vary by channel, so these rely more on the LLM reading, and land in review when confidence is low.
- The **Isolation Forest anomaly score** marks unusual combinations of report features with an `unusual_profile` info flag for officers; it does not force a review on its own.

## Models

Trained artefacts live in `models/<version>/`; `models/CURRENT` names the version in use. `training/export_models.py` exports them to JSON in `lib/ml/models/`, which the web app runs in Node (XGBoost trees with TreeSHAP, logistic regression, isotonic calibration). Each version folder has `metrics.json`, `metadata.json`, a `model_card_*.md` per model and `fairness_report.md`.

| Model | What it predicts | Current family (synthetic data) | Held-out result |
|---|---|---|---|
| Approval | probability a lender approves (isotonic-calibrated) | CatBoost | ROC-AUC 0.975, KS 0.82 |
| Default risk | probability of 90+ DPD in 12 months (calibrated); bands Low < 5%, Medium < 15%, High | Logistic regression | ROC-AUC 0.845, KS 0.54 |
| Safe amount | share of income the new EMI can take, turned into rupees and capped by the product's FOIR | CatBoost | R² 0.98 in rupees, median error 5% |
| Rate | likely annual rate, clipped to the product's band | XGBoost | R² 0.986, MAE 0.39 pp |
| Anomaly | Isolation Forest on report features | — | 99.5th-percentile threshold |

Every model is chosen by comparing Logistic Regression/Ridge, Random Forest, XGBoost, LightGBM and CatBoost with cross-validation, then tuned with Optuna. **These numbers come from synthetic data and do not show real-world accuracy** — see `training/DATA.md` for downloading Lending Club, Home Credit and Kaggle data and retraining.

Explanations: SHAP top 5 factors for and against approval (product-level attributes are left out), and counterfactuals that only change what a borrower controls (amount, tenure, existing EMIs, card usage, recent applications). A fast deterministic search finds them; DiCE adds more within a 0.8 s budget.

Protected attributes (gender, age, religion, caste) are never model inputs; gender and age are used only in the Fairlearn audit.

### Retraining

```bash
.venv/bin/python -m training.train --rows 40000 --trials 15
```

A walkthrough notebook is in `training/notebooks/01_training_walkthrough.ipynb`.

## Local development

```bash
cd training
uv venv -p 3.11 .venv
uv pip install -p .venv/bin/python -r requirements-dev.txt   # includes training extras
cp .env.example .env   # optional: PAN_HASH_PEPPER (same as the web app), LLM_API_KEY
```

Retrain and export to the web app:

```bash
.venv/bin/python -m training.train --rows 40000 --trials 15
```

```bash
.venv/bin/python -m training.export_models
```

```bash
.venv/bin/python -m training.early_warning
```

Tests and lint:

```bash
.venv/bin/python -m pytest
```

```bash
.venv/bin/ruff check . && .venv/bin/ruff format --check .
```

## Sample reports

`samples/generate.py` creates **synthetic** CIBIL-, CRIF- and Experian-style PDFs (all fake people and numbers, watermarked "SAMPLE – FAKE DATA"): prime, thin file, delinquent, expired, tampered and password-protected (password = date of birth as DDMMYYYY, `10051994`).

```bash
.venv/bin/python -m samples.generate --out samples/output
```

`tests/fixtures/` holds a copy generated with `--as-of 2026-12-01`; tests pin "today" to 2026-12-11 so they never expire.
