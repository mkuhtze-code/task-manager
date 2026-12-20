import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  rateLimit: vi.fn(),
  state: {
    settings: {} as Record<string, unknown>,
    meetings: [] as Array<Record<string, unknown>>,
    events: [] as Array<Record<string, unknown>>,
  },
}));

vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...a: unknown[]) => m.verifyUser(...a) }));
vi.mock('@/lib/ratelimit', () => ({ checkRateLimit: (...a: unknown[]) => m.rateLimit(...a) }));
vi.mock('@/lib/supabaseAdmin', () => {
  const chain = (table: string) => {
    const q: Record<string, unknown> = {};
    for (const method of ['select', 'eq', 'neq', 'gte', 'lt', 'gt']) {
      q[method] = vi.fn(() => q);
    }
    q.maybeSingle = vi.fn(() => Promise.resolve({
      data: table === 'user_settings' ? m.state.settings : null,
      error: null,
    }));
    q.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve({
        data: table === 'meetings' ? m.state.meetings : table === 'calendar_events' ? m.state.events : [],
        error: null,
      }).then(resolve, reject);
    return q;
  };
  return { supabaseAdmin: { from: vi.fn((table: string) => chain(table)) } };
});

import { GET } from '@/app/api/mobility/event-travel/route';

function matrixResponse() {
  const ids = ['event-travel-origin', 'event-travel-return', 'event:meeting:m1', 'event:calendar:e1'];
  const mins: Record<string, number> = {
    'event-travel-origin->event:meeting:m1': 18,
    'event:meeting:m1->event-travel-return': 22,
    'event-travel-origin->event:calendar:e1': 30,
    'event:calendar:e1->event-travel-return': 25,
  };
  const elements: Array<Record<string, unknown>> = [];
  for (let o = 0; o < ids.length; o += 1) {
    for (let d = 0; d < ids.length; d += 1) {
      if (o === d) continue;
      const duration = mins[`${ids[o]}->${ids[d]}`] ?? 5;
      elements.push({
        originIndex: o,
        destinationIndex: d,
        duration: `${duration * 60}s`,
        staticDuration: `${duration * 60}s`,
        distanceMeters: 1000,
        condition: 'ROUTE_EXISTS',
        status: 'OK',
      });
    }
  }
  return { json: async () => elements };
}

describe('event travel route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GOOGLE_MAPS_API_KEY = 'test-key';
    m.verifyUser.mockResolvedValue({ ok: true, userId: 'user-1' });
    m.rateLimit.mockResolvedValue({ allowed: true });
    m.state.settings = {
      timezone: 'UTC', home_lat: -33.8, home_lng: 151.1, work_lat: -33.86, work_lng: 151.2,
      work_location_preferences: {}, daily_work_location_overrides: {},
    };
    m.state.meetings = [{
      id: 'm1', text: 'Dentist', status: 'scheduled', duration_mins: 45,
      start_time: '2026-03-02T09:30:00.000Z', source: 'manual',
      location_text: '1 Main Street', lat: -33.9, lng: 151.3, trip_id: null,
    }];
    m.state.events = [{
      id: 'e1', title: 'Client visit', start_at: '2026-03-02T14:00:00.000Z',
      end_at: '2026-03-02T15:00:00.000Z', all_day: false, location: '2 Side Street',
      status: 'confirmed', trip_id: null,
    }];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('maps.googleapis.com/maps/api/geocode')) {
        return { ok: true, json: async () => ({ status: 'OK', results: [{ formatted_address: '2 Side Street', geometry: { location: { lat: -33.95, lng: 151.4 } } }] }) };
      }
      if (url.includes('routes.googleapis.com')) return { ok: true, json: matrixResponse().json };
      throw new Error('unexpected fetch ' + url);
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.GOOGLE_MAPS_API_KEY;
  });

  it('returns drive time, leave-by and travel blocks for meetings and calendar events', async () => {
    const response = await GET(new NextRequest('https://dokkit.space/app/api/mobility/event-travel?date=2026-03-02'));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.origin).toEqual({ label: 'Office' });
    expect(body.returnTo).toEqual({ label: 'Home' });
    expect(body.startPointMissing).toBe(false);
    expect(body.events).toHaveLength(2);
    const meeting = body.events.find((item: { id: string }) => item.id === 'meeting:m1');
    expect(meeting.driveMins).toBe(18);
    expect(meeting.leaveByAt).toBe('2026-03-02T09:12:00.000Z');
    expect(meeting.outbound).toMatchObject({ startAt: '2026-03-02T09:12:00.000Z', endAt: '2026-03-02T09:30:00.000Z', scheduled: true });
    // Only the day's last event returns to the base.
    expect(meeting.returnTrip).toBeNull();
    const calendar = body.events.find((item: { id: string }) => item.id === 'calendar:e1');
    expect(calendar.driveMins).toBe(30);
    expect(calendar.leaveByAt).toBe('2026-03-02T13:30:00.000Z');
    expect(calendar.returnTrip.driveMins).toBe(25);
    const routeCall = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.find(([input]) => String(input).includes('routes.googleapis.com'));
    expect(routeCall).toBeTruthy();
  });

  it('shows a block with no time and says the start point is missing when no base is saved', async () => {
    m.state.settings = { timezone: 'UTC', home_lat: null, home_lng: null, work_lat: null, work_lng: null };
    const response = await GET(new NextRequest('https://dokkit.space/app/api/mobility/event-travel?date=2026-03-02'));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.startPointMissing).toBe(true);
    const meeting = body.events.find((item: { id: string }) => item.id === 'meeting:m1');
    expect(meeting.driveMins).toBeNull();
    expect(meeting.outbound).toMatchObject({ startAt: null, scheduled: false, detail: 'Start point is missing' });
  });

  it('rejects a bad date before reading data', async () => {
    const response = await GET(new NextRequest('https://dokkit.space/app/api/mobility/event-travel?date=02-03-2026'));
    expect(response.status).toBe(400);
  });
});
