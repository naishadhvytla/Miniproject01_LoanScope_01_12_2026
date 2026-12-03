-- Milestone 8: repayments, payments, early warnings, notifications, daily job.

-- Today's date in India (the database clock runs in UTC).
create or replace function app.today_ist()
returns date
language sql
stable
as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

-- Each instalment's status follows from what was paid and the due date.
create or replace function app.instalment_status(due date, emi numeric, paid numeric, today date default app.today_ist())
returns text
language sql
stable
as $$
  select case
    when paid >= emi - 0.5 then 'paid'
    when due < today then 'overdue'
    when paid > 0 then 'partially_paid'
    when due <= today + 3 then 'due'
    else 'upcoming'
  end
$$;

-- One warning per loan and instalment (the daily job updates it in place).
alter table public.early_warnings
  add column if not exists factors jsonb not null default '[]'::jsonb;
alter table public.early_warnings drop constraint if exists early_warnings_once;
alter table public.early_warnings add constraint early_warnings_once unique (application_id, month_no);

-- Payments: what the payment was for, and who verified it.
alter table public.payments
  add column if not exists application_id uuid references public.loan_applications (id) on delete cascade,
  add column if not exists verified_by text check (verified_by in ('signature', 'webhook', 'test_provider')),
  add column if not exists paid_at timestamptz;
create index if not exists payments_user_idx on public.payments (user_id, created_at desc);

-- Notifications can carry a key so the same reminder is never sent twice.
alter table public.notifications add column if not exists dedupe_key text;
create unique index if not exists notifications_dedupe_idx on public.notifications (user_id, dedupe_key) where dedupe_key is not null;

-- A record of each scheduled job run (shown in the admin portal).
create table if not exists public.job_runs (
  id uuid primary key default gen_random_uuid(),
  job text not null,
  trigger text not null check (trigger in ('cron', 'admin', 'lazy')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean,
  result jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists job_runs_job_idx on public.job_runs (job, started_at desc);
drop trigger if exists set_updated_at on public.job_runs;
select app.add_updated_at_trigger('public.job_runs');

create index if not exists repayment_schedules_due_idx on public.repayment_schedules (status, due_date);

-- A schedule row can only change its money fields through a payment; the
-- amounts are fixed at disbursal.
create or replace function app.repayment_schedules_guard()
returns trigger
language plpgsql
as $$
begin
  if new.emi <> old.emi or new.principal <> old.principal or new.interest <> old.interest
     or new.opening_balance <> old.opening_balance or new.closing_balance <> old.closing_balance
     or new.due_date <> old.due_date or new.month_no <> old.month_no or new.application_id <> old.application_id then
    raise exception 'schedule amounts and dates cannot be changed' using errcode = '23514';
  end if;
  if new.paid_amount < old.paid_amount then
    raise exception 'a recorded payment cannot be reduced' using errcode = '23514';
  end if;
  new.status := app.instalment_status(new.due_date, new.emi, new.paid_amount);
  if new.status = 'paid' and new.paid_at is null then
    new.paid_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists repayment_schedules_guard on public.repayment_schedules;
create trigger repayment_schedules_guard before update on public.repayment_schedules
  for each row execute function app.repayment_schedules_guard();

-- A schedule can only be created for a loan that is being disbursed or is active.
create or replace function app.repayment_schedules_insert_guard()
returns trigger
language plpgsql
as $$
declare
  s text;
begin
  select status into s from public.loan_applications where id = new.application_id;
  if s is null or s not in ('approved', 'disbursed', 'active') then
    raise exception 'a repayment schedule needs an approved loan' using errcode = '23514';
  end if;
  new.status := app.instalment_status(new.due_date, new.emi, new.paid_amount);
  return new;
end;
$$;
drop trigger if exists repayment_schedules_insert_guard on public.repayment_schedules;
create trigger repayment_schedules_insert_guard before insert on public.repayment_schedules
  for each row execute function app.repayment_schedules_insert_guard();

-- Lifecycle after approval: stamp the disbursal time; a loan only becomes
-- active with a schedule, and only closes once every instalment is paid.
create or replace function app.loan_applications_lifecycle()
returns trigger
language plpgsql
as $$
begin
  if new.status = old.status then
    return new;
  end if;
  if new.status = 'disbursed' then
    new.disbursed_at := now();
  end if;
  if new.status = 'active' and not exists (select 1 from public.repayment_schedules where application_id = new.id) then
    raise exception 'a loan needs a repayment schedule before it is active' using errcode = '23514';
  end if;
  if new.status = 'closed' and exists (
    select 1 from public.repayment_schedules where application_id = new.id and status <> 'paid'
  ) then
    raise exception 'a loan can only close when every instalment is paid' using errcode = '23514';
  end if;
  return new;
end;
$$;
drop trigger if exists loan_applications_lifecycle on public.loan_applications;
create trigger loan_applications_lifecycle before update on public.loan_applications
  for each row execute function app.loan_applications_lifecycle();
