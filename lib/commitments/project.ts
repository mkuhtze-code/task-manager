export type CommitmentKind = 'appointment' | 'meeting' | 'call' | 'inspection' | 'event' | 'booking' | 'other';
export type CommitmentStatus = 'scheduled' | 'tentative' | 'completed' | 'cancelled' | 'no_show';
export type CommitmentOrigin = 'dokkit' | 'calendar';
export type MeetingCommitmentInput = {
  id: string; text: string; duration_mins: number; start_time: string | null; source: string;
  job_id?: string | null; location_text?: string | null; kind?: CommitmentKind | null;
  status?: CommitmentStatus | null; all_day?: boolean | null;
};
export type CalendarCommitmentInput = {
  id: string; title: string; start_at: string; end_at: string; all_day: boolean;
  location: string | null; status?: 'confirmed' | 'tentative' | 'cancelled' | string;
  source_url?: string | null;
};
export type CommitmentProjection = {
  id: string; recordId: string; origin: CommitmentOrigin; kind: CommitmentKind;
  status: CommitmentStatus; title: string; startAt: string | null; endAt: string | null;
  allDay: boolean; scheduled: boolean; location: string | null; jobId: string | null;
  href: string | null; externalUrl: string | null; editable: boolean;
};
const KINDS = new Set<CommitmentKind>(['appointment', 'meeting', 'call', 'inspection', 'event', 'booking', 'other']);
const KIND_LABELS: Record<CommitmentKind, string> = {
  appointment: 'Appointment',
  meeting: 'Meeting',
  call: 'Call',
  inspection: 'Inspection',
  event: 'Event',
  booking: 'Booking',
  other: 'Commitment',
};
/** The row label for a commitment kind. A missing kind reads as a meeting. */
export function commitmentKindLabel(kind: string | null | undefined): string {
  return kind && kind in KIND_LABELS ? KIND_LABELS[kind as CommitmentKind] : KIND_LABELS.meeting;
}
const STATUSES = new Set<CommitmentStatus>(['scheduled', 'tentative', 'completed', 'cancelled', 'no_show']);
function validIso(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}
function meetingStatus(value: string | null | undefined): CommitmentStatus {
  return value && STATUSES.has(value as CommitmentStatus) ? value as CommitmentStatus : 'scheduled';
}
/** Project both authorities without duplicating provider-owned event identity. */
export function projectCommitments(input: {
  meetings?: MeetingCommitmentInput[];
  calendarEvents?: CalendarCommitmentInput[];
}): CommitmentProjection[] {
  const projected: CommitmentProjection[] = [];
  for (const meeting of input.meetings ?? []) {
    if (meeting.source === 'outlook') continue;
    const startAt = validIso(meeting.start_time);
    const duration = Number.isFinite(meeting.duration_mins) ? Math.max(0, meeting.duration_mins) : 0;
    const endAt = startAt && duration > 0
      ? new Date(new Date(startAt).getTime() + duration * 60_000).toISOString()
      : startAt;
    const kind = meeting.kind && KINDS.has(meeting.kind) ? meeting.kind : 'meeting';
    projected.push({
      id: `meeting-${meeting.id}`, recordId: meeting.id, origin: 'dokkit', kind,
      status: meetingStatus(meeting.status),
      title: meeting.text?.trim() || (kind === 'appointment' ? 'Appointment' : 'Meeting'),
      startAt, endAt, allDay: meeting.all_day === true, scheduled: startAt !== null,
      location: meeting.location_text ?? null, jobId: meeting.job_id ?? null,
      href: `/meetings/${meeting.id}`, externalUrl: null, editable: true,
    });
  }
  for (const event of input.calendarEvents ?? []) {
    const startAt = validIso(event.start_at);
    const endAt = validIso(event.end_at);
    if (!startAt || !endAt || new Date(endAt).getTime() < new Date(startAt).getTime()) continue;
    const status: CommitmentStatus = event.status === 'cancelled'
      ? 'cancelled' : event.status === 'tentative' ? 'tentative' : 'scheduled';
    projected.push({
      id: `event-${event.id}`, recordId: event.id, origin: 'calendar', kind: 'event',
      status, title: event.title?.trim() || 'Calendar event', startAt, endAt,
      allDay: event.all_day === true, scheduled: true, location: event.location ?? null,
      jobId: null, href: null, externalUrl: event.source_url ?? null, editable: false,
    });
  }
  return projected.sort((a, b) => {
    if (a.startAt === null && b.startAt === null) return a.title.localeCompare(b.title);
    if (a.startAt === null) return 1;
    if (b.startAt === null) return -1;
    return new Date(a.startAt).getTime() - new Date(b.startAt).getTime();
  });
}
