# LoanScope ML service

FastAPI service that reads credit reports, verifies them and (from Milestone 5) runs the eligibility models. Only the LoanScope Next.js server calls it, with the `X-ML-Secret` header. It is deployed as a Docker app on Hugging Face Spaces.

## Endpoints

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/health` | none | Liveness check (used for cold-start detection) |
| GET | `/model-info` | secret | Parser, LLM and model versions |
| POST | `/extract-report` | secret | Read, verify and analyse one report |

`/extract-report` body:

```json
{
  "report_id": "uuid",
  "file_url": "https://<project>.supabase.co/storage/v1/object/sign/credit-reports/...",
  "mime_type": "application/pdf",
  "password": null,
  "profile": { "full_name": "Asha Rao", "dob": "1994-05-10", "pan_masked": "XXXXX1234F", "pan_hash": "…" },
  "callback_url": "https://your-site.netlify.app/api/ml/report-result"
}
```

Without `callback_url` the result is returned directly. With it, the service answers `202` immediately and POSTs the result to the callback (with the same secret header) when done. This keeps the web app's serverless functions well under their time limits.

## How a report is processed

1. **Download** from an allow-listed host only (`ALLOWED_FILE_HOSTS`), max 10 MB, signature checked (`%PDF`, JPEG, PNG).
2. **Text**: PyMuPDF rebuilds each visual line from word positions (keeping "label  value" columns) and drops rotated text such as diagonal watermarks. Pages with no text layer, and image uploads, go through Tesseract OCR. Encrypted PDFs are opened with the user's password in memory only.
3. **Bureau**: CIBIL, CRIF, Experian or Equifax is detected from signature phrases; "Powered by …" reports are recorded as `aggregator`.
4. **Parsing**: a rule-based parser per layout (`app/extraction/parsers/`). When an LLM key is set, Claude also reads the report (structured output validated by Pydantic). The two readings are merged with per-field confidence: agree 0.97, parser only 0.85, LLM only 0.75, disagree 0.40 (flagged).
5. **Features** (`app/features.py`): utilisation, outstanding, EMIs, DPD counts and maxima over 12/24 months, enquiries in 3/6/12 months, credit age, secured mix, write-offs/settlements, recent delinquency, thin file. Deterministic Python, never the LLM.
6. **Verification** (`app/verification.py`): name fuzzy match ≥ 85, DOB exact, PAN by keyed hash (full PAN) or visible digits (masked PAN), report ≤ 90 days old.
7. **Tamper signals** (`app/tamper.py`): PDF-editor producers, modified after creation, incremental saves, score font different from the rest of the file, score outside 300–900, totals not adding up. Browser "print to PDF" producers are normal for genuine downloads and are not flagged.
8. **Status**: `expired` if older than 90 days; `needs_review` on any critical flag, any file-tamper warning, OCR, or overall confidence < 0.8; `rejected` if unreadable, wrong/missing password or not a credit report; otherwise `analysed`.
9. **Insights**: score band, five factor cards and a prioritised improvement plan, computed from features. With an LLM key, a short AI summary rephrases those facts.

The full PAN and phone number never leave the service: outputs contain only masked values.

### Known limitations

- **CRIF repayment timeline**: CRIF marks on-time months with coloured icons that have no text, so only explicit DPD numbers and "not reported" can be read. The LLM reading does not see the icons either.
- **Experian / Equifax**: the rule-based parser handles the common "Label: value" layout (and our samples). Real layouts vary by channel, so these rely more on the LLM reading, and land in review when confidence is low.
- **Isolation Forest anomaly score** is added with the models in Milestone 5 (`anomaly_score` is `null` until then).

## Local development

```bash
cd ml-service
uv venv -p 3.11 .venv
uv pip install -p .venv/bin/python -r requirements-dev.txt
cp .env.example .env   # set ML_SERVICE_SECRET and PAN_HASH_PEPPER (same pepper as the web app)
.venv/bin/uvicorn app.main:app --reload --port 8000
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

## Deploying to Hugging Face Spaces

Step-by-step instructions are in the main [README](../README.md#ml-service-on-hugging-face) (added in Milestone 11). In short: create a Docker Space, push this folder, and set `ML_SERVICE_SECRET`, `PAN_HASH_PEPPER`, `LLM_API_KEY` and `ALLOWED_FILE_HOSTS` as Space secrets.
