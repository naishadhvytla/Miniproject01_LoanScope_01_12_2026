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
