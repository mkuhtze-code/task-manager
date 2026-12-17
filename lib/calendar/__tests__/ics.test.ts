import { describe, expect, it, vi } from 'vitest';
import {
  fetchIcsText,
  isPrivateAddress,
  parseIcsCalendar,
  validateFeedUrl,
} from '@/lib/calendar/ics/ics';

const WINDOW = {
  timeZone: 'UTC',
  windowStart: new Date('2026-12-14T00:00:00Z'),
  windowEnd: new Date('2026-12-22T00:00:00Z'),
  providerAccountId: 'feed-1',
  calendarId: 'cal-1',
};

function calendar(body: string): string {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Test//EN', body, 'END:VCALENDAR'].join('\r\n');
}

describe('calendar feed safety', () => {
  it('accepts only public HTTPS addresses', () => {
    expect(validateFeedUrl('https://calendar.example.com/team.ics').hostname).toBe('calendar.example.com');
    expect(() => validateFeedUrl('http://calendar.example.com/team.ics')).toThrow('HTTPS');
    expect(() => validateFeedUrl('https://user:pass@calendar.example.com/team.ics')).toThrow('user name');
    expect(() => validateFeedUrl('https://127.0.0.1/team.ics')).toThrow('not a public');
    expect(() => validateFeedUrl('https://192.168.1.5/team.ics')).toThrow('not a public');
    expect(() => validateFeedUrl('https://localhost/team.ics')).toThrow('not a public');
  });

  it('recognises private IPv4 and IPv6 addresses', () => {
    for (const address of ['10.0.0.1', '127.0.0.1', '169.254.1.1', '172.20.0.1', '192.168.1.1', '::1', 'fd00::1', 'fe80::1']) {
      expect(isPrivateAddress(address)).toBe(true);
    }
    expect(isPrivateAddress('8.8.8.8')).toBe(false);
    expect(isPrivateAddress('2001:4860:4860::8888')).toBe(false);
  });

  it('blocks a hostname that resolves to a private address before fetching', async () => {
    const fetchImpl = vi.fn();
    await expect(
      fetchIcsText('https://calendar.example.com/team.ics', {
        fetchImpl: fetchImpl as unknown as typeof fetch,
        lookup: (async () => [{ address: '10.0.0.4', family: 4 }]) as never,
      })
    ).rejects.toThrow('not a public');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('follows a safe redirect and rejects a redirect to a private host', async () => {
    const safeFetch = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: '/next.ics' } }))
      .mockResolvedValueOnce(new Response(calendar('BEGIN:VEVENT\r\nUID:1\r\nDTSTART:20261217T100000Z\r\nDTEND:20261217T110000Z\r\nSUMMARY:Call\r\nEND:VEVENT'), { status: 200 }));
    const text = await fetchIcsText('https://calendar.example.com/feed.ics', {
      fetchImpl: safeFetch as unknown as typeof fetch,
      lookup: (async () => [{ address: '8.8.8.8', family: 4 }]) as never,
    });
    expect(text).toContain('BEGIN:VEVENT');

    const unsafeFetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'https://127.0.0.1/private.ics' } }));
    await expect(
      fetchIcsText('https://calendar.example.com/feed.ics', {
        fetchImpl: unsafeFetch as unknown as typeof fetch,
        lookup: (async () => [{ address: '8.8.8.8', family: 4 }]) as never,
      })
    ).rejects.toThrow('not a public');
  });
});

describe('ICS parsing', () => {
  it('imports a timed event, an all-day event and a cancelled event', () => {
    const parsed = parseIcsCalendar({
      ...WINDOW,
      text: calendar([
        'BEGIN:VEVENT',
        'UID:timed-1',
        'DTSTART:20261217T100000Z',
        'DTEND:20261217T110000Z',
        'SUMMARY:Supplier call',
        'LOCATION:Site office',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'UID:day-1',
        'DTSTART;VALUE=DATE:20261218',
        'DTEND;VALUE=DATE:20261219',
        'SUMMARY:Holiday',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'UID:cancelled-1',
        'DTSTART:20261217T130000Z',
        'DTEND:20261217T140000Z',
        'STATUS:CANCELLED',
        'SUMMARY:Cancelled visit',
        'END:VEVENT',
      ].join('\r\n')),
    });
    expect(parsed.skipped).toBe(0);
    expect(parsed.events.map((event) => event.title)).toEqual(['Supplier call', 'Holiday', 'Cancelled visit']);
    expect(parsed.events[0]).toMatchObject({ start: '2026-12-17T10:00:00.000Z', end: '2026-12-17T11:00:00.000Z', location: 'Site office' });
    expect(parsed.events[1]).toMatchObject({ allDay: true, start: '2026-12-18T00:00:00.000Z', end: '2026-12-19T00:00:00.000Z' });
    expect(parsed.events[2].status).toBe('cancelled');
  });

  it('expands a weekly repeat, skips an excluded date and uses split lines', () => {
    const parsed = parseIcsCalendar({
      ...WINDOW,
      text: calendar([
        'BEGIN:VEVENT',
        'UID:weekly-1',
        'DTSTART:20261214T090000Z',
        'DTEND:20261214T100000Z',
        'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=5',
        'EXDATE:20261216T090000Z',
        'SUMMARY:Stand-up',
        'END:VEVENT',
      ].join('\r\n')),
    });
    expect(parsed.events.map((event) => event.start)).toEqual([
      '2026-12-14T09:00:00.000Z',
      '2026-12-21T09:00:00.000Z',
    ]);
    expect(parsed.events.every((event) => event.end === new Date(Date.parse(event.start) + 3600000).toISOString())).toBe(true);
  });

  it('uses a recurrence override instead of the original occurrence', () => {
    const parsed = parseIcsCalendar({
      ...WINDOW,
      text: calendar([
        'BEGIN:VEVENT',
        'UID:series-1',
        'DTSTART:20261215T090000Z',
        'DTEND:20261215T100000Z',
        'RRULE:FREQ=DAILY;COUNT=3',
        'SUMMARY:Daily check',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'UID:series-1',
        'RECURRENCE-ID:20261216T090000Z',
        'DTSTART:20261216T140000Z',
        'DTEND:20261216T150000Z',
        'SUMMARY:Daily check moved',
        'END:VEVENT',
      ].join('\r\n')),
    });
    expect(parsed.events.map((event) => `${event.title}@${event.start}`)).toEqual([
      'Daily check@2026-12-15T09:00:00.000Z',
      'Daily check@2026-12-17T09:00:00.000Z',
      'Daily check moved@2026-12-16T14:00:00.000Z',
    ]);
  });

  it('reports an unsupported yearly repeat and does not partly import it', () => {
    const parsed = parseIcsCalendar({
      ...WINDOW,
      text: calendar([
        'BEGIN:VEVENT',
        'UID:yearly-1',
        'DTSTART:20261217T090000Z',
        'DTEND:20261217T100000Z',
        'RRULE:FREQ=YEARLY',
        'SUMMARY:Annual check',
        'END:VEVENT',
      ].join('\r\n')),
    });
    expect(parsed.events).toEqual([]);
    expect(parsed.skipped).toBe(1);
  });
});
