-- =============================================================================
-- Assistant (chat + knowledge base), notifications and support tickets
-- (PRD §11, §16).
-- =============================================================================

create table public.chat_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null default 'New conversation',
  language text not null default 'en' check (language in ('en', 'hi', 'te')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index chat_sessions_user_idx on public.chat_sessions (user_id, updated_at desc);
select private.add_updated_at_trigger('public.chat_sessions');

create table public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.chat_sessions (id) on delete cascade,
  -- Denormalised owner so RLS does not need a join on every message.
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'tool')),
  content text not null,
  tool_calls jsonb not null default '[]'::jsonb,
  sources jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index chat_messages_session_idx on public.chat_messages (session_id, created_at);
select private.add_updated_at_trigger('public.chat_messages');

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
select private.add_updated_at_trigger('public.kb_documents');

create table public.kb_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.kb_documents (id) on delete cascade,
  chunk_index integer not null,
  content text not null,
  -- 384 dims = intfloat/multilingual-e5-small, run inside the ML service.
  embedding extensions.vector(384),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (document_id, chunk_index)
);
create index kb_chunks_embedding_idx on public.kb_chunks
  using hnsw (embedding extensions.vector_cosine_ops);
select private.add_updated_at_trigger('public.kb_chunks');

-- Similarity search used by the assistant's retrieval step (server side).
create or replace function public.match_kb_chunks(
  query_embedding extensions.vector(384),
  match_count integer default 6,
  min_similarity double precision default 0.2
)
returns table (id uuid, document_id uuid, title text, slug text, content text, similarity double precision)
language sql
stable
set search_path = ''
as $$
  select c.id, c.document_id, d.title, d.slug, c.content,
         1 - (c.embedding operator(extensions.<=>) query_embedding) as similarity
  from public.kb_chunks c
  join public.kb_documents d on d.id = c.document_id
  where c.embedding is not null
    and 1 - (c.embedding operator(extensions.<=>) query_embedding) >= min_similarity
  order by c.embedding operator(extensions.<=>) query_embedding
  limit least(match_count, 20)
$$;
revoke all on function public.match_kb_chunks(extensions.vector, integer, double precision) from public, anon, authenticated;
grant execute on function public.match_kb_chunks(extensions.vector, integer, double precision) to service_role;

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null,
  title text not null,
  body text not null,
  link text,
  read boolean not null default false,
  -- delivery state per channel: {email: 'sent'|'skipped'|'failed', sms: ...}
  channels jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, read, created_at desc);
select private.add_updated_at_trigger('public.notifications');

create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  subject text not null check (char_length(subject) between 3 and 200),
  body text not null check (char_length(body) between 1 and 5000),
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'closed')),
  -- e.g. {source: 'assistant', chat_session_id, application_id}
  context jsonb not null default '{}'::jsonb,
  assigned_to uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index support_tickets_status_idx on public.support_tickets (status, created_at);
select private.add_updated_at_trigger('public.support_tickets');

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.chat_sessions enable row level security;
alter table public.chat_messages enable row level security;
alter table public.kb_documents enable row level security;
alter table public.kb_chunks enable row level security;
alter table public.notifications enable row level security;
alter table public.support_tickets enable row level security;

-- Chat history belongs to the user: read, create and delete (PRD §11).
create policy "chat_sessions: owner reads" on public.chat_sessions for select
  to authenticated using ((select auth.uid()) = user_id);
create policy "chat_sessions: owner creates" on public.chat_sessions for insert
  to authenticated with check ((select auth.uid()) = user_id);
create policy "chat_sessions: owner renames" on public.chat_sessions for update
  to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "chat_sessions: owner deletes" on public.chat_sessions for delete
  to authenticated using ((select auth.uid()) = user_id);

create policy "chat_messages: owner reads" on public.chat_messages for select
  to authenticated using ((select auth.uid()) = user_id);
create policy "chat_messages: owner deletes" on public.chat_messages for delete
  to authenticated using ((select auth.uid()) = user_id);

-- Knowledge base: managed by admins; retrieval runs server-side.
create policy "kb_documents: admins manage" on public.kb_documents for all
  to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "kb_chunks: admins manage" on public.kb_chunks for all
  to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

create policy "notifications: owner reads" on public.notifications for select
  to authenticated using ((select auth.uid()) = user_id);
create policy "notifications: owner marks read" on public.notifications for update
  to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "support_tickets: owner or staff reads" on public.support_tickets for select
  to authenticated using ((select auth.uid()) = user_id or (select private.is_staff()));
create policy "support_tickets: owner creates" on public.support_tickets for insert
  to authenticated with check ((select auth.uid()) = user_id);
create policy "support_tickets: staff updates" on public.support_tickets for update
  to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));

grant select, insert, delete on public.chat_sessions to authenticated;
grant update (title, language) on public.chat_sessions to authenticated;
grant select, delete on public.chat_messages to authenticated;
grant select, insert, update, delete on public.kb_documents, public.kb_chunks to authenticated;
grant select on public.notifications to authenticated;
grant update (read) on public.notifications to authenticated;
grant select, insert on public.support_tickets to authenticated;
grant update (status, assigned_to) on public.support_tickets to authenticated;

grant all on public.chat_sessions, public.chat_messages, public.kb_documents, public.kb_chunks,
  public.notifications, public.support_tickets to service_role;

alter publication supabase_realtime add table public.notifications;
