-- Milestone 2: profile completeness, phone sync and session functions.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id, email, phone, phone_confirmed_at)
values
  ('11111111-1111-1111-1111-111111111111', 'asha.pgtap@example.test', null, null),
  ('22222222-2222-2222-2222-222222222222', null, '919800000202', now());

-- ---------------------------------------------------------------------------
-- Completeness (must match apps/web/lib/profile/completeness.ts)
-- ---------------------------------------------------------------------------
select is((select completeness::int from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  7, 'email-only profile: 1 of 14 requirements (no employment type yet) = 7%');

update public.profiles set
  full_name = 'Asha Rao', dob = '1994-05-10', pan_masked = 'XXXXX1234F', pan_hash = repeat('a', 64),
  address_line1 = '12 MG Road', city = 'Guntur', state = 'Andhra Pradesh', pincode = '522001',
  employment_type = 'salaried', employer_name = 'Acme', years_in_current_job = 3,
  monthly_income = 80000, monthly_expenses = 25000, existing_emis = 0, dependants = 1, residence_type = 'rented'
where id = '11111111-1111-1111-1111-111111111111';

select is((select completeness::int from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  93, 'everything except a verified phone is 15/16 = 93%');

-- Google user verifies a phone: Supabase Auth sets phone + phone_confirmed_at.
update auth.users set phone = '919800000201', phone_confirmed_at = now()
where id = '11111111-1111-1111-1111-111111111111';

select is((select phone_verified from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  true, 'confirming the phone in auth marks the profile verified');
select is((select completeness::int from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  100, 'complete salaried profile is 100%');

update public.profiles set employment_type = 'student', employer_name = null, years_in_current_job = null
where id = '11111111-1111-1111-1111-111111111111';
select is((select completeness::int from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  100, 'students do not need employer fields');

-- Phone user adds an email: email syncs into the profile.
update auth.users set email = 'ravi.pgtap@example.test' where id = '22222222-2222-2222-2222-222222222222';
select is((select email from public.profiles where id = '22222222-2222-2222-2222-222222222222'),
  'ravi.pgtap@example.test', 'email added in auth appears on the profile');

-- ---------------------------------------------------------------------------
-- Sessions
-- ---------------------------------------------------------------------------
insert into auth.sessions (id, user_id, created_at, updated_at, user_agent, ip)
values
  ('aaaaaaaa-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', now(), now(), 'Chrome on Android', '10.0.0.1'),
  ('aaaaaaaa-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', now(), now(), 'Firefox on Linux', '10.0.0.2'),
  ('bbbbbbbb-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', now(), now(), 'Safari on iOS', '10.0.0.3');

set local role anon;
select throws_ok('select * from public.list_my_sessions()', '42501', null, 'anon cannot list sessions');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
select is((select count(*)::int from public.list_my_sessions()), 2, 'a user sees only their own sessions');
select is(public.revoke_my_session('bbbbbbbb-0000-0000-0000-000000000001'), false,
  'a user cannot revoke someone else''s session');
select is(public.revoke_my_session('aaaaaaaa-0000-0000-0000-000000000002'), true, 'a user can revoke their own session');
select is((select count(*)::int from public.list_my_sessions()), 1, 'the revoked session is gone');
reset role;

select is((select count(*)::int from auth.sessions where user_id = '22222222-2222-2222-2222-222222222222'),
  1, 'the other user''s session is untouched');

select * from finish();
rollback;
