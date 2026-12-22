import type { CommitmentInterval } from '@/lib/calendar/types';

export interface AvailabilityInput {
  now: Date;
  workStartMins: number;
  workEndMins: number;
  isWorkDay: boolean;
  commitments: CommitmentInterval[];
}

export interface AvailabilityResult {
  availableMinutes: number;
  blockedMinutes: number;
}

export function isCommitmentActive(
  commitment: CommitmentInterval,
  now: Date
): boolean {
  return commitment.end.getTime() > now.getTime();
}

export function computeAvailability(input: AvailabilityInput): AvailabilityResult {
  if (!input.isWorkDay) {
    return { availableMinutes: 0, blockedMinutes: 0 };
  }
  const nowMins = input.now.getHours() * 60 + input.now.getMinutes();
  const workEndMins = input.workEndMins;
  if (nowMins >= workEndMins) {
    return { availableMinutes: 0, blockedMinutes: 0 };
  }

  const horizonStartMs = input.now.getTime();
  const horizonEndMs = horizonStartMs - (nowMins - workEndMins) * 60000;

  const blockedMs = blockedMsInWindow(
    input.commitments,
    new Date(horizonStartMs),
    new Date(horizonEndMs)
  );

  const horizonMs = horizonEndMs - horizonStartMs;
  return {
    availableMinutes: Math.round((horizonMs - blockedMs) / 60000),
    blockedMinutes: Math.round(blockedMs / 60000),
  };
}

export function mergeCommitmentIntervals(
  commitments: CommitmentInterval[]
): CommitmentInterval[] {
  const sorted = commitments
    .map((c) => ({
      start: c.start.getTime(),
      end: c.end.getTime(),
    }))
    .filter((c) => c.end > c.start)
    .sort((a, b) => a.start - b.start);
  const merged: CommitmentInterval[] = [];
  for (const iv of sorted) {
    const last = merged[merged.length - 1];
    if (last && iv.start <= last.end.getTime()) {
      last.end = new Date(Math.max(last.end.getTime(), iv.end));
    } else {
      merged.push({ start: new Date(iv.start), end: new Date(iv.end) });
    }
  }
  return merged;
}

/** Minutes two ranges share. Zero when they do not overlap. */
export function overlapMinutes(start: Date, end: Date, from: Date, to: Date): number {
  const clippedStart = Math.max(start.getTime(), from.getTime());
  const clippedEnd = Math.min(end.getTime(), to.getTime());
  return clippedEnd > clippedStart ? Math.round((clippedEnd - clippedStart) / 60000) : 0;
}

/**
 * Merged blocked time inside one window, in milliseconds. Overlapping and
 * adjacent commitments count once. Availability and the Calendar lens both
 * read this, so the two surfaces cannot drift apart.
 */
export function blockedMsInWindow(
  commitments: CommitmentInterval[],
  from: Date,
  to: Date
): number {
  if (to.getTime() <= from.getTime()) return 0;
  const merged = mergeCommitmentIntervals(
    commitments
      .map((c) => ({
        start: new Date(Math.max(c.start.getTime(), from.getTime())),
        end: new Date(Math.min(c.end.getTime(), to.getTime())),
      }))
      .filter((c) => c.end.getTime() > c.start.getTime())
  );
  return merged.reduce((sum, c) => sum + (c.end.getTime() - c.start.getTime()), 0);
}

export function blockedMinutesInWindow(
  commitments: CommitmentInterval[],
  from: Date,
  to: Date
): number {
  return Math.round(blockedMsInWindow(commitments, from, to) / 60000);
}

/**
 * Minutes until the next commitment *starts* (not currently in progress).
 * Returns null when none remain after now.
 */
export function minsToNextCommitment(
  now: Date,
  commitments: CommitmentInterval[]
): number | null {
  const nowMs = now.getTime();
  let best: number | null = null;
  for (const c of commitments) {
    if (c.end.getTime() <= nowMs) continue;
    if (c.start.getTime() <= nowMs) continue;
    const mins = Math.round((c.start.getTime() - nowMs) / 60000);
    if (mins < 0) continue;
    if (best == null || mins < best) best = mins;
  }
  return best;
}

