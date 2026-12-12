/**
 * The calendar provider boundary.
 *
 * The sync core knows only this interface: refresh a token, list calendars,
 * list events. Everything provider-specific — Graph URLs, field names, time
 * strings — lives in an adapter behind it (`lib/calendar/microsoft/provider`).
 * A new provider is a new adapter, not a new sync path.
 */

import type { CalendarConnectionRow, ExternalCalendarRow } from '@/lib/calendar/store';
import type {
  CalendarProvider,
  DiscoveredCalendar,
  ExternalCalendarEvent,
  SyncWindow,
} from '@/lib/calendar/types';

export interface ProviderTokenSet {
  accessToken: string;
  refreshToken: string;
  /** Seconds until the access token expires; null when the provider omits it. */
  expiresIn: number | null;
}

export interface CalendarProviderAdapter {
  readonly provider: CalendarProvider;
  refresh(refreshToken: string): Promise<ProviderTokenSet>;
  listCalendars(accessToken: string): Promise<DiscoveredCalendar[]>;
  listEvents(input: {
    accessToken: string;
    connection: CalendarConnectionRow;
    calendar: ExternalCalendarRow;
    timeZone: string;
    window: SyncWindow;
  }): Promise<ExternalCalendarEvent[]>;
}
