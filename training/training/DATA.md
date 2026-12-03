# Training data: sources, download steps, feature mapping and limits

LoanScope's models use one **unified feature schema** (`app/models/schema.py`), shaped like the features LoanScope derives from an Indian credit report plus the user's profile and the loan being asked for. Every dataset is mapped into that schema before training.

## What trains on what

| Model | Label | Real source when downloaded | Otherwise |
|---|---|---|---|
| Approval | lender approved (1/0) | Lending Club accepted + rejected, Kaggle Loan Prediction | synthetic |
| Default risk (PD) | 90+ days past due within 12 months | Lending Club (charged off / default), Home Credit `TARGET` | synthetic |
| Safe amount | share of income the new EMI can safely take | none (no public dataset has it) | synthetic |
| Interest rate | annual rate offered | Lending Club `int_rate` | synthetic |
| Anomaly (Isolation Forest) | unlabelled | synthetic only | synthetic |

`training/datasets.py` picks, per model, the real rows that carry its label (at least 1,000), and falls back to the synthetic rows otherwise. `metadata.json` records the source of every model (`task_data_sources`).

## Synthetic data (default)

`training/synthetic.py` generates fake Indian borrowers from a hidden creditworthiness factor that the models never see. Income, scores, utilisation, delinquencies, enquiries and the loan request are drawn with realistic correlations, and the four outcomes are produced from them with noise. Gender and age are generated **for the fairness audit only** and have no direct effect on outcomes.

Synthetic data proves the pipeline works end to end. **Its metrics say nothing about real-world accuracy.**

## Downloading the real datasets

You need a free Kaggle account and its API token (Kaggle → Settings → API → Create New Token, which downloads `kaggle.json`; place it in `~/.kaggle/kaggle.json`).

```bash
cd ml-service
```

```bash
.venv/bin/pip install kaggle
```

```bash
mkdir -p training/data/raw/lendingclub training/data/raw/homecredit training/data/raw/kaggle-loan
```

1. **Lending Club** (approval, default, rate): <https://www.kaggle.com/datasets/wordsforthewise/lending-club>

   ```bash
   .venv/bin/kaggle datasets download -d wordsforthewise/lending-club -p training/data/raw/lendingclub --unzip
   ```

   Expected files: `accepted_2007_to_2018Q4.csv.gz`, `rejected_2007_to_2018Q4.csv.gz` (about 1.6 GB together).

2. **Home Credit Default Risk** (default): <https://www.kaggle.com/competitions/home-credit-default-risk> — accept the competition rules on the website first.

   ```bash
   .venv/bin/kaggle competitions download -c home-credit-default-risk -f application_train.csv -p training/data/raw/homecredit
   ```

   Unzip if needed so `training/data/raw/homecredit/application_train.csv` exists.

3. **Kaggle Loan Prediction** (approval sanity baseline): <https://www.kaggle.com/datasets/altruistdelhite04/loan-prediction-problem-dataset>

   ```bash
   .venv/bin/kaggle datasets download -d altruistdelhite04/loan-prediction-problem-dataset -p training/data/raw/kaggle-loan --unzip
   ```

   Rename the training file to `train.csv` if it is called `train_u6lujuX_CVtuZ9i.csv`.

`training/data/raw/` is git-ignored: datasets are never committed.

Then train, for example:

```bash
.venv/bin/python -m training.train --data lendingclub --rows 200000 --trials 30
```

## Feature mapping

| LoanScope feature | Lending Club | Home Credit | Kaggle Loan Prediction |
|---|---|---|---|
| monthly_income | `annual_inc` / 12, USD→INR, rescaled to Indian income levels | `AMT_INCOME_TOTAL` / 12 | `ApplicantIncome` |
| other_income | — | — | `CoapplicantIncome` |
| requested_amount | `loan_amnt` (same rescaling) | `AMT_CREDIT` | `LoanAmount` × 1000 |
| tenure_months | `term` | `AMT_CREDIT` / `AMT_ANNUITY` | `Loan_Amount_Term` |
| credit_score | FICO midpoint mapped 300–850 → 300–900 | mean of `EXT_SOURCE_1..3` × 600 + 300 | `Credit_History` 1 → 740, 0 → 560 |
| credit_utilisation | `revol_util` | — | — |
| active_accounts | `open_acc` | — | — |
| dpd_30_plus_24m | `delinq_2yrs` | — | — |
| enquiries_6m | `inq_last_6mths` | `AMT_REQ_CREDIT_BUREAU_YEAR` / 2 | — |
| existing_emi | `dti` × income | — | — |
| written_off_count | `pub_rec` | — | — |
| years_in_job | `emp_length` | `DAYS_EMPLOYED` | — |
| employment_type | (salaried) | `NAME_INCOME_TYPE` | `Self_Employed` |
| residence_type | `home_ownership` | `NAME_HOUSING_TYPE` | — |
| defaulted | `loan_status` charged off / default | `TARGET` | — |
| approved | accepted = 1, rejected = 0 | — | `Loan_Status` |
| rate | `int_rate` | — | — |
| gender / age (audit only) | — | `CODE_GENDER`, `DAYS_BIRTH` | `Gender` |

Columns marked "—" are filled with neutral defaults (`_neutral()` in `datasets.py`).

## Limitations (please read before quoting results)

- **Different credit systems.** Lending Club is a US marketplace (FICO scores, USD); Home Credit lends mostly to thin-file borrowers in Eastern Europe and Asia. Neither is an Indian bureau. Score rescaling (FICO→CIBIL range, external sources→300–900) is a linear approximation, not an equivalence.
- **Missing bureau detail.** None of the datasets has month-by-month DPD strings, settled accounts, secured/unsecured mix or Indian product types. Those features are neutral defaults for real rows, so the models learn their effect only from synthetic data.
- **Selection bias.** Default labels exist only for approved loans (reject inference is not attempted). Lending Club's rejected file has very few fields, so its income is imputed.
- **Safe amount has no public ground truth.** It is learned from synthetic affordability rules and always capped by the product's FOIR limit at prediction time.
- **Fairness.** Real datasets carry only gender and age; religion and caste are not available, so they cannot be audited here. They are never model inputs.
- **Drift.** Lending patterns change. Monitor population stability (PSI) and retrain at least every six months (admin monitoring, Milestone 10).
