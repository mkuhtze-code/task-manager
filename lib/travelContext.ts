/** Shared Travel context for Today / Meetings / Jobs — local dates + active trip lookup. */

export function localDateStr(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** YYYY-MM-DD from an ISO timestamp (uses local calendar day). */
export function dateStrFromIso(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return localDateStr(d);
}

export function daysBetweenInclusive(start: string, end: string): number {
  const [sy, sm, sd] = start.split('-').map(Number);
  const [ey, em, ed] = end.split('-').map(Number);
  const a = new Date(sy, sm - 1, sd).getTime();
  const b = new Date(ey, em - 1, ed).getTime();
  return Math.round((b - a) / 86400000) + 1;
}

export function dayIndexOnTrip(start: string, onDate: string): number {
  const [sy, sm, sd] = start.split('-').map(Number);
  const [oy, om, od] = onDate.split('-').map(Number);
  const a = new Date(sy, sm - 1, sd).getTime();
  const b = new Date(oy, om - 1, od).getTime();
  return Math.round((b - a) / 86400000) + 1;
}

export type ActiveTripSummary = {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
};

export type TripDaySummary = {
  id: string;
  date: string;
  stopCount: number;
  stopLabels: string[];
};

/** Calendar date for an instant in an explicitly authoritative IANA timezone. */
export function localDateStrInTimeZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
}

/** Shift a YYYY-MM-DD calendar label without depending on the device timezone. */
export function calendarDateOffset(date: string, offsetDays: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isInteger(offsetDays)) {
    throw new Error('A valid calendar date and integer offset are required.');
  }
  const value = new Date(`${date}T12:00:00.000Z`);
  if (Number.isNaN(value.getTime()) || value.toISOString().slice(0, 10) !== date) {
    throw new Error('A valid calendar date and integer offset are required.');
  }
  value.setUTCDate(value.getUTCDate() + offsetDays);
  return value.toISOString().slice(0, 10);
}

/** Resolve a Trip-local wall clock to an instant, including timezone offset changes. */
export function zonedDateTime(date: string, clock: string, timeZone: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)) return null;
  const dateAnchor = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(dateAnchor.getTime()) || dateAnchor.toISOString().slice(0, 10) !== date) return null;
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = clock.split(':').map(Number);
  const target = Date.UTC(year, month - 1, day, hour, minute);
  let guess = target;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(guess));
    const values = Object.fromEntries(
      parts.filter((part) => part.type !== 'literal').map((part) => [part.type, Number(part.value)]),
    );
    const represented = Date.UTC(values.year, values.month - 1, values.day, values.hour, values.minute);
    const correction = target - represented;
    if (correction === 0) break;
    guess += correction;
  }
  const verified = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(guess));
  const actual = Object.fromEntries(
    verified.filter((part) => part.type !== 'literal').map((part) => [part.type, Number(part.value)]),
  );
  if (
    actual.year !== year || actual.month !== month || actual.day !== day ||
    actual.hour !== hour || actual.minute !== minute
  ) return null;
  return new Date(guess);
}


export type TripWallClockDay = {
  day_start?: string | null;
  day_end?: string | null;
  arrival_time?: string | null;
  departure_time?: string | null;
};

/** Convert one Trip-local wall clock into another IANA timezone without losing its date. */
export function convertWallClockToTimeZone(
  date: string,
  clock: string,
  sourceTimeZone: string,
  targetTimeZone: string,
): { date: string; clock: string } | null {
  const instant = zonedDateTime(date, clock, sourceTimeZone);
  if (!instant) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: targetTimeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const values = Object.fromEntries(
    parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]),
  );
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    clock: `${values.hour}:${values.minute}`,
  };
}

/**
 * Rebase all known Trip-day anchors into the device/workspace clock used by
 * Today capacity. If any anchor crosses the target calendar date, return null:
 * a single-day capacity window cannot safely represent a cross-date flight.
 */
export function convertTripDayClocksToTimeZone<T extends TripWallClockDay>(
  day: T,
  tripDate: string,
  sourceTimeZone: string,
  targetTimeZone: string,
  targetDate: string,
): T | null {
  const converted: TripWallClockDay = { ...day };
  for (const key of ['day_start', 'day_end', 'arrival_time', 'departure_time'] as const) {
    const value = day[key];
    if (!value) continue;
    const result = convertWallClockToTimeZone(tripDate, value, sourceTimeZone, targetTimeZone);
    if (!result || result.date !== targetDate) return null;
    converted[key] = result.clock;
  }
  return converted as T;
}
