-- Let the owner attach a synced calendar event to a Trip as a stop.
-- Additive: existing events keep trip_id = null. Sync never creates a trip.

alter table public.calendar_events
  add column if not exists trip_id uuid references public.trips(id) on delete set null;

comment on column public.calendar_events.trip_id is
  'Optional link to an existing Trip when the owner adds this event as a stop.';

create index if not exists calendar_events_user_trip_idx
  on public.calendar_events (user_id, trip_id)
  where trip_id is not null;
