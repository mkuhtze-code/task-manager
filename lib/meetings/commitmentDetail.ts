/**
 * One pure plan for a commitment detail page.
 *
 * The kind sets the wording, facts and default recording style. The clock sets
 * the state and the one next step. Both the Brief and the layout read this
 * plan, so they cannot tell different stories.
 */
import type { CommitmentKind, CommitmentStatus } from '@/lib/meetingTypes';
import {
  directionsHref,
  safeHttpUrl,
  telHref,
  type CommitmentDetails,
} from '@/lib/meetings/commitmentDetails';

export type CommitmentPhase =
  | 'unscheduled'
  | 'upcoming'
  | 'now'
  | 'past'
  | 'done'
  | 'no_show'
  | 'cancelled';

export type CommitmentTabId = 'record' | 'outcomes' | 'people' | 'more';
export type CommitmentPanel =
  | 'record'
  | 'outcomes'
  | 'people'
  | 'connections'
  | 'notes'
  | 'export'
  | 'delete'
  | 'more';

export type CommitmentAction =
  | { kind: 'capture'; label: string }
  | { kind: 'edit'; label: string }
  | { kind: 'done'; label: string }
  | { kind: 'link'; label: string; href: string }
  | { kind: 'copy'; label: string; value: string }
  | { kind: 'panel'; label: string; panel: CommitmentPanel };

export type CommitmentTab = { id: CommitmentTabId; label: string };

export type CommitmentPlan = {
  kind: CommitmentKind;
  kindLabel: string;
  phase: CommitmentPhase;
  /** Quiet state text, e.g. "In 20 min" or "Happening now · ends in 12 min". */
  stateLabel: string;
  /** "Call · In 20 min" for the Brief kicker. */
  briefKicker: string;
  tentative: boolean;
  briefLabel: string;
  agendaLabel: string;
  kindBlockTitle: string;
  outcomeKicker: string;
  outcomesLabel: string;
  recordLabel: string;
  peopleLabel: string;
  leadWith: 'decisions' | 'notes';
  showPeopleInBlock: boolean;
  captureLabel: string;
  nextStep: {
    detail: string;
    primary: CommitmentAction | null;
    secondary?: CommitmentAction;
  };
  tabOrder: CommitmentTab[];
  defaultTab: CommitmentTabId;
};

const KIND_LABELS: Record<CommitmentKind, string> = {
  appointment: 'Appointment',
  meeting: 'Meeting',
  call: 'Call',
  inspection: 'Inspection',
  event: 'Event',
  booking: 'Booking',
  other: 'Commitment',
};

export function normalizeCommitmentKind(kind: string | null | undefined): CommitmentKind {
  return kind && kind in KIND_LABELS ? (kind as CommitmentKind) : 'meeting';
}

export function commitmentKindLabel(kind: string | null | undefined): string {
  return KIND_LABELS[normalizeCommitmentKind(kind)];
}

