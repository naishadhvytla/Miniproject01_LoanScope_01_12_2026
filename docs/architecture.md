# LoanScope architecture

LoanScope is one Next.js 15 application (App Router, Node 22) with a PostgreSQL database and an auth server. Everything runs on Voroa: the web service, Voroa PostgreSQL and Voroa Auth. There is no separate ML service. Report reading, the ML models and the AI calls all run inside the web app's server code.

## System

```mermaid
flowchart LR
  subgraph Browser
    UI[Pages: customer, officer/admin, assistant widget]
    SW[Service worker: offline page, calculators, static assets]
  end
  subgraph Voroa
    subgraph Web["Web service (Next.js, Node 22)"]
      MW[middleware: session check for protected paths]
      API[API routes /api/*]
      RP["Report reader: pdf.js → parsers → features → verification → tamper checks"]
      ML["Models in Node: XGBoost + TreeSHAP, calibration, counterfactuals, early warning"]
      AI["LLM client: any chat model, per-feature model, backups, tool loop"]
      KB[Knowledge-base search: Postgres full-text]
    end
    PG[(PostgreSQL: data, report PDFs, sessions, audit log, KB)]
    AUTH[Voroa Auth: sign-up, password, email confirm/reset]
  end
  LLM[(LLM gateway, e.g. ScaleMax)]
  RZP[(Razorpay test mode)]
  MAIL[(Resend email, optional)]
  GH[GitHub Actions: daily job]

  UI --> MW --> API
  API --> RP --> ML
  API --> AI --> KB
  API --> PG
  API --> AUTH
  AI --> LLM
  API --> RZP
  RZP -- webhook --> API
  API --> MAIL
  GH -- "POST /api/jobs/daily (Bearer CRON_SECRET)" --> API
```

Key choices:

- **Sessions**: Voroa Auth checks the password. The app then creates its own session row (`public.sessions`, hashed secret) and an httpOnly cookie, so sessions can be listed, revoked and ended everywhere. No auth token reaches the browser.
- **Authorisation**: every query runs on the server with explicit ownership checks (`user_id = $session`). Staff routes check the role on every request. Postgres triggers are the backstop for business rules (below), so a bug in the app cannot approve an ineligible loan or rewrite an EMI.
- **Models**: trained in Python (`training/`), exported to JSON (`lib/ml/models/`) and run in TypeScript. Parity tests check that Node and Python give the same outputs.
- **Report files**: stored as `bytea` in Postgres (no object storage needed), kept only with the customer's consent, and deleted after 180 days.
- **AI**: any chat model the key can use. `lib/ai/models.ts` reads the key's model list (`GET /v1/models`, cached 10 minutes) with each model's capabilities. Admins choose a default model, a model per feature (assistant, report reading, insights, repayment tips), up to 5 backups and the models customers may pick in the assistant (**Admin → AI models**, stored in `app_settings`). `lib/ai/llm.ts` calls every model through the gateway's OpenAI-compatible API (the Anthropic Messages API for models listed as Anthropic-only, or for `claude-*` without a gateway; `LLM_API_STYLE` forces one), with streaming and tool calls. A busy model is retried once, then the next model in the chain answers; models without tools answer without them, and reasoning models get `max_completion_tokens`. Report text and user data go into prompts inside tagged blocks marked as data, never instructions.

## Data model (main tables)

```mermaid
erDiagram
  profiles ||--o{ sessions : has
  profiles ||--o{ consents : gives
  profiles ||--o{ credit_reports : uploads
  credit_reports ||--o| report_files : "PDF (with consent)"
  credit_reports ||--o| credit_report_data : "extracted, features, insights"
  credit_reports ||--o{ credit_accounts : lists
  credit_reports ||--o{ credit_enquiries : lists
  profiles ||--o{ eligibility_assessments : gets
  credit_reports ||--o{ eligibility_assessments : "based on"
  loan_categories ||--o{ loan_products : contains
  loan_products ||--o{ eligibility_assessments : "for"
  eligibility_assessments ||--o| predictions : "approval, default, safe amount, rate, SHAP"
  profiles ||--o{ loan_applications : submits
  loan_products ||--o{ loan_applications : "for"
  eligibility_assessments ||--o{ loan_applications : "gated by"
  loan_applications ||--o{ application_status_history : "audit trail"
  loan_applications ||--o{ repayment_schedules : "EMI rows"
  loan_applications ||--o{ payments : "orders"
  loan_applications ||--o{ early_warnings : "monthly risk"
  profiles ||--o{ notifications : receives
  profiles ||--o{ chat_sessions : "assistant history"
  chat_sessions ||--o{ chat_messages : contains
  profiles ||--o{ support_tickets : raises
  kb_documents ||--o{ kb_chunks : "searchable sections"
  profiles ||--o{ audit_logs : "actor"
```

Rules enforced inside Postgres (tested in `tests/db/schema.test.ts`):

