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
