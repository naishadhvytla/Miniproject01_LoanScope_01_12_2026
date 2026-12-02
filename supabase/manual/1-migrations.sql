-- LoanScope: one-paste setup for the Supabase SQL Editor (generated from supabase/migrations).
-- Applies all 12 migrations in one transaction and records them, so the GitHub
-- integration and `supabase db push` will not apply them again.
-- On a project that was half set up before, run 0-reset.sql first.
-- Afterwards run 2-seed.sql to load the loan catalogue.

begin;

-- ===== 20261202021341_foundation.sql =====
-- =============================================================================
-- Foundation: extensions, private helper schema, shared trigger functions.
--
-- Conventions used by every LoanScope table (PRD §16):
--   * id uuid primary key default gen_random_uuid()
--   * created_at / updated_at timestamptz, updated_at maintained by trigger
--   * Row Level Security ENABLED on every table
--   * Explicit GRANTs: new tables are no longer exposed to the Data API
--     automatically, so each migration grants exactly what each role needs.
--   * Money is numeric(14,2) in rupees. Rates are numeric(6,3) percent.
-- =============================================================================

-- pgvector powers the assistant's knowledge-base search (PRD §11).
create extension if not exists vector with schema extensions;
-- Trigram similarity is used for fuzzy name matching in SQL-side checks.
create extension if not exists pg_trgm with schema extensions;

-- Do not rely on the project's "auto-expose new tables" setting: older
-- projects (and the local stack) grant ALL on new public tables to anon and
-- authenticated by default. Revoke those defaults so every table below gets
-- exactly the grants its migration lists, and nothing more.
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on functions from anon, authenticated, public;

-- "private" holds helper functions used inside RLS policies. It is NOT listed
-- in the Data API's exposed schemas, so nobody can call these over HTTP.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated, service_role;

-- Keep updated_at honest without relying on application code.
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Helper to attach the updated_at trigger in one line per table.
create or replace function private.add_updated_at_trigger(target regclass)
returns void
language plpgsql
set search_path = ''
as $$
begin
  execute format(
    'create trigger set_updated_at before update on %s
       for each row execute function private.set_updated_at()',
    target
  );
end;
$$;
revoke execute on function private.add_updated_at_trigger(regclass) from public, anon, authenticated;

-- ===== 20261202021344_profiles_and_consents.sql =====
-- =============================================================================
-- Profiles, roles, consents and audit log (PRD §2, §4, §16).
-- =============================================================================

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'customer'
    check (role in ('customer', 'loan_officer', 'admin')),

  -- Personal
  full_name text check (char_length(full_name) between 2 and 120),
  dob date check (dob > date '1900-01-01'),
  -- Collected for the fairness audit only. NEVER used as a model feature.
  gender text check (gender in ('male', 'female', 'other', 'prefer_not_to_say')),
  -- PAN is never stored in plain text: masked for display + peppered SHA-256
  -- hash for matching against credit reports. Written by the server only.
  pan_masked text check (pan_masked ~ '^X{5}[0-9]{4}[A-Z]$'),
  pan_hash text check (pan_hash ~ '^[0-9a-f]{64}$'),
  -- phone / email / phone_verified mirror auth.users (see sync trigger below).
  phone text,
  phone_verified boolean not null default false,
  email text,
  address_line1 text,
  address_line2 text,
  city text,
  state text,
  pincode text check (pincode ~ '^[1-9][0-9]{5}$'),

  -- Employment
  employment_type text check (employment_type in (
    'salaried', 'self_employed_professional', 'self_employed_business',
    'student', 'retired', 'homemaker'
  )),
  employer_name text,
  profession text,
  years_in_current_job numeric(4, 1) check (years_in_current_job between 0 and 60),
  total_experience_years numeric(4, 1) check (total_experience_years between 0 and 60),

  -- Financials (monthly, rupees)
  monthly_income numeric(14, 2) check (monthly_income >= 0),
  other_income numeric(14, 2) check (other_income >= 0),
  monthly_expenses numeric(14, 2) check (monthly_expenses >= 0),
  existing_emis numeric(14, 2) check (existing_emis >= 0),
  -- true when the user edited the EMI total that was auto-filled from a report
  existing_emis_overridden boolean not null default false,
  dependants smallint check (dependants between 0 and 20),
  residence_type text check (residence_type in ('owned', 'rented', 'family')),

  -- Derived / preferences
  completeness smallint not null default 0 check (completeness between 0 and 100),
  language text not null default 'en' check (language in ('en', 'hi', 'te')),
  referral_code text unique default substr(md5(gen_random_uuid()::text), 1, 8),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on column public.profiles.gender is
  'Optional. Used only for the Fairlearn fairness audit, never as a model feature.';
comment on column public.profiles.pan_hash is
  'HMAC/SHA-256 of the normalised PAN with a server-side pepper. Plain PAN is never stored.';

select private.add_updated_at_trigger('public.profiles');

-- -----------------------------------------------------------------------------
-- Role helpers used by RLS policies.
-- SECURITY DEFINER is required here: a policy on profiles that queried
-- profiles directly would recurse. These live in the unexposed "private"
-- schema, take no arguments and only ever look at the caller's own row.
-- -----------------------------------------------------------------------------
create or replace function private.current_app_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.profiles where id = (select auth.uid())
$$;

create or replace function private.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select role in ('loan_officer', 'admin') from public.profiles where id = (select auth.uid())),
    false
  )
$$;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select role = 'admin' from public.profiles where id = (select auth.uid())),
    false
  )
$$;

revoke all on function private.current_app_role() from public;
revoke all on function private.is_staff() from public;
revoke all on function private.is_admin() from public;
grant execute on function private.current_app_role() to anon, authenticated, service_role;
grant execute on function private.is_staff() to anon, authenticated, service_role;
grant execute on function private.is_admin() to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Profile completeness (PRD §4: eligibility needs 100% of required fields).
-- The database is the source of truth so the eligibility gate can rely on it;
-- the web app mirrors this list for the live meter (lib/profile/completeness.ts).
-- -----------------------------------------------------------------------------
create or replace function private.profile_completeness(p public.profiles)
returns smallint
language plpgsql
immutable
set search_path = ''
as $$
declare
  total int := 0;
  filled int := 0;
  needs_employer boolean :=
    p.employment_type in ('salaried', 'self_employed_professional', 'self_employed_business');
