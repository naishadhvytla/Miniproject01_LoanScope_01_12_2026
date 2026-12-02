-- =============================================================================
-- Milestone 6: eligibility gates enforced in the database (PRD §7, §18).
--
-- An assessment can only exist for a complete profile and that user's own
-- analysed, unexpired credit report, and it can never outlive the report.
-- Server code checks the same things first; these are the backstop.
-- =============================================================================

-- The user's newest analysed report that is still valid (≤ 90 days), or null.
create or replace function private.valid_report_id(uid uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select r.id
  from public.credit_reports r
  where r.user_id = uid
    and r.status = 'analysed'
    and r.expires_at > now()
  order by r.report_date desc, r.created_at desc
  limit 1
$$;
revoke all on function private.valid_report_id(uuid) from public;
grant execute on function private.valid_report_id(uuid) to authenticated, service_role;

-- Can this user be assessed at all? (complete profile + valid report)
create or replace function private.can_assess(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.completeness = 100 from public.profiles p where p.id = uid), false)
     and private.valid_report_id(uid) is not null
$$;
revoke all on function private.can_assess(uuid) from public;
grant execute on function private.can_assess(uuid) to authenticated, service_role;

-- What the signed-in user still needs before eligibility can be checked.
create or replace function public.my_assessment_gate()
returns table (profile_complete boolean, report_id uuid, report_expires_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce((select p.completeness = 100 from public.profiles p where p.id = (select auth.uid())), false),
    r.id,
    r.expires_at
  from (select private.valid_report_id((select auth.uid())) as id) v
  left join public.credit_reports r on r.id = v.id
$$;
revoke all on function public.my_assessment_gate() from public, anon;
grant execute on function public.my_assessment_gate() to authenticated;

create or replace function private.eligibility_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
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
  for each row execute function private.eligibility_before_insert();

create index if not exists eligibility_user_report_idx
  on public.eligibility_assessments (user_id, report_id, created_at desc);
