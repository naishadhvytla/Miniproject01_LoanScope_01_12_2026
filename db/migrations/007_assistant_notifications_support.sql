-- Assistant knowledge base (full-text search), chat history, notifications, support tickets (PRD §9, §11).

create table public.chat_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null default 'New conversation',
  language text not null default 'en' check (language in ('en', 'hi', 'te')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.chat_sessions (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'tool')),
  content text not null,
  tool_calls jsonb not null default '[]'::jsonb,
  sources jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.kb_documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  slug text not null unique,
  source_type text not null check (source_type in ('markdown', 'pdf', 'product_page', 'faq')),
  storage_path text,
  language text not null default 'en' check (language in ('en', 'hi', 'te')),
  status text not null default 'pending' check (status in ('pending', 'embedded', 'failed')),
  metadata jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.kb_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.kb_documents (id) on delete cascade,
  chunk_index integer not null,
  content text not null,
  search tsvector generated always as (to_tsvector('simple', content)) stored,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (document_id, chunk_index)
);
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null,
  title text not null,
  body text not null,
  link text,
  read boolean not null default false,
  channels jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  subject text not null check (char_length(subject) between 3 and 200),
  body text not null check (char_length(body) between 1 and 5000),
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'closed')),
  context jsonb not null default '{}'::jsonb,
  assigned_to uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index chat_sessions_user_idx on public.chat_sessions (user_id, updated_at desc);
create index chat_messages_session_idx on public.chat_messages (session_id, created_at);
create index kb_chunks_search_idx on public.kb_chunks using gin (search);
create index notifications_user_idx on public.notifications (user_id, read, created_at desc);
create index support_tickets_status_idx on public.support_tickets (status, created_at);

select app.add_updated_at_trigger('public.chat_sessions');
select app.add_updated_at_trigger('public.chat_messages');
select app.add_updated_at_trigger('public.kb_documents');
select app.add_updated_at_trigger('public.kb_chunks');
select app.add_updated_at_trigger('public.notifications');
select app.add_updated_at_trigger('public.support_tickets');