| Rule | Where |
|---|---|
| Profile completeness is computed by the database | `app.profile_completeness`, trigger `compute_completeness` |
| One account per PAN; only masked PANs stored | unique `pan_hash`, check on `pan_masked` |
| An assessment needs the applicant's own analysed, unexpired report and a complete profile, and never outlives the report | trigger `eligibility_gate` |
| Applications follow a status machine; submitting needs a current "eligible" result and an amount within the safe amount; approval re-checks eligibility and needs an officer and a reason | trigger `loan_applications_gate`, history trigger |
| A schedule needs an approved loan; a loan is active only with a schedule and closes only when every EMI is paid | `repayment_schedules_insert_guard`, `loan_applications_lifecycle` |
| EMI amounts and dates are locked; payments cannot be reduced; instalment status is derived from dates (IST) and payments | `repayment_schedules_guard`, `app.instalment_status` |

## Report to repayment

```mermaid
sequenceDiagram
  actor C as Customer
  participant W as Web app
  participant DB as Postgres
  participant L as LLM (optional)
  actor O as Loan officer

  C->>W: Upload bureau PDF (+ password if protected)
  W->>DB: credit_reports (processing) + report_files
  W->>W: pdf.js text → bureau detection → parser → features
  W->>W: verify name/DOB/PAN hash, date ≤ 90 days, tamper checks, anomaly score
  opt AI allowed by consent
    W->>L: facts only (no PAN/phone) → plain-language summary
  end
  Note over W: Upload answers at once; reading runs in the background and the page refreshes
  W->>DB: status analysed | needs_review (incl. unknown layouts and scans) | rejected | expired, accounts, insights
  alt needs_review
    O->>W: Admin → Report reviews: PDF beside extracted data, accept/correct or reject
    W->>DB: status + reviewed_by, customer notified
  end
  C->>W: Check eligibility
  W->>W: rules per product + approval/default/safe-amount/rate models + SHAP + counterfactuals
  W->>DB: eligibility_assessments + predictions (gate trigger)
  C->>W: Apply (amount ≤ safe amount)
  W->>DB: loan_applications submitted (gate trigger), history
  O->>W: Review → approve with reason
  W->>DB: approved (eligibility re-checked), customer notified
  O->>W: Disburse (simulated)
  W->>DB: schedule rows (reducing balance) → active
  C->>W: Pay EMI (Razorpay test or built-in test provider)
  W->>DB: verify signature, apply once (idempotent), mark paid, close when all paid
  Note over W,DB: Daily job: statuses, reminders and monthly statements (deduplicated), early warnings, clean-up
```

## Assistant

`POST /api/assistant` streams NDJSON events (`session`, `tool`, `text`, `sources`, `error`):

1. The request is validated and rate-limited, and PII in the message is masked.
2. Four knowledge-base passages are retrieved (Postgres full-text search over `db/kb/*.md`, product pages and admin-added documents) and placed in a `<knowledge>` block with numbers, so the model can cite them as `[n]`.
3. The model can call tools, up to 4 rounds: EMI and safe-loan calculators, product comparison, knowledge-base search, and, for signed-in users only and scoped to their own data, eligibility, credit summary, application status, repayment schedule, decision explanations and "talk to a loan officer" (creates a support ticket).
4. Signed-in conversations are saved (`chat_sessions`) and can be deleted by the user.

## Admin portal (`/admin`)

| Area | Who | What |
|---|---|---|
| Overview | officer, admin | Queues, users, reports, eligibility and approval rates, applications by status, EMI collection rate, risk mix, daily job (admins: Run now), AI portfolio insights from aggregates only (admins) |
| Applications | officer, admin | Queue, model assessment with SHAP, review / approve / reject with reason, disburse |
| Report reviews | officer, admin | To review (flagged, unreadable or stuck reports), All reports (search), Reviewed. Stored PDF beside the extracted data (each view audited); correct score/date, or type the key figures when the reader could not handle the layout; read again; accept or reject |
| Support | officer, admin | Tickets from the assistant; reply and resolve; customer notified |
| Products | admin | Description, visibility and eligibility rules (validated JSON); updates the site and the knowledge base |
| Knowledge base | admin | Documents and section counts; add markdown, text or PDF; delete added documents |
| Models | admin | Test metrics, fairness audit by gender and age group, PSI drift (last 30 days vs before), prediction histogram, versions in use |
| AI models | admin | Chat models the key can use; default model, model per feature, backups, assistant model picker; test any model; changes audited |
| Audit log | admin | Filter by entity, action and actor; paged |
| Users | admin | Change roles (not your own; at least one admin remains; sessions revoked on change) |

## Platform

- **Security headers** (`next.config.ts`): CSP (self, plus Razorpay Checkout), HSTS, nosniff, `X-Frame-Options: SAMEORIGIN`, referrer policy, permissions policy.
- **PWA**: `app/manifest.ts` and `public/sw.js`. Personal pages and API responses are never cached. Calculators, static assets and an offline page are.
- **Health**: `/api/health` (liveness, used by Voroa before a deploy goes live) and `/api/health?deep=1` (database readiness).
- **Bureau adapters** (`lib/bureau/providers.ts`): `ManualUploadProvider` is live. CIBIL, Experian, Equifax, CRIF and Account Aggregator are stubs behind `BUREAU_DIRECT_PULL`, which need commercial agreements.
- **Extras**: watermarked sample loan agreement + Key Fact Statement PDF for approved loans (`pdf-lib`), monthly statements by the daily job, referral links (`/r/<code>`).
- **Deploy**: `voroa.yaml` (database + web service, pre-deploy migrations, health check). Daily job via `.github/workflows/daily-job.yml`.
