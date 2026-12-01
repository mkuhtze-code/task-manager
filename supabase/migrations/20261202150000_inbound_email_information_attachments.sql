-- Keep non-actionable inbound messages visible instead of silently ignoring them.
alter table public.inbound_messages
  drop constraint if exists inbound_messages_status_check;

alter table public.inbound_messages
  add constraint inbound_messages_status_check
  check (status in ('received','staged','informational','ignored','failed'));

create index if not exists inbound_messages_user_informational_idx
  on public.inbound_messages(user_id, received_at desc)
  where status = 'informational';

-- Attachments are private evidence owned by the receiving workspace.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'inbound-email-attachments',
  'inbound-email-attachments',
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
    'text/csv',
    'text/html',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.inbound_email_attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  inbound_message_id uuid not null references public.inbound_messages(id) on delete cascade,
  provider_attachment_id text not null,
  filename text not null,
  content_type text not null,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  storage_path text not null unique,
  extraction_status text not null default 'pending'
    check (extraction_status in ('pending','extracted','unsupported','failed')),
  extracted_text text not null default '',
  created_at timestamptz not null default now(),
  unique (inbound_message_id, provider_attachment_id)
);

create index if not exists inbound_email_attachments_message_idx
  on public.inbound_email_attachments(inbound_message_id, created_at);

alter table public.inbound_email_attachments enable row level security;
revoke all on table public.inbound_email_attachments from anon, authenticated;
grant select, insert, update, delete on table public.inbound_email_attachments to service_role;

-- No client-side Storage policy is added. The private bucket is accessed only
-- through owner-checked server routes using the service role.
