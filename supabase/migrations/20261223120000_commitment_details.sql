-- Optional kind-specific facts for a Dokkit commitment (call link, arrival
-- window, booking reference, cost and a short brief). Additive: existing rows
-- keep an empty object, and all existing meeting records remain valid.

alter table public.meetings
  add column if not exists details jsonb not null default '{}'::jsonb;

alter table public.meetings
  drop constraint if exists meetings_details_check;

alter table public.meetings
  add constraint meetings_details_check
    check (jsonb_typeof(details) = 'object');

comment on column public.meetings.details is
  'Optional typed commitment facts validated by the meetings API: brief, phone, joinUrl, arrivalWindow, travelNote, accessNote, reference, provider, cost, bookingUrl.';
