/**
 * Calendar grid maths.
 *
 * The Calendar surface reads one set of commitments and shows them three ways:
 * a day timeline, a week grid and a month grid. All of the date arithmetic,
 * the visible range and the overlap layout live here, so the views cannot
 * disagree about which day a block belongs to or how two blocks share a column.
 */

export type CalendarView = 'day' | 'week' | 'month';

export type CalendarDay = {
  key: string;
  date: Date;
  /** False for the leading and trailing days a month grid borrows. */
  inMonth: boolean;
  isToday: boolean;
};

export type TimelineWindow = {
  /** Minutes after the day start where the drawn timeline begins. */
  startMins: number;
  /** Minutes after the day start where the drawn timeline ends. */
  endMins: number;
  hours: number;
};

export type OverlapInput = {
  startMins: number;
  endMins: number;
};

export type OverlapPlacement<T extends OverlapInput> = {
  item: T;
  startMins: number;
  endMins: number;
  /** First column of the overlap cluster, counted from zero. */
  column: number;
  /** How many columns the cluster needs. */
  columns: number;
};

export const MINUTES_PER_DAY = 24 * 60;
/** A short grid keeps a quiet evening readable without a thousand empty hours. */
const MIN_TIMELINE_HOURS = 6;

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(date: Date, days: number): Date {
  const copy = startOfDay(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

export function addMonths(date: Date, months: number): Date {
  const day = date.getDate();
  const copy = new Date(date.getFullYear(), date.getMonth() + months, 1);
  // Clamping matters at month ends: 31 Jan + 1 month is 28/29 Feb, not 2 Mar.
  const lastDay = new Date(copy.getFullYear(), copy.getMonth() + 1, 0).getDate();
  copy.setDate(Math.min(day, lastDay));
  return copy;
}

/** Monday-first week, which is what the surface labels and the grid read. */
export function startOfWeek(date: Date): Date {
  const copy = startOfDay(date);
  const offset = (copy.getDay() + 6) % 7;
  copy.setDate(copy.getDate() - offset);
  return copy;
}

export function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function endOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0);
}

export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** Local YYYY-MM-DD. Never `toISOString()`, which can land on the day before. */
export function dateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseDateKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function minutesOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

