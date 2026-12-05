# LoanScope

AI-driven loan guidance and application platform for India. Customers upload their own credit report (CIBIL, CRIF, Experian or Equifax PDF). LoanScope reads and verifies it, predicts eligibility, a safe loan amount, a likely rate and default risk for every product, explains each result, and lets them apply where they are eligible. Loan officers review applications and flagged reports; approved loans get an EMI schedule, test payments, reminders and an early-warning model. An AI assistant answers questions with citations and tools.

- Product spec: [`PRD.md`](PRD.md)
- Build plan and progress: [`docs/PLAN.md`](docs/PLAN.md)
- Architecture and diagrams: [`docs/architecture.md`](docs/architecture.md)
- Model training (Python): [`training/README.md`](training/README.md)
- Brand kit: [`brand/`](brand)

> LoanScope provides indicative eligibility and guidance using AI models. It is not a bank or an RBI-registered NBFC. Final loan sanction is subject to lender policies. This is a student project: use only synthetic or your own test data.

## What runs where

Everything runs on **Voroa**, with no other hosting:

| Piece | Where |
|---|---|
| Web app, APIs, report reading, ML models, AI assistant | One Next.js 15 web service on Voroa (Node 22) |
| Database (users, reports, PDFs, loans, knowledge base) | Voroa PostgreSQL |
| Sign-up / sign-in / password reset emails | Voroa Auth (turned on per database) |
| Daily job (EMI statuses, reminders, early warnings, clean-up) | GitHub Actions schedule calling `/api/jobs/daily` (Voroa cron needs a paid plan) |
| AI (assistant, report summaries, tips, insights) | Any chat model your `LLM_API_KEY` can use: Claude, GPT, Fable and others, through a gateway such as ScaleMax or the provider's own API. Admins pick the model per feature, backups and the assistant's model picker in **Admin → AI models** |
| Payments | Razorpay **test mode**, or a built-in test provider when no keys are set |

There is no separate ML server (no Render, no Hugging Face): the models are exported to JSON and run inside the web app.

## Repository layout

```
app/              Next.js pages and API routes (customer, officer/admin portal, assistant)
components/       UI components
lib/              Server logic: auth, db, reports (PDF reading), ml (models), eligibility,
                  applications, repayments, payments, ai, kb (knowledge base), admin, bureau
db/migrations/    SQL schema (applied in order by scripts/migrate.mjs)
db/catalogue/     Loan products source → db/seed.sql
db/kb/            Knowledge-base guides the assistant cites
scripts/          migrate (schema + catalogue + KB), set-role
tests/e2e/        Playwright browser tests      tests/db/  database rule tests
training/         Python: synthetic data, model training, fairness audit, reference pipeline
voroa.yaml        Voroa blueprint (database + web service)
```

---

## Deploy on Voroa (step by step)

