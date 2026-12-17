-- Calendar access tightening. Tokens, feed URLs and sync controls are server
-- only. The browser keeps read-only access to its own provider calendars and
-- events so Today, Calendar and Meetings keep working.

alter table calendar_connections enable row level security;
alter table calendar_meeting_links enable row level security;
alter table calendar_change_reviews enable row level security;

revoke all on calendar_connections from anon, authenticated;
revoke all on calendar_meeting_links from anon, authenticated;
revoke all on calendar_change_reviews from anon, authenticated;

-- Remove every browser policy from the connection table. Older installs
-- include both "own calendar connection" and "own calendar connections".
do $$
declare p record;
begin
  for p in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'calendar_connections'
  loop
    execute format('drop policy if exists %I on calendar_connections', p.policyname);
  end loop;
end $$;

-- Provider-owned copies: browser reads its own rows, writes are server only.
revoke all on external_calendars from anon, authenticated;
revoke all on calendar_events from anon, authenticated;
grant select on external_calendars to authenticated;
grant select on calendar_events to authenticated;

do $$
begin
  begin
    drop policy if exists "own external calendars" on external_calendars;
    drop policy if exists "own external calendars read" on external_calendars;
  exception when undefined_object then null;
  end;
  create policy "own external calendars read" on external_calendars
    for select using (auth.uid() = user_id);

  begin
    drop policy if exists "own calendar events" on calendar_events;
    drop policy if exists "own calendar events read" on calendar_events;
  exception when undefined_object then null;
  end;
  create policy "own calendar events read" on calendar_events
    for select using (auth.uid() = user_id);
end $$;
