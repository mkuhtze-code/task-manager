import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  listUserCalendarConnections: vi.fn(),
  listUserExternalCalendars: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => mocks.verifyUser(...args) }));
vi.mock('@/lib/billing/serverEntitlements', () => ({ assertCanUseFeature: async () => ({ ok: true }) }));
vi.mock('@/lib/ratelimit', () => ({ checkRateLimit: async () => ({ allowed: true }) }));
vi.mock('@/lib/logError', () => ({ logError: async () => {} }));
vi.mock('@/lib/calendar/tokens', () => ({ decryptToken: (value: string) => value }));
vi.mock('@/lib/calendar/google/oauth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/calendar/google/oauth')>();
  return {
    ...actual,
    revokeGoogleToken: vi.fn(),
    googleCalendarRedirectUri: () => 'https://dokkit.space/app/api/auth/google-calendar/callback',
  };
});
vi.mock('@/lib/calendar/store', () => ({
  listUserCalendarConnections: (...args: unknown[]) => mocks.listUserCalendarConnections(...args),
  listUserExternalCalendars: (...args: unknown[]) => mocks.listUserExternalCalendars(...args),
  getCalendarConnectionForUser: vi.fn(),
  deleteCalendarConnectionForUser: vi.fn(),
}));
vi.mock('@/lib/calendar/sync', () => ({ syncConnection: vi.fn() }));

import { GET } from './route';

function connection(overrides: Record<string, unknown>) {
  return {
    id: 'conn-1',
    user_id: 'user-1',
    provider: 'google',
    auth_kind: 'oauth',
    label: null,
    connected_email: 'owner@example.com',
    provider_account_id: 'google-1',
    access_token: 'encrypted',
    refresh_token: 'encrypted',
    expires_at: '2099-01-01T00:00:00.000Z',
    scopes: null,
    last_sync_at: '2026-12-22T10:00:00.000Z',
    sync_status: 'ok',
    sync_error: null,
    last_attempt_at: null,
    ...overrides,
  };
}

function request() {
  return new NextRequest('https://dokkit.space/app/api/calendar/connections', {
    headers: { authorization: 'Bearer test' },
  });
}

describe('GET /api/calendar/connections — read-only Google scope reconnect', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyUser.mockResolvedValue({ ok: true, userId: 'user-1' });
    mocks.listUserExternalCalendars.mockResolvedValue([]);
  });

  it('flags an old wider-scope Google connection for reconnect', async () => {
    mocks.listUserCalendarConnections.mockResolvedValue([connection({
      scopes: 'openid email https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/calendar.events',
    })]);
    const response = await GET(request());
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.connections[0]).toMatchObject({
      needs_reconnect: true,
      reconnect_reason: 'missing_readonly_scope',
    });
  });

  it('reports a Google connection with the read-only scopes as healthy', async () => {
    mocks.listUserCalendarConnections.mockResolvedValue([connection({
      scopes: 'openid email https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/calendar.events.readonly',
    })]);
    const response = await GET(request());
    const payload = await response.json();
    expect(payload.connections[0]).toMatchObject({
      needs_reconnect: false,
      reconnect_reason: null,
    });
  });

  it('does not flag Microsoft or feed connections', async () => {
    mocks.listUserCalendarConnections.mockResolvedValue([
      connection({ id: 'ms-1', provider: 'microsoft', auth_kind: 'oauth', scopes: null }),
      connection({ id: 'ics-1', provider: 'ics', auth_kind: 'feed', scopes: null }),
    ]);
    const response = await GET(request());
    const payload = await response.json();
    expect(payload.connections.map((item: { needs_reconnect: boolean }) => item.needs_reconnect)).toEqual([false, false]);
  });
});
