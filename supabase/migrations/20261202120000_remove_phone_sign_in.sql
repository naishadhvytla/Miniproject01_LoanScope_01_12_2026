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
