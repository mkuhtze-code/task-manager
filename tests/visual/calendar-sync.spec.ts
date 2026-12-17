import { test, expect, type Page, type Route } from '@playwright/test';
import { preparePage, TEST_USER_ID } from './support/session';
import { stubBackend, gotoSurface } from './support/app';

/**
 * PR 9 — calendar and notification mocks.
 *
 * The Microsoft account is mocked at the boundary the app already talks to:
 * Supabase rows and Dokkit's own routes. The connection, its calendars and its
 * events are seeded state; a selection or a sync changes that state the way
 * the server would, and the Calendar lens must show the new day load.
 *
 * Nothing here reaches Microsoft Graph, Firebase or a push service.
 */

const DAY = '2026-03-02';
const CONNECTION_ID = 'c2000000-0000-4000-8000-000000000001';

function at(hour: number, minute = 0): string {
  return `${DAY}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00.000Z`;
}

function providerEvent(
  id: string,
  title: string,
  start: string,
  end: string,
  calendarId: string,
  status = 'confirmed'
) {
  return {
    id,
    user_id: TEST_USER_ID,
    connection_id: CONNECTION_ID,
    provider: 'microsoft',
    calendar_id: calendarId,
    provider_event_id: id,
    title,
    start_at: start,
    end_at: end,
    all_day: false,
    location: null,
    description: null,
    status,
    source_url: null,
    last_modified: null,
    created_at: '2026-02-24T09:00:00.000Z',
    updated_at: '2026-02-24T09:00:00.000Z',
  };
}

type Backend = ReturnType<typeof createCalendarBackend>;

/**
 * A small server stand-in. Calendar selection and sync mutate the same arrays
 * the REST stub reads, so the lens sees the result of the action, not a copy.
 */
function createCalendarBackend(options: { birthdaysSelected?: boolean } = {}) {
  const connection = {
    id: CONNECTION_ID,
    user_id: TEST_USER_ID,
    provider: 'microsoft',
    connected_email: 'owner@dokkit.test',
    provider_account_id: 'graph-account-1',
    access_token: null,
    refresh_token: null,
    expires_at: null,
    scopes: null,
    last_sync_at: '2026-03-02T08:59:00.000Z' as string | null,
    sync_status: 'ok' as string,
    sync_error: null as string | null,
  };

  const calendars = [
    {
      id: 'cal-work',
      provider_calendar_id: 'work',
      name: 'Work',
      is_default: true,
      selected: true,
    },
    {
      id: 'cal-birthdays',
      provider_calendar_id: 'birthdays',
      name: 'Birthdays',
      is_default: false,
      selected: options.birthdaysSelected ?? false,
    },
  ];

  // A deselected calendar's cached events are already cancelled server-side.
  const events = [
    providerEvent('work-event', 'Supplier call', at(10), at(11), 'cal-work'),
    providerEvent(
      'birthday-event',
      'Ada birthday',
      at(9),
      at(9, 30),
      'cal-birthdays',
      calendars[1].selected ? 'confirmed' : 'cancelled'
    ),
  ];

  const meetings: unknown[] = [];
  const settings = [
    {
      user_id: TEST_USER_ID,
      work_start: '08:00',
      work_end: '16:00',
      work_days: [1, 2, 3, 4, 5],
      notification_style: 'default',
    },
  ];

  const state = {
    selectionSyncFails: false,
    syncNowFails: false,
    selectionCalls: 0,
    syncCalls: 0,
    syncedOnce: false,
  };

  function reflectSelection() {
    const birthdays = calendars[1].selected;
    const row = events.find((event) => event.id === 'birthday-event');
    if (row) row.status = birthdays ? 'confirmed' : 'cancelled';
  }

  return { connection, calendars, events, meetings, settings, state, reflectSelection };
}

function syncSummary(backend: Backend) {
  if (backend.connection.sync_status === 'error') {
    return {
      state: 'failed',
      label: 'Last sync failed',
      detail: backend.connection.sync_error || 'The cause is not known. Try again.',
      canRetry: true,
    };
  }
  return {
    state: 'synced',
    label: 'Synced',
    detail: 'Last synced less than a minute ago.',
    canRetry: false,
  };
}

function connectionsResponse(backend: Backend) {
  return {
    connections: [
      {
        connection_id: backend.connection.id,
        provider: 'microsoft',
        auth_kind: 'oauth',
        label: null,
        connected_email: backend.connection.connected_email,
        sync: syncSummary(backend),
        calendars: backend.calendars,
      },
    ],
    google: { configured: false, redirectUri: '' },
  };
}

function calendarsResponse(backend: Backend) {
  return {
    connections: [
      {
        connection_id: backend.connection.id,
        provider: 'microsoft',
        connected_email: backend.connection.connected_email,
        calendars: backend.calendars,
      },
    ],
  };
}

/**
 * Overlays the two calendar routes on top of the shared stub. Everything else
 * falls through, so the app's other requests keep their normal answers.
 */