function validStart(value: string | null): number | null {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

export function commitmentPhase(input: {
  status: string | null | undefined;
  startTime: string | null;
  durationMins: number;
  now: Date;
}): CommitmentPhase {
  if (input.status === 'completed') return 'done';
  if (input.status === 'no_show') return 'no_show';
  if (input.status === 'cancelled') return 'cancelled';
  const start = validStart(input.startTime);
  if (start === null) return 'unscheduled';
  const nowMs = input.now.getTime();
  if (nowMs < start) return 'upcoming';
  const duration = Number.isFinite(input.durationMins) ? Math.max(0, input.durationMins) : 0;
  if (nowMs < start + duration * 60000) return 'now';
  return 'past';
}

function clock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function shortDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

function durationText(mins: number): string {
  const rounded = Math.max(1, Math.round(mins));
  if (rounded < 60) return `${rounded} min`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

function localYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function sameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function stateLabelFor(input: {
  phase: CommitmentPhase;
  startTime: string | null;
  plannedDate?: string | null;
  durationMins: number;
  now: Date;
}): string {
  const { phase, durationMins, now } = input;
  if (phase === 'unscheduled') {
    if (input.plannedDate && /^\d{4}-\d{2}-\d{2}$/.test(input.plannedDate)) {
      const today = localYmd(now);
      if (input.plannedDate === today) return 'Today · No fixed time';
      const tomorrow = new Date(now);
      tomorrow.setDate(tomorrow.getDate() + 1);
      if (input.plannedDate === localYmd(tomorrow)) return 'Tomorrow · No fixed time';
      const d = new Date(`${input.plannedDate}T12:00:00`);
      return `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} · No fixed time`;
    }
    return 'No fixed time';
  }
  if (phase === 'done') return 'Done';
  if (phase === 'no_show') return 'No-show';
  if (phase === 'cancelled') return 'Cancelled';

  const start = validStart(input.startTime);
  if (start === null) return 'No fixed time';
  const duration = Number.isFinite(durationMins) ? Math.max(0, durationMins) : 0;
  const end = start + duration * 60000;
  const nowMs = now.getTime();

  if (phase === 'now') {
    const left = end - nowMs;
    return left > 0 ? `Happening now · ends in ${durationText(left / 60000)}` : 'Happening now';
  }
  if (phase === 'upcoming') {
    const diff = start - nowMs;
    if (diff < 60 * 60000) return `In ${durationText(diff / 60000)}`;
    const startDate = new Date(start);
    if (sameLocalDay(startDate, now)) {
      const hours = Math.floor(diff / 3600000);
      const mins = Math.round((diff % 3600000) / 60000);
      return `In ${hours}h${mins ? ` ${mins}m` : ''}`;
    }
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    if (sameLocalDay(startDate, tomorrow)) return `Tomorrow · ${clock(start)}`;
    return `${shortDate(start)} · ${clock(start)}`;
  }
  const ago = nowMs - end;
  if (ago < 60 * 60000) return `Ended ${durationText(ago / 60000)} ago`;
  if (ago < 24 * 60 * 60000 && sameLocalDay(new Date(end), now)) {
    return `Ended ${durationText(ago / 60000)} ago`;
  }
  return `Ended ${shortDate(end)}`;
}

type BuildInput = {
  kind: string | null | undefined;
  status: string | null | undefined;
  startTime: string | null;
  plannedDate?: string | null;
  durationMins: number;
  now: Date;
  details?: CommitmentDetails | null;
  locationText?: string | null;
  lat?: number | null;
  lng?: number | null;
  participantCount?: number;
  /** Kept for callers that computed readiness outside the planner. */
  briefComplete?: boolean;
};

function primaryFor(input: BuildInput, kind: CommitmentKind, details: CommitmentDetails): {
  primary: CommitmentAction | null;
  secondary?: CommitmentAction;
  detail: string;
} {
  const participantCount = input.participantCount ?? 0;
  const directions = directionsHref(input.locationText, input.lat, input.lng);
  const join = safeHttpUrl(details.joinUrl);
  const phone = telHref(details.phone);
  const bookingUrl = safeHttpUrl(details.bookingUrl);
  const hasBrief = Boolean(details.brief);
  const hasPlace = Boolean(input.locationText?.trim()) || directions !== null;

  const capture = (label: string): CommitmentAction => ({ kind: 'capture', label });
  const edit = (label: string): CommitmentAction => ({ kind: 'edit', label });
  const done: CommitmentAction = { kind: 'done', label: 'Mark done' };
  const addNote = (label = 'Add a note'): CommitmentAction => capture(label);

  if (kind === 'call') {
    return {
      primary: join
        ? { kind: 'link', label: 'Join call', href: join }
        : phone
          ? { kind: 'link', label: 'Call', href: phone }
          : edit('Add call details'),
      detail: join || phone ? 'Call details are ready.' : 'Add a number or join link.',
    };
  }
  if (kind === 'appointment') {
    return {
      primary: directions
        ? { kind: 'link', label: 'Open directions', href: directions }
        : edit('Add location'),
      detail: directions ? 'Where to go and when to arrive.' : 'Add where this visit takes place.',
    };
  }
  if (kind === 'inspection') {
    return {
      primary: directions
        ? { kind: 'link', label: 'Open directions', href: directions }
        : edit('Add site details'),
      detail: directions ? 'Site, arrival and access.' : 'Add the site address.',
    };
  }
  if (kind === 'booking') {
    return {
      primary: bookingUrl
        ? { kind: 'link', label: 'Open booking', href: bookingUrl }
        : edit('Edit booking'),
      detail: bookingUrl ? 'The booking link is ready.' : 'Reference, time and cost.',
    };
  }
  if (kind === 'meeting') {
    if (participantCount === 0) {
      return {
        primary: { kind: 'panel', label: 'Add people', panel: 'people' },
        detail: 'Name who will be there.',
      };
    }
    if (!hasBrief) {
      return { primary: edit('Add agenda'), detail: 'Write what you want to cover.' };
    }
    return { primary: capture('Add notes'), detail: 'People and agenda are ready.' };
  }
  if (kind === 'event') {
    return {
      primary: directions
        ? { kind: 'link', label: 'Open directions', href: directions }
        : edit('Add place'),
      detail: directions ? 'Where to go.' : 'Add where the event takes place.',
    };
  }
  return hasPlace && hasBrief
    ? { primary: addNote(), detail: 'The details are ready.' }
    : { primary: edit('Add details'), detail: 'Add what you need to remember.' };
}

function planForPhase(input: BuildInput, kind: CommitmentKind, details: CommitmentDetails) {
  const phase = commitmentPhase(input);

  if (phase === 'unscheduled') {
    return {
      detail: 'No fixed time is set.',
      primary: { kind: 'edit', label: 'Add a time' } as CommitmentAction,
    };
  }
  if (phase === 'cancelled') {
    return { detail: 'This commitment was cancelled. You can still edit the record.', primary: null };
  }
  if (phase === 'done') {
    const label = kind === 'call' ? 'Add note or follow-up'
      : kind === 'inspection' ? 'Add a finding'
        : kind === 'meeting' ? 'Add notes and actions'
          : 'Add a note';
    return {
      detail: 'Marked done. Notes and actions can still be added.',
      primary: { kind: 'capture', label } as CommitmentAction,
    };
  }
  if (phase === 'no_show') {
    const label = kind === 'call' ? 'Add note or follow-up'
      : kind === 'inspection' ? 'Add a finding'
        : kind === 'meeting' ? 'Add notes and actions'
          : 'Add a note';
    return {
      detail: 'Not attended. Notes and actions can still be added.',
      primary: { kind: 'capture', label } as CommitmentAction,
    };
  }
  if (phase === 'now') {
    if (kind === 'call') return { detail: 'Write what was said.', primary: { kind: 'capture', label: 'Log what was said' } as CommitmentAction };
    if (kind === 'appointment') return { detail: 'Capture what you see.', primary: { kind: 'capture', label: 'Add photo or note' } as CommitmentAction };
    if (kind === 'inspection') return { detail: 'Record what you find.', primary: { kind: 'capture', label: 'Log finding' } as CommitmentAction };
    if (kind === 'booking') {
      return {
        detail: 'Mark it done when it is used.',
        primary: { kind: 'done', label: 'Mark done' } as CommitmentAction,
        secondary: { kind: 'capture', label: 'Add a note' } as CommitmentAction,
      };
    }
    if (kind === 'meeting') return { detail: 'Capture decisions and follow-ups.', primary: { kind: 'capture', label: 'Log notes' } as CommitmentAction };
    if (kind === 'event') return { detail: 'Capture anything worth keeping.', primary: { kind: 'capture', label: 'Add note or photo' } as CommitmentAction };
    return { detail: 'Capture anything worth keeping.', primary: { kind: 'capture', label: 'Add a note' } as CommitmentAction };
  }
  if (phase === 'past') {
    if (kind === 'call') {
      return {
        detail: 'Write what was said.',
        primary: { kind: 'capture', label: 'Log what was said' } as CommitmentAction,
        secondary: { kind: 'done', label: 'Mark done' } as CommitmentAction,
      };
    }
    if (kind === 'inspection') {
      return {
        detail: 'Add what you found.',
        primary: { kind: 'capture', label: 'Log finding' } as CommitmentAction,
        secondary: { kind: 'done', label: 'Mark done' } as CommitmentAction,
      };
    }
    if (kind === 'meeting') {
      return {
        detail: 'Write what was said, then add actions.',
        primary: { kind: 'capture', label: 'Add notes and actions' } as CommitmentAction,
      };
    }
    const label = kind === 'other' ? 'Add a note' : 'Add a note';
    return {
      detail: 'One tap when it is over.',
      primary: { kind: 'done', label: 'Mark done' } as CommitmentAction,
      secondary: { kind: 'capture', label } as CommitmentAction,
    };
  }

  // upcoming
  const base = primaryFor(input, kind, details);
  if (input.status === 'tentative') {
    return {
      detail: 'This time is tentative. Confirm it or edit the time.',
      primary: { kind: 'edit', label: 'Confirm time' } as CommitmentAction,
      secondary: base.primary && base.primary.kind !== 'edit' ? base.primary : undefined,
    };
  }
  return base;
}

function peopleLabelFor(kind: CommitmentKind): string {
  return kind === 'call' ? 'On the call'
    : kind === 'meeting' ? 'Attendees'
      : kind === 'event' ? 'Who'
        : 'People';
}

function tabsFor(kind: CommitmentKind, phase: CommitmentPhase, peopleLabel: string): CommitmentTab[] {
  const recordLabel =
    kind === 'call' ? 'Call notes'
      : kind === 'inspection' ? 'Findings & photos'
        : kind === 'appointment' ? 'Photos & notes'
          : kind === 'event' ? 'Notes & photos'
            : 'Notes & media';
  const outcomesLabel =
    kind === 'call' ? 'Follow-ups'
      : kind === 'inspection' ? 'Actions'
        : 'Decisions & actions';
  const people: CommitmentTab = { id: 'people', label: peopleLabel };
  const record: CommitmentTab = { id: 'record', label: recordLabel };
  const outcomes: CommitmentTab = { id: 'outcomes', label: outcomesLabel };
  const more: CommitmentTab = { id: 'more', label: 'More' };

  const before = phase === 'upcoming' || phase === 'unscheduled';
  if (before && (kind === 'call' || kind === 'meeting' || kind === 'event')) {
    return [people, record, outcomes, more];
  }
  return [record, outcomes, people, more];
}

const SHOW_PEOPLE_IN_BLOCK = new Set<CommitmentKind>(['call', 'meeting', 'event']);

export function buildCommitmentPlan(input: BuildInput): CommitmentPlan {
  const kind = normalizeCommitmentKind(input.kind);
  const phase = commitmentPhase(input);
  const details = input.details ?? {};
  const stateLabel = stateLabelFor({
    phase,
    startTime: input.startTime,
    plannedDate: input.plannedDate ?? null,
    durationMins: input.durationMins,
    now: input.now,
  });
  const step = planForPhase(input, kind, details);
  const peopleLabel = peopleLabelFor(kind);
  const tabOrder = tabsFor(kind, phase, peopleLabel);
  const recordLabel = tabOrder.find((tab) => tab.id === 'record')?.label ?? 'Notes & media';
  const outcomesLabel = tabOrder.find((tab) => tab.id === 'outcomes')?.label ?? 'Decisions & actions';
  const kindBlockTitle =
    kind === 'call' ? 'Call'
      : kind === 'appointment' ? 'Visit'
        : kind === 'inspection' ? 'Site'
          : kind === 'booking' ? 'Booking'
            : kind === 'meeting' ? 'Brief'
              : kind === 'event' ? 'Event'
                : 'Details';
  const outcomeKicker =
    kind === 'call' ? 'After the call'
      : kind === 'inspection' ? 'Findings'
        : kind === 'meeting' ? 'Follow-through'
          : 'Outcome';
  const captureLabel =
    kind === 'call' ? 'Log what was said'
      : kind === 'meeting' ? 'Add notes'
        : kind === 'inspection' ? 'Log finding'
          : kind === 'appointment' ? 'Add photo or note'
            : kind === 'booking' ? 'Add a note'
              : kind === 'event' ? 'Add note or photo'
                : 'Add a note';

  return {
    kind,
    kindLabel: KIND_LABELS[kind],
    phase,
    stateLabel,
    briefKicker: `${KIND_LABELS[kind]} · ${stateLabel}`,
    tentative: input.status === 'tentative' && phase === 'upcoming',
    briefLabel: kind === 'call' || kind === 'meeting' ? 'Agenda' : 'Brief',
    agendaLabel: kind === 'call' || kind === 'meeting' ? 'Agenda' : 'Brief',
    kindBlockTitle,
    outcomeKicker,
    outcomesLabel,
    recordLabel,
    peopleLabel,
    leadWith: kind === 'meeting' ? 'decisions' : 'notes',
    showPeopleInBlock: SHOW_PEOPLE_IN_BLOCK.has(kind),
    captureLabel,
    nextStep: step,
    tabOrder,
    defaultTab: tabOrder[0]?.id ?? 'record',
  };
}