begin
  -- Personal (8)
  total := total + 8;
  filled := filled
    + (p.full_name is not null)::int
    + (p.dob is not null)::int
    + (p.pan_hash is not null)::int
    + (p.phone_verified)::int
    + (p.email is not null)::int
    + (p.address_line1 is not null)::int
    + (p.city is not null and p.state is not null)::int
    + (p.pincode is not null)::int;

  -- Employment (1, or 3 for earning employment types)
  total := total + 1;
  filled := filled + (p.employment_type is not null)::int;
  if needs_employer then
    total := total + 2;
    filled := filled
      + (p.employer_name is not null)::int
      + (p.years_in_current_job is not null)::int;
  end if;

  -- Financials (5)
  total := total + 5;
  filled := filled
    + (p.monthly_income is not null)::int
    + (p.monthly_expenses is not null)::int
    + (p.existing_emis is not null)::int
    + (p.dependants is not null)::int
    + (p.residence_type is not null)::int;

  return floor(100.0 * filled / total)::smallint;
end;
$$;

create or replace function private.profiles_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.completeness := private.profile_completeness(new);
  return new;
end;
$$;

create trigger compute_completeness
  before insert or update on public.profiles
  for each row execute function private.profiles_before_write();

-- -----------------------------------------------------------------------------
-- Keep profiles in sync with Supabase Auth. phone_verified is therefore
-- authoritative: it is true only when Supabase Auth has confirmed the phone.
-- -----------------------------------------------------------------------------
create or replace function private.sync_profile_from_auth()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, phone, phone_verified, full_name)
  values (
    new.id,
    new.email,
    nullif(new.phone, ''),
    new.phone_confirmed_at is not null and coalesce(new.phone, '') <> '',
    nullif(new.raw_user_meta_data ->> 'full_name', '')
  )
  on conflict (id) do update set
    email = excluded.email,
    phone = excluded.phone,
    phone_verified = excluded.phone_verified;
  return new;
end;
$$;
revoke all on function private.sync_profile_from_auth() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.sync_profile_from_auth();

create trigger on_auth_user_contact_changed
  after update of email, phone, phone_confirmed_at on auth.users
  for each row execute function private.sync_profile_from_auth();

-- -----------------------------------------------------------------------------
-- RLS: profiles
-- -----------------------------------------------------------------------------
alter table public.profiles enable row level security;

create policy "profiles: owner or staff can read"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id or (select private.is_staff()));

-- Owners edit their own row; admins can edit any row (e.g. to fix data).
-- Which COLUMNS can be edited is limited by the column grants below.
create policy "profiles: owner or admin can update"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id or (select private.is_admin()))
  with check ((select auth.uid()) = id or (select private.is_admin()));

-- Column-level privileges: customers may edit their own details, but never
-- role, PAN fields, phone/email verification state or completeness. Those are
-- written by triggers or by server code using the service role.
grant select on public.profiles to authenticated;
grant update (
  full_name, dob, gender, address_line1, address_line2, city, state, pincode,
  employment_type, employer_name, profession, years_in_current_job, total_experience_years,
  monthly_income, other_income, monthly_expenses, existing_emis, existing_emis_overridden,
  dependants, residence_type, language
) on public.profiles to authenticated;
grant all on public.profiles to service_role;

-- -----------------------------------------------------------------------------
-- Consents (DPDP Act 2023): timestamped, versioned, revocable.
-- -----------------------------------------------------------------------------
create table public.consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null check (type in ('data_processing', 'ai_processing', 'report_storage', 'marketing')),
  granted boolean not null,
  granted_at timestamptz,
  revoked_at timestamptz,
  version text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint consents_state check (
    (granted and granted_at is not null and revoked_at is null)
    or (not granted and revoked_at is not null)
  )
);
create index consents_user_type_idx on public.consents (user_id, type, created_at desc);
select private.add_updated_at_trigger('public.consents');

alter table public.consents enable row level security;

create policy "consents: owner or staff can read"
  on public.consents for select
  to authenticated
  using ((select auth.uid()) = user_id or (select private.is_staff()));

-- Consent history is append-only for customers: a revoke is a new row.
create policy "consents: owner can append"
  on public.consents for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

grant select, insert on public.consents to authenticated;
grant all on public.consents to service_role;

-- -----------------------------------------------------------------------------
-- Audit log. Written by server code (service role); readable by admins only.
-- actor_id is set null when an account is deleted so rows stay anonymised.
-- -----------------------------------------------------------------------------
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  entity text not null,
  entity_id text,
  diff jsonb not null default '{}'::jsonb,
  ip inet,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index audit_logs_entity_idx on public.audit_logs (entity, entity_id);
create index audit_logs_created_idx on public.audit_logs (created_at desc);
select private.add_updated_at_trigger('public.audit_logs');

alter table public.audit_logs enable row level security;

create policy "audit_logs: admins can read"
  on public.audit_logs for select
  to authenticated
  using ((select private.is_admin()));

grant select on public.audit_logs to authenticated;
grant all on public.audit_logs to service_role;

-- ===== 20261202021346_catalogue.sql =====
-- =============================================================================
-- Loan catalogue (PRD §6). Public read; admin write.
-- =============================================================================

create table public.loan_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  -- Lucide icon name rendered in the mega-menu rail.
  icon text not null,
  tagline text not null,
  description text not null,
  sort_order smallint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select private.add_updated_at_trigger('public.loan_categories');