/** `1:00p`, the compact clock the calendar rows already use. */
export function clockLabel(date: Date): string {
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const suffix = hours >= 12 ? 'p' : 'a';
  const hour = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour}:${String(minutes).padStart(2, '0')}${suffix}`;
}

/** Gutter label for an hour of the day, e.g. `8 AM`, `12 PM`. */
export function hourLabel(hour: number): string {
  const normalised = ((hour % 24) + 24) % 24;
  const suffix = normalised >= 12 ? 'PM' : 'AM';
  return `${normalised % 12 === 0 ? 12 : normalised % 12} ${suffix}`;
}

/** Day start and the exclusive next-day boundary, in local wall clock. */
export function dayBounds(date: Date): { start: Date; end: Date } {
  const start = startOfDay(date);
  return { start, end: addDays(start, 1) };
}

/**
 * The minutes one block occupies on one day. A block that starts before the
 * day or runs past it is clipped, so a multi-day event never draws outside the
 * column it belongs to.
 */
export function clipToDay(
  startAt: Date,
  endAt: Date,
  day: Date
): { startMins: number; endMins: number } | null {
  const { start, end } = dayBounds(day);
  if (endAt.getTime() <= start.getTime() || startAt.getTime() >= end.getTime()) return null;
  // Read the clock, not elapsed time. On a DST change an 08:00 block still
  // sits at 8a, even though midnight to 08:00 is seven or nine real hours.
  return {
    startMins: startAt.getTime() <= start.getTime() ? 0 : minutesOfDay(startAt),
    endMins: endAt.getTime() >= end.getTime() ? MINUTES_PER_DAY : minutesOfDay(endAt),
  };
}

/** The days a view draws. Month rows are whole Monday-first weeks. */
export function gridDays(view: CalendarView, anchor: Date, today = new Date()): CalendarDay[] {
  let first: Date;
  let last: Date;
  if (view === 'day') {
    first = startOfDay(anchor);
    last = first;
  } else if (view === 'week') {
    first = startOfWeek(anchor);
    last = addDays(first, 6);
  } else {
    first = startOfWeek(startOfMonth(anchor));
    last = addDays(startOfWeek(endOfMonth(anchor)), 6);
  }

  const days: CalendarDay[] = [];
  for (let cursor = first; cursor <= last; cursor = addDays(cursor, 1)) {
    days.push({
      key: dateKey(cursor),
      date: cursor,
      inMonth: view !== 'month' || cursor.getMonth() === anchor.getMonth(),
      isToday: isSameDay(cursor, today),
    });
  }
  return days;
}

/** Start inclusive, end exclusive, in local time. */
export function viewRange(view: CalendarView, anchor: Date): { start: Date; end: Date } {
  if (view === 'day') {
    return dayBounds(anchor);
  }
  if (view === 'week') {
    const start = startOfWeek(anchor);
    return { start, end: addDays(start, 7) };
  }
  return { start: startOfMonth(anchor), end: addMonths(startOfMonth(anchor), 1) };
}

/** One tap of the previous or next control. */
export function shiftView(view: CalendarView, anchor: Date, direction: -1 | 1): Date {
  if (view === 'day') return addDays(anchor, direction);
  if (view === 'week') return addDays(anchor, direction * 7);
  return addMonths(anchor, direction);
}

/** The period named above the grid. */
export function viewLabel(view: CalendarView, anchor: Date, locale = 'en-GB'): string {
  if (view === 'day') {
    return anchor.toLocaleDateString(locale, {
      weekday: 'long',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }
  if (view === 'week') {
    const monday = startOfWeek(anchor);
    const sunday = addDays(monday, 6);
    const sameMonth = monday.getMonth() === sunday.getMonth();
    const sameYear = monday.getFullYear() === sunday.getFullYear();
    if (sameMonth) {
      return `${monday.getDate()}–${sunday.getDate()} ${sunday.toLocaleDateString(locale, {
        month: 'short',
        year: 'numeric',
      })}`;
    }
    const from = monday.toLocaleDateString(locale, {
      day: 'numeric',
      month: 'short',
      ...(sameYear ? {} : { year: 'numeric' }),
    });
    const to = sunday.toLocaleDateString(locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    return `${from} – ${to}`;
  }
  return anchor.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
}

/**
 * The hours the timeline draws: the work window, widened to hold any block
 * outside it. Without the widening an 07:00 call would be invisible on a
 * 08:00–16:00 day, which is exactly the commitment a person must see.
 */
export function timelineWindow(
  blocks: Array<OverlapInput & { allDay?: boolean }>,
  workStartMins: number,
  workEndMins: number
): TimelineWindow {
  const timed = blocks.filter((block) => !block.allDay && block.endMins > block.startMins);
  const earliest = timed.reduce(
    (min, block) => Math.min(min, block.startMins),
    Math.min(workStartMins, workEndMins)
  );
  const latest = timed.reduce(
    (max, block) => Math.max(max, block.endMins),
    Math.max(workStartMins, workEndMins)
  );

  const startMins = Math.max(
    0,
    Math.min(MINUTES_PER_DAY, Math.floor(earliest / 60) * 60)
  );
  const endMins = Math.max(
    startMins + MIN_TIMELINE_HOURS * 60,
    Math.min(MINUTES_PER_DAY, Math.ceil(latest / 60) * 60)
  );
  const clampedEnd = Math.min(MINUTES_PER_DAY, endMins);
  return { startMins, endMins: clampedEnd, hours: (clampedEnd - startMins) / 60 };
}

/**
 * Assigns columns inside each cluster of overlapping blocks. Blocks that touch
 * but do not overlap keep the full width; a cluster that overlaps twice uses
 * two columns from the start, so the grid stays stable as blocks come and go.
 */
export function layoutOverlaps<T extends OverlapInput>(
  items: T[]
): OverlapPlacement<T>[] {
  const ordered = [...items].sort(
    (a, b) => a.startMins - b.startMins || b.endMins - a.endMins
  );

  const placements: OverlapPlacement<T>[] = [];
  let cluster: T[] = [];
  let clusterEnd = -Infinity;
  let columnEnds: number[] = [];

  const flush = () => {
    const columns = Math.max(1, columnEnds.length);
    for (const item of cluster) {
      const placement = placements.find((entry) => entry.item === item);
      if (placement) placement.columns = columns;
    }
    cluster = [];
    clusterEnd = -Infinity;
    columnEnds = [];
  };

  for (const item of ordered) {
    if (item.endMins <= item.startMins) continue;
    if (cluster.length > 0 && item.startMins >= clusterEnd) {
      flush();
    }

    let column = columnEnds.findIndex((end) => end <= item.startMins);
    if (column === -1) {
      column = columnEnds.length;
      columnEnds.push(item.endMins);
    } else {
      columnEnds[column] = item.endMins;
    }
    clusterEnd = Math.max(clusterEnd, item.endMins);
    cluster.push(item);
    placements.push({
      item,
      startMins: item.startMins,
      endMins: item.endMins,
      column,
      columns: 1,
    });
  }
  flush();

  return placements;
}

/**
 * The start minute a dragged block lands on. The move snaps to a quarter hour
 * and stays inside the drawn window, so a short drag never hides a block.
 */
export function snapMove(
  startMins: number,
  deltaMins: number,
  durationMins: number,
  window: TimelineWindow,
  stepMins = 15
): number {
  const span = Math.max(1, window.endMins - window.startMins);
  const duration = Math.min(Math.max(1, Math.round(durationMins)), span);
  const step = Math.max(1, Math.round(stepMins));
  const wanted = startMins + deltaMins;
  const snapped = Math.round(wanted / step) * step;
  const latest = Math.max(window.startMins, window.endMins - duration);
  return Math.min(Math.max(snapped, window.startMins), latest);
}

/** Percentage geometry for one placed block, against the drawn timeline. */
export function blockGeometry(
  placement: OverlapPlacement<OverlapInput>,
  window: TimelineWindow
): { top: string; height: string; left: string; width: string } {
  const span = Math.max(1, window.endMins - window.startMins);
  const top = ((placement.startMins - window.startMins) / span) * 100;
  const height = ((placement.endMins - placement.startMins) / span) * 100;
  const columnWidth = 100 / placement.columns;
  return {
    top: `${round(top)}%`,
    height: `${round(height)}%`,
    left: `calc(${round(placement.column * columnWidth)}% + 3px)`,
    width: `calc(${round(columnWidth)}% - 6px)`,
  };
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Clock minutes as an offset from the top of the drawn timeline. */
export function offsetFromWindow(minutes: number, window: TimelineWindow): string {
  const span = Math.max(1, window.endMins - window.startMins);
  return `${round(((minutes - window.startMins) / span) * 100)}%`;
}
