-- =============================================================================
-- Milestone 7: applications can only be submitted or approved while the
-- applicant is still eligible (PRD §8, §18). Status changes follow a fixed
-- state machine and every change is recorded in application_status_history.
-- =============================================================================

-- The applicant's current "eligible" assessment for a product, or null:
-- complete profile, verified email, a valid report, and the newest assessment
-- for that product (on that report) is "eligible" and unexpired.
create or replace function private.eligible_assessment_id(uid uuid, product uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select a.id
  from public.eligibility_assessments a
  where a.user_id = uid
    and a.product_id = product
    and a.report_id = private.valid_report_id(uid)
    and a.expires_at > now()
    and coalesce((select p.completeness = 100 and p.email is not null from public.profiles p where p.id = uid), false)
  order by a.created_at desc
  limit 1
$$;

create or replace function private.can_apply(uid uuid, product uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select a.status = 'eligible'
    from public.eligibility_assessments a
    where a.id = private.eligible_assessment_id(uid, product)
  ), false)
$$;
revoke all on function private.eligible_assessment_id(uuid, uuid) from public;
revoke all on function private.can_apply(uuid, uuid) from public;
grant execute on function private.eligible_assessment_id(uuid, uuid) to authenticated, service_role;
grant execute on function private.can_apply(uuid, uuid) to authenticated, service_role;

-- Allowed status changes.
create or replace function private.application_transition_ok(from_status text, to_status text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select (from_status, to_status) in (
    ('draft', 'submitted'), ('draft', 'cancelled'),
    ('submitted', 'under_review'), ('submitted', 'approved'), ('submitted', 'rejected'), ('submitted', 'cancelled'),
    ('under_review', 'approved'), ('under_review', 'rejected'), ('under_review', 'cancelled'),
    ('approved', 'disbursed'), ('approved', 'cancelled'),
    ('disbursed', 'active'), ('active', 'closed')
  )
$$;

create or replace function private.loan_applications_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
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
    if not private.application_transition_ok(old.status, new.status) then
      raise exception 'cannot move an application from % to %', old.status, new.status using errcode = '23514';
    end if;
  end if;

  -- Submitting: the applicant must be eligible right now, and the amount must
  -- not exceed the safe amount from that assessment.
  if new.status = 'submitted' and (tg_op = 'INSERT' or old.status = 'draft') then
    if not private.can_apply(new.user_id, new.product_id) then
      raise exception 'applicant is not eligible for this product' using errcode = '23514';
    end if;
    assessment := private.eligible_assessment_id(new.user_id, new.product_id);
    select max_safe_amount into safe from public.predictions where assessment_id = assessment;
    if safe is not null and new.amount > safe then
      raise exception 'amount exceeds the safe amount for this applicant' using errcode = '23514';
    end if;
    new.assessment_id := assessment;
    new.submitted_at := now();
  end if;

  -- Approving: eligibility is re-checked at decision time (report still valid, etc.).
  if new.status = 'approved' and tg_op = 'UPDATE' and old.status <> 'approved' then
    if not private.can_apply(new.user_id, new.product_id) then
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
  for each row execute function private.loan_applications_before_write();

create or replace function private.loan_applications_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.application_status_history (application_id, from_status, to_status, actor, note)
    values (
      new.id,
      case when tg_op = 'INSERT' then null else old.status end,
      new.status,
      coalesce(
        (select auth.uid()),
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
  for each row execute function private.loan_applications_history();