create table public.loan_products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.loan_categories (id) on delete restrict,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  -- Mega-menu column: overview | by_amount | by_type | by_need | by_schemes | by_profession
  "group" text not null check ("group" in (
    'overview', 'by_amount', 'by_type', 'by_need', 'by_schemes', 'by_profession'
  )),
  -- 'product' pages can be assessed and applied for. 'guide' pages are
  -- informational (e.g. "Personal Loan Interest Rates") and point to a parent.
  kind text not null default 'product' check (kind in ('product', 'guide')),
  parent_id uuid references public.loan_products (id) on delete set null,
  description text not null,
  rules jsonb not null default '{}'::jsonb,
  content jsonb not null default '{}'::jsonb,
  sort_order smallint not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint loan_products_rules_is_object check (jsonb_typeof(rules) = 'object'),
  constraint loan_products_content_is_object check (jsonb_typeof(content) = 'object'),
  -- Assessable products must carry the core numeric rules. Full validation of
  -- the rules document is done with Zod in the admin editor (lib/catalogue/rules.ts).
  constraint loan_products_product_rules check (
    kind = 'guide' or rules ?& array[
      'min_amount', 'max_amount', 'min_tenure_months', 'max_tenure_months',
      'base_rate_min', 'base_rate_max', 'min_credit_score', 'max_foir'
    ]
  ),
  constraint loan_products_guide_parent check (kind = 'product' or parent_id is not null)
);
create index loan_products_category_idx on public.loan_products (category_id, "group", sort_order);
select private.add_updated_at_trigger('public.loan_products');

alter table public.loan_categories enable row level security;
alter table public.loan_products enable row level security;

create policy "loan_categories: anyone can read"
  on public.loan_categories for select
  to anon, authenticated
  using (true);

create policy "loan_categories: admins insert"
  on public.loan_categories for insert
  to authenticated
  with check ((select private.is_admin()));

create policy "loan_categories: admins update"
  on public.loan_categories for update
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "loan_categories: admins delete"
  on public.loan_categories for delete
  to authenticated
  using ((select private.is_admin()));

create policy "loan_products: anyone can read active products"
  on public.loan_products for select
  to anon, authenticated
  using (active or (select private.is_admin()));

create policy "loan_products: admins insert"
  on public.loan_products for insert
  to authenticated
  with check ((select private.is_admin()));

create policy "loan_products: admins update"
  on public.loan_products for update
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "loan_products: admins delete"
  on public.loan_products for delete
  to authenticated
  using ((select private.is_admin()));

grant select on public.loan_categories, public.loan_products to anon;
grant select, insert, update, delete on public.loan_categories, public.loan_products to authenticated;
grant all on public.loan_categories, public.loan_products to service_role;

-- ===== 20261202021349_credit_reports.sql =====
-- =============================================================================
-- Credit reports and extracted data (PRD §5, §16).
--
-- Customers can READ their own reports. All writes happen in server code with
-- the service role after explicit checks (upload route, ML callback, officer
-- review), so there are deliberately no customer write policies here.
-- =============================================================================

create table public.credit_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  bureau text check (bureau in ('cibil', 'experian', 'equifax', 'crif')),
  -- 'direct' = downloaded from the bureau; 'aggregator' = issued via a third
  -- party (e.g. "Powered by CRIF"). Both are accepted; the source is recorded.
  source text check (source in ('direct', 'aggregator')),
  storage_path text not null unique,
  file_sha256 text check (file_sha256 ~ '^[0-9a-f]{64}$'),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  status text not null default 'uploaded' check (status in (
    'uploaded', 'processing', 'analysed', 'needs_review', 'rejected', 'expired'
  )),
  report_date date,
  -- report_date + validity window (90 days by default, PRD §5.2)
  expires_at timestamptz,
  -- 300–900, or null for thin files ("NA"/"NH"); score_note keeps the raw marker.
  credit_score smallint check (credit_score between 300 and 900),
  score_note text,
  confidence numeric(4, 3) check (confidence between 0 and 1),
  anomaly_score numeric(6, 4),
  -- verification / tamper flags: [{code, severity, message}]
  flags jsonb not null default '[]'::jsonb,
  error text,
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  review_notes text,
  -- When the stored PDF must be deleted (retention policy, PRD §18).
  delete_after timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint credit_reports_flags_is_array check (jsonb_typeof(flags) = 'array'),
  constraint credit_reports_analysed_has_dates check (
    status not in ('analysed', 'expired') or (report_date is not null and expires_at is not null)
  )
);
create index credit_reports_user_idx on public.credit_reports (user_id, created_at desc);
create index credit_reports_status_idx on public.credit_reports (status) where status in ('needs_review', 'processing');
select private.add_updated_at_trigger('public.credit_reports');

