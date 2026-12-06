-- Provider-neutral operational lifecycle for the existing Travel vault.
-- Evidence remains separate from itinerary commitments; no schedule is mutated here.
alter table public.travel_documents
  add column if not exists booking_status text not null default 'unconfirmed',
  add column if not exists evidence_status text not null default 'unverified',
  add column if not exists provider_name text,
  add column if not exists status_note text,
  add column if not exists status_updated_at timestamptz not null default now(),
  add column if not exists evidence_checked_at timestamptz;

alter table public.travel_documents
  drop constraint if exists travel_documents_booking_status_check;
alter table public.travel_documents
  add constraint travel_documents_booking_status_check
  check (booking_status in ('unconfirmed','held','confirmed','changed','cancelled','completed'));

alter table public.travel_documents
  drop constraint if exists travel_documents_evidence_status_check;
alter table public.travel_documents
  add constraint travel_documents_evidence_status_check
  check (evidence_status in ('unverified','documented','provider_verified','disputed','stale'));

alter table public.travel_documents
  drop constraint if exists travel_documents_provider_name_length_check;
alter table public.travel_documents
  add constraint travel_documents_provider_name_length_check
  check (provider_name is null or length(provider_name) <= 160);

alter table public.travel_documents
  drop constraint if exists travel_documents_status_note_length_check;
alter table public.travel_documents
  add constraint travel_documents_status_note_length_check
  check (status_note is null or length(status_note) <= 1200);

update public.travel_documents
set evidence_status = 'documented', evidence_checked_at = updated_at
where storage_path is not null and evidence_status = 'unverified';

create index if not exists travel_documents_trip_status_idx
  on public.travel_documents (trip_id, booking_status, starts_at);
