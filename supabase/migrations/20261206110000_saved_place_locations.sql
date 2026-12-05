-- Add confirmed address/coordinate identity to reusable saved places.
-- Existing capture-only places remain valid and unlocated until the user confirms an address.
alter table public.saved_places
  add column if not exists location_kind text not null default 'other'
    check (location_kind in ('project','supplier','depot','other')),
  add column if not exists location_text text,
  add column if not exists lat double precision,
  add column if not exists lng double precision,
  add column if not exists provider_place_id text,
  add column if not exists location_verified_at timestamptz;

alter table public.saved_places
  drop constraint if exists saved_places_coordinates_pair_check;
alter table public.saved_places
  add constraint saved_places_coordinates_pair_check
  check ((lat is null and lng is null) or
    (lat is not null and lng is not null and lat between -90 and 90 and lng between -180 and 180));

create index if not exists saved_places_user_location_kind_idx
  on public.saved_places (user_id, location_kind, updated_at desc);
