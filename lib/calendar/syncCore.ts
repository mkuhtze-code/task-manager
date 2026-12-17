/**
 * Provider-independent calendar sync.
 *
 * One core runs every provider: rate-limit check, token refresh, calendar
 * discovery, selection, event fetch for selected calendars only, then one
 * replace/reconcile write. The store is injected so a test can prove the whole
 * path against mocked provider data with no network and no database.
 *
 * Recovery rule: a failed sync never deletes cached events. It records the
 * failure on the connection and leaves the last good commitments in place, so
 * Today keeps a truthful day until the next sync succeeds.
 */

import { planCalendarSelection } from '@/lib/calendar/selection';
import { shouldSkipCalendarSync } from '@/lib/calendar/syncPolicy';
import { localDayBounds } from '@/lib/calendar/time';
import type { CalendarProviderAdapter, CalendarWindowOptions } from '@/lib/calendar/provider';
import type {
  CalendarConnectionRow,
  ExternalCalendarRow,
  SyncExternalCalendarInput,
} from '@/lib/calendar/store';
import type {
  CalendarProvider,
  DiscoveredCalendar,
  ExternalCalendarEvent,
  SyncResult,
  SyncWindow,
} from '@/lib/calendar/types';

const SYNC_HORIZON_DAYS = 1;
const TOKEN_REFRESH_LEAD_TIME_MS = 90 * 1000;

export interface CalendarCredentials {
  accessToken: string | null;
  refreshToken: string | null;
}

/** The narrow storage surface the sync core needs. */
export interface CalendarSyncStore {
  getUserTimeZone(userId: string): Promise<string | null>;
  loadCredentials(connection: CalendarConnectionRow): Promise<CalendarCredentials>;
  saveTokens(
    connectionId: string,
    accessToken: string,
    refreshToken: string,
    expiresAt: string | null
  ): Promise<void>;
  listExternalCalendars(connectionId: string): Promise<ExternalCalendarRow[]>;
  syncExternalCalendars(
    connectionId: string,
    userId: string,
    provider: CalendarProvider,
    discovered: SyncExternalCalendarInput[]
  ): Promise<ExternalCalendarRow[]>;
  replaceCalendarEvents(
    connectionId: string,
    userId: string,
    provider: CalendarProvider,
    events: ExternalCalendarEvent[],
    window: SyncWindow
  ): Promise<{ upserted: number; cancelled: number }>;
  updateConnectionSyncStatus(
    connectionId: string,
    status: 'ok' | 'error',
    syncError: string | null,
    lastSyncAt?: string
  ): Promise<void>;
}

export type CalendarSyncOutcome =
  | { status: 'synced'; result: SyncResult }
  | { status: 'skipped'; result: SyncResult }
  | { status: 'failed'; error: string; keptCachedEvents: boolean };

export function computeSyncWindow(
  userTimeZone: string,
  now = new Date(),
  horizon: CalendarWindowOptions = { daysBack: SYNC_HORIZON_DAYS, daysAhead: SYNC_HORIZON_DAYS }
): SyncWindow {
  // Work in local calendar dates so a DST change cannot shift the window.
  const localDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: userTimeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const shift = (date: string, days: number) =>
    new Date(Date.parse(date + 'T12:00:00Z') + days * 86400000).toISOString().slice(0, 10);
  const startRow = localDayBounds(shift(localDate, -horizon.daysBack), userTimeZone, userTimeZone);
  const endRow = localDayBounds(shift(localDate, horizon.daysAhead + 1), userTimeZone, userTimeZone);
  return {
    startUtc: startRow.startUtc.toISOString(),
    endUtc: endRow.endUtc.toISOString(),
  };
}

export function safeErrorMessage(error: unknown): string {
  const message =
    error instanceof Error ? error.message.split('\n')[0] : String(error);
  return message.slice(0, 300);
}

/**
 * Returns a usable access token. A stored token that is still in date is used
 * as is; an expired (or nearly expired) one is refreshed once and saved, so the
 * next sync does not refresh again.
 */
