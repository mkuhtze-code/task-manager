/**
 * Calendar as a time lens.
 *
 * One day of commitments from two authorities — Dokkit meetings and synced
 * provider events. Both are shown once, and the time they block is counted
 * once: overlaps merge, cancelled blocks drop out, and legacy Outlook mirror
 * rows never appear beside the provider event that supersedes them.
 *
 * Pure and framework-free so the policy is testable without a browser.
 */

export type CalendarLensEvent = {
  id: string;
  title: string;
  start_at: string;
  end_at: string;
  all_day: boolean;
  location: string | null;
  status?: string | null;
};

export type CalendarLensMeeting = {
  id: string;
  text: string;
  start_time: string | null;
  duration_mins: number;
  source?: string | null;
  location_text?: string | null;
  status?: string | null;
};

export type CalendarLensItem = {
  key: string;
  recordId: string;
  origin: 'calendar' | 'dokkit';
  title: string;
  startAt: Date;
  endAt: Date;
  allDay: boolean;
  readOnly: boolean;
  href: string | null;
  location: string | null;
  status: 'confirmed' | 'tentative';
  /** Minutes of this block inside the work window. Zero means not counted. */
  minutes: number;
  /** The whole block length, including time outside the work window. */
  durationMins: number;
};

export type CalendarDayLens = {
  date: string;
  items: CalendarLensItem[];
  outsideItems: CalendarLensItem[];
  blockedMins: number;
  availableMins: number;
  windowMins: number;
  providerCount: number;
  meetingCount: number;
  /** Legacy Outlook meeting rows skipped because the provider owns the event. */
  excludedMirrorCount: number;
};

export type CalendarDayLoad = {
  date: string;
  blockedMins: number;
  itemCount: number;
};

const MINUTE_MS = 60_000;
const DAY_MINUTES = 24 * 60;

function dayBounds(date: string): { start: Date; end: Date } {
  const [year, month, day] = date.split('-').map(Number);
  return {
    start: new Date(year, month - 1, day),
    end: new Date(year, month - 1, day + 1),
  };
}

function atMinutes(dayStart: Date, minutes: number): Date {
  return new Date(dayStart.getTime() + minutes * MINUTE_MS);
}

function clampWindow(minutes: number): number {
  return Math.min(DAY_MINUTES, Math.max(0, Math.round(minutes)));
}

/**
 * Meetings may store a full timestamp or a bare `HH:MM`. A bare time belongs to
 * the day being read, never to an arbitrary epoch date.
 */
