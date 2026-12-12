import { afterEach, describe, expect, it, vi } from 'vitest';
import { runCalendarSync, type CalendarSyncStore } from '../syncCore';
import { microsoftCalendarProvider } from '../microsoft/provider';
import { describeCalendarSync } from '../recovery';
import { buildDayLens } from '../lens';
import type { CalendarProviderAdapter } from '../provider';
import type { CalendarConnectionRow, ExternalCalendarRow } from '../store';
import type {
  CalendarProvider,
  DiscoveredCalendar,
  ExternalCalendarEvent,
} from '../types';

const DAY = '2026-03-02';
const NOW = new Date(2026, 2, 2, 9, 0, 0).getTime();

function localIso(hour: number, minute = 0): string {
  return new Date(2026, 2, 2, hour, minute).toISOString();
}

interface StoredEvent extends ExternalCalendarEvent {
  recordId: string;
}

function providerEvent(
  id: string,
  title: string,
  start: string,
  end: string,
  provider: CalendarProvider = 'microsoft',
  calendarId = 'cal-work'
): ExternalCalendarEvent {
  return {
    id,
    provider,
    providerAccountId: 'acct-1',
    calendarId,
    title,
    start,
    end,
    allDay: false,
    location: null,
    description: null,
    status: 'confirmed',
    sourceUrl: null,
    lastModified: null,
  };
}

/**
 * In-memory store that behaves like the Supabase one for this window: calendars
 * keep their selection, events upsert by provider event id, and rows that are no
 * longer returned inside the window reconcile to cancelled.
 */
function makeStore(
  overrides: Partial<CalendarConnectionRow> = {},
  timeZone = 'Europe/London'
) {
  const connection: CalendarConnectionRow = {
    id: 'conn-1',
    user_id: 'user-1',
    provider: 'microsoft',
    connected_email: 'owner@dokkit.test',
    provider_account_id: 'acct-1',
    access_token: 'stored-access',
    refresh_token: 'stored-refresh',
    expires_at: new Date(NOW + 3_600_000).toISOString(),
    scopes: null,
    last_sync_at: null,
    sync_status: 'ok',
    sync_error: null,
    ...overrides,
  };

  const calendars: ExternalCalendarRow[] = [];
  const events: StoredEvent[] = [];
  const state = {
    replaceCalls: 0,
    savedTokens: [] as Array<{
      accessToken: string;
      refreshToken: string;
      expiresAt: string | null;
    }>,
    statusWrites: [] as Array<{
      status: 'ok' | 'error';
      error: string | null;
      lastSyncAt?: string;
    }>,
  };

  const store: CalendarSyncStore = {
    async getUserTimeZone() {
      return timeZone;
    },
    async loadCredentials() {
      return {
        accessToken: connection.access_token,
        refreshToken: connection.refresh_token,
      };
    },
    async saveTokens(_connectionId, accessToken, refreshToken, expiresAt) {
      connection.access_token = accessToken;
      connection.refresh_token = refreshToken;
      connection.expires_at = expiresAt;
      state.savedTokens.push({ accessToken, refreshToken, expiresAt });
    },
    async listExternalCalendars() {
      return calendars.map((row) => ({ ...row }));
    },
    async syncExternalCalendars(connectionId, userId, provider, discovered) {
      for (const calendar of discovered) {
        const existing = calendars.find(
          (row) => row.provider_calendar_id === calendar.providerCalendarId
        );
        if (existing) {
          existing.name = calendar.name;
          existing.is_default = calendar.isDefault;
          existing.selected = calendar.selected;
          continue;
        }
        calendars.push({
          id: `cal-${calendar.providerCalendarId}`,
          connection_id: connectionId,
          user_id: userId,
          provider,
          provider_calendar_id: calendar.providerCalendarId,
          name: calendar.name,
          is_default: calendar.isDefault,
          selected: calendar.selected,
        });
      }
      return calendars.map((row) => ({ ...row }));
    },
    async replaceCalendarEvents(_connectionId, _userId, _provider, next, window) {
      state.replaceCalls += 1;
      for (const event of next) {
        const existing = events.find((row) => row.id === event.id);
        if (existing) {
          Object.assign(existing, event);
        } else {
          events.push({ ...event, recordId: `event-${event.id}` });
        }
      }
      let cancelled = 0;
      for (const row of events) {
        if (row.status === 'cancelled') continue;
        const overlaps =
          Date.parse(row.end) > Date.parse(window.startUtc) &&
          Date.parse(row.start) < Date.parse(window.endUtc);
        if (!overlaps) continue;
        if (!next.some((event) => event.id === row.id)) {
          row.status = 'cancelled';
          cancelled += 1;
        }
      }
      return { upserted: next.length, cancelled };
    },
    async updateConnectionSyncStatus(_connectionId, status, error, lastSyncAt) {
      connection.sync_status = status;
      connection.sync_error = error;
      if (lastSyncAt) connection.last_sync_at = lastSyncAt;
      state.statusWrites.push({ status, error, lastSyncAt });
    },
  };

  return { connection, store, calendars, events, state };
}

