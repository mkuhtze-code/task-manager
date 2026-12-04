-- Generalise Dokkit-owned meetings into universal time commitments.
-- Existing rows remain meetings and scheduled by default; no records are rewritten.

alter table public.meetings
  add column if not exists kind text not null default 'meeting',
  add column if not exists status text not null default 'scheduled';

alter table public.meetings
  drop constraint if exists meetings_kind_check,
  drop constraint if exists meetings_status_check;

alter table public.meetings
  add constraint meetings_kind_check
    check (kind in ('appointment', 'meeting', 'call', 'inspection', 'event', 'booking', 'other')),
  add constraint meetings_status_check
    check (status in ('scheduled', 'tentative', 'completed', 'cancelled', 'no_show'));

comment on column public.meetings.kind is
  'Commitment category, independent of source provenance.';
comment on column public.meetings.status is
  'Lifecycle of the Dokkit-owned commitment.';
