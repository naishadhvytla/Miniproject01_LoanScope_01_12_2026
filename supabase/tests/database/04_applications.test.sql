-- Milestone 7: applications follow the eligibility gate and the status machine.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into auth.users (id, email) values
  ('c1111111-1111-1111-1111-111111111111', 'app.customer@example.test'),
  ('c2222222-2222-2222-2222-222222222222', 'app.officer@example.test');
update public.profiles set role = 'loan_officer' where id = 'c2222222-2222-2222-2222-222222222222';
update public.profiles set
  full_name = 'Asha Rao', dob = '1994-05-10', pan_masked = 'XXXXX1234F', pan_hash = repeat('c', 64),
  phone = '+919876543210', address_line1 = '12 MG Road', city = 'Guntur', state = 'Andhra Pradesh', pincode = '522001',
  employment_type = 'student', monthly_income = 80000, monthly_expenses = 25000, existing_emis = 0,
  dependants = 1, residence_type = 'rented'
where id = 'c1111111-1111-1111-1111-111111111111';

insert into public.credit_reports (id, user_id, storage_path, mime_type, status, report_date, expires_at, credit_score)
values ('d1111111-0000-0000-0000-000000000001', 'c1111111-1111-1111-1111-111111111111', 'c1/r.pdf', 'application/pdf', 'analysed', current_date - 5, now() + interval '85 days', 780);

-- Two products: one eligible, one not.
create temp table prods as
  select (array_agg(id order by slug))[1] as ok_product, (array_agg(id order by slug))[2] as no_product
  from (select id, slug from public.loan_products where kind = 'product' order by slug limit 2) p;
grant select on prods to authenticated;

insert into public.eligibility_assessments (id, user_id, report_id, product_id, status, inputs_hash, expires_at)
select 'e1111111-0000-0000-0000-000000000001', 'c1111111-1111-1111-1111-111111111111', 'd1111111-0000-0000-0000-000000000001', ok_product, 'eligible', 'x1', now() + interval '30 days' from prods;
insert into public.predictions (assessment_id, approval_prob, default_prob, risk_band, max_safe_amount, predicted_rate, model_version)
values ('e1111111-0000-0000-0000-000000000001', 0.8, 0.03, 'low', 500000, 12, 'test');
insert into public.eligibility_assessments (user_id, report_id, product_id, status, inputs_hash, expires_at)
select 'c1111111-1111-1111-1111-111111111111', 'd1111111-0000-0000-0000-000000000001', no_product, 'not_eligible', 'x2', now() + interval '30 days' from prods;

select throws_ok(
  $$insert into public.loan_applications (user_id, product_id, amount, tenure_months, rate, emi, status)
    select 'c1111111-1111-1111-1111-111111111111', no_product, 100000, 24, 12, 4707, 'submitted' from prods$$,
  '23514', null, 'cannot apply to a product the applicant is not eligible for');

select throws_ok(
  $$insert into public.loan_applications (user_id, product_id, amount, tenure_months, rate, emi, status)
    select 'c1111111-1111-1111-1111-111111111111', ok_product, 900000, 24, 12, 42366, 'submitted' from prods$$,
  '23514', null, 'cannot ask for more than the safe amount');

select lives_ok(
  $$insert into public.loan_applications (id, user_id, product_id, amount, tenure_months, rate, emi, status)
    select 'f1111111-0000-0000-0000-000000000001', 'c1111111-1111-1111-1111-111111111111', ok_product, 300000, 24, 12, 14122, 'submitted' from prods$$,
  'an eligible applicant can submit');

select is((select assessment_id from public.loan_applications where id = 'f1111111-0000-0000-0000-000000000001'),
  'e1111111-0000-0000-0000-000000000001'::uuid, 'the submitting assessment is recorded');
select is((select count(*)::int from public.application_status_history where application_id = 'f1111111-0000-0000-0000-000000000001'),
  1, 'submission is recorded in the history');

select throws_ok(
  $$update public.loan_applications set status = 'active' where id = 'f1111111-0000-0000-0000-000000000001'$$,
  '23514', null, 'status cannot jump from submitted to active');

select throws_ok(
  $$update public.loan_applications set status = 'approved', decision_reason = 'Looks good' where id = 'f1111111-0000-0000-0000-000000000001'$$,
  '23514', null, 'a decision needs the deciding officer');

-- The report expires before the decision: approval is refused.
update public.credit_reports set expires_at = now() - interval '1 minute' where id = 'd1111111-0000-0000-0000-000000000001';
select throws_ok(
  $$update public.loan_applications set status = 'approved', decision_reason = 'Looks good', decided_by = 'c2222222-2222-2222-2222-222222222222'
    where id = 'f1111111-0000-0000-0000-000000000001'$$,
  '23514', null, 'cannot approve once the applicant is no longer eligible');

-- With a valid report again, approval works and is timestamped.
update public.credit_reports set expires_at = now() + interval '80 days' where id = 'd1111111-0000-0000-0000-000000000001';
select lives_ok(
  $$update public.loan_applications set status = 'approved', decision_reason = 'Looks good', decided_by = 'c2222222-2222-2222-2222-222222222222'
    where id = 'f1111111-0000-0000-0000-000000000001'$$,
  'an officer can approve an eligible application');
select isnt((select decided_at from public.loan_applications where id = 'f1111111-0000-0000-0000-000000000001'), null, 'decision time is set');

-- Customers can read but not write applications directly.
set local role authenticated;
set local request.jwt.claims = '{"sub":"c1111111-1111-1111-1111-111111111111","role":"authenticated"}';
select throws_ok(
  $$update public.loan_applications set status = 'cancelled' where id = 'f1111111-0000-0000-0000-000000000001'$$,
  '42501', null, 'customers cannot change applications directly');
reset role;

select * from finish();
rollback;
