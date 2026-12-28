-- SEC-M-15: define travel-docs and database-backups in the repo.
-- Both buckets are private. database-backups has no client policies.
-- travel-docs is own-prefix only for signed-in users, with size/type limits.
-- Safe to apply twice.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'travel-docs',
  'travel-docs',
  false,
  10485760,
  array[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif',
    'text/plain',
    'message/rfc822',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public)
values ('database-backups', 'database-backups', false)
on conflict (id) do update set public = false;

-- OAuth clients must never touch storage directly (re-assert the Dec 1 rule).
drop policy if exists "deny oauth clients direct storage access" on storage.objects;
create policy "deny oauth clients direct storage access"
  on storage.objects
  as restrictive
  for all
  to authenticated
  using ((auth.jwt() ->> 'client_id') is null)
  with check ((auth.jwt() ->> 'client_id') is null);

-- Restrictive guard: even if another permissive policy is added later, only
-- the owner's own <userId>/ prefix can be reached in travel-docs, and no
-- client can reach database-backups.
drop policy if exists "restrict travel docs to own prefix" on storage.objects;
create policy "restrict travel docs to own prefix"
  on storage.objects
  as restrictive
  for all
  to anon, authenticated
  using (
    bucket_id <> 'travel-docs'
    or (
      auth.uid() is not null
      and (storage.foldername(name))[1] = auth.uid()::text
    )
  )
  with check (
    bucket_id <> 'travel-docs'
    or (
      auth.uid() is not null
      and (storage.foldername(name))[1] = auth.uid()::text
    )
  );

drop policy if exists "deny client access to database backups" on storage.objects;
create policy "deny client access to database backups"
  on storage.objects
  as restrictive
  for all
  to anon, authenticated
  using (bucket_id <> 'database-backups')
  with check (bucket_id <> 'database-backups');

-- Own-prefix CRUD policy for travel-docs uploads and downloads from the app.
drop policy if exists "travel docs own files" on storage.objects;
create policy "travel docs own files"
  on storage.objects
  for all
  to authenticated
  using (
    bucket_id = 'travel-docs'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'travel-docs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
