# Model card: EMI-miss early warning (2026.12.03-ew-synthetic)

**Purpose.** Estimate the chance that a borrower misses their next EMI, so LoanScope can nudge
them early and suggest restructuring options. It never changes a loan by itself.

**Model.** Logistic regression on standardised features, intercept recalibrated to the base rate.

**Data.** 30,000 synthetic borrower histories (see `training/training/early_warning.py`).
No real personal data. Results describe the synthetic data only and are not evidence of
real-world accuracy.

**Features.** months_on_book, missed_ratio, late_ratio, avg_days_late, partial_count, currently_overdue, emi_to_income, default_prob, days_since_payment. No protected attributes (gender, age, religion, caste).

**Held-out metrics.** ROC-AUC 0.8172, Brier score 0.111,
positive rate 0.182.

**Bands.** low < 15%, medium 15–35%, high ≥ 35%.

**Limits.** Trained on simulated behaviour; retrain on real, consented repayment data before any
real use, and re-run a fairness audit then.
