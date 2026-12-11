/**
 * Calendar as a time lens.
 *
 * One day of commitments from two authorities — Dokkit meetings and synced
 * provider events. The list and the numbers come from the same policy Today
 * uses: `buildTaggedDayCommitments` owns which blocks exist, and
 * `blockedMinutesInWindow` owns how much work time they consume. Nothing is
 * counted twice and nothing is counted by a second rule.
 */

import {
  blockedMinutesInWindow,
  buildTaggedDayCommitments,
  overlapMinutes,
  type DayCommitment,
} from '@/lib/calendar/planning';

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
  const clamped = Math.min(DAY_MINUTES, Math.max(0, Math.round(minutes)));
  return new Date(dayStart.getTime() + clamped * MINUTE_MS);
}

function toLensItem(
  commitment: DayCommitment,
  windowStart: Date,
  windowEnd: Date
): CalendarLensItem {
  return {
    key: commitment.key,
    recordId: commitment.recordId,
    origin: commitment.origin,
    title: commitment.title,
    startAt: commitment.start,
    endAt: commitment.end,
    allDay: commitment.allDay,
    readOnly: commitment.readOnly,
    href: commitment.href,
    location: commitment.location,
    status: commitment.status,
    minutes: overlapMinutes(commitment.start, commitment.end, windowStart, windowEnd),
    durationMins: commitment.durationMins,
  };
}

const byStart = (a: CalendarLensItem, b: CalendarLensItem) =>
  a.startAt.getTime() - b.startAt.getTime() || a.title.localeCompare(b.title);

export function buildDayLens(input: {
  date: string;
  events?: CalendarLensEvent[];
  meetings?: CalendarLensMeeting[];
  workStartMins: number;
  workEndMins: number;
}): CalendarDayLens {
  const { start: dayStart, end: dayEnd } = dayBounds(input.date);
  const windowStart = atMinutes(dayStart, input.workStartMins);
  const windowEnd = atMinutes(dayStart, input.workEndMins);
  const windowMins = Math.max(
    0,
    Math.round((windowEnd.getTime() - windowStart.getTime()) / MINUTE_MS)
  );

  // The day is the read; the work window is the capacity. A commitment outside
  // the window still belongs to the day, so it is listed but not counted.
  const set = buildTaggedDayCommitments({
    calendarEvents: input.events,
    meetings: input.meetings,
    dayStart,
    windowStart: dayStart,
    windowEnd: dayEnd,
  });

  const items: CalendarLensItem[] = [];
  const outsideItems: CalendarLensItem[] = [];
  for (const commitment of set.commitments) {
    const item = toLensItem(commitment, windowStart, windowEnd);
    (item.minutes > 0 ? items : outsideItems).push(item);
  }
  items.sort(byStart);
  outsideItems.sort(byStart);

  const blockedMins = blockedMinutesInWindow(set.commitments, windowStart, windowEnd);

  return {
    date: input.date,
    items,
    outsideItems,
    blockedMins,
    availableMins: Math.max(0, windowMins - blockedMins),
    windowMins,
    providerCount: items.filter((item) => item.origin === 'calendar').length,
    meetingCount: items.filter((item) => item.origin === 'dokkit').length,
    excludedMirrorCount: set.excludedMirrorCount,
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
