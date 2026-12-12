import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  listUserCalendarConnections: vi.fn(),
  listCalendarConnections: vi.fn(),
  listUserExternalCalendars: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({
  verifyUser: (...args: unknown[]) => mocks.verifyUser(...args),
}));
vi.mock('@/lib/billing/serverEntitlements', () => ({
  assertCanUseFeature: async () => ({ ok: true }),
}));
vi.mock('@/lib/ratelimit', () => ({
  checkRateLimit: async () => ({ allowed: true }),
}));
vi.mock('@/lib/calendar/sync', () => ({ syncConnection: vi.fn() }));
vi.mock('@/lib/calendar/store', () => ({
  listCalendarConnections: (...args: unknown[]) =>
    mocks.listCalendarConnections(...args),
  listUserCalendarConnections: (...args: unknown[]) =>
    mocks.listUserCalendarConnections(...args),
  listUserExternalCalendars: (...args: unknown[]) =>
    mocks.listUserExternalCalendars(...args),
  getCalendarConnectionForUser: vi.fn(),
  setExternalCalendarSelected: vi.fn(),
}));

import { GET } from './route';

function request() {
  return new NextRequest('https://dokkit.space/app/api/calendar/calendars', {
    headers: { authorization: 'Bearer test' },
  });
}

const OWN_CONNECTION = {
  id: 'own-connection',
  user_id: 'user-1',
  provider: 'microsoft',
  connected_email: 'me@dokkit.test',
  provider_account_id: 'account-1',
  access_token: 'encrypted-access',
  refresh_token: 'encrypted-refresh',
  expires_at: null,
  scopes: null,
  last_sync_at: '2026-03-02T09:00:00.000Z',
  sync_status: 'ok',
  sync_error: null,
};

const OTHER_CONNECTION = {
  ...OWN_CONNECTION,
  id: 'other-connection',
  user_id: 'user-2',
  connected_email: 'other@dokkit.test',
  provider_account_id: 'account-2',
};

function calendarRow(
  id: string,
  connectionId: string,
  userId: string,
  name: string
) {
  return {
    id,
    connection_id: connectionId,
    user_id: userId,
    provider: 'microsoft',
    provider_calendar_id: name.toLowerCase(),
    name,
    is_default: false,
    selected: true,
  };
}

describe('GET /api/calendar/calendars — the signed-in user only', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyUser.mockResolvedValue({ ok: true, userId: 'user-1' });
    mocks.listUserCalendarConnections.mockResolvedValue([OWN_CONNECTION]);
    mocks.listUserExternalCalendars.mockResolvedValue([
      calendarRow('own-calendar', 'own-connection', 'user-1', 'Work'),
      calendarRow('other-calendar', 'other-connection', 'user-2', 'Client'),
    ]);
  });

  it('lists only the caller’s connection and its calendars', async () => {
    const response = await GET(request());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(mocks.listUserCalendarConnections).toHaveBeenCalledWith(
      'user-1',
      'microsoft'
    );
    // No server-wide connection read can leak another account.
    expect(mocks.listCalendarConnections).not.toHaveBeenCalled();

    expect(body.connections).toHaveLength(1);
    expect(body.connections[0]).toMatchObject({
      connection_id: 'own-connection',
      connected_email: 'me@dokkit.test',
      calendars: [
        {
          id: 'own-calendar',
          name: 'Work',
          is_default: false,
          selected: true,
        },
      ],
    });

    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain('other-connection');
    expect(serialized).not.toContain('other-calendar');
    expect(serialized).not.toContain('encrypted-access');
  });

  it('returns no connections when the caller has none', async () => {
    mocks.listUserCalendarConnections.mockResolvedValue([]);
    mocks.listUserExternalCalendars.mockResolvedValue([
      calendarRow('other-calendar', 'other-connection', 'user-2', 'Client'),
    ]);

    const response = await GET(request());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.connections).toEqual([]);
    expect(JSON.stringify(body)).not.toContain('other-calendar');
  });
});
