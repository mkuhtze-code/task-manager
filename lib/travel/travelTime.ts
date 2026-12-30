/**
 * Wall-clock/date conversion in an explicit IANA time zone.
 *
 * Building an Intl.DateTimeFormat is expensive on mobile, and Today asks for
 * the clock of every task and commitment. Cache one formatter per zone and
 * kind so repeated calls reuse it.
 */

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function cachedFormatter(
  key: string,
  locale: string,
  options: Intl.DateTimeFormatOptions,
  fallbackOptions: Intl.DateTimeFormatOptions
): Intl.DateTimeFormat {
  const cached = formatterCache.get(key);
  if (cached) return cached;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat(locale, options);
  } catch {
    formatter = new Intl.DateTimeFormat(locale, fallbackOptions);
  }
  formatterCache.set(key, formatter);
  return formatter;
}

function zonedPartsFormatter(timeZone: string, key: 'wall' | 'clock' | 'date'): Intl.DateTimeFormat {
  if (key === 'wall') {
    return cachedFormatter(
      `wall|${timeZone}`,
      'en-CA',
      {
        timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
      },
      {
        timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
      }
    );
  }
  if (key === 'clock') {
    return cachedFormatter(
      `clock|${timeZone}`,
      'en-GB',
      { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
      { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
    );
  }
  return cachedFormatter(
    `date|${timeZone}`,
    'en-CA',
    { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' },
    { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }
  );
}

/** Convert a wall-clock time in an IANA timezone into an absolute timestamp. */
export function zonedWallTimeToIso(dateStr: string, timeStr: string, timeZone: string): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  const [hour, minute, second] = timeStr.split(':').map(Number);
  const target = Date.UTC(year, month - 1, day, hour, minute, second || 0);
  const formatter = zonedPartsFormatter(timeZone, 'wall');
  let candidate = target;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(candidate)).map((part) => [part.type, part.value]));
    const represented = Date.UTC(
      Number(parts.year), Number(parts.month) - 1, Number(parts.day),
      Number(parts.hour), Number(parts.minute), Number(parts.second),
    );
    const next = target - (represented - candidate);
    if (next === candidate) break;
    candidate = next;
  }
  return new Date(candidate).toISOString();
}

/** Return a timestamp's wall-clock HH:mm in the user's configured timezone. */
export function clockInTimeZone(timestamp: string | null, timeZone: string): string | null {
  if (!timestamp || !Number.isFinite(new Date(timestamp).getTime())) return null;
  const formatter = zonedPartsFormatter(timeZone, 'clock');
  const parts = formatter.formatToParts(new Date(timestamp));
  const hour = parts.find((part) => part.type === 'hour')?.value;
  const minute = parts.find((part) => part.type === 'minute')?.value;
  return hour && minute ? `${hour}:${minute}` : null;
}

/** Return a calendar date in the configured workspace timezone. */
export function dateInTimeZone(value: Date, timeZone: string): string {
  const formatter = zonedPartsFormatter(timeZone, 'date');
  const parts = formatter.formatToParts(value);
  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  const day = parts.find((part) => part.type === 'day')?.value;
  return year && month && day ? `${year}-${month}-${day}` : value.toISOString().slice(0, 10);
}
