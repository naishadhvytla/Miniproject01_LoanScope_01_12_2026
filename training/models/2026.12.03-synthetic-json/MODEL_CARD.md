# LoanScope models 2026.12.03-synthetic-json

Trained 2026-12-03T18:12:35+00:00 on **synthetic** data. These numbers come from synthetic data and do not show real-world accuracy.

| Model | Family | Held-out result |
|---|---|---|
| Approval | XGBoost + isotonic calibration | ROC-AUC 0.975, PR-AUC 0.980, KS 0.826, Brier 0.061 |
| Default risk (PD) | Logistic regression + isotonic calibration | ROC-AUC 0.846, KS 0.533, Brier 0.076 |
| Safe amount | XGBoost on safe EMI share | R² 0.950 on the share; R² 0.984 in rupees, median error 5.5% |
| Rate | XGBoost | R² 0.986, MAE 0.39 percentage points |
| Anomaly | Robust z-scores (top-3 mean) | threshold 21.246274 (99.5th percentile) |

Inputs: 46 model features (income, expenses, EMIs, credit-report features, the loan asked for, product family). Protected attributes (gender, age, religion, caste) are never inputs.

## Fairness audit (approval at 60%)

| Group | Parity ratio | Parity difference | Equalised odds difference | Needs investigation |
|---|---|---|---|---|
| gender | 0.9725 | 0.0161 | 0.0088 | no |
| age_group | 0.9076 | 0.058 | 0.0534 | no |

A parity ratio below 0.8 or a difference above 0.1 needs investigation. Religion and caste are not in the data and cannot be audited.

## Limits

- Synthetic training data; retrain on real data (training/DATA.md) before relying on the numbers.
- Explanations are exact TreeSHAP values of the approval model, summed back to the original features.
- Indicative only: the lender makes the decision.
