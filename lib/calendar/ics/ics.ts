import { lookup as dnsLookup } from 'dns/promises';
import { isIP } from 'net';
import type { CalendarProviderAdapter } from '@/lib/calendar/provider';
import type { ExternalCalendarEvent } from '@/lib/calendar/types';
import { decryptToken } from '@/lib/calendar/tokens';
import { localDayBounds, zonedToUtc } from '@/lib/calendar/time';

const MAX_FEED_BYTES = 5 * 1024 * 1024;
const MAX_OCCURRENCES_PER_EVENT = 800;
const MAX_EVENTS = 2000;

export function isPrivateAddress(address: string): boolean {
  const ip = address.trim().toLowerCase();
  if (isIP(ip) === 4) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  if (isIP(ip) === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
    return mapped ? isPrivateAddress(mapped[1]) : false;
  }
  return true;
}

export function validateFeedUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error('Enter a full HTTPS calendar address.');
  }
  if (url.protocol !== 'https:') throw new Error('Calendar feeds must use HTTPS.');
  if (url.username || url.password) throw new Error('Calendar feeds cannot include a user name or password.');
  if (url.port && url.port !== '443') throw new Error('Calendar feeds must use the standard HTTPS port.');
  const host = url.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('That calendar address is not a public internet address.');
  }
  if (isIP(host) && isPrivateAddress(host)) {
    throw new Error('That calendar address is not a public internet address.');
  }
  return url;
}

async function assertPublicHost(hostname: string, lookupFn: typeof dnsLookup): Promise<void> {
  if (isIP(hostname)) {
    if (isPrivateAddress(hostname)) throw new Error('That calendar address is not a public internet address.');
    return;
  }
  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await lookupFn(hostname, { all: true });
  } catch {
    throw new Error('Could not find that calendar address.');
  }
  if (addresses.length === 0 || addresses.some((entry) => isPrivateAddress(entry.address))) {
    throw new Error('That calendar address is not a public internet address.');
  }
}

export async function fetchIcsText(
  rawUrl: string,
  deps: { fetchImpl?: typeof fetch; lookup?: typeof dnsLookup } = {}
): Promise<string> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const lookupFn = deps.lookup ?? dnsLookup;
  let url = validateFeedUrl(rawUrl);
  for (let redirect = 0; redirect <= 3; redirect += 1) {
    await assertPublicHost(url.hostname, lookupFn);
    const response = await fetchImpl(url.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
      headers: { accept: 'text/calendar, text/plain;q=0.9' },
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location || redirect === 3) throw new Error('The calendar address redirected too many times.');
      url = validateFeedUrl(new URL(location, url).toString());
      continue;
    }
    if (!response.ok) throw new Error(`The calendar feed returned an error (${response.status}).`);
    const declared = Number(response.headers.get('content-length') || 0);
    if (declared > MAX_FEED_BYTES) throw new Error('That calendar feed is larger than 5 MB.');
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > MAX_FEED_BYTES) throw new Error('That calendar feed is larger than 5 MB.');
    const text = new TextDecoder().decode(bytes);
    if (!text.includes('BEGIN:VCALENDAR')) throw new Error('That address did not return a calendar feed.');
    return text;
  }
  throw new Error('The calendar address could not be loaded.');
}

type IcsProperty = { name: string; params: Record<string, string>; value: string };

function unfoldIcs(text: string): string[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  for (const line of lines) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && out.length > 0) {
      out[out.length - 1] += line.slice(1);
    } else if (line.length > 0) {
      out.push(line);
    }
  }
  return out;
}

function unescapeText(value: string): string {
  return value.replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
}

function parseProperty(line: string): IcsProperty | null {
  const colon = line.indexOf(':');
  if (colon < 1) return null;
  const head = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const segments = head.split(';');
  const name = segments[0].toUpperCase();
  const params: Record<string, string> = {};
  for (const segment of segments.slice(1)) {
    const eq = segment.indexOf('=');
    if (eq > 0) params[segment.slice(0, eq).toUpperCase()] = segment.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name, params, value };
}

