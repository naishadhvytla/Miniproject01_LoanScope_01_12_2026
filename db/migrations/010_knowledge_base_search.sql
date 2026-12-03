-- Milestone 9: knowledge-base search. English stemming ("rates" finds "rate"),
-- with the document title weighted above the body.
alter table public.kb_chunks drop column if exists search;
alter table public.kb_chunks add column if not exists title text not null default '';
alter table public.kb_chunks add column search tsvector generated always as (
  setweight(to_tsvector('english', title), 'A') || setweight(to_tsvector('english', content), 'B')
) stored;
drop index if exists kb_chunks_search_idx;
create index kb_chunks_search_idx on public.kb_chunks using gin (search);

-- Support tickets: an officer's reply is shown to the customer.
alter table public.support_tickets add column if not exists reply text check (char_length(reply) <= 5000);
alter table public.support_tickets add column if not exists replied_at timestamptz;
