# LoanScope — Product Requirements Document (PRD)

**Version:** 1.0 · **Date:** 2026-12-01 · **Owner:** Naishadh Vytla · **Guide:** Karunakar Eede
**Stack:** Next.js (TypeScript) on Netlify · Supabase (Postgres, Auth, Storage, pgvector) · Python ML service (FastAPI)

---

## 1. Product summary

LoanScope is an AI-driven loan guidance and application platform. A user signs up, uploads their own credit report (CIBIL / Experian / Equifax / CRIF High Mark), and LoanScope reads and verifies it. It then predicts eligibility, a safe loan amount, a likely interest rate and default risk, explains every decision, and lets the user apply for a loan, which a loan officer approves or rejects. The platform also includes a set of financial calculators and an AI assistant that answers loan questions in plain language.

**Hard business rule:** a user **cannot see loan eligibility and cannot apply for any loan** until they have uploaded a credit report that has been successfully analysed and is still valid. Only users the system marks **Eligible** for a product can submit an application for that product. Only an application that passed eligibility can be **Approved**.

### 1.1 Goals
1. Give borrowers clarity on eligibility, safe borrowing amount, EMI and repayment impact before they apply.
2. Use explainable ML so every decision says *why*, plus *what to change* to qualify.
3. Make the experience minimal, fast and trustworthy, in the style of leading Indian loan marketplaces (clean white UI, mega-menu navigation by loan category).
4. Be "AI-loaded": AI is used in report parsing, eligibility, pricing, risk, early warning, explanations, recommendations and the chatbot.

### 1.2 Non-goals (for v1)
- Disbursing real money or acting as a regulated lender. LoanScope is a decision-support and application-management platform. Approval is an in-platform decision by a loan officer role.
- Live credit bureau APIs (not accessible). Reports are uploaded manually. A bureau adapter interface is built so APIs can plug in later (§14).

---

## 2. Users and roles

| Role | Description | Key permissions |
|---|---|---|
| **Visitor** | Not logged in | Browse loan catalogue, calculators, chatbot (general questions only, rate-limited) |
| **Customer** | Logged-in borrower | Profile, upload reports, view eligibility and predictions, apply, track, repayment schedule, pay EMI (test mode), chatbot with personal context |
| **Loan Officer** | Internal reviewer | Review credit report verification flags, review applications, approve/reject with reason, view SHAP explanations |
| **Admin** | Platform owner | Everything above + manage loan products and rules, manage KB documents for chatbot, model monitoring, user management, audit logs |

Roles are stored in `profiles.role` and enforced by Supabase Row Level Security (RLS) **and** server-side checks.

---

## 3. Authentication (all through Supabase Auth)

1. **Google OAuth:** Supabase Google provider.
2. **Phone OTP via Twilio Verify:** Supabase Phone provider configured with **Twilio Verify** (not plain Twilio SMS). Indian numbers (+91) by default, E.164 validation.
3. **Account linking:** a user who signs in with Google must verify a mobile number before uploading a report or applying (`profiles.phone_verified = true`). A user who signs in with phone must add an email (Google link or email OTP) before applying.
4. Session handling with `@supabase/ssr` (cookie-based) in Next.js middleware. Protected routes redirect to `/login?next=…`.
5. OTP rate limiting: rely on Supabase limits + UI cooldown timer (30s resend, max 5 per hour shown to user).
6. Logout everywhere, active sessions list on the profile page.

---

## 4. User profile (dedicated)

Route: `/profile`. Sections:

- **Personal:** full name (must match report), DOB, gender (optional, *never* used as a model feature), PAN (stored masked as `XXXXX1234X` + SHA-256 hash for matching; never store the full PAN in plain text), address, city, state, pincode.
- **Employment:** type (Salaried / Self-employed professional / Self-employed business / Student / Retired / Homemaker), employer or business name, years in current job/business, total experience, profession (Doctor, CA, etc.).
- **Financials:** monthly net income, other income, monthly expenses, existing EMIs (auto-filled from report, editable with flag), dependants, residence type (owned / rented / family).
- **Documents:** credit reports (history with status and expiry), optional income proof (salary slip / ITR / bank statement PDF) for future verification.
- **Consents:** DPDP Act 2023 consent records (data processing, AI processing, report storage), timestamped and revocable. Revoking deletes the stored reports.
- **Security:** linked sign-in methods, active sessions, delete account (hard-delete personal data, keep anonymised audit rows).
- **Profile completeness meter.** Eligibility needs 100% of the required fields.

