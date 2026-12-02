-- RLS foundation tests (Milestone 1).
-- Run with: pnpm db:test   (needs `supabase start`)
--
-- Simulates real API callers by switching to the anon / authenticated roles
-- and setting the JWT "sub" claim the way PostgREST does.

begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

-- ---------------------------------------------------------------------------
-- Fixtures: two customers and one admin. Inserting into auth.users fires the
-- profile sync trigger, so profiles are created automatically.
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, phone, phone_confirmed_at, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', 'asha.rls@example.test', '919800000001', now(), '{"full_name":"Asha Test"}'),
  ('22222222-2222-2222-2222-222222222222', 'ravi.rls@example.test', null, null, '{}'),
  ('33333333-3333-3333-3333-333333333333', 'admin.rls@example.test', null, null, '{}');
update public.profiles set role = 'admin' where id = '33333333-3333-3333-3333-333333333333';

insert into public.credit_reports (id, user_id, storage_path, mime_type)
values ('aaaaaaaa-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111',
        '11111111-1111-1111-1111-111111111111/r1.pdf', 'application/pdf');

-- ---------------------------------------------------------------------------
-- 1. Every table in the public schema has RLS enabled.
-- ---------------------------------------------------------------------------
select is(
  (select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity),
  0,
  'every public table has row level security enabled'
);

-- ---------------------------------------------------------------------------
-- 2. Profile sync from auth.users
-- ---------------------------------------------------------------------------
select is(
  (select phone from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  null, 'a phone on the auth user is not copied into the profile (no SMS sign-in)'
);
select is(
  (select email from public.profiles where id = '22222222-2222-2222-2222-222222222222'),
  'ravi.rls@example.test', 'email is copied from Supabase Auth'
);
select is(
  (select full_name from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  'Asha Test', 'full_name copied from sign-up metadata'
);

-- ---------------------------------------------------------------------------
-- 3. Anonymous visitors
-- ---------------------------------------------------------------------------
set local role anon;
select is((select count(*)::int from public.loan_categories), 4, 'anon can read the 4 categories');
select ok((select count(*) from public.loan_products) >= 70, 'anon can read the product catalogue');
select throws_ok('select * from public.profiles', '42501', null, 'anon cannot read profiles');
select throws_ok('select * from public.credit_reports', '42501', null, 'anon cannot read credit reports');
select throws_ok(
  $$update public.loan_products set name = 'x'$$, '42501', null, 'anon cannot modify products'
);
reset role;

-- ---------------------------------------------------------------------------
-- 4. Customer Asha
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

select is((select count(*)::int from public.profiles), 1, 'customer sees only her own profile');
select is((select count(*)::int from public.credit_reports), 1, 'customer sees her own report');

select lives_ok(
  $$update public.profiles set city = 'Guntur' where id = '11111111-1111-1111-1111-111111111111'$$,
  'customer can edit allowed profile columns'
);
select throws_ok(
  $$update public.profiles set role = 'admin' where id = '11111111-1111-1111-1111-111111111111'$$,
  '42501', null, 'customer cannot change her role'
);
select throws_ok(
  $$update public.profiles set phone = '98765' where id = '11111111-1111-1111-1111-111111111111'$$,
  '23514', null, 'a mobile number must be in E.164 form'
);
select throws_ok(
  $$update public.profiles set pan_hash = repeat('a', 64) where id = '11111111-1111-1111-1111-111111111111'$$,
  '42501', null, 'customer cannot write PAN fields directly'
);
select throws_ok(
  $$insert into public.credit_reports (user_id, storage_path, mime_type)
    values ('11111111-1111-1111-1111-111111111111', 'x/y.pdf', 'application/pdf')$$,
  '42501', null, 'customer cannot insert credit reports directly (server only)'
);
-- Customers hold the UPDATE grant (admins need it) but RLS filters every row.
update public.loan_products set name = 'Hacked' where slug = 'personal-loan';
select is(
  (select name from public.loan_products where slug = 'personal-loan'),
  'Personal Loan', 'customer cannot modify products'
);
select lives_ok(
  $$insert into public.consents (user_id, type, granted, granted_at, version)
    values ('11111111-1111-1111-1111-111111111111', 'data_processing', true, now(), 'v1')$$,
  'customer can record her own consent'
);
select throws_ok(
  $$insert into public.consents (user_id, type, granted, granted_at, version)
    values ('22222222-2222-2222-2222-222222222222', 'data_processing', true, now(), 'v1')$$,
  '42501', null, 'customer cannot record consent for someone else'
);

-- ---------------------------------------------------------------------------
-- 5. Customer Ravi cannot see Asha's data
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
select is((select count(*)::int from public.credit_reports), 0, 'another customer cannot see her report');
select is(
  (select count(*)::int from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  0, 'another customer cannot see her profile'
);
-- An update on a row you cannot see silently affects 0 rows.
update public.profiles set city = 'Hacked' where id = '11111111-1111-1111-1111-111111111111';
reset role;
select is(
  (select city from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  'Guntur', 'another customer cannot change her profile'
);

-- ---------------------------------------------------------------------------
-- 6. Admin
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}';
select ok(exists(select 1 from public.credit_reports where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  'admin can read another customer''s report');
select lives_ok(
  $$update public.loan_products set active = active where slug = 'personal-loan'$$,
  'admin can update products'
);
reset role;

select * from finish();
rollback;
