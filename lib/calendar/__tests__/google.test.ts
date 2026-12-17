import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  normalizeGoogleCalendars,
  normalizeGoogleEvents,
  type GoogleEvent,
} from '@/lib/calendar/google/normalize';
import { googleCalendarProvider } from '@/lib/calendar/google/provider';
import { googleEventIdForMeeting } from '@/lib/calendar/meetingLogic';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Google Calendar normalising', () => {
  it('keeps the default calendar flag and stable calendar id', () => {
    expect(
      normalizeGoogleCalendars([
        { id: 'owner@example.com', summary: 'Owner', primary: true },
        { id: 'team', summaryOverride: 'Build team' },
        { id: 'deleted', summary: 'Gone', deleted: true },
      ])
    ).toEqual([
      { providerCalendarId: 'owner@example.com', name: 'Owner', isDefault: true },
      { providerCalendarId: 'team', name: 'Build team', isDefault: false },
    ]);
  });

  it('normalises timed, all-day, cancelled and free events', () => {
    const raw: GoogleEvent[] = [
      {
        id: 'timed',
        iCalUID: 'invite-1@google.com',
        summary: 'Site visit',
        start: { dateTime: '2026-12-17T10:00:00Z' },
        end: { dateTime: '2026-12-17T11:00:00Z' },
        location: '14 King Street',
        updated: '2026-12-16T08:00:00Z',
      },
      {
        id: 'all-day',
        summary: 'Holiday',
        start: { date: '2026-12-18' },
        end: { date: '2026-12-19' },
        iCalUID: 'holiday@google.com',
      },
      { id: 'free', summary: 'Focus marker', start: { dateTime: '2026-12-17T12:00:00Z' }, end: { dateTime: '2026-12-17T13:00:00Z' }, transparency: 'transparent' },
      { id: 'cancelled', summary: 'Called off', status: 'cancelled', start: { dateTime: '2026-12-17T14:00:00Z' }, end: { dateTime: '2026-12-17T15:00:00Z' } },
    ];
    const events = normalizeGoogleEvents(raw, 'google-1', 'Europe/London', 'cal-row-1');

    expect(events.map((event) => event.id)).toEqual(['timed', 'all-day', 'cancelled']);
    expect(events[0]).toMatchObject({
      title: 'Site visit',
      location: '14 King Street',
      status: 'confirmed',
      calendarId: 'cal-row-1',
      dedupeKey: 'google:invite-1@google.com:',
    });
    expect(events[1]).toMatchObject({ allDay: true, start: '2026-12-18T00:00:00.000Z', end: '2026-12-19T00:00:00.000Z' });
    expect(events[2].status).toBe('cancelled');
  });

  it('gives two copies of one invitation in different calendars the same dedupe key', () => {
    const copy = (id: string): GoogleEvent => ({
      id,
      iCalUID: 'shared@google.com',
      summary: 'Shared call',
      start: { dateTime: '2026-12-17T10:00:00Z' },
      end: { dateTime: '2026-12-17T11:00:00Z' },
    });
    const [first] = normalizeGoogleEvents([copy('a')], 'g', 'UTC', 'work');
    const [second] = normalizeGoogleEvents([copy('b')], 'g', 'UTC', 'personal');
    expect(first.dedupeKey).toBe(second.dedupeKey);
  });

  it('derives a stable Google event id from a meeting id', () => {
    const meetingId = '123e4567-e89b-12d3-a456-426614174000';
    expect(googleEventIdForMeeting(meetingId)).toBe('123e4567e89b12d3a456426614174000');
    expect(googleEventIdForMeeting(meetingId)).toBe(googleEventIdForMeeting(meetingId));
  });
});

describe('Google provider', () => {
  it('refreshes an expired token and reads selected calendar events with pagination', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url.includes('oauth2.googleapis.com/token')) {
          return new Response(JSON.stringify({ access_token: 'fresh', refresh_token: 'r2', expires_in: 3600 }), { status: 200 });
        }
        if (url.includes('/events?')) {
          if (url.includes('pageToken=next')) {
            return new Response(JSON.stringify({ items: [{ id: 'e2', summary: 'Second', start: { dateTime: '2026-12-17T11:00:00Z' }, end: { dateTime: '2026-12-17T12:00:00Z' } }] }), { status: 200 });
          }
          return new Response(JSON.stringify({
            items: [{ id: 'e1', summary: 'First', start: { dateTime: '2026-12-17T09:00:00Z' }, end: { dateTime: '2026-12-17T10:00:00Z' } }],
            nextPageToken: 'next',
          }), { status: 200 });
        }
        return new Response('{}', { status: 404 });
      })
    );

    const refreshed = await googleCalendarProvider.refresh('r1');
    expect(refreshed).toEqual({ accessToken: 'fresh', refreshToken: 'r2', expiresIn: 3600 });

    const events = await googleCalendarProvider.listEvents({
      accessToken: 'fresh',
      connection: { provider_account_id: 'google-1' } as never,
      calendar: { id: 'cal-row', provider_calendar_id: 'owner@example.com' } as never,
      timeZone: 'Europe/London',
      window: { startUtc: '2026-12-16T00:00:00.000Z', endUtc: '2026-12-19T00:00:00.000Z' },
    });

    expect(events.map((event) => event.title)).toEqual(['First', 'Second']);
    expect(calls.filter((url) => url.includes('/events?')).every((url) => url.includes('singleEvents=true'))).toBe(true);
    expect(calls.some((url) => url.includes('pageToken=next'))).toBe(true);
  });

  it('turns a refused Google request into a reconnect message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('denied', { status: 401 })));
    await expect(googleCalendarProvider.listCalendars('expired')).rejects.toThrow('Reconnect Google Calendar');
  });
});
