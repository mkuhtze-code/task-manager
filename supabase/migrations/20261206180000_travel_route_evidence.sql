-- Preserve provenance and timing for each saved Trip route leg.
-- Existing minute/polyline fields remain for backwards-compatible consumers.
alter table public.activities
  add column if not exists route_evidence jsonb;

alter table public.trip_days
  add column if not exists base_route_evidence jsonb;

comment on column public.activities.route_evidence is
  'Structured evidence for the saved drive from this activity to the next itinerary stop (or the Trip base for the final stop). Unknown estimates are explicit; this is not booking/provider confirmation.';

comment on column public.trip_days.base_route_evidence is
  'Structured evidence for the saved route from the Trip day base to its first pending itinerary stop.';
