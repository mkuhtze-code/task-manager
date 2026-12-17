/**
 * The calendar provider boundary.
 *
 * The sync core knows only this interface: refresh a token, list calendars,
 * list events. Everything provider-specific lives in an adapter. A feed has
 * authMode 'feed' and needs no token.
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

export interface CalendarWindowOptions {
  daysBack: number;
  daysAhead: number;
}

export interface CalendarProviderAdapter {
  readonly provider: CalendarProvider;
  /** OAuth providers refresh tokens. Feeds read a public URL. */
  readonly authMode?: 'oauth' | 'feed';
  readonly window?: CalendarWindowOptions;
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
