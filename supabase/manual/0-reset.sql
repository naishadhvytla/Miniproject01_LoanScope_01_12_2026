-- LoanScope: clean reset for a project left half set up by earlier SQL Editor runs.
-- WARNING: deletes ALL LoanScope data and ALL users (sign-ins) in this project.
-- Only for a new project with no real users. Then run 1-migrations.sql and 2-seed.sql.
begin;

drop trigger if exists on_auth_user_created on auth.users;
drop trigger if exists on_auth_user_contact_changed on auth.users;

-- Storage access rules created by LoanScope (files and buckets themselves are kept).
do $$
declare p record;
begin
  for p in
    select policyname from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and (policyname like 'credit-reports:%' or policyname like 'documents:%' or policyname like 'kb:%' or policyname like 'brand:%')
  loop
    execute format('drop policy %I on storage.objects', p.policyname);
  end loop;
end $$;

-- Everything LoanScope created in the public schema (tables, sequences, functions, types).
do $$
declare r record;
begin
  for r in select tablename from pg_tables where schemaname = 'public' loop
    execute format('drop table if exists public.%I cascade', r.tablename);
  end loop;
  for r in select sequence_name from information_schema.sequences where sequence_schema = 'public' loop
    execute format('drop sequence if exists public.%I cascade', r.sequence_name);
  end loop;
  for r in
    select p.oid::regprocedure as fn
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('drop function if exists %s cascade', r.fn);
  end loop;
  for r in
    select t.typname from pg_type t join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typtype in ('e', 'd')
      and not exists (select 1 from pg_depend d where d.objid = t.oid and d.deptype = 'e')
  loop
    execute format('drop type if exists public.%I cascade', r.typname);
  end loop;
end $$;

drop schema if exists private cascade;

-- Sign-ins made before the reset would have no profile row, so start with no users.
delete from auth.users;

-- Forget earlier migration records so 1-migrations.sql records all 12 again.
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
delete from supabase_migrations.schema_migrations;

commit;
