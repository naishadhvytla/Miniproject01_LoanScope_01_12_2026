# LoanScope — Implementation Plan

Source of truth: [`PRD.md`](../PRD.md). This plan follows the milestones in PRD §21.
Tick items as they land. Each milestone ends with: lint + typecheck + tests green, this file updated, a short report.

Status legend: `[ ]` todo · `[~]` in progress · `[x]` done · `[!]` blocked on owner action

---

## 0. Decisions & assumptions

Owner confirmed all recommended defaults on 2026-12-02. Changes from the original PRD are marked **(changed)**.

### 0.1 Brand tokens (derived from `brand/`)

| Token | Value | Source / reason |
|---|---|---|
| `--brand-navy` | `#0B192C` | BRAND_GUIDE "Primary Navy". Headings, header text, dark surfaces |
| `--brand-teal` | `#00A878` | BRAND_GUIDE "Primary Emerald Teal". Fills, icons, charts, focus ring, progress |
| `--accent-text` | `#007A57` | **Derived.** `#00A878` on white is 3.06:1 (fails WCAG AA for text). `#007A57` is 5.36:1 on white and 5.0:1 on `#F6F7F9`. Used for links, active nav text, the active-rail bar |
| `--btn-primary` / hover | `#007A57` / `#00654A` | **Derived.** White text on `#007A57` is 5.36:1 (white on `#00A878` would fail) |
| `--brand-gold` | `#D49B27` | BRAND_GUIDE "Alternate Banking Gold". Used only for decorative fills / "Stretch" zone (2.47:1, never as text) |
| `--gold-text` | `#8A5F0F` | **Derived** from gold for text (5.64:1) |
| `--surface` / `--rail` | `#FFFFFF` / `#F6F7F9` | PRD §17 |
| `--muted-text` | `#5B6475` | **Derived** neutral (5.96:1) |
| Dark mode bg / accent | `#0B192C` / `#34D399` | **Derived.** Navy as the dark background (as in the dark logo), lighter teal for text (9.18:1) |
| Fonts | headings **Outfit**, body **Inter** | **Not in brand kit.** The wordmark is a geometric sans; Outfit is the closest open-licence match. Self-hosted via `next/font` |

Logo notes:
- PNGs have **opaque** backgrounds (no transparency), and `LoanScope_Horizontal_Dark.png` contains a small generator watermark (sparkle) bottom-right.
- Logo pixels are slightly different from the guide hex (`#0D244E` navy, `#0DAD89` teal). Guide hex values are treated as canonical.
- Plan: redraw the icon + wordmark as clean SVGs (light, dark, mono) that match the kit; `brand/` stays exactly as provided.
- `Theme_Navy_Gold` and `03_Alternate_Concepts` are not used in v1.

### 0.2 Technical defaults
- Monorepo with **pnpm workspaces**: `apps/web`, `ml-service`, `supabase` (PRD §20).
- Next.js **15.x** (latest patch), React 19, Tailwind, shadcn/ui, TypeScript strict.
- Local dev uses the **Supabase CLI local stack** (Docker), so everything runs without cloud accounts. Cloud deploys need owner accounts (see §12).
- **LLM (changed): Anthropic Claude instead of Gemini.** `lib/ai/provider.ts` (official `@anthropic-ai/sdk`) and `ml-service/app/llm.py` (official `anthropic` SDK). Env: `LLM_PROVIDER=anthropic`, `LLM_API_KEY`, `LLM_MODEL` (default `claude-haiku-5-5`, the cheapest; set `claude-sonnet-5-5` for higher quality). Structured outputs for report extraction; streaming + tool use for the assistant. The provider interface stays swappable.
- **Embeddings (changed):** Anthropic has no embeddings API, so embeddings run inside the ML service with the open model `intfloat/multilingual-e5-small` (handles English, Hindi, Telugu; free; no extra key). `kb_chunks.embedding vector(384)`. `EMBEDDING_MODEL` env var keeps it swappable.
- **Payments:** owner has no Razorpay account yet. `PaymentProvider` interface with `RazorpayTestProvider` (used when keys exist) and `MockPaymentProvider` (local/demo, clearly labelled). A free Razorpay test-mode account is recommended before Milestone 8.
- **Email:** `EmailProvider` with `ResendProvider` and a console/log fallback when `RESEND_API_KEY` is unset.
- Money is stored as `numeric(14,2)` rupees; all formatting goes through one `formatINR()` helper (`en-IN`, Lakh/Crore labels).
- Eligibility decision bands (PRD §7 step 3, interpreted):
  - **Eligible:** all gates pass AND `approval_prob ≥ 0.60` AND risk band ∈ {Low, Medium}
  - **Conditionally Eligible:** gates pass AND (`0.45 ≤ approval_prob < 0.60` and band ≠ High) OR (`approval_prob ≥ 0.60` and band = High). Conditions are generated (lower amount / co-applicant / secured option)
  - **Not Eligible:** otherwise
