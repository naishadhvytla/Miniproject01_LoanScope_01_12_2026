-- =============================================================================
-- Account security (PRD §3.6, §4): list and revoke your own sign-in sessions.
--
-- Supabase Auth has no user-facing API for this, so two narrow functions read
-- auth.sessions. They are SECURITY DEFINER (auth.sessions is not readable by
-- the authenticated role) and therefore:
--   * filter strictly on auth.uid() — a caller only ever sees their own rows
--   * pin search_path to '' and fully qualify every name
--   * are not executable by anon or PUBLIC
-- =============================================================================

create or replace function public.list_my_sessions()
returns table (
  id uuid,
  created_at timestamptz,
  last_active_at timestamptz,
  user_agent text,
  ip inet
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id,
         s.created_at,
         coalesce(s.refreshed_at at time zone 'utc', s.updated_at, s.created_at) as last_active_at,
         s.user_agent,
         s.ip
  from auth.sessions s
  where s.user_id = (select auth.uid())
    and (s.not_after is null or s.not_after > now())
  order by last_active_at desc
$$;

-- Deleting the session row also deletes its refresh tokens, so that device
-- cannot renew its access token. Its current access token stays valid until
-- it expires (at most the JWT expiry, 1 hour by default).
create or replace function public.revoke_my_session(target_session uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  if (select auth.uid()) is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  delete from auth.sessions s
  where s.id = target_session
    and s.user_id = (select auth.uid());
  get diagnostics removed = row_count;
  return removed > 0;
end;
$$;

revoke all on function public.list_my_sessions() from public, anon;
revoke all on function public.revoke_my_session(uuid) from public, anon;
grant execute on function public.list_my_sessions() to authenticated;
grant execute on function public.revoke_my_session(uuid) to authenticated;