/**
 * Share of remaining work window blocked by commitments (0–1).
 */
export function meetingDensityInWindow(
  now: Date,
  workEndMins: number,
  commitments: CommitmentInterval[]
): number | null {
  const nowMins = now.getHours() * 60 + now.getMinutes();
  if (nowMins >= workEndMins) return null;
  const horizonStart = now.getTime();
  const horizonEnd = horizonStart + (workEndMins - nowMins) * 60000;
  const horizonMs = horizonEnd - horizonStart;
  if (horizonMs <= 0) return null;

  const intervals: Array<{ start: number; end: number }> = [];
  for (const c of commitments) {
    const cs = Math.max(c.start.getTime(), horizonStart);
    const ce = Math.min(c.end.getTime(), horizonEnd);
    if (ce > cs) intervals.push({ start: cs, end: ce });
  }
  intervals.sort((a, b) => a.start - b.start);

  let blocked = 0;
  let mergedEnd = -Infinity;
  for (const iv of intervals) {
    const start = Math.max(iv.start, mergedEnd);
    if (iv.end > start) {
      blocked += iv.end - start;
      mergedEnd = iv.end;
    }
  }
  return Math.min(1, Math.max(0, blocked / horizonMs));
}

export type DayCommitmentOrigin = 'calendar' | 'dokkit';

/** One commitment as both capacity and the Calendar lens read it. */
export type DayCommitment = CommitmentInterval & {
  key: string;
  recordId: string;
  origin: DayCommitmentOrigin;
  title: string;
  allDay: boolean;
  readOnly: boolean;
  href: string | null;
  location: string | null;
  /** Optional link to a Trip when the owner added this event as a stop. */
  tripId?: string | null;
  status: 'confirmed' | 'tentative';
  durationMins: number;
  /** Provider description or meeting notes, when there is one. */
  description: string | null;
  /** Stored provider link for an external event. */
  externalUrl?: string | null;
  /** People on a Dokkit meeting. */
  people?: string[];
  /** Linked Job on a meeting or task, when one is set. */
  jobId?: string | null;
  /** Dokkit meeting kind, e.g. meeting, call, event. */
  meetingKind?: string | null;
};

export type DayCommitmentSet = {
  commitments: DayCommitment[];
  /** Legacy Outlook meeting rows skipped because the provider owns the event. */
  excludedMirrorCount: number;
};

/**
 * A bare `HH:MM` meeting time belongs to the day being read. Without that day
 * the value stays unparseable, which keeps older callers unchanged.
 */