async function stubCalendarRoutes(page: Page, backend: Backend) {
  await page.route(/\/api\/calendar\/connections(\?.*)?$/, async (route: Route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(connectionsResponse(backend)) });
      return;
    }
    const body = route.request().postDataJSON?.() as { force?: boolean } | undefined;
    // The automatic sync on page open is rate-limited and does not add events.
    if (!body?.force) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, syncStatus: 'ok', synced: 1 }) });
      return;
    }
    backend.state.syncCalls += 1;
    if (backend.state.syncNowFails) {
      backend.connection.sync_status = 'error';
      backend.connection.sync_error = 'Calendar view failed with 503';
      await route.fulfill({
        status: 502,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: false,
          syncStatus: 'error',
          error: 'Calendar sync did not complete. Your connection is saved; try again shortly.',
        }),
      });
      return;
    }
    if (!backend.state.syncedOnce) {
      backend.events.push(providerEvent('site-visit', 'Site visit', at(14), at(15), 'cal-work'));
      backend.state.syncedOnce = true;
    }
    backend.connection.sync_status = 'ok';
    backend.connection.sync_error = null;
    backend.connection.last_sync_at = '2026-03-02T09:00:00.000Z';
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, syncStatus: 'ok', synced: 1 }) });
  });

  await page.route(/\/api\/calendar\/reviews(\?.*)?$/, async (route: Route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ reviews: [] }) });
  });

  await page.route(/\/api\/calendar\/calendars(\?.*)?$/, async (route: Route) => {
    const method = route.request().method();
    if (method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(calendarsResponse(backend)),
      });
      return;
    }
    if (method !== 'POST') {
      await route.fallback();
      return;
    }

    backend.state.selectionCalls += 1;
    const body = route.request().postDataJSON() as {
      calendarId?: string;
      selected?: boolean;
    };
    const calendar = backend.calendars.find((row) => row.id === body.calendarId);
    if (!calendar || typeof body.selected !== 'boolean') {
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Calendar not found' }),
      });
      return;
    }
    calendar.selected = body.selected;
    backend.reflectSelection();

    if (backend.state.selectionSyncFails) {
      backend.connection.sync_status = 'error';
      backend.connection.sync_error = 'Calendar view failed with 503';
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          syncStatus: 'error',
          syncError:
            'Calendar selection was saved, but syncing changes failed. Try again shortly.',
          calendar: {
            id: calendar.id,
            name: calendar.name,
            is_default: calendar.is_default,
            selected: calendar.selected,
          },
        }),
      });
      return;
    }

    backend.connection.sync_status = 'ok';
    backend.connection.sync_error = null;
    backend.connection.last_sync_at = '2026-03-02T08:59:00.000Z';
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        syncStatus: 'ok',
        syncError: null,
        calendar: {
          id: calendar.id,
          name: calendar.name,
          is_default: calendar.is_default,
          selected: calendar.selected,
        },
      }),
    });
  });

  await page.route(/\/api\/calendar\/sync-now(\?.*)?$/, async (route: Route) => {
    backend.state.syncCalls += 1;
    if (backend.state.syncNowFails) {
      backend.connection.sync_status = 'error';
      backend.connection.sync_error = 'Calendar view failed with 503';
      await route.fulfill({
        status: 502,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: false,
          syncStatus: 'error',
          error:
            'Calendar sync did not complete. Your connection is saved; try again shortly.',
        }),
      });
      return;
    }

    // A successful sync brings one new provider block into the window.
    if (!backend.state.syncedOnce) {
      backend.events.push(
        providerEvent('site-visit', 'Site visit', at(14), at(15), 'cal-work')
      );
      backend.state.syncedOnce = true;
    }
    backend.connection.sync_status = 'ok';
    backend.connection.sync_error = null;
    backend.connection.last_sync_at = '2026-03-02T09:00:00.000Z';
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, syncStatus: 'ok', synced: 1 }),
    });
  });
}

async function openPreferences(page: Page, backend: Backend) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await stubBackend(page, {
    calendar_connections: [backend.connection],
    calendar_events: backend.events,
    meetings: backend.meetings,
    // Keep this spec on the synced events it controls. The calendar lens now
    // draws tasks and jobs too, and the shared task fixture has its own rows.
    tasks: [],
    jobs: [],
    user_settings: backend.settings,
  });
  await stubCalendarRoutes(page, backend);
  await preparePage(page, 'light');
  await gotoSurface(page, '/app/preferences');
}

async function openConnections(page: Page, backend: Backend) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await stubBackend(page, {
    calendar_connections: [backend.connection],
    calendar_events: backend.events,
    meetings: backend.meetings,
    tasks: [],
    jobs: [],
    user_settings: backend.settings,
  });
  await stubCalendarRoutes(page, backend);
  await preparePage(page, 'light');
  await gotoSurface(page, '/app/connections');
  await expect(page.getByRole('button', { name: /Birthdays/ })).toBeVisible();
}