function meetingStart(raw: string, dayStart: Date): Date | null {
  const bare = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (bare) {
    const minutes = Number(bare[1]) * 60 + Number(bare[2]);
    if (minutes < 0 || minutes > DAY_MINUTES) return null;
    return atMinutes(dayStart, minutes);
  }
  const parsed = new Date(raw);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function overlapMinutes(start: Date, end: Date, from: Date, to: Date): number {
  const clippedStart = Math.max(start.getTime(), from.getTime());
  const clippedEnd = Math.min(end.getTime(), to.getTime());
  return clippedEnd > clippedStart ? Math.round((clippedEnd - clippedStart) / MINUTE_MS) : 0;
}

export function buildDayLens(input: {
  date: string;
  events?: CalendarLensEvent[];
  meetings?: CalendarLensMeeting[];
  workStartMins: number;
  workEndMins: number;
}): CalendarDayLens {
  const { start: dayStart, end: dayEnd } = dayBounds(input.date);
  const windowStart = atMinutes(dayStart, clampWindow(input.workStartMins));
  const windowEnd = atMinutes(dayStart, clampWindow(input.workEndMins));
  const windowMins = Math.max(0, Math.round((windowEnd.getTime() - windowStart.getTime()) / MINUTE_MS));

  const onDay = (start: Date, end: Date) =>
    end.getTime() > dayStart.getTime() && start.getTime() < dayEnd.getTime();

  const candidates: Array<Omit<CalendarLensItem, 'minutes'>> = [];
  let excludedMirrorCount = 0;

  for (const event of input.events ?? []) {
    if (event.status === 'cancelled') continue;
    const start = new Date(event.start_at);
    const end = new Date(event.end_at);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) continue;
    if (end.getTime() <= start.getTime()) continue;
    if (!onDay(start, end)) continue;
    candidates.push({
      key: `event-${event.id}`,
      recordId: event.id,
      origin: 'calendar',
      title: event.title?.trim() || 'Calendar event',
      startAt: start,
      endAt: end,
      allDay: event.all_day === true,
      readOnly: true,
      href: null,
      location: event.location ?? null,
      status: event.status === 'tentative' ? 'tentative' : 'confirmed',
      durationMins: Math.round((end.getTime() - start.getTime()) / MINUTE_MS),
    });
  }

  for (const meeting of input.meetings ?? []) {
    // A legacy mirror of a provider event would show and count the same block
    // twice. The provider event is the authority, so the mirror stays out.
    if (meeting.source === 'outlook') {
      excludedMirrorCount += 1;
      continue;
    }
    if (meeting.status === 'cancelled') continue;
    if (!meeting.start_time) continue;
    if (!(meeting.duration_mins > 0)) continue;
    const start = meetingStart(meeting.start_time, dayStart);
    if (!start) continue;
    const end = new Date(start.getTime() + meeting.duration_mins * MINUTE_MS);
    if (!onDay(start, end)) continue;
    candidates.push({
      key: `meeting-${meeting.id}`,
      recordId: meeting.id,
      origin: 'dokkit',
      title: meeting.text?.trim() || 'Meeting',
      startAt: start,
      endAt: end,
      allDay: false,
      readOnly: false,
      href: `/meetings/${meeting.id}`,
      location: meeting.location_text ?? null,
      status: 'confirmed',
      durationMins: meeting.duration_mins,
    });
  }

  const items: CalendarLensItem[] = [];
  const outsideItems: CalendarLensItem[] = [];
  for (const candidate of candidates) {
    const minutes = overlapMinutes(candidate.startAt, candidate.endAt, windowStart, windowEnd);
    const item: CalendarLensItem = { ...candidate, minutes };
    (minutes > 0 ? items : outsideItems).push(item);
  }

  const byStart = (a: CalendarLensItem, b: CalendarLensItem) =>
    a.startAt.getTime() - b.startAt.getTime() || a.title.localeCompare(b.title);
  items.sort(byStart);
  outsideItems.sort(byStart);

  // Merge the counted part of each block so overlapping commitments consume
  // the workday once, not once per source.
  const spans = items
    .map((item) => ({
      start: Math.max(item.startAt.getTime(), windowStart.getTime()),
      end: Math.min(item.endAt.getTime(), windowEnd.getTime()),
    }))
    .filter((span) => span.end > span.start)
    .sort((a, b) => a.start - b.start);

  let blockedMs = 0;
  let mergedEnd = -Infinity;
  for (const span of spans) {
    const start = Math.max(span.start, mergedEnd);
    if (span.end > start) {
      blockedMs += span.end - start;
      mergedEnd = span.end;
    }
  }
  const blockedMins = Math.round(blockedMs / MINUTE_MS);

  return {
    date: input.date,
    items,
    outsideItems,
    blockedMins,
    availableMins: Math.max(0, windowMins - blockedMins),
    windowMins,
    providerCount: items.filter((item) => item.origin === 'calendar').length,
    meetingCount: items.filter((item) => item.origin === 'dokkit').length,
    excludedMirrorCount,
  };
}

/** The week rail reads the same policy, so its numbers match the day below it. */
export function buildWeekLoads(input: {
  dates: string[];
  events?: CalendarLensEvent[];
  meetings?: CalendarLensMeeting[];
  workStartMins: number;
  workEndMins: number;
}): CalendarDayLoad[] {
  return input.dates.map((date) => {
    const lens = buildDayLens({ ...input, date });
    return { date, blockedMins: lens.blockedMins, itemCount: lens.items.length };
  });
}
