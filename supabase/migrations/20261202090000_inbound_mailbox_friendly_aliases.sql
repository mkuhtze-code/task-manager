-- Allow readable per-user local parts while retaining the same receiving domain and mailbox routing.
alter table public.inbound_mailboxes
  drop constraint if exists inbound_mailboxes_local_part_check;
alter table public.inbound_mailboxes
  add constraint inbound_mailboxes_local_part_check
  check (local_part ~ '^[a-z0-9](?:[a-z0-9._-]{0,28}[a-z0-9])?$');
