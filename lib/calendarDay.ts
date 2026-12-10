/**
 * Calendar-day comparison in the operator's time zone.
 *
 * Dokkit stores timestamps in UTC, but "did this finish on the same day?" is a
 * question about the user's calendar, not the machine's. Reading `getDate()`
 * from a `Date` answers in the runtime's local zone, which is wrong when the
 * server or test runner sits in another zone than the operator.
 *
 * Rules:
 *   - the supplied IANA zone is the authority;
 *   - a missing zone keeps the runtime local zone (backward compatible);
 *   - an invalid zone falls back to local instead of throwing;
 *   - unparsable input yields null / false; never invent a day.
 *
 * A date-only string ("2026-12-10") is parsed by the platform as UTC midnight,
 * so it is an instant like any other here.
 */

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone?: string | null): Intl.DateTimeFormat {
  const requested = typeof timeZone === 'string' ? timeZone.trim() : '';
  const key = requested || 'local';
  const cached = formatters.get(key);
  if (cached) return cached;

  const build = (zone?: string) =>
    new Intl.DateTimeFormat('en-CA', {
      ...(zone ? { timeZone: zone } : {}),
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });

  let formatter: Intl.DateTimeFormat;
  if (!requested) {
    formatter = build();
  } else {
    try {
      formatter = build(requested);
    } catch {
      // Unknown or unsupported zone: keep the previous local behaviour.
      formatter = build();
    }
  }
  formatters.set(key, formatter);
  return formatter;
}

function toDate(value: string | number | Date): Date | null {
  if (typeof value === 'string' && value.trim() === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * The calendar day of an instant in `timeZone`, as `YYYY-MM-DD`.
 * Returns null for input that does not resolve to a real instant.
 */
export function calendarDayKey(
  value: string | number | Date,
  timeZone?: string | null,
): string | null {
  const date = toDate(value);
  if (!date) return null;
  try {
    const parts = formatterFor(timeZone).formatToParts(date);
    const year = parts.find((part) => part.type === 'year')?.value;
    const month = parts.find((part) => part.type === 'month')?.value;
    const day = parts.find((part) => part.type === 'day')?.value;
    if (!year || !month || !day) return null;
    return `${year}-${month}-${day}`;
  } catch {
    return null;
  }
}

/**
 * True only when both instants fall on the same calendar day in `timeZone`.
 * Unknown input is not a match.
 */
export function sameCalendarDay(
  a: string | number | Date,
  b: string | number | Date,
  timeZone?: string | null,
): boolean {
  const keyA = calendarDayKey(a, timeZone);
  if (keyA == null) return false;
  return keyA === calendarDayKey(b, timeZone);
}
