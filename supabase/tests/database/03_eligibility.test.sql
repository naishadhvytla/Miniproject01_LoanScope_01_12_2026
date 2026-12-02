-- Milestone 6: eligibility can only be assessed with a complete profile and a
-- valid, analysed report of the applicant's own (database backstop).
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users (id, email) values
  ('a1111111-1111-1111-1111-111111111111', 'elig.complete@example.test'),
  ('a2222222-2222-2222-2222-222222222222', 'elig.incomplete@example.test');

update public.profiles set
  full_name = 'Asha Rao', dob = '1994-05-10', pan_masked = 'XXXXX1234F', pan_hash = repeat('b', 64),
  phone = '+919876543210', address_line1 = '12 MG Road', city = 'Guntur', state = 'Andhra Pradesh', pincode = '522001',
  employment_type = 'student', monthly_income = 80000, monthly_expenses = 25000, existing_emis = 0,
  dependants = 1, residence_type = 'rented'
where id = 'a1111111-1111-1111-1111-111111111111';

insert into public.credit_reports (id, user_id, storage_path, mime_type, status, report_date, expires_at, credit_score) values
  ('b1111111-0000-0000-0000-000000000001', 'a1111111-1111-1111-1111-111111111111', 'a1/valid.pdf', 'application/pdf', 'analysed', current_date - 5, now() + interval '85 days', 760),
  ('b1111111-0000-0000-0000-000000000002', 'a1111111-1111-1111-1111-111111111111', 'a1/old.pdf', 'application/pdf', 'expired', current_date - 120, now() - interval '30 days', 760),
  ('b2222222-0000-0000-0000-000000000001', 'a2222222-2222-2222-2222-222222222222', 'a2/valid.pdf', 'application/pdf', 'analysed', current_date - 5, now() + interval '85 days', 700);

select is((select completeness::int from public.profiles where id = 'a1111111-1111-1111-1111-111111111111'), 100, 'fixture profile is complete');

select lives_ok(
  $$insert into public.eligibility_assessments (user_id, report_id, product_id, status, inputs_hash, expires_at)
    values ('a1111111-1111-1111-1111-111111111111', 'b1111111-0000-0000-0000-000000000001',
            (select id from public.loan_products where kind = 'product' limit 1), 'eligible', 'h1', now() + interval '1 year')$$,
  'complete profile + valid report can be assessed');

select ok(
  (select expires_at <= (select expires_at from public.credit_reports where id = 'b1111111-0000-0000-0000-000000000001')
   from public.eligibility_assessments where inputs_hash = 'h1'),
  'an assessment never outlives its report');

select throws_ok(
  $$insert into public.eligibility_assessments (user_id, report_id, product_id, status, inputs_hash, expires_at)
    values ('a1111111-1111-1111-1111-111111111111', 'b1111111-0000-0000-0000-000000000002',
            (select id from public.loan_products where kind = 'product' limit 1), 'eligible', 'h2', now() + interval '1 day')$$,
  '23514', null, 'an expired report cannot be used');

select throws_ok(
  $$insert into public.eligibility_assessments (user_id, report_id, product_id, status, inputs_hash, expires_at)
    values ('a1111111-1111-1111-1111-111111111111', 'b2222222-0000-0000-0000-000000000001',
            (select id from public.loan_products where kind = 'product' limit 1), 'eligible', 'h3', now() + interval '1 day')$$,
  '42501', null, 'another person''s report cannot be used');

select throws_ok(
  $$insert into public.eligibility_assessments (user_id, report_id, product_id, status, inputs_hash, expires_at)
    values ('a2222222-2222-2222-2222-222222222222', 'b2222222-0000-0000-0000-000000000001',
            (select id from public.loan_products where kind = 'product' limit 1), 'eligible', 'h4', now() + interval '1 day')$$,
  '23514', null, 'an incomplete profile cannot be assessed');

set local role authenticated;
set local request.jwt.claims = '{"sub":"a1111111-1111-1111-1111-111111111111","role":"authenticated"}';
select results_eq(
  'select profile_complete, report_id from public.my_assessment_gate()',
  $$values (true, 'b1111111-0000-0000-0000-000000000001'::uuid)$$,
  'gate reports a complete profile and the valid report');
set local request.jwt.claims = '{"sub":"a2222222-2222-2222-2222-222222222222","role":"authenticated"}';
select results_eq(
  'select profile_complete from public.my_assessment_gate()',
  $$values (false)$$,
  'gate reports an incomplete profile');
reset role;

select * from finish();
rollback;
