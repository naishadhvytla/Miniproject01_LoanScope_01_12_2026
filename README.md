# LoanScope

AI-driven loan guidance and application platform. Users upload their own credit report; LoanScope reads and verifies it, predicts eligibility, a safe loan amount, a likely rate and default risk, explains every decision, and lets them apply where they are eligible.

- Product spec: [`PRD.md`](PRD.md)
- Build plan and progress: [`docs/PLAN.md`](docs/PLAN.md)
- Brand kit (as provided): [`brand/`](brand)

> LoanScope provides indicative eligibility and guidance using AI models. It is not a bank or an RBI-registered NBFC. Final loan sanction is subject to lender policies.

## Repository layout

```
apps/web/        Next.js 15 app (Netlify)
ml-service/      Python FastAPI service: report extraction, verification, models (Hugging Face Spaces)
supabase/        SQL migrations, seed, catalogue source, pgTAP tests
brand/           LoanScope brand kit
docs/            Plan, architecture and diagrams
```

The ML service is in `ml-service/` (see its [README](ml-service/README.md)). A complete beginner guide (Supabase cloud, Google OAuth, email sending, Hugging Face and Netlify deploys) is written in Milestone 11; the steps below cover local development.

## Local development

### 1. Prerequisites

- Node.js 22 (`node -v`)
- pnpm 10 (`npm install -g pnpm@10`)
- Docker Desktop (or Docker Engine) running — the local Supabase stack runs in containers

### 2. Install

```bash
pnpm install
```

### 3. Start the local database

```bash
pnpm db:start
```

This starts Supabase in Docker, applies every migration in `supabase/migrations/` and loads `supabase/seed.sql` (all loan categories and products). It prints local URLs and keys; you need two of the keys in the next step.

### 4. Configure the web app

```bash
cp apps/web/.env.example apps/web/.env.local
```

For local development fill in:

| Variable | Local value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `http://127.0.0.1:54321` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the `PUBLISHABLE_KEY` printed by `pnpm db:start` |
| `SUPABASE_SERVICE_ROLE_KEY` | the `SECRET_KEY` printed by `pnpm db:start` |
| `NEXT_PUBLIC_APP_URL` / `APP_URL` | `http://localhost:3000` |
| `PAN_HASH_PEPPER` | any random string of 16+ characters |

### 5. Start the ML service

Report uploads are analysed by the Python service. In a second terminal:

```bash
cd ml-service
```

```bash
uv venv -p 3.11 .venv && uv pip install -p .venv/bin/python -r requirements-dev.txt
```

```bash
cp .env.example .env
```

Set the same random `ML_SERVICE_SECRET` in `ml-service/.env` and `apps/web/.env.local`, the same `PAN_HASH_PEPPER` in both, and add `ML_SERVICE_URL=http://127.0.0.1:8000` to `apps/web/.env.local`. Then:

```bash
.venv/bin/uvicorn app.main:app --port 8000
```

Optional: set `LLM_API_KEY` (your Anthropic key) in `ml-service/.env` so Claude cross-checks every report.

Synthetic sample reports to upload (fake data, dated today):

```bash
.venv/bin/python -m samples.generate --out samples/output
```

The "prime" sample matches a profile named **Asha Rao**, born **10 May 1994**, PAN **ABCDE1234F**; the protected copy's password is `10051994`.

### 6. Run

```bash
pnpm dev
```

Open http://localhost:3000.

## Database deploys from GitHub

Supabase can apply the migrations in `supabase/migrations/` automatically: **Project Settings → Integrations → GitHub**, choose this repository, set **Working directory** to `.` (the folder that contains `supabase/`, i.e. the repository root), turn on **Deploy to production** with branch `main`. Every push to `main` then applies new migrations. The loan catalogue (`supabase/seed.sql`) is not loaded in production by the integration: run it once in the SQL Editor after the migrations, or use `pnpm exec supabase db push --include-seed`.

