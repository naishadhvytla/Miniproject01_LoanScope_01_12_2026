-- Settings that admins change at runtime (e.g. which AI model each feature uses).
create table if not exists public.app_settings (
  key text primary key check (key ~ '^[a-z][a-z0-9_.]{1,62}$'),
  value jsonb not null,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