create table public.credit_report_data (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null unique references public.credit_reports (id) on delete cascade,
  -- Validated LLM/parser output (PAN masked) and per-field confidence.
  extracted jsonb not null,
  -- Deterministic features computed in Python (utilisation, DPD counts, ...).
  derived_features jsonb not null default '{}'::jsonb,
  field_confidence jsonb not null default '{}'::jsonb,
  -- Officer overrides of extracted values, kept separately for auditability.
  overrides jsonb not null default '{}'::jsonb,
  -- AI score-improvement plan and factor explanations (PRD §5.3).
  insights jsonb not null default '{}'::jsonb,
  parser_version text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select private.add_updated_at_trigger('public.credit_report_data');

create table public.credit_accounts (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.credit_reports (id) on delete cascade,
  lender text not null,
  type text not null,
  ownership text,
  sanctioned numeric(14, 2),
  credit_limit numeric(14, 2),
  balance numeric(14, 2),
  overdue numeric(14, 2),
  emi numeric(14, 2),
  rate numeric(6, 3),
  tenure_months smallint,
  status text not null check (status in ('open', 'closed')),
  is_secured boolean,
  written_off boolean not null default false,
  settled boolean not null default false,
  -- [{month: 'YYYY-MM', value: '0' | 'STD' | '030' | 'XXX' | ...}] newest first
  dpd_history jsonb not null default '[]'::jsonb,
  opened_on date,
  closed_on date,
  last_reported_on date,
  account_number_masked text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index credit_accounts_report_idx on public.credit_accounts (report_id);
select private.add_updated_at_trigger('public.credit_accounts');

create table public.credit_enquiries (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.credit_reports (id) on delete cascade,
  date date not null,
  lender text not null,
  purpose text,
  amount numeric(14, 2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index credit_enquiries_report_idx on public.credit_enquiries (report_id, date desc);
select private.add_updated_at_trigger('public.credit_enquiries');

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.credit_reports enable row level security;
alter table public.credit_report_data enable row level security;
alter table public.credit_accounts enable row level security;
alter table public.credit_enquiries enable row level security;

create policy "credit_reports: owner or staff can read"
  on public.credit_reports for select
  to authenticated
  using ((select auth.uid()) = user_id or (select private.is_staff()));

-- Child tables: visible when the parent report is visible.
create or replace function private.can_read_report(target_report uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.credit_reports r
    where r.id = target_report
      and (r.user_id = (select auth.uid()) or private.is_staff())
  )
$$;
revoke all on function private.can_read_report(uuid) from public;
grant execute on function private.can_read_report(uuid) to authenticated, service_role;

create policy "credit_report_data: readable with report"
  on public.credit_report_data for select
  to authenticated
  using ((select private.can_read_report(report_id)));

create policy "credit_accounts: readable with report"
  on public.credit_accounts for select
  to authenticated
  using ((select private.can_read_report(report_id)));

create policy "credit_enquiries: readable with report"
  on public.credit_enquiries for select
  to authenticated
  using ((select private.can_read_report(report_id)));

grant select on public.credit_reports, public.credit_report_data,
  public.credit_accounts, public.credit_enquiries to authenticated;
grant all on public.credit_reports, public.credit_report_data,
  public.credit_accounts, public.credit_enquiries to service_role;

-- Live status updates on the upload screen (PRD §5.2 step 6). Realtime
-- respects the SELECT policy above, so users only receive their own rows.
alter publication supabase_realtime add table public.credit_reports;

-- ===== 20261202021351_eligibility.sql =====
-- =============================================================================
-- Eligibility assessments and model predictions (PRD §7, §16).
--
-- The gate triggers that refuse assessments without a valid report are added
-- in the Milestone 6 migration, together with their tests.
-- =============================================================================

create table public.eligibility_assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  report_id uuid not null references public.credit_reports (id) on delete cascade,
  product_id uuid not null references public.loan_products (id) on delete cascade,
  status text not null check (status in ('eligible', 'conditionally_eligible', 'not_eligible')),
  -- [{rule, expected, actual, message}] — exact gates that failed (PRD §7 step 1)
  failed_rules jsonb not null default '[]'::jsonb,
  -- [{type: 'lower_amount' | 'co_applicant' | 'secured_option', ...}]
  conditions jsonb not null default '[]'::jsonb,
  requested_amount numeric(14, 2),
  requested_tenure_months smallint,
  -- Hash of the profile + report inputs, so a profile change forces a recompute.
  inputs_hash text not null,
  model_version text,
  -- Assessments expire with the report they were based on.
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint eligibility_failed_rules_is_array check (jsonb_typeof(failed_rules) = 'array'),
  constraint eligibility_conditions_is_array check (jsonb_typeof(conditions) = 'array')
);
create index eligibility_user_product_idx
  on public.eligibility_assessments (user_id, product_id, created_at desc);
select private.add_updated_at_trigger('public.eligibility_assessments');

create table public.predictions (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null unique references public.eligibility_assessments (id) on delete cascade,
  approval_prob numeric(5, 4) not null check (approval_prob between 0 and 1),
  default_prob numeric(5, 4) not null check (default_prob between 0 and 1),
  risk_band text not null check (risk_band in ('low', 'medium', 'high')),
  max_safe_amount numeric(14, 2) not null check (max_safe_amount >= 0),
  recommended_amount numeric(14, 2),
  recommended_tenure smallint,
  predicted_rate numeric(6, 3) not null,
  -- {positive: [{feature, label, value, impact}], negative: [...]}
  shap jsonb not null default '{}'::jsonb,
  -- [{changes: [{feature, from, to}], outcome}]
  counterfactuals jsonb not null default '[]'::jsonb,
  narrative text,
  model_version text not null,
  latency_ms integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select private.add_updated_at_trigger('public.predictions');

alter table public.eligibility_assessments enable row level security;
alter table public.predictions enable row level security;

create policy "eligibility_assessments: owner or staff can read"
  on public.eligibility_assessments for select
  to authenticated
  using ((select auth.uid()) = user_id or (select private.is_staff()));

create policy "predictions: readable with assessment"
  on public.predictions for select
  to authenticated
  using (exists (
    select 1 from public.eligibility_assessments a
    where a.id = assessment_id
      and (a.user_id = (select auth.uid()) or (select private.is_staff()))
  ));

grant select on public.eligibility_assessments, public.predictions to authenticated;
grant all on public.eligibility_assessments, public.predictions to service_role;

-- ===== 20261202021354_applications_and_repayments.sql =====
-- =============================================================================
-- Loan applications, status history, repayments, payments and early warnings
-- (PRD §8, §9, §16).
--
-- Writes go through server route handlers. The status state machine and the
-- eligibility/approval gate triggers are added in Milestone 7 with tests.
-- =============================================================================

create sequence public.loan_application_ref_seq;
grant usage on sequence public.loan_application_ref_seq to service_role;

create table public.loan_applications (
  id uuid primary key default gen_random_uuid(),
  -- Human-friendly reference shown to users and officers, e.g. LS-2026-000042
  reference_no text not null unique default (
    'LS-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.loan_application_ref_seq')::text, 6, '0')
  ),
  user_id uuid not null references public.profiles (id) on delete cascade,
  product_id uuid not null references public.loan_products (id) on delete restrict,
  assessment_id uuid references public.eligibility_assessments (id) on delete set null,
  amount numeric(14, 2) not null check (amount > 0),
  tenure_months smallint not null check (tenure_months between 1 and 480),
  rate numeric(6, 3) not null check (rate > 0 and rate < 60),
  emi numeric(14, 2) not null check (emi > 0),
  processing_fee numeric(14, 2) not null default 0 check (processing_fee >= 0),
  apr numeric(6, 3),
  purpose text,
  co_applicant jsonb,
  collateral jsonb,
  status text not null default 'draft' check (status in (
    'draft', 'submitted', 'under_review', 'approved', 'rejected',
    'disbursed', 'active', 'closed', 'cancelled'
  )),
  decision_reason text,
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  submitted_at timestamptz,
  disbursed_at timestamptz,
  first_emi_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint loan_applications_decision_reason check (
    status not in ('approved', 'rejected') or char_length(coalesce(decision_reason, '')) >= 5
  )
);
create index loan_applications_user_idx on public.loan_applications (user_id, created_at desc);
create index loan_applications_queue_idx on public.loan_applications (status, submitted_at)
  where status in ('submitted', 'under_review');
select private.add_updated_at_trigger('public.loan_applications');

create table public.application_status_history (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.loan_applications (id) on delete cascade,
  from_status text,
  to_status text not null,
  actor uuid references public.profiles (id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index application_status_history_app_idx
  on public.application_status_history (application_id, created_at);
select private.add_updated_at_trigger('public.application_status_history');

create table public.repayment_schedules (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.loan_applications (id) on delete cascade,
  month_no smallint not null check (month_no >= 1),
  due_date date not null,
  emi numeric(14, 2) not null,
  principal numeric(14, 2) not null,
  interest numeric(14, 2) not null,
  opening_balance numeric(14, 2) not null,
  closing_balance numeric(14, 2) not null,
  status text not null default 'upcoming' check (status in (
    'upcoming', 'due', 'paid', 'partially_paid', 'overdue'
  )),
  paid_at timestamptz,
  paid_amount numeric(14, 2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (application_id, month_no)
);
create index repayment_schedules_due_idx on public.repayment_schedules (due_date) where status <> 'paid';
select private.add_updated_at_trigger('public.repayment_schedules');

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.repayment_schedules (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- 'razorpay' in test mode, or 'mock' for local demos without keys.
  provider text not null check (provider in ('razorpay', 'mock')),
  order_id text not null unique,
  payment_id text unique,
  amount numeric(14, 2) not null check (amount > 0),
  status text not null default 'created' check (status in ('created', 'paid', 'failed')),
  raw jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index payments_user_idx on public.payments (user_id, created_at desc);
select private.add_updated_at_trigger('public.payments');

create table public.early_warnings (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.loan_applications (id) on delete cascade,
  month_no smallint not null,
  miss_prob numeric(5, 4) not null check (miss_prob between 0 and 1),
  risk_band text not null check (risk_band in ('low', 'medium', 'high')),
  model_version text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index early_warnings_app_idx on public.early_warnings (application_id, created_at desc);
select private.add_updated_at_trigger('public.early_warnings');

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.loan_applications enable row level security;
alter table public.application_status_history enable row level security;
alter table public.repayment_schedules enable row level security;
alter table public.payments enable row level security;
alter table public.early_warnings enable row level security;

create policy "loan_applications: owner or staff can read"
  on public.loan_applications for select
  to authenticated
  using ((select auth.uid()) = user_id or (select private.is_staff()));

create or replace function private.can_read_application(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.loan_applications a
    where a.id = target
      and (a.user_id = (select auth.uid()) or private.is_staff())
  )
$$;
revoke all on function private.can_read_application(uuid) from public;
grant execute on function private.can_read_application(uuid) to authenticated, service_role;

create policy "application_status_history: readable with application"
  on public.application_status_history for select
  to authenticated
  using ((select private.can_read_application(application_id)));

create policy "repayment_schedules: readable with application"
  on public.repayment_schedules for select
  to authenticated
  using ((select private.can_read_application(application_id)));

create policy "early_warnings: readable with application"
  on public.early_warnings for select
  to authenticated
  using ((select private.can_read_application(application_id)));

create policy "payments: owner or staff can read"
  on public.payments for select
  to authenticated
  using ((select auth.uid()) = user_id or (select private.is_staff()));

grant select on public.loan_applications, public.application_status_history,
  public.repayment_schedules, public.payments, public.early_warnings to authenticated;
grant all on public.loan_applications, public.application_status_history,
  public.repayment_schedules, public.payments, public.early_warnings to service_role;

-- Customers see application status changes live on "My loans".
alter publication supabase_realtime add table public.loan_applications;

-- ===== 20261202021356_assistant_and_support.sql =====
-- =============================================================================
-- Assistant (chat + knowledge base), notifications and support tickets
-- (PRD §11, §16).
-- =============================================================================

create table public.chat_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null default 'New conversation',
  language text not null default 'en' check (language in ('en', 'hi', 'te')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index chat_sessions_user_idx on public.chat_sessions (user_id, updated_at desc);
select private.add_updated_at_trigger('public.chat_sessions');

create table public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.chat_sessions (id) on delete cascade,
  -- Denormalised owner so RLS does not need a join on every message.
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'tool')),
  content text not null,
  tool_calls jsonb not null default '[]'::jsonb,
  sources jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index chat_messages_session_idx on public.chat_messages (session_id, created_at);
select private.add_updated_at_trigger('public.chat_messages');

create table public.kb_documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  slug text not null unique,
  source_type text not null check (source_type in ('markdown', 'pdf', 'product_page', 'faq')),
  storage_path text,
  language text not null default 'en' check (language in ('en', 'hi', 'te')),
  status text not null default 'pending' check (status in ('pending', 'embedded', 'failed')),
  metadata jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
select private.add_updated_at_trigger('public.kb_documents');

create table public.kb_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.kb_documents (id) on delete cascade,
  chunk_index integer not null,
  content text not null,
  -- 384 dims = intfloat/multilingual-e5-small, run inside the ML service.
  embedding extensions.vector(384),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (document_id, chunk_index)
);
create index kb_chunks_embedding_idx on public.kb_chunks
  using hnsw (embedding extensions.vector_cosine_ops);
select private.add_updated_at_trigger('public.kb_chunks');

-- Similarity search used by the assistant's retrieval step (server side).
create or replace function public.match_kb_chunks(
  query_embedding extensions.vector(384),
  match_count integer default 6,
  min_similarity double precision default 0.2
)
returns table (id uuid, document_id uuid, title text, slug text, content text, similarity double precision)
language sql
stable
set search_path = ''
as $$
  select c.id, c.document_id, d.title, d.slug, c.content,
         1 - (c.embedding operator(extensions.<=>) query_embedding) as similarity
  from public.kb_chunks c
  join public.kb_documents d on d.id = c.document_id
  where c.embedding is not null
    and 1 - (c.embedding operator(extensions.<=>) query_embedding) >= min_similarity
  order by c.embedding operator(extensions.<=>) query_embedding
  limit least(match_count, 20)
$$;
revoke all on function public.match_kb_chunks(extensions.vector, integer, double precision) from public, anon, authenticated;
grant execute on function public.match_kb_chunks(extensions.vector, integer, double precision) to service_role;

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null,
  title text not null,
  body text not null,
  link text,
  read boolean not null default false,
  -- delivery state per channel: {email: 'sent'|'skipped'|'failed', sms: ...}
  channels jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, read, created_at desc);
select private.add_updated_at_trigger('public.notifications');

create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  subject text not null check (char_length(subject) between 3 and 200),
  body text not null check (char_length(body) between 1 and 5000),
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'closed')),
  -- e.g. {source: 'assistant', chat_session_id, application_id}
  context jsonb not null default '{}'::jsonb,
  assigned_to uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index support_tickets_status_idx on public.support_tickets (status, created_at);
select private.add_updated_at_trigger('public.support_tickets');

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.chat_sessions enable row level security;
alter table public.chat_messages enable row level security;
alter table public.kb_documents enable row level security;
alter table public.kb_chunks enable row level security;
alter table public.notifications enable row level security;
alter table public.support_tickets enable row level security;

-- Chat history belongs to the user: read, create and delete (PRD §11).
create policy "chat_sessions: owner reads" on public.chat_sessions for select
  to authenticated using ((select auth.uid()) = user_id);
create policy "chat_sessions: owner creates" on public.chat_sessions for insert
  to authenticated with check ((select auth.uid()) = user_id);
create policy "chat_sessions: owner renames" on public.chat_sessions for update
  to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "chat_sessions: owner deletes" on public.chat_sessions for delete
  to authenticated using ((select auth.uid()) = user_id);

create policy "chat_messages: owner reads" on public.chat_messages for select
  to authenticated using ((select auth.uid()) = user_id);
create policy "chat_messages: owner deletes" on public.chat_messages for delete
  to authenticated using ((select auth.uid()) = user_id);

-- Knowledge base: managed by admins; retrieval runs server-side.
create policy "kb_documents: admins manage" on public.kb_documents for all
  to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "kb_chunks: admins manage" on public.kb_chunks for all
  to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

create policy "notifications: owner reads" on public.notifications for select
  to authenticated using ((select auth.uid()) = user_id);
create policy "notifications: owner marks read" on public.notifications for update
  to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "support_tickets: owner or staff reads" on public.support_tickets for select
  to authenticated using ((select auth.uid()) = user_id or (select private.is_staff()));
create policy "support_tickets: owner creates" on public.support_tickets for insert
  to authenticated with check ((select auth.uid()) = user_id);
create policy "support_tickets: staff updates" on public.support_tickets for update
  to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));