/** Reads the day the way the lens and Today do, from what the sync stored. */
function lensFor(storeEvents: StoredEvent[]) {
  return buildDayLens({
    date: DAY,
    events: storeEvents.map((row) => ({
      id: row.recordId,
      title: row.title,
      start_at: row.start,
      end_at: row.end,
      all_day: row.all_day,
      location: row.location,
      status: row.status,
    })),
    meetings: [],
    workStartMins: 8 * 60,
    workEndMins: 16 * 60,
  });
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function graphEvent(id: string, subject: string, start: string, end: string) {
  return {
    id,
    subject,
    start: { dateTime: start, timeZone: 'UTC' },
    end: { dateTime: end, timeZone: 'UTC' },
    isAllDayEvent: false,
    isCancelled: false,
    showAs: 'busy',
  };
}

/**
 * Answers the Microsoft endpoints the adapter calls with fixed data. This is
 * the mocked provider: no network, no account, no tokens.
 */
function stubMicrosoftGraph(fixtures: {
  calendars: Array<Record<string, unknown>>;
  eventsByCalendar: Record<string, Array<Record<string, unknown>>>;
}) {
  const calls: string[] = [];
  const mock = vi.fn(async (input: RequestInfo | URL) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    calls.push(url);

    if (url.includes('/oauth2/v2.0/token')) {
      return jsonResponse({
        access_token: 'fresh-access',
        refresh_token: 'fresh-refresh',
        expires_in: 3600,
      });
    }
    const calendarView = /\/me\/calendars\/([^/]+)\/calendarview/.exec(url);
    if (calendarView) {
      const id = decodeURIComponent(calendarView[1]);
      return jsonResponse({ value: fixtures.eventsByCalendar[id] ?? [] });
    }
    if (url.includes('/me/calendars')) {
      return jsonResponse({ value: fixtures.calendars });
    }
    return new Response('not found', { status: 404 });
  });
  vi.stubGlobal('fetch', mock);
  return calls;
}

type FakeAdapter = CalendarProviderAdapter & {
  fail: boolean;
  events: ExternalCalendarEvent[];
  calendarCalls: number;
  eventCalls: string[];
  refreshes: number;
};

