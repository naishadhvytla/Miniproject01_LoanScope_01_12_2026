-- =============================================================================
-- Storage buckets and policies (PRD §16).
--
-- Files are stored as {user_id}/{file_id}.{ext}. Browsers upload directly to
-- Storage with the user's session (Netlify functions cap request bodies at
-- ~6 MB, below the 10 MB report limit); the policies below restrict each user
-- to their own folder. Reading happens through short-lived signed URLs
-- created by server code.
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('credit-reports', 'credit-reports', false, 10485760,
    array['application/pdf', 'image/jpeg', 'image/png']),
  ('documents', 'documents', false, 10485760,
    array['application/pdf', 'image/jpeg', 'image/png']),
  ('kb', 'kb', false, 10485760,
    array['application/pdf', 'text/markdown', 'text/plain']),
  ('brand', 'brand', true, 2097152,
    array['image/png', 'image/svg+xml', 'image/x-icon', 'image/jpeg', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Customers upload into their own folder only. No update (no overwriting a
-- report after analysis) and no delete (deletion goes through the server so
-- the database row and audit log stay consistent).
create policy "credit-reports: users upload to own folder"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'credit-reports'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "credit-reports: users read own files"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'credit-reports'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "documents: users upload to own folder"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "documents: users read own files"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "kb: admins manage files"
  on storage.objects for all
  to authenticated
  using (bucket_id = 'kb' and (select private.is_admin()))
  with check (bucket_id = 'kb' and (select private.is_admin()));
