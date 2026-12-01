-- Per-user inbound email addresses. Message content is service-role only.
create table if not exists public.inbound_mailboxes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  local_part text not null unique check (local_part ~ '^[a-z0-9]{10,16}$'),
  active boolean not null default true,
  allow_from text[],
  created_at timestamptz not null default now(),
  rotated_at timestamptz
);
create unique index if not exists inbound_mailboxes_one_active_per_user
  on public.inbound_mailboxes(user_id) where active = true;
create table if not exists public.inbound_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  mailbox_id uuid not null references public.inbound_mailboxes(id) on delete cascade,
  provider_message_id text not null,
  from_address text,
  subject text,
  body_text text not null default '',
  received_at timestamptz,
  status text not null check (status in ('received','staged','ignored','failed')),
  proposal_batch_id uuid references public.integration_proposals(id) on delete set null,
  error text,
  created_at timestamptz not null default now(),
  unique(mailbox_id, provider_message_id)
);
create index if not exists inbound_messages_mailbox_received_idx
  on public.inbound_messages(mailbox_id, received_at desc);
alter table public.inbound_mailboxes enable row level security;
alter table public.inbound_messages enable row level security;
revoke all on table public.inbound_mailboxes, public.inbound_messages from anon, authenticated;
grant select, insert, update, delete on table public.inbound_mailboxes, public.inbound_messages to service_role;
