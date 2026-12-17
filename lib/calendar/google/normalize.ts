import type { DiscoveredCalendar, ExternalCalendarEvent } from '@/lib/calendar/types';
import { localDayBounds, zonedToUtc } from '@/lib/calendar/time';

export type GoogleCalendarListEntry = {
  id?: string;
  summary?: string;
  summaryOverride?: string;
  primary?: boolean;
  deleted?: boolean;
};

export type GoogleEvent = {
  id?: string;
  iCalUID?: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  updated?: string;
  transparency?: string;
  start?: { date?: string; dateTime?: string; timeZone?: string };
  end?: { date?: string; dateTime?: string; timeZone?: string };
  originalStartTime?: { date?: string; dateTime?: string; timeZone?: string };
};

export function normalizeGoogleCalendars(raw: GoogleCalendarListEntry[]): DiscoveredCalendar[] {
  return raw
    .filter((entry) => entry.id && !entry.deleted)
    .map((entry) => ({
      providerCalendarId: entry.id as string,
      name: entry.summaryOverride?.trim() || entry.summary?.trim() || '(Untitled calendar)',
      isDefault: entry.primary === true,
    }));
}

function timedDate(
  value: { dateTime?: string; timeZone?: string } | undefined,
  fallbackZone: string
): Date | null {
  if (!value?.dateTime) return null;
  const raw = value.dateTime;
  if (/[zZ]$/.test(raw) || /[+-]\d{2}:\d{2}$/.test(raw)) {
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  try {
    return zonedToUtc(raw, value.timeZone, fallbackZone);
  } catch {
    return null;
  }
}

export function normalizeGoogleEvent(
  raw: GoogleEvent,
  providerAccountId: string,
  userTimeZone = 'UTC',
  calendarId: string | null = null
): ExternalCalendarEvent | null {
  if (!raw.id) return null;
  // "Free" events do not block time and must not reduce the day's capacity.
  if (raw.transparency === 'transparent' && raw.status !== 'cancelled') return null;

  const allDay = Boolean(raw.start?.date && !raw.start?.dateTime);
  let start: Date;
  let end: Date;
  if (allDay) {
    const startDate = raw.start?.date as string;
    const endDate = raw.end?.date || new Date(Date.parse(startDate + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10);
    start = localDayBounds(startDate, userTimeZone).startUtc;
    end = localDayBounds(endDate, userTimeZone).startUtc;
  } else {
    const startValue = timedDate(raw.start, userTimeZone);
    const endValue = timedDate(raw.end, userTimeZone);
    if (!startValue || !endValue || endValue.getTime() <= startValue.getTime()) return null;
    start = startValue;
    end = endValue;
  }

  const occurrence = raw.originalStartTime?.dateTime || raw.originalStartTime?.date || '';
  const dedupeKey = raw.iCalUID ? `google:${raw.iCalUID}:${occurrence}` : raw.id;

  return {
    id: raw.id,
    provider: 'google',
    providerAccountId,
    calendarId,
    title: raw.summary?.trim() || '(Untitled event)',
    start: start.toISOString(),
    end: end.toISOString(),
    allDay,
    location: raw.location?.trim() || null,
    description: raw.description?.trim() || null,
    status: raw.status === 'cancelled' ? 'cancelled' : raw.status === 'tentative' ? 'tentative' : 'confirmed',
    sourceUrl: raw.htmlLink || null,
    lastModified: raw.updated || null,
    dedupeKey,
  };
}

export function normalizeGoogleEvents(
  rawEvents: GoogleEvent[],
  providerAccountId: string,
  userTimeZone = 'UTC',
  calendarId: string | null = null
): ExternalCalendarEvent[] {
  return rawEvents
    .map((raw) => normalizeGoogleEvent(raw, providerAccountId, userTimeZone, calendarId))
    .filter((event): event is ExternalCalendarEvent => event !== null);
}