function parseIcsDate(
  value: string,
  params: Record<string, string>,
  fallbackZone: string
): { date: Date; allDay: boolean } | null {
  const raw = value.trim();
  if (params.VALUE === 'DATE' || /^\d{8}$/.test(raw)) {
    if (!/^\d{8}$/.test(raw)) return null;
    const dateOnly = `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
    return { date: localDayBounds(dateOnly, fallbackZone).startUtc, allDay: true };
  }
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/.exec(raw);
  if (!m) return null;
  const wall = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
  try {
    return { date: m[7] ? new Date(wall + 'Z') : zonedToUtc(wall, params.TZID || fallbackZone, fallbackZone), allDay: false };
  } catch {
    return null;
  }
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86400000);
}

function parseUntil(value: string, zone: string): Date | null {
  return parseIcsDate(value, {}, zone)?.date ?? null;
}

type ParsedVevent = {
  uid: string;
  summary: string;
  description: string | null;
  location: string | null;
  start: { date: Date; allDay: boolean };
  end: Date;
  rrule: string | null;
  exdates: Date[];
  recurrenceId: string | null;
  recurrenceStart: Date | null;
  cancelled: boolean;
  lastModified: string | null;
};

function eventFromBlock(block: IcsProperty[], zone: string): ParsedVevent | null {
  const get = (name: string) => block.find((p) => p.name === name);
  const startProp = get('DTSTART');
  if (!startProp) return null;
  const start = parseIcsDate(startProp.value, startProp.params, zone);
  if (!start) return null;
  const endProp = get('DTEND');
  const parsedEnd = endProp ? parseIcsDate(endProp.value, endProp.params, zone) : null;
  let end = parsedEnd?.date ?? new Date(start.date.getTime() + (start.allDay ? 86400000 : 3600000));
  if (end.getTime() <= start.date.getTime()) end = new Date(start.date.getTime() + (start.allDay ? 86400000 : 3600000));
  const recIdProp = get('RECURRENCE-ID');
  const recStart = recIdProp ? parseIcsDate(recIdProp.value, recIdProp.params, zone) : null;
  const exdates = block
    .filter((p) => p.name === 'EXDATE')
    .flatMap((p) => p.value.split(',').map((v) => parseIcsDate(v.trim(), p.params, zone)?.date).filter((d): d is Date => Boolean(d)));
  return {
    uid: get('UID')?.value?.trim() || `${start.date.toISOString()}-${get('SUMMARY')?.value ?? 'event'}`,
    summary: unescapeText(get('SUMMARY')?.value?.trim() || '(Untitled event)'),
    description: get('DESCRIPTION') ? unescapeText(get('DESCRIPTION')!.value) : null,
    location: get('LOCATION') ? unescapeText(get('LOCATION')!.value) : null,
    start,
    end,
    rrule: get('RRULE')?.value ?? null,
    exdates,
    recurrenceId: recIdProp?.value?.trim() || null,
    recurrenceStart: recStart?.date ?? null,
    cancelled: (get('STATUS')?.value || '').toUpperCase() === 'CANCELLED',
    lastModified: get('LAST-MODIFIED')?.value || get('DTSTAMP')?.value || null,
  };
}

function weekStart(date: Date): number {
  const copy = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = copy.getUTCDay();
  return copy.getTime() - ((day + 6) % 7) * 86400000;
}

function expandStarts(
  event: ParsedVevent,
  windowStart: Date,
  windowEnd: Date
): { starts: Date[]; unsupported: boolean } {
  if (!event.rrule) return { starts: [event.start.date], unsupported: false };
  const rule: Record<string, string> = {};
  for (const part of event.rrule.split(';')) {
    const [key, value] = part.split('=');
    if (key && value) rule[key.toUpperCase()] = value.toUpperCase();
  }
  const freq = rule.FREQ;
  const interval = Math.max(1, Number(rule.INTERVAL || 1));
  const count = rule.COUNT ? Math.max(0, Number(rule.COUNT)) : null;
  const until = rule.UNTIL ? parseUntil(rule.UNTIL, 'UTC') : null;
  const byDay = rule.BYDAY ? rule.BYDAY.split(',').map((d) => d.replace(/^[+-]?\d+/, '')) : null;
  if (freq !== 'DAILY' && freq !== 'WEEKLY' && freq !== 'MONTHLY') return { starts: [], unsupported: true };
  if (freq === 'MONTHLY' && byDay) return { starts: [], unsupported: true };

  const starts: Date[] = [];
  const limit = 370 * 8;
  const startDay = Date.UTC(event.start.date.getUTCFullYear(), event.start.date.getUTCMonth(), event.start.date.getUTCDate());
  const timeOfDay = event.start.date.getTime() - startDay;
  const startWeek = weekStart(event.start.date);
  const dayCodes = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  let produced = 0;

  const consider = (candidate: Date): boolean => {
    if (until && candidate.getTime() > until.getTime()) return false;
    if (count !== null && produced >= count) return false;
    produced += 1;
    if (event.exdates.some((ex) => ex.getTime() === candidate.getTime())) return true;
    if (candidate.getTime() > windowEnd.getTime()) return false;
    if (candidate.getTime() + (event.end.getTime() - event.start.date.getTime()) >= windowStart.getTime()) {
      starts.push(candidate);
    }
    return true;
  };

  if (freq === 'WEEKLY') {
    const weekdays = (byDay && byDay.length > 0 ? byDay : [dayCodes[event.start.date.getUTCDay()]])
      .map((code) => dayCodes.indexOf(code))
      .filter((day) => day >= 0)
      .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
    for (let week = 0; week < Math.ceil(limit / 7) && starts.length < MAX_OCCURRENCES_PER_EVENT; week += 1) {
      let stop = false;
      for (const weekday of weekdays) {
        const candidate = new Date(startWeek + week * interval * 7 * 86400000 + ((weekday + 6) % 7) * 86400000 + timeOfDay);
        if (candidate.getTime() < startDay + timeOfDay) continue;
        if (!consider(candidate)) { stop = true; break; }
        if (starts.length >= MAX_OCCURRENCES_PER_EVENT) break;
      }
      if (stop) break;
      const firstOfWeek = startWeek + week * interval * 7 * 86400000;
      if (firstOfWeek + timeOfDay > windowEnd.getTime()) break;
    }
    return { starts, unsupported: false };
  }

  for (let i = 0; i < limit && starts.length < MAX_OCCURRENCES_PER_EVENT; i += 1) {
    let candidate: Date;
    if (freq === 'DAILY') {
      candidate = addDays(event.start.date, i * interval);
    } else {
      const months = i * interval;
      const candidateDate = new Date(Date.UTC(event.start.date.getUTCFullYear(), event.start.date.getUTCMonth() + months, event.start.date.getUTCDate()));
      if (candidateDate.getUTCDate() !== event.start.date.getUTCDate()) continue;
      candidate = new Date(candidateDate.getTime() + timeOfDay);
    }
    if (!consider(candidate)) break;
    if (candidate.getTime() > windowEnd.getTime()) break;
  }
  return { starts, unsupported: false };
}

export function parseIcsCalendar(input: {
  text: string;
  timeZone: string;
  windowStart: Date;
  windowEnd: Date;
  providerAccountId: string;
  calendarId: string | null;
}): { events: ExternalCalendarEvent[]; skipped: number } {
  const blocks: IcsProperty[][] = [];
  let current: IcsProperty[] | null = null;
  for (const line of unfoldIcs(input.text)) {
    if (line === 'BEGIN:VEVENT') {
      current = [];
      continue;
    }
    if (line === 'END:VEVENT') {
      if (current) blocks.push(current);
      current = null;
      continue;
    }
    if (current) {
      const prop = parseProperty(line);
      if (prop) current.push(prop);
    }
  }

  const parsed = blocks
    .map((block) => eventFromBlock(block, input.timeZone))
    .filter((event): event is ParsedVevent => event !== null);
  const overrides = parsed.filter((event) => event.recurrenceId && event.recurrenceStart);
  const masters = parsed.filter((event) => !event.recurrenceId);
  const overrideStarts = new Map<string, Set<number>>();
  for (const override of overrides) {
    const set = overrideStarts.get(override.uid) ?? new Set<number>();
    set.add(override.recurrenceStart!.getTime());
    overrideStarts.set(override.uid, set);
  }

  const events: ExternalCalendarEvent[] = [];
  let skipped = 0;

  const pushEvent = (event: ParsedVevent, start: Date, seriesUid: string) => {
    const duration = event.end.getTime() - event.start.date.getTime();
    const startIso = start.toISOString();
    const id = event.recurrenceId
      ? `${seriesUid}#${startIso}`
      : event.rrule
        ? `${seriesUid}#${startIso}`
        : seriesUid;
    events.push({
      id,
      provider: 'ics',
      providerAccountId: input.providerAccountId,
      calendarId: input.calendarId,
      title: event.summary,
      start: startIso,
      end: new Date(start.getTime() + duration).toISOString(),
      allDay: event.start.allDay,
      location: event.location,
      description: event.description,
      status: event.cancelled ? 'cancelled' : 'confirmed',
      sourceUrl: null,
      lastModified: event.lastModified,
      dedupeKey: `ics:${seriesUid}:${startIso}`,
    });
  };

  for (const event of masters) {
    if (events.length >= MAX_EVENTS) break;
    const expanded = expandStarts(event, input.windowStart, input.windowEnd);
    if (expanded.unsupported) {
      skipped += 1;
      continue;
    }
    const overridden = overrideStarts.get(event.uid);
    for (const start of expanded.starts) {
      if (overridden?.has(start.getTime()) || event.exdates.some((ex) => ex.getTime() === start.getTime())) continue;
      if (events.length >= MAX_EVENTS) break;
      pushEvent(event, start, event.uid);
    }
  }
  for (const event of overrides) {
    if (events.length >= MAX_EVENTS) break;
    const start = event.start.date;
    if (start.getTime() + (event.end.getTime() - start.getTime()) < input.windowStart.getTime()) continue;
    if (start.getTime() > input.windowEnd.getTime()) continue;
    pushEvent(event, start, event.uid);
  }

  return { events, skipped };
}

export const icsFeedProvider: CalendarProviderAdapter = {
  provider: 'ics',
  authMode: 'feed',
  window: { daysBack: 1, daysAhead: 30 },

  async refresh() {
    throw new Error('Calendar feeds do not use OAuth tokens.');
  },

  async listCalendars() {
    return [{ providerCalendarId: 'feed', name: 'Calendar feed', isDefault: true }];
  },

  async listEvents({ connection, calendar, timeZone, window }) {
    if (!connection.feed_url) throw new Error('Calendar feed address is missing.');
    const text = await fetchIcsText(decryptToken(connection.feed_url));
    const parsed = parseIcsCalendar({
      text,
      timeZone,
      windowStart: new Date(window.startUtc),
      windowEnd: new Date(window.endUtc),
      providerAccountId: connection.provider_account_id,
      calendarId: calendar.id,
    });
    // Unsupported repeat rules are skipped as a whole series; supported events
    // in the same feed still import. The parser reports the skipped count.
    return parsed.events;
  },
};