function calendarRow(page: Page, name: RegExp) {
  return page.getByRole('button', { name });
}

function calendarRead(page: Page) {
  return page.locator('.calendar-read');
}

test('mocked sync: a selection changes what the day counts', async ({ page }) => {
  const backend = createCalendarBackend();
  await openConnections(page, backend);

  // The default calendar is on; the birthday calendar starts off.
  const workRow = calendarRow(page, /Work/);
  const birthdayRow = calendarRow(page, /Birthdays/);
  await expect(workRow).toHaveAttribute('aria-pressed', 'true');
  await expect(birthdayRow).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.calendar-connections__item')).toContainText('Synced');

  await birthdayRow.click();
  await expect(birthdayRow).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Calendar selection saved and synced.')).toBeVisible();
  expect(backend.state.selectionCalls).toBe(1);
  expect(backend.events.find((event) => event.id === 'birthday-event')?.status).toBe(
    'confirmed'
  );

  // The lens reads the selected commitments: 1h work + 30m birthday.
  await gotoSurface(page, '/app/calendar');
  await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible();
  await expect(calendarRead(page)).toHaveText(
    '1h 30m committed · 6h 30m left of the 8h workday'
  );
  await expect(page.locator('.calendar-row', { hasText: 'Ada birthday' })).toHaveCount(1);

  // Deselecting removes it from capacity again, without a reload.
  await gotoSurface(page, '/app/connections');
  await expect(calendarRow(page, /Birthdays/)).toHaveAttribute('aria-pressed', 'true');
  await calendarRow(page, /Birthdays/).click();
  await expect(calendarRow(page, /Birthdays/)).toHaveAttribute('aria-pressed', 'false');

  await gotoSurface(page, '/app/calendar');
  await expect(calendarRead(page)).toHaveText(
    '1h committed · 7h left of the 8h workday'
  );
  await expect(page.locator('.calendar-row', { hasText: 'Ada birthday' })).toHaveCount(0);
});

test('recovery: a failed sync keeps the saved choice and the next sync repairs it', async ({
  page,
}) => {
  const backend = createCalendarBackend();
  backend.state.selectionSyncFails = true;
  await openConnections(page, backend);

  // The selection is saved; the sync fails beside it.
  await calendarRow(page, /Birthdays/).click();
  await expect(
    page.getByText(
      'Calendar selection was saved, but syncing changes failed. Try again shortly.',
      { exact: true }
    )
  ).toBeVisible();
  await expect(calendarRow(page, /Birthdays/)).toHaveAttribute('aria-pressed', 'true');
  const status = page.locator('.calendar-connections__item');
  await expect(status).toContainText('Last sync failed');
  await expect(status).toContainText('Calendar view failed with 503');
  await expect(page.getByRole('button', { name: 'Sync now' })).toBeVisible();

  // A retry that also fails says so and keeps the failure stated.
  backend.state.syncNowFails = true;
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(
    page.getByText(
      'Calendar sync did not complete. Your connection is saved; try again shortly.'
    )
  ).toBeVisible();
  await expect(status).toContainText('Last sync failed');

  // The next retry succeeds and states the truth again.
  backend.state.syncNowFails = false;
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(
    page.getByText('Calendars synced. Selected commitments are included in Today.')
  ).toBeVisible();
  await expect(status).toContainText('Synced');
  expect(backend.state.syncCalls).toBe(2);

  // The recovered sync's new block is counted in the day.
  await gotoSurface(page, '/app/calendar');
  await expect(calendarRead(page)).toHaveText(
    '2h 30m committed · 5h 30m left of the 8h workday'
  );
  await expect(
    page.getByRole('region', { name: /Commitments on Monday/ }).getByText('Site visit')
  ).toHaveCount(1);
});

test('web push stays behind mocks and reports an honest state', async ({ page }) => {
  const backend = createCalendarBackend();
  const externalRequests: string[] = [];
  page.on('request', (request) => {
    if (/firebase|fcm\.google|oauth2\.googleapis/.test(request.url())) {
      externalRequests.push(request.url());
    }
  });

  await page.addInitScript(() => {
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: {
        permission: 'default',
        requestPermission: async () => 'granted',
      },
    });
    Object.defineProperty(window, 'PushManager', {
      configurable: true,
      value: function PushManager() {},
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        register: async () => ({ active: true, waiting: null }),
        getRegistration: async () => ({ active: true }),
        ready: Promise.resolve({ active: true }),
      },
    });
  });

  await openPreferences(page, backend);
  await page.getByRole('button', { name: 'Enable notifications' }).click();

  // Firebase is not configured in this build, and the app says so instead of
  // pretending the device is registered.
  await expect(
    page.getByText(
      'Push is not configured (Firebase web config / VAPID key missing on the server build).'
    )
  ).toBeVisible();
  expect(externalRequests).toEqual([]);
});
