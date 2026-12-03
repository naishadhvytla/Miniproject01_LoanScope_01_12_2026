-- =============================================================================
-- Profiles, sessions, consents and audit log.
-- Sign-in itself is handled by Voroa Auth (schema "auth", managed by Voroa).
-- profiles.id is the Voroa Auth user id. There is deliberately no foreign key
-- into auth.users, because that schema belongs to Voroa.
-- =============================================================================

create table public.profiles (
  id uuid primary key,
  role text not null default 'customer' check (role in ('customer', 'loan_officer', 'admin')),
  email text not null unique,
  full_name text check (char_length(full_name) between 2 and 120),
  dob date check (dob > date '1900-01-01'),
  gender text check (gender in ('male', 'female', 'other', 'prefer_not_to_say')),
  pan_masked text check (pan_masked ~ '^X{5}[0-9]{4}[A-Z]$'),
  pan_hash text unique check (pan_hash ~ '^[0-9a-f]{64}$'),
  phone text check (phone is null or phone ~ '^\+[1-9][0-9]{7,14}$'),
  address_line1 text,
  address_line2 text,
  city text,
  state text,
  pincode text check (pincode ~ '^[1-9][0-9]{5}$'),
  employment_type text check (employment_type in (
    'salaried', 'self_employed_professional', 'self_employed_business', 'student', 'retired', 'homemaker'
  )),
  employer_name text,
  profession text,
  years_in_current_job numeric(4, 1) check (years_in_current_job between 0 and 60),
  total_experience_years numeric(4, 1) check (total_experience_years between 0 and 60),
  monthly_income numeric(14, 2) check (monthly_income >= 0),
  other_income numeric(14, 2) check (other_income >= 0),
  monthly_expenses numeric(14, 2) check (monthly_expenses >= 0),
  existing_emis numeric(14, 2) check (existing_emis >= 0),
  existing_emis_overridden boolean not null default false,
  dependants smallint check (dependants between 0 and 20),
  residence_type text check (residence_type in ('owned', 'rented', 'family')),
  completeness smallint not null default 0 check (completeness between 0 and 100),
  language text not null default 'en' check (language in ('en', 'hi', 'te')),
  referral_code text unique default substr(md5(gen_random_uuid()::text), 1, 8),
  referred_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on column public.profiles.gender is 'Optional. Used only for the fairness audit, never as a model input.';
comment on column public.profiles.pan_hash is 'HMAC-SHA256 of the PAN with a server-side pepper. The PAN itself is never stored.';
comment on column public.profiles.phone is 'Mobile number entered by the customer (E.164). Contact detail only.';
select app.add_updated_at_trigger('public.profiles');

-- Profile completeness (must match lib/profile/completeness.ts).
create or replace function app.profile_completeness(p public.profiles)
returns smallint
language plpgsql
immutable
as $$
declare
  total int := 0;
  filled int := 0;
  needs_employer boolean := p.employment_type in ('salaried', 'self_employed_professional', 'self_employed_business');
begin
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
  total := total + 1;
  filled := filled + (p.employment_type is not null)::int;
  if needs_employer then
    total := total + 2;
    filled := filled + (p.employer_name is not null)::int + (p.years_in_current_job is not null)::int;
  end if;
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

create or replace function app.profiles_before_write()
returns trigger
language plpgsql
as $$
begin
  new.completeness := app.profile_completeness(new);
  return new;
end;
$$;

create trigger compute_completeness
  before insert or update on public.profiles
  for each row execute function app.profiles_before_write();

-- Server-side sessions. The browser holds only "<id>.<secret>" in an
-- http-only cookie; the database keeps a SHA-256 of the secret.
create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  secret_hash text not null check (secret_hash ~ '^[0-9a-f]{64}$'),
  user_agent text,
  ip inet,
  created_at timestamptz not null default now(),
  last_active_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  revoked_at timestamptz
);
create index sessions_user_idx on public.sessions (user_id, last_active_at desc);

-- DPDP Act 2023 consents: timestamped, versioned, revocable.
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
    (granted and granted_at is not null and revoked_at is null) or (not granted and revoked_at is not null)
  )
);
create index consents_user_type_idx on public.consents (user_id, type, created_at desc);
select app.add_updated_at_trigger('public.consents');

-- Audit log: no raw personal data (PAN, phone, etc.) in diff.
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  entity text not null,
  entity_id text,
  diff jsonb not null default '{}'::jsonb,
  ip inet,
  user_agent text,
  created_at timestamptz not null default now()
);
create index audit_logs_entity_idx on public.audit_logs (entity, entity_id);
create index audit_logs_created_idx on public.audit_logs (created_at desc);
