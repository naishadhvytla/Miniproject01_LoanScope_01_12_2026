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
