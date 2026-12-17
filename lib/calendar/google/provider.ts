import type { CalendarProviderAdapter } from '@/lib/calendar/provider';
import type { ExternalCalendarEvent } from '@/lib/calendar/types';
import { refreshGoogleCalendarToken } from '@/lib/calendar/google/oauth';
import { normalizeGoogleCalendars, normalizeGoogleEvents, type GoogleCalendarListEntry, type GoogleEvent } from '@/lib/calendar/google/normalize';

async function googleJson<T>(url: URL, accessToken: string): Promise<T> {
  const response = await fetch(url.toString(), {
    headers: { authorization: 'Bearer ' + accessToken },
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
  });
  if (response.status === 401 || response.status === 403) {
    throw new Error('Google Calendar refused access. Reconnect Google Calendar.');
  }
  if (!response.ok) {
    throw new Error(`Google Calendar request failed (${response.status})`);
  }
  return (await response.json()) as T;
}

export const googleCalendarProvider: CalendarProviderAdapter = {
  provider: 'google',
  authMode: 'oauth',
  window: { daysBack: 1, daysAhead: 30 },

  async refresh(refreshToken) {
    const tokens = await refreshGoogleCalendarToken(refreshToken);
    if (!tokens.access_token) throw new Error('Google returned no access token.');
    return {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token || refreshToken,
      expiresIn: tokens.expires_in ?? null,
    };
  },

  async listCalendars(accessToken) {
    const entries: GoogleCalendarListEntry[] = [];
    let pageToken = '';
    for (let page = 0; page < 5; page += 1) {
      const url = new URL('https://www.googleapis.com/calendar/v3/users/me/calendarList');
      url.searchParams.set('minAccessRole', 'reader');
      url.searchParams.set('maxResults', '250');
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      const payload = await googleJson<{ items?: GoogleCalendarListEntry[]; nextPageToken?: string }>(url, accessToken);
      entries.push(...(payload.items ?? []));
      pageToken = payload.nextPageToken || '';
      if (!pageToken) break;
    }
    return normalizeGoogleCalendars(entries);
  },

  async listEvents({ accessToken, connection, calendar, timeZone, window }) {
    const events: ExternalCalendarEvent[] = [];
    let pageToken = '';
    for (let page = 0; page < 10; page += 1) {
      const url = new URL(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendar.provider_calendar_id)}/events`
      );
      url.searchParams.set('timeMin', window.startUtc);
      url.searchParams.set('timeMax', window.endUtc);
      url.searchParams.set('singleEvents', 'true');
      url.searchParams.set('orderBy', 'startTime');
      url.searchParams.set('maxResults', '250');
      url.searchParams.set('showDeleted', 'false');
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      const payload = await googleJson<{ items?: GoogleEvent[]; nextPageToken?: string }>(url, accessToken);
      events.push(
        ...normalizeGoogleEvents(
          payload.items ?? [],
          connection.provider_account_id,
          timeZone,
          calendar.id
        )
      );
      pageToken = payload.nextPageToken || '';
      if (!pageToken) break;
    }
    return events;
  },
};
