-- Credit reports and what was read from them (PRD §5).

create table public.credit_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  bureau text check (bureau in ('cibil', 'experian', 'equifax', 'crif')),
  source text check (source in ('direct', 'aggregator')),
  file_sha256 text check (file_sha256 ~ '^[0-9a-f]{64}$'),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  status text not null default 'uploaded' check (status in (
    'uploaded', 'processing', 'analysed', 'needs_review', 'rejected', 'expired'
  )),
  report_date date,
  expires_at timestamptz,
  credit_score smallint check (credit_score between 300 and 900),
  score_note text,
  confidence numeric(4, 3) check (confidence between 0 and 1),
  anomaly_score numeric(6, 4),
  flags jsonb not null default '[]'::jsonb,
  error text,
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  review_notes text,
  delete_after timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint credit_reports_flags_is_array check (jsonb_typeof(flags) = 'array'),
  constraint credit_reports_analysed_has_dates check (
    status not in ('analysed', 'expired') or (report_date is not null and expires_at is not null)
  )
);
create table public.credit_report_data (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null unique references public.credit_reports (id) on delete cascade,
  extracted jsonb not null,
  derived_features jsonb not null default '{}'::jsonb,
  field_confidence jsonb not null default '{}'::jsonb,
  overrides jsonb not null default '{}'::jsonb,
  insights jsonb not null default '{}'::jsonb,
  parser_version text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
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
  dpd_history jsonb not null default '[]'::jsonb,
  opened_on date,
  closed_on date,
  last_reported_on date,
  account_number_masked text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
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
create index credit_reports_user_idx on public.credit_reports (user_id, created_at desc);
create index credit_reports_status_idx on public.credit_reports (status) where status in ('needs_review', 'processing');
create index credit_accounts_report_idx on public.credit_accounts (report_id);
create index credit_enquiries_report_idx on public.credit_enquiries (report_id, date desc);

select app.add_updated_at_trigger('public.credit_reports');
select app.add_updated_at_trigger('public.credit_report_data');
select app.add_updated_at_trigger('public.credit_accounts');
select app.add_updated_at_trigger('public.credit_enquiries');

-- The uploaded file, kept only until it has been analysed (then deleted, unless
-- the customer has given report-storage consent). Stored in the database
-- because Voroa Object Storage is a paid add-on.
create table public.report_files (
  report_id uuid primary key references public.credit_reports (id) on delete cascade,
  bytes bytea not null,
  size_bytes integer not null check (size_bytes between 1 and 10485760),
  created_at timestamptz not null default now()
);
