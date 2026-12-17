-- Calendar sources (V1): Google Calendar, read-only .ics feeds, and links
-- from Dokkit meetings to events the owner explicitly sends to a provider.
-- Additive only: existing Microsoft rows keep their shape and behaviour.

alter table calendar_connections
  add column if not exists auth_kind text not null default 'oauth';
alter table calendar_connections
  add column if not exists label text;
alter table calendar_connections
  add column if not exists feed_url text;
alter table calendar_connections
  add column if not exists last_attempt_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'calendar_connections'::regclass
      and conname = 'calendar_connections_auth_kind_check'
  ) then
    alter table calendar_connections
      add constraint calendar_connections_auth_kind_check
      check (auth_kind in ('oauth', 'feed'));
  end if;
end $$;

-- A feed connection has no OAuth token or expiry. OAuth connections still
-- require them in the application layer before they are saved.
alter table calendar_connections alter column access_token drop not null;
alter table calendar_connections alter column refresh_token drop not null;
alter table calendar_connections alter column expires_at drop not null;

-- Widen provider checks without removing valid rows.
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'external_calendars'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%provider%'
  loop
    execute format('alter table external_calendars drop constraint %I', c.conname);
  end loop;
  alter table external_calendars
    add constraint external_calendars_provider_check
    check (provider in ('microsoft', 'google', 'ics'));
end $$;

do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'calendar_events'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%provider%'
  loop
    execute format('alter table calendar_events drop constraint %I', c.conname);
  end loop;
  alter table calendar_events
    add constraint calendar_events_provider_check
    check (provider in ('microsoft', 'google', 'ics'));
end $$;

-- Provider events are deduplicated by a provider-stable key. Google supplies
-- an iCalUID plus occurrence start that is shared when one invitation appears
-- in two selected calendars. Existing rows fall back to their event id.
alter table calendar_events add column if not exists dedupe_key text;
update calendar_events set dedupe_key = provider_event_id where dedupe_key is null;
alter table calendar_events alter column dedupe_key set not null;
create unique index if not exists calendar_events_connection_dedupe_key_idx
  on calendar_events (connection_id, dedupe_key);

-- One link per Dokkit meeting sent to a calendar. The link owns no Dokkit
-- meeting data; deleting it (or its connection) never deletes the meeting.
create table if not exists calendar_meeting_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  meeting_id uuid not null unique references meetings(id) on delete cascade,
  connection_id uuid not null references calendar_connections(id) on delete cascade,
  external_calendar_id uuid references external_calendars(id) on delete set null,
  provider text not null check (provider in ('google', 'microsoft')),
  provider_calendar_id text not null,
  provider_event_id text not null,
  remote_etag text,
  remote_updated_at timestamptz,
  last_pushed_hash text not null,
  link_state text not null default 'linked' check (link_state in ('linked', 'remote_missing', 'error')),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table calendar_meeting_links enable row level security;
create index if not exists calendar_meeting_links_user_id_idx on calendar_meeting_links (user_id);
create index if not exists calendar_meeting_links_connection_id_idx on calendar_meeting_links (connection_id);

-- Google-side changes to a linked meeting wait here until the owner decides.
-- Snapshots contain only the fields shown in the preview.
create table if not exists calendar_change_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  meeting_id uuid not null references meetings(id) on delete cascade,
  link_id uuid not null references calendar_meeting_links(id) on delete cascade,
  kind text not null check (kind in ('remote_changed', 'remote_cancelled')),
  local_snapshot jsonb not null,
  remote_snapshot jsonb not null,
  state text not null default 'pending' check (state in ('pending', 'applied', 'kept_dokkit', 'dismissed', 'undone')),
  resolved_at timestamptz,
  undone_at timestamptz,
  created_at timestamptz not null default now()
);

alter table calendar_change_reviews enable row level security;
create index if not exists calendar_change_reviews_user_state_idx
  on calendar_change_reviews (user_id, state, created_at desc);
create unique index if not exists calendar_change_reviews_one_pending_idx
  on calendar_change_reviews (link_id) where state = 'pending';