## Sign-in (Supabase Auth)

LoanScope signs people in with **Google** or a **6-digit code sent by email**. There is no phone or SMS sign-in and no SMS provider. Every account therefore has a verified email address. The mobile number is an ordinary contact field in the profile (needed by lenders) and is not verified by SMS.

### Locally

Nothing to set up. Sign-in emails are not really sent: open the local mail viewer at http://127.0.0.1:54324, find the email to the address you typed and enter its code (or press its button). The email template is `supabase/templates/sign_in_code.html`.

Google is off locally until you add your own OAuth client: put `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` and `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET` in a `supabase/.env` file (never committed), set `"enabled": true` under `auth.external.google` in `supabase/config.jsonc`, and restart with `pnpm db:stop && pnpm db:start`.

### In your Supabase cloud project (dashboard)

1. **Authentication → URL Configuration**
   - Site URL: your site, e.g. `https://loanscope.netlify.app`
   - Redirect URLs: `https://loanscope.netlify.app/auth/callback` and `http://localhost:3000/auth/callback`
2. **Authentication → Sign In / Providers**
   - **Email:** enabled (the default). **Phone:** leave off.
   - **Google:** enable, paste the Client ID and Client Secret from Google Cloud (below).
   - **Allow manual linking:** on (lets email users link their Google account).
3. **Authentication → Emails → SMTP settings:** Supabase's built-in email only reaches your own team's addresses and sends very few per hour, so real users need your own sender. With Resend: verify your domain at https://resend.com, create an API key, then enable custom SMTP with host `smtp.resend.com`, port `465`, user `resend`, password = the API key, sender e.g. `LoanScope <no-reply@yourdomain>`.
4. **Authentication → Emails → Templates:** for both **Confirm signup** and **Magic link**, set the subject to "Your LoanScope sign-in code" and paste the body of `supabase/templates/sign_in_code.html` (it shows `{{ .Token }}`, the 6-digit code).
5. **Authentication → Rate Limits:** keep the defaults; the app shows a 30-second resend cooldown and a 5-codes-per-hour budget.

### Google OAuth client (Google Cloud console)

1. Go to https://console.cloud.google.com, create a project called "LoanScope".
2. **Google Auth Platform → Branding:** app name LoanScope, your support email. **Audience:** External; add yourself as a test user while testing.
3. **Clients → Create client → Web application.**
   - Authorised JavaScript origins: `http://localhost:3000` and your Netlify URL.
   - Authorised redirect URIs: `https://<project-ref>.supabase.co/auth/v1/callback` (and `http://127.0.0.1:54321/auth/v1/callback` for local).
4. Copy the Client ID and Client Secret into Supabase (step 2 above). Do not commit them.

## Tests

```bash
pnpm lint
```

```bash
pnpm typecheck
```

```bash
pnpm test
```

```bash
pnpm db:test
```

```bash
pnpm build && pnpm test:e2e
```

- `pnpm test` — unit tests (Vitest): formatting, catalogue rules, finance formulas.
- `pnpm db:test` — database tests (pgTAP): row level security on every table.
- `pnpm test:e2e` — browser tests (Playwright) against a production build; needs the local database running and `ml-service/.venv` installed (Playwright starts the ML service itself).
- `cd ml-service && .venv/bin/python -m pytest` — ML service tests (parsers, features, verification, tamper checks, API).

## Editing the loan catalogue

Products are defined in `supabase/catalogue/catalogue.ts` (rules presets in `rules.ts`). After editing:

```bash
pnpm seed:generate
```

```bash
pnpm db:reset
```

`seed:generate` rewrites `supabase/seed.sql`; commit both files. Admins can also edit products later in the admin portal.

## Database changes

Schema changes go in a new migration:

```bash
pnpm exec supabase migration new <name>
```

Then `pnpm db:reset` to apply it locally and `pnpm db:types` to refresh `apps/web/lib/supabase/database.types.ts`.
