-- =============================================================================
-- Foundation: extensions, private helper schema, shared trigger functions.
--
-- Conventions used by every LoanScope table (PRD §16):
--   * id uuid primary key default gen_random_uuid()
--   * created_at / updated_at timestamptz, updated_at maintained by trigger
--   * Row Level Security ENABLED on every table
--   * Explicit GRANTs: new tables are no longer exposed to the Data API
--     automatically, so each migration grants exactly what each role needs.
--   * Money is numeric(14,2) in rupees. Rates are numeric(6,3) percent.
-- =============================================================================

-- pgvector powers the assistant's knowledge-base search (PRD §11).
create extension if not exists vector with schema extensions;
-- Trigram similarity is used for fuzzy name matching in SQL-side checks.
create extension if not exists pg_trgm with schema extensions;

-- Do not rely on the project's "auto-expose new tables" setting: older
-- projects (and the local stack) grant ALL on new public tables to anon and
-- authenticated by default. Revoke those defaults so every table below gets
-- exactly the grants its migration lists, and nothing more.
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on functions from anon, authenticated, public;

-- "private" holds helper functions used inside RLS policies. It is NOT listed
-- in the Data API's exposed schemas, so nobody can call these over HTTP.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated, service_role;

-- Keep updated_at honest without relying on application code.
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Helper to attach the updated_at trigger in one line per table.
create or replace function private.add_updated_at_trigger(target regclass)
returns void
language plpgsql
set search_path = ''
as $$
begin
  execute format(
    'create trigger set_updated_at before update on %s
       for each row execute function private.set_updated_at()',
    target
  );
end;
$$;
revoke execute on function private.add_updated_at_trigger(regclass) from public, anon, authenticated;
