-- Link captured commitments and bookings to an existing Trip by name.
-- Additive: existing rows keep trip_id = null and retain current behaviour.

alter table public.meetings
  add column if not exists trip_id uuid references public.trips(id) on delete set null;

comment on column public.meetings.trip_id is
  'Optional link to an existing Trip when a commitment or booking names that trip.';

create index if not exists meetings_user_trip_idx
  on public.meetings (user_id, trip_id)
  where trip_id is not null;