---

## 5. Credit report upload and analysis (core gate)

### 5.1 Upload
- Route: `/credit-report/upload`. Accept PDF (max 10 MB). Image (JPG/PNG) accepted with OCR.
- Password-protected PDFs: prompt for the password (CIBIL reports are often protected with DOB-based passwords). Use it only in memory and never store it.
- Stored in Supabase Storage private bucket `credit-reports/{user_id}/{report_id}.pdf`, accessed only via short-lived signed URLs.
- Explicit consent checkbox before upload.

### 5.2 Extraction pipeline (ML service)
1. **Text extraction:** PyMuPDF / pdfplumber. If there is no text layer, OCR (Tesseract or the LLM's vision input).
2. **Bureau detection:** CIBIL / Experian / Equifax / CRIF from layout/keywords.
3. **LLM structured extraction:** send the text to the LLM with a strict JSON schema (validated with Pydantic). Fields:
   - bureau, report_date, control/report number
   - name, DOB, PAN (masked), mobile, addresses
   - credit_score (300–900; handle "NA/NH" for thin files)
   - accounts[]: lender, type (credit card, personal, home, auto, gold, etc.), ownership, sanctioned amount / credit limit, current balance, overdue amount, EMI, open/closed, opened date, DPD history string (last 36 months), written-off / settled flags
   - enquiries[]: date, lender, purpose, amount
4. **Derived features (deterministic Python, not LLM):** total active accounts, credit utilisation %, total outstanding, total existing EMI, max DPD in 12/24 months, count of 30+/60+/90+ DPD, written-off / settled count, enquiries in last 3/6/12 months, credit age (oldest account), secured vs unsecured mix, recent delinquency flag.
5. **Verification and fraud checks:**
   - Name fuzzy-match (≥ 85) and DOB exact match with the profile; PAN hash match if the report shows a PAN.
   - Report date ≤ **90 days** old (configurable). After that, status becomes `expired` and eligibility is locked until re-upload.
   - Tamper signals: PDF metadata producer/creation-vs-modification date, font inconsistencies, edited-text heuristics, score not matching the bureau's range, totals not adding up.
   - Confidence score per field. If overall confidence < threshold or any tamper flag → status `needs_review` and the report goes to the Loan Officer queue.
6. **Statuses:** `uploaded → processing → analysed | needs_review | rejected | expired`. Show live status on screen with Supabase Realtime.

### 5.3 Report insights page (`/credit-report/[id]`)
- Score gauge (300–900) with band: Poor <600, Fair 600–649, Good 650–749, Excellent 750+.
- Factor cards: payment history, utilisation, credit age, credit mix, enquiries, each with an impact level and an AI explanation.
- Accounts table, enquiries timeline, DPD heatmap.
- **AI Score Improvement Plan:** personalised, prioritised actions with estimated impact (e.g. "Bring card utilisation from 72% to below 30%").
- Download a LoanScope summary PDF.

---

## 6. Loan catalogue (information architecture)

Mega-menu navigation with 4 categories. Each product is a row in `loan_products` with its own page, rules and copy. Product pages are SEO-friendly (SSG/ISR).

**Personal Loan**
- Overview: Personal Loan, Pre-Approved Personal Loan, Personal Loan Interest Rates, Personal Loan App, Personal Loan Low CIBIL Score, Personal Loan Balance Transfer, Loan on Credit Card
- By Amount: 5, 10, 20, 30, 40, 50 Lakh
- By Type: Salaried, Self-Employed, Senior Citizens, Students, Doctors, Women
- By Need: Medical, Travel, Debt Consolidation, Wedding, Overdraft, Flexi, Short Term, Term Loan

**Business Loan**
- Overview: Business Loan, Business Loan Interest Rates, Business Loan Low CIBIL Score, MSME Loan
- By Schemes: Dairy Farming, Small Business, Goat Farming, Startups, Poultry Farm, Professional Loan
- By Need: Mudra, PMEGP, Letter of Credit, CGTMSE, Overdraft, Working Capital
- By Profession: CA, Doctors

**Home Loan**
- Overview: Home Loan, Home Loan Interest Rates, Home Loan Balance Transfer, Home Loan Low CIBIL Score
- By Amount: 20 L, 40 L, 60 L, 1 Cr, 2 Cr, 5 Cr
- By Schemes: Home Renovation, Plot, Top-up, Home Construction, NRI, Home Extension
- By Profession: Self-Employed, Women

**Other Loans**
- Loan Against Property, Loan Against Car, Micro Loan, Two Wheeler, Gold, Education, Car Loan

### 6.1 Product rules (configurable by Admin, stored in `loan_products.rules` JSONB)
`min_age, max_age_at_maturity, min_monthly_income, allowed_employment_types, min_credit_score, max_foir (fixed obligations to income ratio), min_amount, max_amount, min_tenure_months, max_tenure_months, base_rate_min, base_rate_max, interest_type (reducing/flat), rate_type (fixed/floating), processing_fee_pct, secured (bool), max_ltv (secured loans), collateral_type, max_dpd_30_last_12m, allow_written_off (bool), special_flags (e.g. women_rate_concession, senior_citizen, student_co_applicant_required)`.

Seed realistic defaults for every product (e.g. Personal: score ≥ 700, FOIR ≤ 50%; "Low CIBIL" variants: score ≥ 600 at higher rates; Gold: no score minimum, LTV ≤ 75%; Home: FOIR ≤ 60%, LTV ≤ 75–90% by slab; Education: co-applicant required).

---

## 7. Eligibility engine (hybrid: rules + ML)

Runs only when: profile complete, phone verified, valid `analysed` credit report exists.

**Step 1: Hard rule gates (deterministic, per product).** Age, income, employment type, score minimum, FOIR, recent severe delinquency, write-offs. Failing any gate → `Not Eligible` for that product, with the exact failed rule(s) shown.

**Step 2: ML predictions (ML service)** for products that pass the gates:
| Model | Type | Output |
|---|---|---|
| Approval model | Classifier (XGBoost / LightGBM / CatBoost, best by CV) | `approval_prob` (calibrated) |
| Default-risk (PD) model | Classifier, calibrated (isotonic) | `default_prob`, risk band Low/Medium/High |
| Safe amount model | Regressor + FOIR constraint layer | `max_safe_amount`, recommended amount, recommended tenure |
| Rate model | Regressor (risk-based pricing), clipped to product min/max | `predicted_rate` |

**Step 3: Decision.**
`Eligible` if gates pass AND approval_prob ≥ 0.60 AND risk band ≠ High (thresholds configurable).
`Conditionally Eligible` (lower amount / co-applicant / secured option) if 0.45–0.60 or Medium-High risk.
Otherwise `Not Eligible`.

**Step 4: Explanations.** SHAP top 5 positive and negative factors per prediction, rendered as plain-language bars + LLM-written summary. **Counterfactuals** (DiCE) on actionable features only (utilisation, existing EMI, requested amount, tenure, enquiries; never age, gender or other protected attributes): "Reduce requested amount to ₹3.2 L or extend tenure to 48 months to become eligible."

**Step 5: Product matching.** Rank all eligible products for the user (best rate, highest approval chance), and show a "Recommended for you" carousel.

Eligibility results are stored in `eligibility_assessments` (+ `predictions`) with model version. They expire with the report.

---

## 8. Loan application lifecycle

1. From an **Eligible** product only, user starts an application: amount (≤ max_safe_amount; above that is blocked with an explanation), tenure, purpose, co-applicant (if required), collateral details (secured loans).
2. Pre-submit summary: EMI, total interest, total payable, processing fee, APR, first-EMI date, amortisation preview.
3. Server re-checks eligibility at submit time (the report must still be valid, and the result is recomputed if the profile changed).
4. Statuses: `draft → submitted → under_review → approved | rejected → disbursed (simulated) → active → closed`; also `cancelled` (by user before decision). Every change is logged in `application_status_history`.
5. Loan Officer dashboard: queue, SHAP explanation, report summary, flags, approve/reject with mandatory reason. **Approve is disabled server-side unless the linked assessment is `Eligible`.**
6. Notifications (in-app + email via Supabase/Resend, SMS for key events via Twilio): submitted, approved, rejected, EMI due in 3 days, EMI missed.
7. User can update a `draft`, or cancel before decision.

---

## 9. Repayments

- On approval/disbursal, generate the full amortisation schedule (reducing balance): month, due date, EMI, principal, interest, opening/closing balance.
- Track paid / due / overdue / partially paid. Dashboard progress ring (principal repaid %).
- **EMI payment:** Razorpay **test mode** checkout, verified by webhook (Netlify function, signature check) before marking paid.
- Prepayment / part-payment simulation and foreclosure quote.
- **EMI-miss early warning model:** daily scheduled job predicts the chance of missing the next EMI from payment behaviour. High risk → proactive nudge + restructuring tips from the AI assistant.

---

## 10. Calculators (`/calculators`, public, no login)

Each calculator: sliders + inputs, live result, chart (Recharts), amortisation table where relevant, "Explain this" button (AI explains the result), share link with query params.

1. **EMI Calculator:** principal, rate, tenure (months/years); EMI, total interest, total payable, pie chart, yearly amortisation.
2. **Safe Loan Estimator:** income, expenses, existing EMIs, tenure, rate, target FOIR; max safe EMI and safe loan amount, with comfort zones (Safe / Stretch / Risky). Clearly labelled *indicative*; real eligibility needs a report.
3. **Interest Types Explainer + Comparator:**
   - Flat vs Reducing balance (same inputs, show the effective rate of the flat loan)
   - Fixed vs Floating (simulate rate shocks ±1–2%)
   - Simple vs Compound interest
   - APR calculator including processing fee
   - Short educational cards for each type
4. **Prepayment Calculator:** reduce EMI vs reduce tenure; interest saved.
5. **Balance Transfer Calculator:** savings after the new lender's fee.
6. **Home Loan Affordability:** property price, down payment, LTV.
7. **Loan Comparison:** compare up to 3 offers side by side.
8. **Tax Benefit Estimator (home/education):** Sec 24(b), 80C, 80E indicative.

All formulas live in a single tested TypeScript module `lib/finance/` with unit tests (Vitest) against known values.

---

## 11. AI Assistant ("LoanScope Assistant")

- Floating chat widget on every page + full page `/assistant`. Streaming responses.
- **Modes:** visitor (general knowledge only) and logged-in (personal context).
- **RAG:** knowledge base of loan concepts, product pages, FAQs, RBI fair-practice summaries and glossary, embedded into Supabase **pgvector**. Answers cite KB sources.
- **Tool calling** (server-side, RLS-scoped to the user): `get_my_eligibility`, `get_my_credit_summary`, `calculate_emi`, `estimate_safe_loan`, `compare_products`, `get_application_status`, `get_repayment_schedule`, `explain_decision(application_id)`.
- **Guidance flows:** "Which loan suits me?", "Why was I rejected?", "How do I improve my score?", "Explain my report".
- **Guardrails:** never promise approval; never give investment advice; refuse out-of-scope requests; mask PAN/phone in replies; disclaimer footer; prompt-injection protection (treat uploaded-report text as data); per-user rate limit; conversation history saved per user and deletable.
- Multilingual: English, Hindi and Telugu (UI toggle + the LLM replies in the chosen language).
- Suggested-question chips and "Talk to a loan officer" handoff (creates a support ticket).

---

## 12. AI features summary (everything "AI-loaded")

| # | Feature | Where |
|---|---|---|
| 1 | LLM credit-report extraction + OCR | §5.2 |
| 2 | Report tamper / fraud detection (rules + Isolation Forest anomaly score) | §5.2 |
| 3 | AI score improvement plan | §5.3 |
| 4 | Approval prediction | §7 |
| 5 | Default-risk (PD) prediction | §7 |
| 6 | Safe amount + tenure prediction | §7 |
| 7 | Risk-based interest-rate prediction | §7 |
| 8 | SHAP explanations + LLM narrative | §7 |
| 9 | DiCE counterfactual recommendations | §7 |
| 10 | Product recommendation ranking | §7 |
| 11 | EMI-miss early warning | §9 |
| 12 | AI explain-this on calculators | §10 |
| 13 | RAG + tool-calling assistant, multilingual | §11 |
| 14 | Fairness audit (Fairlearn: demographic parity / equalised odds by gender and age group) | §13 |
| 15 | Admin AI insights (portfolio risk summary, drift alerts) | §15 |

---

## 13. ML service (Python)

- **Framework:** FastAPI, Python 3.11, Dockerised. Deploy to **Hugging Face Spaces (Docker SDK)** (free tier). Netlify does not run Python functions. Called only from Next.js server routes using a shared secret header. Never call it from the browser.
- **Endpoints:** `POST /extract-report`, `POST /predict` (all models + SHAP + counterfactuals), `POST /early-warning`, `GET /health`, `GET /model-info`.
- **Training (`ml/training/` notebooks + scripts):**
  - Datasets: Lending Club (approval, rate, amount), Home Credit Default Risk (PD), Kaggle Loan Prediction (sanity baseline). Map them to a **unified feature schema** that matches the features derived from Indian credit reports + profile (document the mapping and its limits honestly).
  - Pipeline: cleaning, feature engineering (FOIR, utilisation, DPD counts, enquiry counts, credit age), stratified split, imbalance handling (class weights / SMOTE), model comparison (LogReg baseline, RF, XGBoost, LightGBM, CatBoost), Optuna tuning, probability calibration.
  - Metrics: ROC-AUC, PR-AUC, F1, KS statistic, Brier score, confusion matrix (classifiers); MAE, RMSE, R² (regressors).
  - Exclude protected attributes (gender, religion, caste) from features. Run the Fairlearn audit and report it.
  - Output: `model_card.md` per model, saved artefacts (`joblib`), `metrics.json`, versioned (`model_version`).
- Inference latency target: < 1.5 s for `/predict`.

---

## 14. Future enhancements from the original doc, built into this version

| Original "Not included" item | Built as |
|---|---|
| Full mobile/web app design | Responsive web app + **PWA** (installable, offline calculators, push notifications) |
| Real bank / credit bureau integration | **`BureauProvider` adapter interface** with `ManualUploadProvider` implemented now; stubs for `CibilApiProvider`, `ExperianApiProvider`, `AccountAggregatorProvider` (RBI AA framework) behind a feature flag |
| Online payment gateway for EMI | **Razorpay test mode** EMI payments + webhook verification |
| Advanced AI/ML loan predictions | §7, §12, §13 |

Additional enhancements: dark mode, Hindi/Telugu UI, email statements, downloadable loan agreement PDF (sample), referral link.

---

## 15. Admin and Loan Officer portal (`/admin`)

- KPIs: users, reports analysed, eligibility rate, applications by status, approval rate, portfolio default-risk mix, EMI collection rate.
- Report review queue (with flags, side-by-side PDF + extracted data, override fields).
- Application review queue (approve/reject with reason, SHAP view).
- Loan product manager (CRUD + rules JSON editor with validation).
- KB manager for the assistant (upload markdown/PDF → chunk → embed).
- Model monitoring: current model versions, prediction distribution, feature drift (PSI), fairness metrics.
- Audit log viewer.

---

## 16. Data model (Supabase Postgres)

All tables: `id uuid pk default gen_random_uuid()`, `created_at`, `updated_at`; RLS **enabled** on every table.

- `profiles` (id = auth.users.id, role, full_name, dob, gender, pan_masked, pan_hash, phone, phone_verified, email, address fields, employment fields, income fields, completeness, language)
- `consents` (user_id, type, granted, granted_at, revoked_at, version)
- `credit_reports` (user_id, bureau, storage_path, status, report_date, expires_at, credit_score, confidence, flags jsonb, reviewed_by, review_notes)
- `credit_report_data` (report_id, extracted jsonb, derived_features jsonb)
- `credit_accounts` (report_id, lender, type, sanctioned, balance, overdue, emi, status, dpd_history, opened_on)
- `credit_enquiries` (report_id, date, lender, purpose, amount)
- `loan_categories`, `loan_products` (category_id, slug, name, group, description, rules jsonb, content jsonb, active)
- `eligibility_assessments` (user_id, report_id, product_id, status, failed_rules jsonb, model_version, expires_at)
- `predictions` (assessment_id, approval_prob, default_prob, risk_band, max_safe_amount, recommended_tenure, predicted_rate, shap jsonb, counterfactuals jsonb, narrative)
- `loan_applications` (user_id, product_id, assessment_id, amount, tenure, rate, emi, purpose, co_applicant jsonb, collateral jsonb, status, decision_reason, decided_by)
- `application_status_history` (application_id, from_status, to_status, actor, note)
- `repayment_schedules` (application_id, month_no, due_date, emi, principal, interest, opening_balance, closing_balance, status, paid_at, paid_amount)
- `payments` (schedule_id, razorpay_order_id, razorpay_payment_id, amount, status, raw jsonb)
- `early_warnings` (application_id, month_no, miss_prob, created_at)
- `chat_sessions`, `chat_messages` (session_id, role, content, tool_calls jsonb, sources jsonb)
- `kb_documents`, `kb_chunks` (document_id, content, embedding vector(768 or 1536), metadata)
- `notifications` (user_id, type, title, body, read)
- `support_tickets`
- `audit_logs` (actor_id, action, entity, entity_id, diff jsonb, ip)

**RLS:** customers read/write only their own rows; loan officers read reports/applications in the review queues; only admins write `loan_products`, `kb_*`, roles. Service-role key used **only** on the server.

**Storage buckets:** `credit-reports` (private), `documents` (private), `brand` (public), `kb` (private).

---

## 17. UI / UX

- **Style:** minimal and clean, similar in feel to leading Indian loan marketplaces: white backgrounds, a light grey (#F6F7F9-type) left rail in the mega-menu, one primary brand accent for active states and links, line icons, generous whitespace, rounded cards, subtle shadows. Use the reference only for layout and feel. **Do not copy any third-party logo, text, imagery or trademark.**
- **Brand:** use **only** the LoanScope brand kit provided in `/brand` (logo, colours, typography). Turn it into Tailwind theme tokens + CSS variables. If the brand kit lacks something, derive it from the kit's primary colour and document the choice.
- **Header mega-menu:** left column of 4 categories (icon + label, active state has accent text + left accent bar), right side shows the grouped sub-links (Overview / By Amount / By Type / By Need / By Schemes / By Profession) exactly per §6. Mobile: accordion drawer.
- **Pages:** Home (hero, "Check eligibility" CTA, categories, calculators teaser, how-it-works in 4 steps, trust/security section, FAQ), category pages, product pages, calculators, credit report upload/insights, eligibility dashboard, apply flow (stepper), my loans, repayments, profile, assistant, admin.
- **Customer dashboard:** score card, report validity countdown, eligible products, active loans, next EMI, AI tips.
- Components: shadcn/ui + Tailwind + Lucide icons + Recharts + Framer Motion (subtle only).
- Accessibility WCAG 2.1 AA, keyboard navigation, visible focus states, ₹ formatting with Indian digit grouping (`en-IN`), Lakh/Crore labels.
- Every AI output has a small "AI-generated, for guidance only" label.

---

## 18. Non-functional requirements

- **Security:** RLS everywhere; secrets only in Netlify/Supabase env vars; `.env.example` committed with no values; input validation with Zod (TS) and Pydantic (Py); file-type sniffing on uploads; CSP and security headers via `netlify.toml`; rate limiting on AI and OTP routes; PII masked in logs; audit logging.
- **Privacy / compliance:** DPDP Act 2023 consent and deletion; data minimisation; report auto-delete after a configurable retention period (default 180 days); clear disclaimers that LoanScope is not an RBI-regulated lender.
- **Performance:** Lighthouse ≥ 90 on public pages; product pages statically generated; eligibility result < 3 s end-to-end after the report is analysed.
- **Reliability:** idempotent webhooks; retries with backoff to the ML service; graceful fallback UI if the ML service is cold-starting ("Analysing… this can take up to 30 s").
- **Testing:** Vitest (finance formulas, utils), Playwright e2e (login, upload → eligibility → apply → approve → pay), pytest (extraction parsers, feature derivation, model I/O), RLS policy tests.
- **Observability:** structured logs, error tracking (Sentry free tier optional).

---

## 19. Deployment

- **Web:** Next.js 15 (App Router) on Netlify (`@netlify/plugin-nextjs`), server route handlers for all privileged calls, Netlify Scheduled Functions for daily jobs (EMI reminders, early-warning run, report expiry).
- **Database / Auth / Storage:** Supabase project; SQL migrations in `supabase/migrations`; seed in `supabase/seed.sql`.
- **ML service:** Docker on Hugging Face Spaces; models are loaded from the image or the HF Hub.
- **LLM provider:** abstracted behind `lib/ai/provider.ts` so it can be swapped (default: Google Gemini API for chat + embeddings; Anthropic/OpenAI optional).
- **Env vars (names only):** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ML_SERVICE_URL`, `ML_SERVICE_SECRET`, `LLM_API_KEY`, `LLM_PROVIDER`, `EMBEDDING_MODEL`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `TWILIO_*` (configured in the Supabase dashboard), `RESEND_API_KEY`, `APP_URL`.

---

## 20. Repository structure

```
loanscope/
├── apps/web/                 # Next.js app (Netlify)
│   ├── app/                  # routes: (public), (auth), (dashboard), admin, api
│   ├── components/           # ui (shadcn), layout (header mega-menu), charts, chat
│   ├── lib/                  # supabase clients, finance/, ai/, bureau/ adapters, validators
│   ├── public/brand/         # from brand kit
│   └── tests/
├── ml-service/               # FastAPI + Dockerfile (HF Spaces)
│   ├── app/                  # routers, extraction, features, models, explain
│   ├── training/             # notebooks + scripts, model cards
│   └── tests/
├── supabase/
│   ├── migrations/
│   ├── seed.sql              # categories, all products from §6 with rules, KB seed
│   └── tests/                # RLS tests
├── brand/                    # brand kit as provided
├── docs/                     # architecture diagram, ER diagram, API docs, report-ready screenshots
├── netlify.toml
└── README.md                 # complete setup steps a beginner can follow
```

---

## 21. Build milestones (with acceptance criteria)

1. **Foundation:** monorepo, brand theme, layout, header mega-menu, home page, Supabase schema + RLS + seed. *AC: all catalogue links render product pages from the DB.*
2. **Auth & Profile:** Google + Twilio Verify phone OTP, profile, consents. *AC: user can sign in both ways, link phone, complete profile.*
3. **Calculators:** all 8 with tests. *AC: EMI for ₹10,00,000 @ 10.5% for 60 months = ₹21,494 (±₹1).*
4. **ML service v1:** extraction + feature derivation + verification. *AC: sample reports (create synthetic test PDFs) produce valid JSON; mismatched name → `needs_review`.*
5. **ML models:** training, model cards, `/predict` with SHAP + DiCE. *AC: metrics.json produced; approval model ROC-AUC reported.*
6. **Eligibility engine + dashboard.** *AC: no report → eligibility locked; expired report → locked; failed gate shows the reason.*
7. **Applications + officer review.** *AC: cannot apply to a non-eligible product; cannot approve a non-eligible application (server-enforced, tested).*
8. **Repayments + Razorpay test + early warning + notifications.**
9. **AI Assistant:** RAG + tools + multilingual + guardrails.
10. **Admin portal + monitoring + fairness report.**
11. **PWA, bureau adapters, polish, e2e tests, docs, Netlify + HF deploy.**

---

## 22. Disclaimers to show in the product

- "LoanScope provides indicative eligibility and guidance using AI models. It is not a bank or an RBI-registered NBFC. Final loan sanction is subject to lender policies."
- "Your credit report is used only to assess eligibility and is stored encrypted. You can delete it anytime."