grant select, insert, delete on public.chat_sessions to authenticated;
grant update (title, language) on public.chat_sessions to authenticated;
grant select, delete on public.chat_messages to authenticated;
grant select, insert, update, delete on public.kb_documents, public.kb_chunks to authenticated;
grant select on public.notifications to authenticated;
grant update (read) on public.notifications to authenticated;
grant select, insert on public.support_tickets to authenticated;
grant update (status, assigned_to) on public.support_tickets to authenticated;

grant all on public.chat_sessions, public.chat_messages, public.kb_documents, public.kb_chunks,
  public.notifications, public.support_tickets to service_role;

alter publication supabase_realtime add table public.notifications;

-- ===== 20261202021359_storage_buckets.sql =====
-- =============================================================================
-- Storage buckets and policies (PRD §16).
--
-- Files are stored as {user_id}/{file_id}.{ext}. Browsers upload directly to
-- Storage with the user's session (Netlify functions cap request bodies at
-- ~6 MB, below the 10 MB report limit); the policies below restrict each user
-- to their own folder. Reading happens through short-lived signed URLs
-- created by server code.
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('credit-reports', 'credit-reports', false, 10485760,
    array['application/pdf', 'image/jpeg', 'image/png']),
  ('documents', 'documents', false, 10485760,
    array['application/pdf', 'image/jpeg', 'image/png']),
  ('kb', 'kb', false, 10485760,
    array['application/pdf', 'text/markdown', 'text/plain']),
  ('brand', 'brand', true, 2097152,
    array['image/png', 'image/svg+xml', 'image/x-icon', 'image/jpeg', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Customers upload into their own folder only. No update (no overwriting a
-- report after analysis) and no delete (deletion goes through the server so
-- the database row and audit log stay consistent).
create policy "credit-reports: users upload to own folder"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'credit-reports'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "credit-reports: users read own files"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'credit-reports'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "documents: users upload to own folder"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "documents: users read own files"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "kb: admins manage files"
  on storage.objects for all
  to authenticated
  using (bucket_id = 'kb' and (select private.is_admin()))
  with check (bucket_id = 'kb' and (select private.is_admin()));

-- ===== 20261202031143_account_security.sql =====
-- =============================================================================
-- Account security (PRD §3.6, §4): list and revoke your own sign-in sessions.
--
-- Supabase Auth has no user-facing API for this, so two narrow functions read
-- auth.sessions. They are SECURITY DEFINER (auth.sessions is not readable by
-- the authenticated role) and therefore:
--   * filter strictly on auth.uid() — a caller only ever sees their own rows
--   * pin search_path to '' and fully qualify every name
--   * are not executable by anon or PUBLIC
-- =============================================================================

create or replace function public.list_my_sessions()
returns table (
  id uuid,
  created_at timestamptz,
  last_active_at timestamptz,
  user_agent text,
  ip inet
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id,
         s.created_at,
         coalesce(s.refreshed_at at time zone 'utc', s.updated_at, s.created_at) as last_active_at,
         s.user_agent,
         s.ip
  from auth.sessions s
  where s.user_id = (select auth.uid())
    and (s.not_after is null or s.not_after > now())
  order by last_active_at desc
$$;

-- Deleting the session row also deletes its refresh tokens, so that device
-- cannot renew its access token. Its current access token stays valid until
-- it expires (at most the JWT expiry, 1 hour by default).
create or replace function public.revoke_my_session(target_session uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  if (select auth.uid()) is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  delete from auth.sessions s
  where s.id = target_session
    and s.user_id = (select auth.uid());
  get diagnostics removed = row_count;
  return removed > 0;
end;
$$;

revoke all on function public.list_my_sessions() from public, anon;
revoke all on function public.revoke_my_session(uuid) from public, anon;
grant execute on function public.list_my_sessions() to authenticated;
grant execute on function public.revoke_my_session(uuid) to authenticated;

-- ===== 20261202120000_remove_phone_sign_in.sql =====
-- =============================================================================
-- Phone (SMS) sign-in is removed. People sign in with Google or an email code,
-- so every account has a verified email from Supabase Auth.
--
-- The mobile number stays on the profile as an ordinary contact detail that
-- lenders need. It is entered by the customer and is not verified by SMS.
-- =============================================================================

-- 1. Completeness: "mobile number given" replaces "mobile number verified".
create or replace function private.profile_completeness(p public.profiles)
returns smallint
language plpgsql
immutable
set search_path = ''
as $$
declare
  total int := 0;
  filled int := 0;
  needs_employer boolean :=
    p.employment_type in ('salaried', 'self_employed_professional', 'self_employed_business');
begin
  -- Personal (8)
  total := total + 8;
  filled := filled
    + (p.full_name is not null)::int
    + (p.dob is not null)::int
    + (p.pan_hash is not null)::int
    + (p.phone is not null)::int
    + (p.email is not null)::int
    + (p.address_line1 is not null)::int
    + (p.city is not null and p.state is not null)::int
    + (p.pincode is not null)::int;

  -- Employment (1, or 3 for earning employment types)
  total := total + 1;
  filled := filled + (p.employment_type is not null)::int;
  if needs_employer then
    total := total + 2;
    filled := filled
      + (p.employer_name is not null)::int
      + (p.years_in_current_job is not null)::int;
  end if;

  -- Financials (5)
  total := total + 5;
  filled := filled
    + (p.monthly_income is not null)::int
    + (p.monthly_expenses is not null)::int
    + (p.existing_emis is not null)::int
    + (p.dependants is not null)::int
    + (p.residence_type is not null)::int;

  return floor(100.0 * filled / total)::smallint;
end;
$$;

-- 2. Auth sync: only the email (and the name on first sign-in) comes from
--    Supabase Auth now. The phone column belongs to the customer.
create or replace function private.sync_profile_from_auth()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, nullif(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;
revoke all on function private.sync_profile_from_auth() from public, anon, authenticated;

drop trigger if exists on_auth_user_contact_changed on auth.users;
create trigger on_auth_user_contact_changed
  after update of email on auth.users
  for each row execute function private.sync_profile_from_auth();

-- 3. Phone becomes a customer-entered contact number in E.164 form (+91...).
update public.profiles
  set phone = '+' || phone
  where phone is not null and phone !~ '^\+';

alter table public.profiles drop column phone_verified;

alter table public.profiles
  add constraint profiles_phone_format check (phone is null or phone ~ '^\+[1-9][0-9]{7,14}$');

comment on column public.profiles.phone is
  'Mobile number entered by the customer (E.164). Contact detail only; not verified by SMS.';

grant update (phone) on public.profiles to authenticated;

-- 4. Recompute completeness for existing rows.
update public.profiles set completeness = private.profile_completeness(profiles);

-- ===== 20261202130000_eligibility_enforcement.sql =====
-- =============================================================================
-- Milestone 6: eligibility gates enforced in the database (PRD §7, §18).
--
-- An assessment can only exist for a complete profile and that user's own
-- analysed, unexpired credit report, and it can never outlive the report.
-- Server code checks the same things first; these are the backstop.
-- =============================================================================

-- The user's newest analysed report that is still valid (≤ 90 days), or null.
create or replace function private.valid_report_id(uid uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select r.id
  from public.credit_reports r
  where r.user_id = uid
    and r.status = 'analysed'
    and r.expires_at > now()
  order by r.report_date desc, r.created_at desc
  limit 1
$$;
revoke all on function private.valid_report_id(uuid) from public;
grant execute on function private.valid_report_id(uuid) to authenticated, service_role;

-- Can this user be assessed at all? (complete profile + valid report)
create or replace function private.can_assess(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.completeness = 100 from public.profiles p where p.id = uid), false)
     and private.valid_report_id(uid) is not null
$$;
revoke all on function private.can_assess(uuid) from public;
grant execute on function private.can_assess(uuid) to authenticated, service_role;

-- What the signed-in user still needs before eligibility can be checked.
create or replace function public.my_assessment_gate()
returns table (profile_complete boolean, report_id uuid, report_expires_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce((select p.completeness = 100 from public.profiles p where p.id = (select auth.uid())), false),
    r.id,
    r.expires_at
  from (select private.valid_report_id((select auth.uid())) as id) v
  left join public.credit_reports r on r.id = v.id
$$;
revoke all on function public.my_assessment_gate() from public, anon;
grant execute on function public.my_assessment_gate() to authenticated;

create or replace function private.eligibility_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  rep public.credit_reports%rowtype;
begin
  select * into rep from public.credit_reports where id = new.report_id;
  if rep.id is null or rep.user_id <> new.user_id then
    raise exception 'assessment must use the applicant''s own credit report' using errcode = '42501';
  end if;
  if rep.status <> 'analysed' or rep.expires_at is null or rep.expires_at <= now() then
    raise exception 'credit report is not analysed or has expired' using errcode = '23514';
  end if;
  if not coalesce((select p.completeness = 100 from public.profiles p where p.id = new.user_id), false) then
    raise exception 'profile must be complete before eligibility is assessed' using errcode = '23514';
  end if;
  -- A result is only valid while its report is.
  if new.expires_at > rep.expires_at then
    new.expires_at := rep.expires_at;
  end if;
  return new;
end;
$$;

create trigger eligibility_gate
  before insert on public.eligibility_assessments
  for each row execute function private.eligibility_before_insert();

create index if not exists eligibility_user_report_idx
  on public.eligibility_assessments (user_id, report_id, created_at desc);

-- ===== 20261202140000_applications_enforcement.sql =====
-- =============================================================================
-- Milestone 7: applications can only be submitted or approved while the
-- applicant is still eligible (PRD §8, §18). Status changes follow a fixed
-- state machine and every change is recorded in application_status_history.
-- =============================================================================

-- The applicant's current "eligible" assessment for a product, or null:
-- complete profile, verified email, a valid report, and the newest assessment
-- for that product (on that report) is "eligible" and unexpired.
create or replace function private.eligible_assessment_id(uid uuid, product uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select a.id
  from public.eligibility_assessments a
  where a.user_id = uid
    and a.product_id = product
    and a.report_id = private.valid_report_id(uid)
    and a.expires_at > now()
    and coalesce((select p.completeness = 100 and p.email is not null from public.profiles p where p.id = uid), false)
  order by a.created_at desc
  limit 1
$$;

create or replace function private.can_apply(uid uuid, product uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select a.status = 'eligible'
    from public.eligibility_assessments a
    where a.id = private.eligible_assessment_id(uid, product)
  ), false)
$$;
revoke all on function private.eligible_assessment_id(uuid, uuid) from public;
revoke all on function private.can_apply(uuid, uuid) from public;
grant execute on function private.eligible_assessment_id(uuid, uuid) to authenticated, service_role;
grant execute on function private.can_apply(uuid, uuid) to authenticated, service_role;

-- Allowed status changes.
create or replace function private.application_transition_ok(from_status text, to_status text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select (from_status, to_status) in (
    ('draft', 'submitted'), ('draft', 'cancelled'),
    ('submitted', 'under_review'), ('submitted', 'approved'), ('submitted', 'rejected'), ('submitted', 'cancelled'),
    ('under_review', 'approved'), ('under_review', 'rejected'), ('under_review', 'cancelled'),
    ('approved', 'disbursed'), ('approved', 'cancelled'),
    ('disbursed', 'active'), ('active', 'closed')
  )
$$;

create or replace function private.loan_applications_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  assessment uuid;
  safe numeric;
begin
  if tg_op = 'INSERT' then
    if new.status not in ('draft', 'submitted') then
      raise exception 'a new application must start as draft or submitted' using errcode = '23514';
    end if;
  elsif new.status is distinct from old.status then
    if not private.application_transition_ok(old.status, new.status) then
      raise exception 'cannot move an application from % to %', old.status, new.status using errcode = '23514';
    end if;
  end if;

  -- Submitting: the applicant must be eligible right now, and the amount must
  -- not exceed the safe amount from that assessment.
  if new.status = 'submitted' and (tg_op = 'INSERT' or old.status = 'draft') then
    if not private.can_apply(new.user_id, new.product_id) then
      raise exception 'applicant is not eligible for this product' using errcode = '23514';
    end if;
    assessment := private.eligible_assessment_id(new.user_id, new.product_id);
    select max_safe_amount into safe from public.predictions where assessment_id = assessment;
    if safe is not null and new.amount > safe then
      raise exception 'amount exceeds the safe amount for this applicant' using errcode = '23514';
    end if;
    new.assessment_id := assessment;
    new.submitted_at := now();
  end if;

  -- Approving: eligibility is re-checked at decision time (report still valid, etc.).
  if new.status = 'approved' and tg_op = 'UPDATE' and old.status <> 'approved' then
    if not private.can_apply(new.user_id, new.product_id) then
      raise exception 'applicant is no longer eligible; the application cannot be approved' using errcode = '23514';
    end if;
  end if;
  if new.status in ('approved', 'rejected') and tg_op = 'UPDATE' and old.status <> new.status then
    if new.decided_by is null then
      raise exception 'a decision needs the deciding officer' using errcode = '23514';
    end if;
    new.decided_at := now();
  end if;
  return new;
end;
$$;

create trigger loan_applications_gate
  before insert or update on public.loan_applications
  for each row execute function private.loan_applications_before_write();

create or replace function private.loan_applications_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.application_status_history (application_id, from_status, to_status, actor, note)
    values (
      new.id,
      case when tg_op = 'INSERT' then null else old.status end,
      new.status,
      coalesce(
        (select auth.uid()),
        case when new.status in ('approved', 'rejected', 'under_review') then new.decided_by else new.user_id end
      ),
      case when new.status in ('approved', 'rejected') then new.decision_reason end
    );
  end if;
  return new;
end;
$$;

create trigger loan_applications_history
  after insert or update on public.loan_applications
  for each row execute function private.loan_applications_history();

create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
insert into supabase_migrations.schema_migrations (version, name) values
  ('20261202021341', 'foundation'),
  ('20261202021344', 'profiles_and_consents'),
  ('20261202021346', 'catalogue'),
  ('20261202021349', 'credit_reports'),
  ('20261202021351', 'eligibility'),
  ('20261202021354', 'applications_and_repayments'),
  ('20261202021356', 'assistant_and_support'),
  ('20261202021359', 'storage_buckets'),
  ('20261202031143', 'account_security'),
  ('20261202120000', 'remove_phone_sign_in'),
  ('20261202130000', 'eligibility_enforcement'),
  ('20261202140000', 'applications_enforcement')
on conflict (version) do nothing;

commit;
