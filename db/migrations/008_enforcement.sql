-- =============================================================================
-- Rules enforced inside the database (PRD §7, §8, §18), as a backstop to the
-- same checks in the server code:
--   * an eligibility assessment needs a complete profile and the applicant's
--     own analysed, unexpired report, and never outlives that report;
--   * an application can only be submitted, and only approved, while the
--     applicant's newest assessment for that product is "eligible";
--   * application status follows a fixed state machine, and every change is
--     written to application_status_history.
-- =============================================================================

-- The user's newest analysed report that is still valid (≤ 90 days), or null.
create or replace function app.valid_report_id(uid uuid)
returns uuid
language sql
stable
as $$
  select r.id
  from public.credit_reports r
  where r.user_id = uid
    and r.status = 'analysed'
    and r.expires_at > now()
  order by r.report_date desc, r.created_at desc
  limit 1
$$;

-- Can this user be assessed at all? (complete profile + valid report)
create or replace function app.can_assess(uid uuid)
returns boolean
language sql
stable
as $$
  select coalesce((select p.completeness = 100 from public.profiles p where p.id = uid), false)
     and app.valid_report_id(uid) is not null
$$;


create or replace function app.eligibility_before_insert()
returns trigger
language plpgsql
as $$
declare
  rep public.credit_reports%rowtype;
begin
  select * into rep from public.credit_reports where id = new.report_id;
  if rep.id is null or rep.user_id <> new.user_id then
    raise exception 'assessment must use the applicant''s own credit report' using errcode = '42501';
  end if;
  if rep.status <> 'analysed' or rep.expires_at is null or rep.expires_at <= now() then
    raise exception 'credit report is not analysed or has expired' using errcode = '23514';
  end if;
  if not coalesce((select p.completeness = 100 from public.profiles p where p.id = new.user_id), false) then
    raise exception 'profile must be complete before eligibility is assessed' using errcode = '23514';
  end if;
  -- A result is only valid while its report is.
  if new.expires_at > rep.expires_at then
    new.expires_at := rep.expires_at;
  end if;
  return new;
end;
$$;

create trigger eligibility_gate
  before insert on public.eligibility_assessments
  for each row execute function app.eligibility_before_insert();

create index if not exists eligibility_user_report_idx
  on public.eligibility_assessments (user_id, report_id, created_at desc);



-- The applicant's current "eligible" assessment for a product, or null:
-- complete profile, verified email, a valid report, and the newest assessment
-- for that product (on that report) is "eligible" and unexpired.
create or replace function app.eligible_assessment_id(uid uuid, product uuid)
returns uuid
language sql
stable
as $$
  select a.id
  from public.eligibility_assessments a
  where a.user_id = uid
    and a.product_id = product
    and a.report_id = app.valid_report_id(uid)
    and a.expires_at > now()
    and coalesce((select p.completeness = 100 and p.email is not null from public.profiles p where p.id = uid), false)
  order by a.created_at desc
  limit 1
$$;

create or replace function app.can_apply(uid uuid, product uuid)
returns boolean
language sql
stable
as $$
  select coalesce((
    select a.status = 'eligible'
    from public.eligibility_assessments a
    where a.id = app.eligible_assessment_id(uid, product)
  ), false)
$$;

-- Allowed status changes.
create or replace function app.application_transition_ok(from_status text, to_status text)
returns boolean
language sql
immutable
as $$
  select (from_status, to_status) in (
    ('draft', 'submitted'), ('draft', 'cancelled'),
    ('submitted', 'under_review'), ('submitted', 'approved'), ('submitted', 'rejected'), ('submitted', 'cancelled'),
    ('under_review', 'approved'), ('under_review', 'rejected'), ('under_review', 'cancelled'),
    ('approved', 'disbursed'), ('approved', 'cancelled'),
    ('disbursed', 'active'), ('active', 'closed')
  )
$$;

create or replace function app.loan_applications_before_write()
returns trigger
language plpgsql
as $$
declare
  assessment uuid;
  safe numeric;
begin
  if tg_op = 'INSERT' then
    if new.status not in ('draft', 'submitted') then
      raise exception 'a new application must start as draft or submitted' using errcode = '23514';
    end if;
  elsif new.status is distinct from old.status then
    if not app.application_transition_ok(old.status, new.status) then
      raise exception 'cannot move an application from % to %', old.status, new.status using errcode = '23514';
    end if;
  end if;

  -- Submitting: the applicant must be eligible right now, and the amount must
  -- not exceed the safe amount from that assessment.
  if new.status = 'submitted' and (tg_op = 'INSERT' or old.status = 'draft') then
    if not app.can_apply(new.user_id, new.product_id) then
      raise exception 'applicant is not eligible for this product' using errcode = '23514';
    end if;
    assessment := app.eligible_assessment_id(new.user_id, new.product_id);
    select max_safe_amount into safe from public.predictions where assessment_id = assessment;
    if safe is not null and new.amount > safe then
      raise exception 'amount exceeds the safe amount for this applicant' using errcode = '23514';
    end if;
    new.assessment_id := assessment;
    new.submitted_at := now();
  end if;

  -- Approving: eligibility is re-checked at decision time (report still valid, etc.).
  if new.status = 'approved' and tg_op = 'UPDATE' and old.status <> 'approved' then
    if not app.can_apply(new.user_id, new.product_id) then
      raise exception 'applicant is no longer eligible; the application cannot be approved' using errcode = '23514';
    end if;
  end if;
  if new.status in ('approved', 'rejected') and tg_op = 'UPDATE' and old.status <> new.status then
    if new.decided_by is null then
      raise exception 'a decision needs the deciding officer' using errcode = '23514';
    end if;
    new.decided_at := now();
  end if;
  return new;
end;
$$;

create trigger loan_applications_gate
  before insert or update on public.loan_applications
  for each row execute function app.loan_applications_before_write();

create or replace function app.loan_applications_history()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.application_status_history (application_id, from_status, to_status, actor, note)
    values (
      new.id,
      case when tg_op = 'INSERT' then null else old.status end,
      new.status,
      coalesce(
        app.current_actor(),
        case when new.status in ('approved', 'rejected', 'under_review') then new.decided_by else new.user_id end
      ),
      case when new.status in ('approved', 'rejected') then new.decision_reason end
    );
  end if;
  return new;
end;
$$;

create trigger loan_applications_history
  after insert or update on public.loan_applications
  for each row execute function app.loan_applications_history();
