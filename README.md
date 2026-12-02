# LoanScope

AI-driven loan guidance and application platform. Users upload their own credit report; LoanScope reads and verifies it, predicts eligibility, a safe loan amount, a likely rate and default risk, explains every decision, and lets them apply where they are eligible.

- Product spec: [`PRD.md`](PRD.md)
- Build plan and progress: [`docs/PLAN.md`](docs/PLAN.md)
- Brand kit (as provided): [`brand/`](brand)

> LoanScope provides indicative eligibility and guidance using AI models. It is not a bank or an RBI-registered NBFC. Final loan sanction is subject to lender policies.

## Repository layout

```
apps/web/        Next.js 15 app (Netlify)
supabase/        SQL migrations, seed, catalogue source, pgTAP tests
brand/           LoanScope brand kit
docs/            Plan, architecture and diagrams
```

The ML service (`ml-service/`) arrives in Milestone 4. A complete beginner guide (Supabase cloud, Google OAuth, Twilio Verify, Hugging Face and Netlify deploys) is written in Milestone 11; the steps below cover local development.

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

### 5. Run

```bash
pnpm dev
```

Open http://localhost:3000.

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
- `pnpm test:e2e` — browser tests (Playwright) against a production build; needs the local database running.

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