- Apply gate = valid `analysed` report (≤ 90 days) + profile 100% (includes a mobile number) + verified email (every account has one) + assessment status **`Eligible` only** (PRD §1/§8 wins over the build prompt's "Conditionally Eligible with conditions met"). Conditionally Eligible users see the conditions and can re-assess after changing them.
- PAN: a full PAN on the report (CIBIL shows it) → SHA-256 hash compared with the profile hash. A masked PAN (CRIF shows `AU******4F`) → visible characters compared with the profile PAN's characters at the same positions. Only masked + hashed values are stored.
- Tamper detection treats **browser print-to-PDF** (Chrome/Skia producer) as **normal**, because genuine bureau downloads are produced that way. Strong signals: editor producers (e.g. PDF editors), `ModDate ≠ CreationDate`, mixed fonts inside value fields, score outside bureau range, totals that do not add up. Reports from aggregators ("Powered by CRIF", etc.) are accepted, and the source is recorded.
- **Sign-in (changed 2026-12-02, owner's request):** phone/SMS sign-in and the SMS provider (Twilio) are removed. Sign-in is Google or a 6-digit email code, so every account has a verified email. PRD §3's phone OTP and "verified phone before upload" do not apply: the mobile number is a customer-entered contact field (E.164, counted in profile completeness) with no SMS verification, and notifications are in-app + email only.
- Counterfactuals: DiCE (random method) on actionable features with a time budget. If it times out, fall back to a deterministic search (amount ↓ / tenure ↑ / utilisation ↓) so `/predict` stays < 1.5 s.

### 0.3 Data & privacy notes
- Real credit reports supplied by the owner are used **only** to understand layouts. They are never committed, never used as fixtures, never sent to an external API from this workspace.
- Synthetic sample PDFs (watermarked **SAMPLE – FAKE DATA**) are generated for CIBIL-style, CRIF-style and Experian-style layouts, with several personas (thin file, prime, delinquent, mismatched name, tampered, expired).

---

## Milestone 1 — Foundation ✅ (2026-12-02)
- [x] pnpm monorepo, root scripts (`lint`, `typecheck`, `test`), `.editorconfig`, `.gitignore`, `.env.example` files (names only)
- [x] `apps/web`: Next.js 15 App Router, TS strict, Tailwind + CSS variables from §0.1, shadcn/ui init, Lucide, next/font
- [x] Brand assets: SVG logos, favicons/PWA icons copied from `brand/02_Web_Favicons` into `apps/web/public/brand`
- [x] Layout: header with mega-menu (left rail 4 categories with active accent bar, grouped sub-links per §6), mobile accordion drawer, footer with §22 disclaimers
- [x] Home page: hero + "Check eligibility" CTA, categories, calculators teaser, 4-step how-it-works, trust/security, FAQ
- [x] Category pages + product pages (SSG/ISR from DB, `generateStaticParams`)
- [x] `lib/format` (`formatINR`, Lakh/Crore) + tests
- [x] Supabase: migrations for every table in §16 (uuid pk, timestamps, `updated_at` trigger, RLS enabled everywhere), enums for statuses, helper functions `is_admin()`, `is_officer()`
- [x] RLS policies (customer own rows; officers read queues; admin writes products/KB/roles)
- [x] Storage buckets `credit-reports`, `documents`, `kb` (private), `brand` (public) + storage policies
- [x] `seed.sql`: 4 categories + **every** product from §6 with rules JSON (§6.1) and original short copy
- [x] RLS test harness (`supabase/tests`, pgTAP)
- [x] **AC:** every catalogue link renders a product page from the DB (Playwright link-crawl test)

Notes:
- Product pages are under `/loans/[category]/[product]` (78 static pages, ISR hourly).
- 70 catalogue entries: 66 assessable products + 4 guide pages (interest-rate guides and the loan-app safety guide), each guide linked to a parent product.
- Writes to reports, assessments, applications and payments are server-only (service role after explicit checks); customers get read policies. Gate triggers arrive with Milestones 6–7.
- Default table privileges for `anon`/`authenticated` are revoked in the foundation migration, so access never depends on the project's auto-expose setting.
- Lighthouse audit is scheduled for Milestone 11.

## Milestone 2 — Auth & Profile ✅ (2026-12-02)
- [x] `@supabase/ssr` clients (browser / server / middleware), protected route middleware → `/login?next=…`
- [x] Login page: Google OAuth + email one-time code (30 s resend cooldown, 5/hour notice). Phone/SMS sign-in was removed on 2026-12-02 (see Decisions).
- [x] Account linking: email-code users can link Google (phone linking removed with SMS sign-in)
- [x] `/profile`: Personal, Employment, Financials, Documents, Consents, Security sections; Zod + React Hook Form
- [x] PAN handling: mask `XXXXX1234F` + HMAC-SHA256 with a server pepper — never stored in plain text; duplicate PAN on another account rejected
- [x] Completeness meter (server-computed, stored in `profiles.completeness`)
- [x] Consents (DPDP): grant/revoke with versions; revoking report-storage consent deletes stored reports
- [x] Active sessions list, logout everywhere, delete account (hard delete PII, anonymise audit rows)
- [x] **AC:** user signs in (Google or email code), completes profile
- [!] Owner: Google Cloud OAuth client, custom SMTP (Resend) and email templates, Supabase provider settings (steps in README → Sign-in)

Notes:
- Login: Google + email code; locally the codes land in the Mailpit viewer (README → Sign-in). The login page hides nothing: if Google is not enabled on the server it says so.
- The sign-in email carries the code (works on any device) and a `token_hash` link (works in any browser), from `supabase/templates/sign_in_code.html`.
- `email` is synced from Supabase Auth by a database trigger, so it cannot be faked from the client. The mobile number is entered in Personal details.
- Sessions: `list_my_sessions()` / `revoke_my_session()` read `auth.sessions` for the caller only. A revoked device keeps access until its access token expires (≤ 1 hour).
- Account deletion removes files, cascades all personal rows, and keeps anonymised audit rows (actor and entity ids cleared).
- Optional income-proof upload (Documents) moves to Milestone 4 with the report upload flow.
- Tests: 208 unit, 2 pgTAP files, 15 Playwright (catalogue + account flows).

## Milestone 3 — Calculators ✅ (2026-12-02)
- [x] `lib/finance/`: EMI, amortisation (yearly/monthly), safe loan (FOIR), flat↔reducing effective rate, fixed vs floating shock, simple vs compound, APR with fees (IRR), prepayment (reduce EMI / reduce tenure), balance transfer, home affordability (LTV), comparison, tax benefit (24(b), 80C, 80E)
- [x] Vitest unit tests against known values
- [x] 8 calculator pages: sliders + inputs, live result, Recharts chart, amortisation table, share link (query params), "Explain this" (plain-language summary now; AI version in M9)
- [x] **AC:** EMI(₹10,00,000, 10.5%, 60 m) = ₹21,494 ± ₹1

Notes:
- Formulas live in `apps/web/lib/finance/` (one module per calculator) with 39 tests. Expected values were computed independently in Python, e.g. EMI(₹10 L, 10.5%, 60 m) = ₹21,493.90; flat 10% for 12 months = 17.97% reducing; ₹30 L home loan prepayment of ₹2 L after 24 EMIs saves ₹6,22,877 by reducing tenure.
- Calculator pages are fully static (prerendered); inputs are read from the URL in the browser, so every result is a shareable link and pages can be cached offline (PWA, M11).
- Chart palette validated for colour-blind safety in light and dark mode (dataviz palette checker): teal / gold / blue. Gold is below 3:1 contrast on white, so every chart has a legend, labelled values and a table.
- APR includes 18% GST on processing fees. Tax estimator follows the old regime (24(b) ₹2 L cap, 80C ₹1.5 L shared, 80E full interest); the new regime gives no deduction for these.
- Tests: 220+ unit, 32 Playwright (catalogue, account, calculators incl. no sideways scroll on phones).

## Milestone 4 — ML service v1 (extraction + verification) ✅ (2026-12-02)
- [x] FastAPI skeleton (Python 3.11), shared-secret header auth, Pydantic models, `/health`, `/model-info`, Dockerfile for HF Spaces
- [x] Text extraction (PyMuPDF → pdfplumber fallback → Tesseract OCR for images / no text layer), encrypted PDF password in memory only
- [x] Bureau detection (CIBIL / Experian / Equifax / CRIF, incl. aggregator-issued)
- [x] Deterministic regex parsers per layout + LLM structured extraction (strict JSON schema, report text wrapped as untrusted data); merge with per-field confidence
- [x] Derived features (pure Python, unit-tested)
- [x] Verification: name fuzzy ≥ 85, DOB exact, PAN hash / masked-pattern match, 90-day validity
- [x] Tamper checks (metadata, fonts, ranges, totals, incremental saves); Isolation Forest anomaly score moves to M5 with the other models
- [x] Synthetic sample PDF generator (CIBIL, CRIF, Experian styles; personas)
- [x] Next.js upload route: consent, type sniffing, 10 MB limit, storage upload, status updates via Realtime
- [x] `/credit-report/[id]` insights page: gauge, factor cards, accounts table, enquiries timeline, DPD heatmap, AI improvement plan, summary PDF
- [x] pytest suite
- [x] **AC:** samples produce valid JSON; mismatched name → `needs_review`

Notes:
- Flow: browser uploads to private Storage -> `POST /api/credit-reports` (gates: 3 consents, 5 uploads/day, file signature, 10 MB) -> ML `/extract-report` with a 10-minute signed URL and a callback -> `POST /api/ml/report-result` (shared secret, Zod-validated, idempotent) writes the report, accounts, enquiries, insights and a notification. Rejected files are deleted at once (data minimisation).
- Parsers were checked locally against the owner's real CIBIL and CRIF reports (never committed); synthetic SAMPLE fixtures cover CIBIL, CRIF and Experian-style layouts.
- With `LLM_API_KEY` set, Claude reads every report as a cross-check (structured output, report text treated as untrusted data); without it the rule-based parsers run alone.
- The PDF summary is the browser's print-to-PDF of a print-styled page, so no report data goes to another service.
- The Docker image was built and smoke-tested (health, auth, Tesseract, uid 1000). Inside this sandbox the build needs the proxy CA (a local-only Dockerfile copy); Hugging Face builds the committed Dockerfile as-is.
- Optional income-proof upload (Documents) moves to Milestone 11 polish.
- Tests: 37 pytest, 248 Vitest, 42 Playwright (incl. upload -> analysed, password PDF, name mismatch -> review, expired, tampered, thin file, consent and phone gates, callback auth, no sideways scroll on phones), 2 pgTAP files.

## Milestone 5 — ML models ✅ (2026-12-02)
- [x] Dataset download docs (Lending Club, Home Credit, Kaggle Loan Prediction) + unified feature schema + mapping & limitations doc
- [x] Synthetic-data fallback generator (Indian credit-report feature space) so the pipeline runs without downloads
- [x] Training pipeline: cleaning, features, stratified split, imbalance handling, LogReg / RF / XGBoost / LightGBM / CatBoost comparison, Optuna, calibration
- [x] Models: approval, PD (isotonic), safe amount (+ FOIR layer), rate (clipped)
- [x] Metrics (ROC-AUC, PR-AUC, F1, KS, Brier, confusion; MAE/RMSE/R²) → `metrics.json`; `model_card.md` per model; versioned artefacts
- [x] Fairlearn audit (gender, age group) → report
- [x] `/predict`: all models + SHAP top-5 ± + counterfactuals; latency test < 1.5 s
- [x] **AC:** metrics.json produced; approval ROC-AUC reported

Notes:
- Trained on synthetic data (40,000 borrowers, 15 Optuna trials per model) because the Kaggle datasets are not downloaded; mappers for Lending Club, Home Credit and Kaggle Loan Prediction are implemented and tested, and each model switches to real data when its label is available (`training/DATA.md`).
- Results (held-out): approval CatBoost ROC-AUC 0.975; default risk logistic regression ROC-AUC 0.845; safe amount CatBoost R² 0.98 in rupees; rate XGBoost R² 0.986. Fairness: gender parity ratio 0.97, age-group 0.92 (both within limits).
- Derived ratios (new EMI, FOIR after the loan, loan-to-income) are computed inside the model pipeline so counterfactuals stay consistent.
- The safe-amount model learns the safe EMI share of income; rupees are computed exactly and capped by product FOIR and limits.
- Isolation Forest anomaly score is now attached to every analysed report (info flag for officers).
- Probabilities are shown within 2–98%; counterfactuals never repeat a change that already works alone.
- Tests: 51 pytest (incl. FOIR cap, rate band, actionable-only counterfactuals, protected attributes excluded, latency < 1.5 s).

## Milestone 6 — Eligibility engine + dashboard ✅ (2026-12-02)
- [x] Rule-gate engine (TS, product rules validated with Zod), failed-rule messages with "needed" vs "you have"
- [x] Server route `POST /api/eligibility`: gate checks → ML `/predict` (retry + backoff, "waking up" UI) → decision → store assessment + predictions (model_version, expiry capped at report expiry); identical inputs reuse stored results
- [x] DB-level enforcement: `private.can_assess()` / `valid_report_id()` and a trigger on `eligibility_assessments` (own report, analysed, unexpired, profile 100%); `my_assessment_gate()` for the UI
- [x] Eligibility pages: locked state, grouped results, per-product detail with SHAP bars, narrative, conditions and counterfactuals, re-check at another amount/tenure, "Recommended for you" carousel
- [x] Customer dashboard: score gauge, validity countdown, eligible products, loans, next EMI, improvement tips
- [x] **AC + tests:** no report → locked; expired → locked; failed gate shows reason (15 unit, 8 pgTAP, 2 Playwright incl. API 409)

Notes:
- Decision bands as in §0. A request above the safe amount makes an otherwise eligible result "eligible with changes" (borrow up to the safe amount). If even the product minimum is unsafe, the result is not eligible.
- The narrative is written deterministically from the SHAP factors (no LLM call per product); the assistant (M9) can rephrase it.
- The overview checks every product at standard amounts without counterfactuals (fast); the product page re-checks one product with counterfactuals. Suggestions that would exceed the safe amount are dropped.

## Milestone 7 — Applications + officer review ✅ (2026-12-02)
- [x] Apply stepper: amount (≤ safe amount), tenure, purpose, co-applicant, collateral with LTV slabs; pre-submit summary (EMI, total interest, fee incl. GST, APR, first EMI date, 6-month schedule preview); save as draft
- [x] Submit: eligibility re-run for the exact amount/tenure (picks up profile changes); DB trigger blocks submitting unless the newest assessment is "eligible" and the amount ≤ its safe amount
- [x] Status machine (DB-enforced transitions) + automatic `application_status_history`; drafts resume, cancel before decision
- [x] Officer area `/admin/applications`: queue with approval estimate, review page (applicant, request, SHAP view, report summary + flags, history), start review / approve / reject with mandatory reason; approval re-checked server-side and by the DB
- [x] **AC + tests:** cannot apply to non-eligible product; cannot approve non-eligible application (6 unit, 11 pgTAP, 2 Playwright)

Notes:
- Customers never write `loan_applications` directly (no grants); every change goes through server routes with the service role, and the triggers are the backstop.
- EMIs fall on the 5th: by the 20th → next month, later → the month after.
- Officers cannot decide on their own applications. Non-staff get a 404 for `/admin` and 403 from the decision API.

## Milestone 8 — Repayments, payments, early warning, notifications
- [ ] Schedule generation on approval/disbursal (reducing balance)
- [ ] Repayments page: statuses, progress ring, prepayment simulation, foreclosure quote
- [ ] Razorpay test checkout + webhook (signature verify, idempotent) → mark paid
- [ ] Early-warning model + daily Netlify scheduled function; nudges
- [ ] Notifications: in-app and email (Resend) for key events; EMI-due-in-3-days job; report-expiry job (no SMS)
- [!] Owner: Razorpay test keys, Resend key

## Milestone 9 — AI Assistant (core done 2026-12-02)
- [x] Claude Haiku only (`LLM_MODEL` must be `claude-haiku-*`), Anthropic SDK with optional `LLM_BASE_URL` gateway (ScaleMax)
- [x] Streaming chat API `POST /api/assistant` + `/assistant` page: suggested questions, English / Hindi / Telugu replies, clearable history (kept only in this browser tab)
- [x] Signed-in mode: a short masked summary of the user's own profile, report, eligibility and applications (read with RLS) in a `<user_context>` block
- [x] Guardrails: no approval promises, no investment advice, off-topic refusal, PII masking (PAN, Aadhaar, card, phone), injection-safe context, 20 messages/minute limit, disclaimer
- [ ] KB with embeddings (pgvector), tool calling (EMI calculator, schedules), floating widget, "talk to a loan officer" tickets — next session

## Milestone 10 — Admin portal + monitoring + fairness
- [ ] KPIs, report review queue (side-by-side PDF + extracted data, overrides), application queue
- [ ] Product manager CRUD with rules JSON editor + validation
- [ ] KB manager (upload → chunk → embed)
- [ ] Model monitoring: versions, prediction distribution, PSI drift, fairness metrics, AI portfolio insights
- [ ] Audit log viewer; user/role management

## Milestone 11 — PWA, adapters, polish, e2e, docs, deploy
- [ ] PWA (manifest, service worker, offline calculators, push)
- [ ] `BureauProvider` interface; `ManualUploadProvider`; stubs for CIBIL / Experian / Account Aggregator behind a feature flag
- [ ] Dark mode, i18n polish, email statements, sample loan agreement PDF, referral link
- [ ] Security headers + CSP in `netlify.toml`; rate limiting; PII-masked structured logs
- [ ] Playwright e2e: login → profile → upload sample → eligibility → apply → approve → schedule → test EMI paid
- [ ] Lighthouse ≥ 90 (home + a product page)
- [ ] `README.md` (beginner setup), `docs/architecture.md` (system, ER, sequence diagrams)
- [!] Owner: Netlify site, HF Space, Supabase cloud project

---

## 12. Owner actions checklist (filled in as milestones need them)
- [ ] Supabase cloud project (URL, anon key, service-role key) — account exists
- [ ] Google Cloud OAuth client (web) → Supabase Google provider
- [ ] Anthropic API key
- [ ] Razorpay test-mode keys + webhook secret (optional — mock provider used until then)
- [ ] Resend API key + sender domain (optional — console fallback until then)
- [ ] Hugging Face Space (Docker SDK) — account exists
- [ ] Netlify site linked to the repo — account exists
- [ ] (Optional) Kaggle API token for dataset downloads — not available; synthetic-data pipeline first
