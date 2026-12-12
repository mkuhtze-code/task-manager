/**
 * Microsoft Graph adapter for the calendar sync core.
 *
 * This is the only module that knows how Microsoft names its fields. It reads
 * Graph data and returns the provider-independent shapes, so the sync core and
 * the selection policy never import Microsoft code.
 */

import {
  fetchCalendarEvents,
  fetchCalendars,
  refreshAccessToken,
} from '@/lib/microsoftGraph';
import { normalizeMicrosoftCalendars } from '@/lib/calendar/microsoft/calendars';
import { normalizeMicrosoftEvents } from '@/lib/calendar/microsoft/normalize';
import type { CalendarProviderAdapter } from '@/lib/calendar/provider';

export const microsoftCalendarProvider: CalendarProviderAdapter = {
  provider: 'microsoft',

  async refresh(refreshToken) {
    const tokens = await refreshAccessToken(refreshToken);
    if (!tokens.access_token) {
      throw new Error('Token refresh returned no access token');
    }
    return {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token || refreshToken,
      expiresIn: tokens.expires_in ?? null,
    };
  },

  async listCalendars(accessToken) {
    return normalizeMicrosoftCalendars(await fetchCalendars(accessToken));
  },

  async listEvents({ accessToken, connection, calendar, timeZone, window }) {
    const raw = await fetchCalendarEvents(
      accessToken,
      calendar.provider_calendar_id,
      new Date(window.startUtc),
      new Date(window.endUtc)
    );
    return normalizeMicrosoftEvents(
      raw,
      connection.provider_account_id,
      timeZone,
      calendar.id
    );
  },
};