Total time: about 30 minutes. You need a GitHub account with this repository, and a Voroa account (https://getvoroa.com, the free plan is enough).

### Step 1: Put the code on `main`

Voroa deploys the `main` branch. Merge `develop` into `main` (or ask for it to be merged). Every later push to `main` redeploys automatically.

### Step 2: Create the database and the web service

**Option A: blueprint (fastest).** In the Voroa dashboard, connect your GitHub account and create resources from a blueprint, choosing this repository. Voroa reads [`voroa.yaml`](voroa.yaml) and creates:
- `loanscope-db`, a PostgreSQL 16 database;
- `loanscope`, a web service with build `npm ci && npm run build`, start `npm start`, pre-deploy `npm run db:migrate` and health check `/api/health`. It gets `DATABASE_URL` from the database and generates `PAN_HASH_PEPPER` and `CRON_SECRET`.

When asked for a region, pick **Mumbai, India** for both (Voroa Auth only works on India-region databases).

**Option B: by hand.**
1. **New → PostgreSQL**: name `loanscope-db`, region **Mumbai**, free plan. On its **Connect** tab, copy the connection URL (a free database shows the full URL with password **once**, so save it somewhere safe).
2. **New → Web service** from your GitHub repository, branch `main`, region **Mumbai**:
   - Build command: `npm ci && npm run build`
   - Start command: `npm start`
   - Pre-deploy command: `npm run db:migrate`
   - **Settings → Health Checks**: path `/api/health`

### Step 3: Turn on Voroa Auth

1. Open the database → **Auth** tab → **Turn on Auth**. Copy the **Auth URL**.
2. **Site URL**: your web service's address, e.g. `https://loanscope-xxxx.<voroa domain>` (shown on the service page).
3. **Redirect URLs**: add `https://<your site>/auth/confirmed`, `https://<your site>/auth/reset` and `https://<your site>/auth/callback`.
4. **Email**: Voroa's built-in "Test email" only reaches members of your Voroa workspace and sends a few emails an hour. That is fine for a demo with your own address. For other people, choose **Your own mail server**. With Resend (free): verify a domain at https://resend.com, create an API key, then use host `smtp.resend.com`, port `465`, user `resend`, password = the API key, and from-address e.g. `LoanScope <no-reply@yourdomain>`.
5. Optional, Google sign-in: create an OAuth client in Google Cloud (web application), add the redirect address shown on the Auth tab, paste the client ID and secret on the Auth tab, and later set `NEXT_PUBLIC_GOOGLE_LOGIN=on`.

### Step 4: Environment variables

On the web service's **Environment** tab, add these. Values marked *blueprint* are already there if you used Option A.

| Variable | Value |
|---|---|
| `DATABASE_URL` | *blueprint*, or the Connect-tab URL from step 2 |
| `AUTH_URL` | the Auth URL from step 3 |
| `APP_URL` | `https://<your site>` (no trailing slash) |
| `NEXT_PUBLIC_APP_URL` | the same address |
| `PAN_HASH_PEPPER` | *blueprint*, or any random string of 32+ characters. **Never change it later**: it is how PAN numbers are matched |
| `CRON_SECRET` | *blueprint*, or any random string of 32+ characters |
| `LLM_API_KEY` | your AI key (for example a ScaleMax key) |
| `LLM_BASE_URL` | `https://api.scalemax.pro` for ScaleMax; empty for Anthropic or OpenAI directly |
| `LLM_MODEL` | default model, e.g. `claude-haiku-5-5`; any chat model the key can use works, and admins can change it later in **Admin → AI models** |
| `LLM_FALLBACK_MODELS` | optional backups tried in order when a model fails, e.g. `gpt-6.2-sol-ultrafast,claude-sonnet-5-5` |
| `NEXT_PUBLIC_GOOGLE_LOGIN` | `off` (or `on` after step 3.5) |
| `ADMIN_EMAILS` | optional: your email; that account becomes admin when it signs in (no terminal needed for step 6). Remove it once you are admin |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | optional, Razorpay **test mode** keys. Leave empty to use the built-in test payment screen |
| `RESEND_API_KEY`, `EMAIL_FROM` | optional, email copies of notifications |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | optional, phone/desktop push notifications. Create the pair on your computer with `npx web-push generate-vapid-keys`; subject e.g. `mailto:you@example.com` |

`NEXT_PUBLIC_*` values are built into the page code, so redeploy after changing them. Never put any of these values in the repository.

### Step 5: Deploy

Start a deploy (or push to `main`). The build takes a few minutes. Before the new version goes live, the pre-deploy command creates the tables and loads the 70 loan products and the assistant's knowledge base. Running it again is safe. Voroa switches traffic only once `/api/health` answers.

Open the site, choose **Create an account**, confirm the email, and sign in.

### Step 6: Make yourself admin

Easiest: set `ADMIN_EMAILS` to your email (step 4), sign up and confirm the email, and you are admin on sign-in. Or from a terminal:

On your computer, inside this repository (after `npm ci`), put the database's Connect-tab URL in `.env.local` as `DATABASE_URL=...` and run:

```bash
npm run user:role -- you@example.com admin
```

Sign in again: the **Admin** area is at `/admin`. From **Admin → Users** you can make other people loan officers.

### Step 7: Daily job (free, via GitHub Actions)

In GitHub: **Settings → Secrets and variables → Actions → New repository secret**, add:
- `APP_URL`: your site address;
- `CRON_SECRET`: the same value as on Voroa (with the blueprint, copy it from the service's Environment tab).

The workflow `.github/workflows/daily-job.yml` then runs every day at 06:07 IST. It updates EMI statuses, sends due and missed-EMI reminders, runs the early-warning model, and deletes report files older than 180 days. You can also run it from **Actions → Daily job → Run workflow**, or with **Admin → Overview → Run now**. As a fallback, if the job has not run for 23 hours, the app starts it when someone opens a repayment page.

### Step 8: Optional Razorpay webhook

In the Razorpay dashboard (test mode) → Webhooks, add `https://<your site>/api/payments/webhook` with the event `payment.captured` and the same secret as `RAZORPAY_WEBHOOK_SECRET`.

### Free plan notes

- **Speed:** keep the web service and the database in the **same region** (Mumbai). Every page makes several database queries, and each one crosses the network; across regions a page can take 1 to 2 seconds instead of about 0.1 s. To find slow queries, set `DB_SLOW_MS=200` on the service and read its logs.

- A free web service **sleeps after 15 minutes** without visits; the first visit after that takes a little longer.
- A free database with no queries for 7 days is **paused**, and Voroa Auth pauses with it. The daily job keeps it active.
- Free databases are **not backed up**. Uploaded report PDFs are stored in the database (only with the customer's consent) and deleted after 180 days.

### Check that it works

- `https://<your site>/api/health` → `{"status":"ok"}`; `/api/health?deep=1` also checks the database.
- Sign up, complete the profile, upload a synthetic sample report (below), check eligibility, apply. As admin/officer, approve and disburse; as the customer, pay an EMI with the test payment screen.

---

## Local development

### 1. Prerequisites

- Node.js 22 (`node -v`)
- Docker (Docker Desktop or Docker Engine), for a local Postgres, a local auth server and a mail viewer
- Optional: Python 3.11 and [uv](https://docs.astral.sh/uv/) for the sample reports and model training

### 2. Install and start the local stack

```bash
npm ci
```

```bash
npm run db:up
```

This starts Postgres on port 54322, a GoTrue-compatible auth server (same API as Voroa Auth) on 9999, and a mail viewer on http://localhost:54324, where you will find confirmation emails.

### 3. Configure

```bash
cp .env.example .env.local
```

Fill in at least:

| Variable | Local value |
|---|---|
| `DATABASE_URL` | `postgres://postgres:postgres@localhost:54322/postgres` |
| `DATABASE_SSL` | `off` |
| `AUTH_URL` | `http://localhost:9999` |
| `APP_URL`, `NEXT_PUBLIC_APP_URL` | `http://localhost:3000` |
| `PAN_HASH_PEPPER` | any random string of 16+ characters |
| `CRON_SECRET` | any random string of 16+ characters |
| `LLM_API_KEY`, `LLM_MODEL`, `LLM_FALLBACK_MODELS`, `LLM_BASE_URL` | optional; without a key the assistant says it is not configured |

### 4. Create the tables, products and knowledge base

```bash
npm run db:migrate
```

### 5. Run

```bash
npm run dev
```

Open http://localhost:3000.

### Sample reports (synthetic, fake people)

```bash
cd training && uv venv -p 3.11 .venv && uv pip install -p .venv/bin/python -r requirements-dev.txt
```

```bash
cd training && .venv/bin/python -m samples.generate --out samples/output
```

The "prime" sample matches a profile named **Asha Rao**, born **10 May 1994**, PAN **ABCDE1234F**. The password-protected copy's password is `10051994`. Never commit real credit reports.

## Tests

```bash
npm run lint
```

```bash
npm run typecheck
```

```bash
npm test
```

```bash
npm run test:db
```

```bash
npm run build && npm run test:e2e
```

- `npm test`: unit tests (Vitest), covering finance formulas, report parsers and tamper checks, model parity with Python, eligibility rules, the LLM client, knowledge-base search, payments signatures and PSI.
- `npm run test:db`: database rules (status machine, eligibility gate, repayment locks, PAN uniqueness) against the migrated database.
- `npm run test:e2e`: Playwright browser tests against a production build. They need the local stack, a migrated database and `training/.venv` (for the sample PDFs). The AI is switched off for deterministic results.
- `cd training && .venv/bin/python -m pytest`: Python reference pipeline and training tests.

CI (`.github/workflows/ci.yml`) runs lint, typecheck, unit tests, the build, and the migrations plus database tests on a fresh Postgres.

## Changing things

- **Loan products**: edit `db/catalogue/catalogue.ts`, run `npm run seed:generate` (rewrites `db/seed.sql`) and `npm run db:migrate`. Admins can also edit rules, descriptions and visibility in **Admin → Products**.
- **Knowledge base**: add a markdown file to `db/kb/` (loaded on the next migrate), or add documents in **Admin → Knowledge base**.
- **Schema**: add a new numbered file to `db/migrations/` (never edit an applied one) and run `npm run db:migrate`.
- **Models**: retrain in `training/` (see its README); the export writes `lib/ml/models/*.json`.
- **AI models**: no code change or redeploy. In **Admin → AI models** an admin sees every chat model the key can use (read from the provider's model list) and can:
  - set the **default model** and a **model per feature** (assistant, credit report reading and summaries, portfolio insights, repayment tips);
  - set up to 3 **backup models**, tried in order when a model is down, overloaded or removed;
  - tick the models **customers can pick in the assistant** (a model menu appears in the chat; the answer says which model replied);
  - **Test** any model with one short prompt.
  Changes apply within 30 seconds and are recorded in the audit log. `LLM_MODEL` and `LLM_FALLBACK_MODELS` are only the starting defaults. With a gateway such as ScaleMax every model is called through its OpenAI-compatible API, so Claude, GPT, Fable and other chat models all work with the same key, including streaming and tool calls.

## Security notes

- Secrets live only in environment variables; `.env.example` lists names only.
- PAN numbers are stored masked plus a peppered HMAC hash; report passwords are never stored.
- Every input is validated with Zod; uploaded report text is treated as untrusted data in every AI prompt.
- Strict security headers and a Content-Security-Policy are set in `next.config.ts`; the service worker never caches personal pages or API responses.
- Sensitive actions (sign-ins, consents, profile and PAN changes, report uploads and staff views, eligibility checks, officer decisions, disbursals, role and product changes) are written to the audit log (**Admin → Audit log**).
- Protected attributes (gender, age, religion, caste) are never model inputs; gender and age are used only in the fairness audit (**Admin → Models**).