export async function resolveAccessToken(input: {
  connection: CalendarConnectionRow;
  adapter: CalendarProviderAdapter;
  store: CalendarSyncStore;
  now?: number;
}): Promise<string> {
  if (input.adapter.authMode === 'feed') return '';
  const nowMs = input.now ?? Date.now();
  const credentials = await input.store.loadCredentials(input.connection);
  const expiresAt = input.connection.expires_at
    ? new Date(input.connection.expires_at).getTime()
    : 0;

  if (credentials.accessToken && expiresAt - TOKEN_REFRESH_LEAD_TIME_MS > nowMs) {
    return credentials.accessToken;
  }
  if (!credentials.refreshToken) {
    throw new Error('Connection has no refresh token');
  }

  const refreshed = await input.adapter.refresh(credentials.refreshToken);
  const expiresAtIso = refreshed.expiresIn
    ? new Date(nowMs + refreshed.expiresIn * 1000).toISOString()
    : null;
  await input.store.saveTokens(
    input.connection.id,
    refreshed.accessToken,
    refreshed.refreshToken,
    expiresAtIso
  );
  return refreshed.accessToken;
}

/**
 * Persists the discovered calendars with their selection. A calendar the user
 * has never chosen starts unselected unless it is the account default, so a new
 * shared calendar never silently takes work time.
 */
export async function planAndPersistCalendars(input: {
  connection: CalendarConnectionRow;
  provider: CalendarProvider;
  store: CalendarSyncStore;
  discovered: DiscoveredCalendar[];
}): Promise<ExternalCalendarRow[]> {
  const existing = await input.store.listExternalCalendars(input.connection.id);
  const plan = planCalendarSelection(input.discovered, existing);
  const selectedById = new Map(
    plan.map((entry) => [entry.providerCalendarId, entry.selected])
  );
  return input.store.syncExternalCalendars(
    input.connection.id,
    input.connection.user_id,
    input.provider,
    input.discovered.map((calendar) => ({
      providerCalendarId: calendar.providerCalendarId,
      name: calendar.name,
      isDefault: calendar.isDefault,
      selected: selectedById.get(calendar.providerCalendarId) ?? false,
    }))
  );
}

export async function runCalendarSync(input: {
  connection: CalendarConnectionRow;
  adapter: CalendarProviderAdapter;
  store: CalendarSyncStore;
  now?: number;
  force?: boolean;
}): Promise<CalendarSyncOutcome> {
  const { connection, adapter, store } = input;
  const nowMs = input.now ?? Date.now();

  if (adapter.provider !== connection.provider) {
    return {
      status: 'failed',
      error: `Calendar provider mismatch: ${connection.provider} connection, ${adapter.provider} adapter`,
      keptCachedEvents: true,
    };
  }

  if (shouldSkipCalendarSync(connection.last_sync_at, nowMs, input.force)) {
    return {
      status: 'skipped',
      result: {
        connectionId: connection.id,
        eventsUpserted: 0,
        eventsCancelled: 0,
        fetchedAt: connection.last_sync_at ?? new Date(nowMs).toISOString(),
      },
    };
  }

  try {
    const timeZone = (await store.getUserTimeZone(connection.user_id)) || 'UTC';
    const window = computeSyncWindow(timeZone, new Date(nowMs), adapter.window);
    const accessToken = await resolveAccessToken({
      connection,
      adapter,
      store,
      now: nowMs,
    });

    const discovered = await adapter.listCalendars(accessToken);
    const calendars = await planAndPersistCalendars({
      connection,
      provider: adapter.provider,
      store,
      discovered,
    });

    // Only selected calendars are fetched. A deselected calendar never
    // contributes a commitment; its cached rows reconcile to cancelled below.
    const events: ExternalCalendarEvent[] = [];
    for (const calendar of calendars.filter((row) => row.selected)) {
      events.push(
        ...(await adapter.listEvents({
          accessToken,
          connection,
          calendar,
          timeZone,
          window,
        }))
      );
    }

    // One invitation can appear in two selected calendars. Keep the first copy
    // by provider-stable key so it never blocks the day twice.
    const seen = new Set<string>();
    const uniqueEvents = events.filter((event) => {
      const key = event.dedupeKey ?? event.id;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    const result = await store.replaceCalendarEvents(
      connection.id,
      connection.user_id,
      adapter.provider,
      uniqueEvents,
      window
    );

    const fetchedAt = new Date(nowMs).toISOString();
    await store.updateConnectionSyncStatus(connection.id, 'ok', null, fetchedAt);
    return {
      status: 'synced',
      result: {
        connectionId: connection.id,
        eventsUpserted: result.upserted,
        eventsCancelled: result.cancelled,
        fetchedAt,
      },
    };
  } catch (error) {
    const message = safeErrorMessage(error);
    try {
      await store.updateConnectionSyncStatus(connection.id, 'error', message);
    } catch {
      // The sync failure is the fact that matters; a second storage failure
      // must not replace it with a different error.
    }
    return { status: 'failed', error: message, keptCachedEvents: true };
  }
}
