-- Evidence-first disruption history for Trip logistics.
-- Disruptions are assessments, never itinerary mutations.
create table if not exists public.travel_disruptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id uuid not null references public.trips(id) on delete cascade,
  travel_document_id uuid references public.travel_documents(id) on delete set null,
  activity_id uuid references public.activities(id) on delete set null,
  trip_day_id uuid references public.trip_days(id) on delete set null,
  request_id uuid not null,
  kind text not null,
  status text not null default 'open',
  source_kind text not null default 'manual',
  evidence_status text not null default 'unverified',
  title text not null,
  details text,
  provider_reference text,
  observed_at timestamptz not null default now(),
  effective_at timestamptz,
  original_start_at timestamptz,
  original_end_at timestamptz,
  revised_start_at timestamptz,
  revised_end_at timestamptz,
  impact_snapshot jsonb not null default '{}'::jsonb,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint travel_disruptions_request_unique unique (user_id, request_id),
  constraint travel_disruptions_kind_check check (kind in ('delay','cancellation','schedule_change','missed_connection','booking_change','closure','weather','other')),
  constraint travel_disruptions_status_check check (status in ('open','acknowledged','resolved','dismissed')),
  constraint travel_disruptions_source_check check (source_kind in ('manual','document','email')),
  constraint travel_disruptions_evidence_check check (evidence_status in ('unverified','documented','disputed','stale')),
  constraint travel_disruptions_title_check check (length(btrim(title)) between 1 and 200),
  constraint travel_disruptions_details_check check (details is null or length(details) <= 4000),
  constraint travel_disruptions_reference_check check (provider_reference is null or length(provider_reference) <= 160),
  constraint travel_disruptions_window_check check (
    (original_start_at is null or original_end_at is null or original_end_at >= original_start_at)
    and (revised_start_at is null or revised_end_at is null or revised_end_at >= revised_start_at)
  )
);
create index if not exists travel_disruptions_trip_status_idx
  on public.travel_disruptions (trip_id, status, observed_at desc);
create index if not exists travel_disruptions_record_idx
  on public.travel_disruptions (travel_document_id, observed_at desc);
alter table public.travel_disruptions enable row level security;