function meetingStart(raw: string, dayStart?: Date): Date | null {
  const bare = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (bare && dayStart) {
    const minutes = Number(bare[1]) * 60 + Number(bare[2]);
    if (minutes < 0 || minutes > 24 * 60) return null;
    return new Date(dayStart.getTime() + minutes * 60000);
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * The one commitment policy.
 *
 * Unify calendar events and timed manual meetings into one ordered set.
 * Untimed meetings are excluded (they are flat capacity subtractors elsewhere).
 * Cancelled blocks do not count. Outlook-sourced meeting rows are excluded when
 * calendar_events already represent the same block, and the count is reported
 * so a surface can say what it left out.
 */
export function buildTaggedDayCommitments(params: {
  calendarEvents?: Array<{
    id?: string;
    title?: string;
    start_at: string;
    end_at: string;
    all_day?: boolean;
    location?: string | null;
    description?: string | null;
    status?: string | null;
    trip_id?: string | null;
    source_url?: string | null;
  }>;
  meetings?: Array<{
    id?: string;
    text?: string;
    start_time: string | null;
    duration_mins: number;
    source?: string | null;
    location_text?: string | null;
    notes?: string | null;
    status?: string | null;
    trip_id?: string | null;
    kind?: string | null;
    job_id?: string | null;
    people?: string[];
  }>;
  /** Needed only for bare `HH:MM` meeting times. */
  dayStart?: Date;
  /** Optional limit: keep commitments that overlap this window. */
  windowStart?: Date;
  windowEnd?: Date;
}): DayCommitmentSet {
  const overlapsWindow = (start: Date, end: Date) => {
    if (!params.windowStart || !params.windowEnd) return true;
    return end.getTime() > params.windowStart.getTime() && start.getTime() < params.windowEnd.getTime();
  };

  const commitments: DayCommitment[] = [];
  const seenKeys = new Set<string>();
  let excludedMirrorCount = 0;

  for (const e of params.calendarEvents ?? []) {
    if (e.status === 'cancelled') continue;
    const start = new Date(e.start_at);
    const end = new Date(e.end_at);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) continue;
    if (end.getTime() <= start.getTime()) continue;
    if (!overlapsWindow(start, end)) continue;
    const recordId = e.id ?? `${e.start_at}-${e.end_at}`;
    const dedupeKey = `${e.id ?? 'event'}|${start.getTime()}|${end.getTime()}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);
    commitments.push({
      key: `event-${recordId}`,
      recordId,
      origin: 'calendar',
      title: e.title?.trim() || 'Calendar event',
      start,
      end,
      allDay: e.all_day === true,
      readOnly: true,
      href: null,
      location: e.location ?? null,
      tripId: e.trip_id ?? null,
      status: e.status === 'tentative' ? 'tentative' : 'confirmed',
      durationMins: Math.round((end.getTime() - start.getTime()) / 60000),
      description: e.description ?? null,
      externalUrl: e.source_url ?? null,
    });
  }

  for (const m of params.meetings ?? []) {
    if (m.status === 'cancelled') continue;
    if (!m.start_time) continue;
    if (!(m.duration_mins > 0)) continue;
    const start = meetingStart(m.start_time, params.dayStart);
    if (!start) continue;
    const end = new Date(start.getTime() + m.duration_mins * 60000);
    if (!overlapsWindow(start, end)) continue;
    // A mirror is excluded only on the day it actually overlaps. The lens
    // reads a fortnight of meetings, not only the day on screen.
    if (m.source === 'outlook') {
      excludedMirrorCount += 1;
      continue;
    }
    const recordId = m.id ?? `${m.start_time}-${m.duration_mins}`;
    const dedupeKey = `${m.id ?? 'meeting'}|${start.getTime()}|${end.getTime()}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);
    commitments.push({
      key: `meeting-${recordId}`,
      recordId,
      origin: 'dokkit',
      title: m.text?.trim() || 'Meeting',
      start,
      end,
      allDay: false,
      readOnly: false,
      href: `/meetings/${recordId}`,
      location: m.location_text ?? null,
      tripId: m.trip_id ?? null,
      status: 'confirmed',
      durationMins: m.duration_mins,
      description: m.notes ?? null,
      people: m.people ?? [],
      jobId: m.job_id ?? null,
      meetingKind: m.kind ?? null,
    });
  }

  return { commitments, excludedMirrorCount };
}

/** Intervals only, for the capacity maths. */
export function buildDayCommitments(params: {
  calendarEvents?: Array<{ start_at: string; end_at: string }>;
  meetings?: Array<{
    start_time: string | null;
    duration_mins: number;
    source?: string | null;
  }>;
}): Array<{ start: Date; end: Date }> {
  return buildTaggedDayCommitments(params).commitments.map(({ start, end }) => ({ start, end }));
}

/**
 * Remaining task capacity for the rest of the workday after commitments.
 */
export function remainingTaskCapacityMins(params: {
  now: Date;
  workStartMins: number;
  workEndMins: number;
  isWorkDay: boolean;
  commitments: Array<{ start: Date; end: Date }>;
  /** Flat subtractors (e.g. untimed manual meetings total mins). */
  flatBlockedMins?: number;
}): number {
  const availability = computeAvailability({
    now: params.now,
    workStartMins: params.workStartMins,
    workEndMins: params.workEndMins,
    isWorkDay: params.isWorkDay,
    commitments: params.commitments,
  });
  const flat = Math.max(0, params.flatBlockedMins ?? 0);
  return Math.max(0, availability.availableMinutes - flat);
}
