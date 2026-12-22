import { describe, expect, it } from 'vitest';
import {
  buildGoogleCalendarAuthUrl,
  GOOGLE_CALENDAR_CALENDARLIST_READONLY_SCOPE,
  GOOGLE_CALENDAR_EVENTS_READONLY_SCOPE,
  GOOGLE_CALENDAR_SCOPES,
  hasGoogleCalendarReadOnlyScopes,
} from '@/lib/calendar/google/oauth';

describe('Google Calendar OAuth scopes', () => {
  it('requests only read-only Calendar scopes and never the write scope', () => {
    expect(GOOGLE_CALENDAR_SCOPES).toEqual([
      'openid',
      'email',
      GOOGLE_CALENDAR_CALENDARLIST_READONLY_SCOPE,
      GOOGLE_CALENDAR_EVENTS_READONLY_SCOPE,
    ]);
    expect(GOOGLE_CALENDAR_SCOPES).not.toContain('https://www.googleapis.com/auth/calendar.events');
    const url = new URL(buildGoogleCalendarAuthUrl({
      origin: 'https://dokkit.space',
      state: 'state-1',
      codeChallenge: 'challenge-1',
    }));
    const scopes = (url.searchParams.get('scope') || '').split(' ');
    expect(scopes).toContain(GOOGLE_CALENDAR_EVENTS_READONLY_SCOPE);
    expect(scopes).not.toContain('https://www.googleapis.com/auth/calendar.events');
  });

  it('flags old wider-scope grants for reconnect and accepts read-only grants', () => {
    expect(hasGoogleCalendarReadOnlyScopes([
      'openid',
      'email',
      GOOGLE_CALENDAR_CALENDARLIST_READONLY_SCOPE,
      GOOGLE_CALENDAR_EVENTS_READONLY_SCOPE,
    ].join(' '))).toBe(true);
    expect(hasGoogleCalendarReadOnlyScopes(
      'openid email https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/calendar.events'
    )).toBe(false);
    expect(hasGoogleCalendarReadOnlyScopes('openid email')).toBe(false);
    expect(hasGoogleCalendarReadOnlyScopes(null)).toBe(false);
  });
});
