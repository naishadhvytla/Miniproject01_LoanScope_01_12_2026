-- =============================================================================
-- LoanScope on Voroa Postgres: foundation.
--
-- Security model: only the LoanScope server talks to this database (never the
-- browser), using one database user. Who may read or change what is enforced
-- in the server code; the triggers in later migrations are a second line of
-- defence for the rules that matter most (eligibility before applying and
-- approving, valid credit reports, the application state machine).
-- =============================================================================

create schema if not exists app;

-- updated_at maintenance
create or replace function app.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function app.add_updated_at_trigger(target regclass)
returns void
language plpgsql
as $$
begin
  execute format(
    'create trigger set_updated_at before update on %s for each row execute function app.set_updated_at()',
    target
  );
end;
$$;

-- Who is acting, for audit history written by triggers. The server sets it per
-- transaction with: select set_config('app.actor_id', '<uuid>', true)
create or replace function app.current_actor()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('app.actor_id', true), '')::uuid
$$;
