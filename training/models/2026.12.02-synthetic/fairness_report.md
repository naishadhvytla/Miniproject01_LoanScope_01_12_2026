# Fairness report

Models version `2026.12.02-synthetic`. Gender and age are not model inputs; this audit checks outcomes across groups on the held-out test set (Fairlearn MetricFrame).

Rule of thumb: a demographic parity ratio below 0.8 (four-fifths rule) or a difference above 0.1 needs investigation. Equalised odds difference is the largest gap in true- or false-positive rates.

## Approval model by gender

| Group | Count | Approval rate | True positive rate | False positive rate |
|---|---|---|---|---|
| female | 3534 | 0.5736 | 0.9165 | 0.0869 |
| male | 4466 | 0.5934 | 0.9177 | 0.0989 |

Demographic parity difference **0.0198**, ratio **0.9666**, equalised odds difference **0.012**. Within the rule-of-thumb limits.

## Approval model by age group

| Group | Count | Approval rate | True positive rate | False positive rate |
|---|---|---|---|---|
| 21–30 | 2271 | 0.576 | 0.9098 | 0.0946 |
| 31–45 | 4349 | 0.5817 | 0.9113 | 0.0946 |
| 46–60 | 1313 | 0.607 | 0.9482 | 0.0883 |
| 60+ | 67 | 0.6269 | 0.9302 | 0.0833 |

Demographic parity difference **0.0509**, ratio **0.9188**, equalised odds difference **0.0385**. Within the rule-of-thumb limits.

## Default-risk calibration by gender

| Group | Count | Mean predicted PD | Actual default rate |
|---|---|---|---|
| female | 3522 | 0.1183 | 0.1124 |
| male | 4478 | 0.1161 | 0.117 |

## Default-risk calibration by age group

| Group | Count | Mean predicted PD | Actual default rate |
|---|---|---|---|
| 21–30 | 2352 | 0.1126 | 0.1148 |
| 31–45 | 4304 | 0.1168 | 0.1106 |
| 46–60 | 1281 | 0.1259 | 0.1304 |
| 60+ | 63 | 0.1243 | 0.1111 |