function createAdapter(provider: CalendarProvider = 'microsoft'): FakeAdapter {
  let adapter: FakeAdapter;
  adapter = {
    provider,
    fail: false,
    events: [],
    calendarCalls: 0,
    eventCalls: [],
    refreshes: 0,
    async refresh(refreshToken) {
      adapter.refreshes += 1;
      return {
        accessToken: 'fake-fresh-access',
        refreshToken,
        expiresIn: 3600,
      };
    },
    async listCalendars() {
      adapter.calendarCalls += 1;
      const discovered: DiscoveredCalendar[] = [
        { providerCalendarId: 'work', name: 'Work', isDefault: true },
        { providerCalendarId: 'birthdays', name: 'Birthdays', isDefault: false },
      ];
      return discovered;
    },
    async listEvents({ calendar }) {
      adapter.eventCalls.push(calendar.provider_calendar_id);
      if (adapter.fail) throw new Error('Calendar view failed with 503');
      return adapter.events.filter(
        (event) =>
          !event.calendarId || event.calendarId === calendar.id
      );
    },
  };
  return adapter;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('mocked Microsoft sync through the provider-independent core', () => {
  it('stores only the default calendar’s events and counts them once', async () => {
    const calls = stubMicrosoftGraph({
      calendars: [
        { id: 'work', name: 'Work', isDefaultCalendar: true },
        { id: 'birthdays', name: 'Birthdays', isDefaultCalendar: false },
      ],
      eventsByCalendar: {
        work: [
          graphEvent('e1', 'Supplier call', localIso(10), localIso(11)),
        ],
        birthdays: [
          graphEvent('b1', 'Ada birthday', localIso(9), localIso(9, 30)),
        ],
      },
    });
    const { connection, store, calendars, events } = makeStore();

    const outcome = await runCalendarSync({
      connection,
      adapter: microsoftCalendarProvider,
      store,
      now: NOW,
    });

    expect(outcome.status).toBe('synced');
    // The stored token is in date, so no refresh call was needed.
    expect(calls.some((url) => url.includes('/oauth2/v2.0/token'))).toBe(false);
    expect(calendars.map((row) => [row.name, row.selected])).toEqual([
      ['Work', true],
      ['Birthdays', false],
    ]);
    // Only the selected calendar was fetched.
    expect(calls.some((url) => url.includes('/me/calendars/work/calendarview'))).toBe(
      true
    );
    expect(
      calls.some((url) => url.includes('/me/calendars/birthdays/calendarview'))
    ).toBe(false);
    expect(events.map((row) => row.title)).toEqual(['Supplier call']);

    const lens = lensFor(events);
    expect(lens.blockedMins).toBe(60);
    expect(lens.availableMins).toBe(420);
    expect(lens.items).toHaveLength(1);
  });

  it('a selection change changes what the day counts', async () => {
    const calls = stubMicrosoftGraph({
      calendars: [
        { id: 'work', name: 'Work', isDefaultCalendar: true },
        { id: 'birthdays', name: 'Birthdays', isDefaultCalendar: false },
      ],
      eventsByCalendar: {
        work: [graphEvent('e1', 'Supplier call', localIso(10), localIso(11))],
        birthdays: [
          graphEvent('b1', 'Ada birthday', localIso(9), localIso(9, 30)),
        ],
      },
    });
    const { connection, store, calendars, events } = makeStore();

    await runCalendarSync({
      connection,
      adapter: microsoftCalendarProvider,
      store,
      now: NOW,
    });
    expect(lensFor(events).blockedMins).toBe(60);

    // The user selects the birthday calendar; the saved choice is read by the
    // next sync, which now fetches and counts it.
    calendars.find((row) => row.name === 'Birthdays')!.selected = true;
    await runCalendarSync({
      connection,
      adapter: microsoftCalendarProvider,
      store,
      now: NOW + 60_000,
      force: true,
    });
    expect(
      calls.some((url) => url.includes('/me/calendars/birthdays/calendarview'))
    ).toBe(true);
    expect(lensFor(events).blockedMins).toBe(90);

    // Deselecting stops counting it without waiting for a client reload.
    calendars.find((row) => row.name === 'Birthdays')!.selected = false;
    const removed = await runCalendarSync({
      connection,
      adapter: microsoftCalendarProvider,
      store,
      now: NOW + 120_000,
      force: true,
    });
    expect(removed.status).toBe('synced');
    expect(lensFor(events).blockedMins).toBe(60);
    expect(events.find((row) => row.id === 'b1')?.status).toBe('cancelled');
  });
});

describe('sync recovery', () => {
  it('keeps cached commitments when a sync fails, then recovers', async () => {
    const { connection, store, events, state } = makeStore();
    const adapter = createAdapter();
    adapter.events = [
      providerEvent('e1', 'Supplier call', localIso(10), localIso(11)),
    ];

    const synced = await runCalendarSync({
      connection,
      adapter,
      store,
      now: NOW,
    });
    expect(synced.status).toBe('synced');
    expect(lensFor(events).blockedMins).toBe(60);
    expect(state.replaceCalls).toBe(1);
    const lastGoodSync = connection.last_sync_at;

    // Forced failure: the provider refuses. Nothing cached is deleted.
    adapter.fail = true;
    const failed = await runCalendarSync({
      connection,
      adapter,
      store,
      now: NOW + 60_000,
      force: true,
    });
    expect(failed).toEqual({
      status: 'failed',
      error: 'Calendar view failed with 503',
      keptCachedEvents: true,
    });
    expect(connection.sync_status).toBe('error');
    expect(connection.sync_error).toBe('Calendar view failed with 503');
    expect(connection.last_sync_at).toBe(lastGoodSync);
    expect(state.replaceCalls).toBe(1);
    expect(events).toHaveLength(1);
    expect(lensFor(events).blockedMins).toBe(60);

    // Recovery: the next sync succeeds and clears the failure.
    adapter.fail = false;
    adapter.events = [
      providerEvent('e1', 'Supplier call', localIso(10), localIso(11)),
      providerEvent('e2', 'Site visit', localIso(14), localIso(15)),
    ];
    const recovered = await runCalendarSync({
      connection,
      adapter,
      store,
      now: NOW + 120_000,
      force: true,
    });
    expect(recovered.status).toBe('synced');
    expect(connection.sync_status).toBe('ok');
    expect(connection.sync_error).toBeNull();
    expect(connection.last_sync_at).not.toBe(lastGoodSync);
    expect(lensFor(events).blockedMins).toBe(120);
  });

  it('refreshes an expired token once and saves it', async () => {
    const { connection, store, state } = makeStore({
      expires_at: new Date(NOW - 60_000).toISOString(),
    });
    const adapter = createAdapter();

    await runCalendarSync({ connection, adapter, store, now: NOW });
    expect(adapter.refreshes).toBe(1);
    expect(state.savedTokens).toHaveLength(1);
    expect(connection.access_token).toBe('fake-fresh-access');
    expect(connection.expires_at).toBe(new Date(NOW + 3_600_000).toISOString());

    await runCalendarSync({
      connection,
      adapter,
      store,
      now: NOW + 60_000,
      force: true,
    });
    expect(adapter.refreshes).toBe(1);
  });

  it('skips a background sync inside the rate limit', async () => {
    const { connection, store } = makeStore({
      last_sync_at: new Date(NOW - 60_000).toISOString(),
    });
    const adapter = createAdapter();

    const outcome = await runCalendarSync({
      connection,
      adapter,
      store,
      now: NOW,
    });

    expect(outcome.status).toBe('skipped');
    expect(adapter.calendarCalls).toBe(0);
    expect(adapter.eventCalls).toEqual([]);
  });
});

describe('provider independence', () => {
  it('syncs another provider through the same core', async () => {
    const { connection, store, calendars, events } = makeStore({
      provider: 'google',
      provider_account_id: 'google-1',
      access_token: 'google-access',
      refresh_token: 'google-refresh',
    });
    const adapter = createAdapter('google');
    adapter.events = [
      providerEvent(
        'g1',
        'Site visit',
        localIso(11),
        localIso(12),
        'google',
        'cal-work'
      ),
    ];

    const outcome = await runCalendarSync({
      connection,
      adapter,
      store,
      now: NOW,
    });

    expect(outcome.status).toBe('synced');
    expect(calendars.every((row) => row.provider === 'google')).toBe(true);
    expect(events).toHaveLength(1);
    expect(lensFor(events).blockedMins).toBe(60);
  });

  it('refuses to write a connection with the wrong adapter', async () => {
    const { connection, store, events, state } = makeStore();
    const adapter = createAdapter('google');

    const outcome = await runCalendarSync({
      connection,
      adapter,
      store,
      now: NOW,
    });

    expect(outcome.status).toBe('failed');
    expect(outcome.status === 'failed' && outcome.error).toContain(
      'provider mismatch'
    );
    expect(state.replaceCalls).toBe(0);
    expect(events).toHaveLength(0);
  });
});

describe('describeCalendarSync — one truthful state', () => {
  it('reports a failure with its cause and offers retry', () => {
    const summary = describeCalendarSync(
      {
        syncStatus: 'error',
        syncError: 'Calendar view failed with 503',
        lastSyncAt: new Date(NOW - 60_000).toISOString(),
      },
      NOW
    );
    expect(summary).toEqual({
      state: 'failed',
      label: 'Last sync failed',
      detail: 'Calendar view failed with 503',
      canRetry: true,
    });
  });

  it('reports a connection that never synced', () => {
    const summary = describeCalendarSync(
      { syncStatus: 'ok', syncError: null, lastSyncAt: null },
      NOW
    );
    expect(summary.state).toBe('never_synced');
    expect(summary.canRetry).toBe(true);
  });

  it('reports a behind connection and a fresh one', () => {
    const stale = describeCalendarSync(
      {
        syncStatus: 'ok',
        syncError: null,
        lastSyncAt: new Date(NOW - 8 * 3_600_000).toISOString(),
      },
      NOW
    );
    expect(stale.state).toBe('stale');
    expect(stale.detail).toContain('8 h ago');

    const fresh = describeCalendarSync(
      {
        syncStatus: 'ok',
        syncError: null,
        lastSyncAt: new Date(NOW - 5 * 60_000).toISOString(),
      },
      NOW
    );
    expect(fresh.state).toBe('synced');
    expect(fresh.canRetry).toBe(false);
    expect(fresh.detail).toBe('Last synced 5 min ago.');
  });
});
