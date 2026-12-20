import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  gate: vi.fn(),
  rateLimit: vi.fn(),
  state: { trip: null as Record<string, unknown> | null, updated: null as Record<string, unknown> | null },
  calls: [] as Array<{ table: string; op: string; payload?: unknown }>,
}));

vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...a: unknown[]) => m.verifyUser(...a) }));
vi.mock('@/lib/billing/serverEntitlements', () => ({ assertCanUseFeature: (...a: unknown[]) => m.gate(...a) }));
vi.mock('@/lib/ratelimit', () => ({ checkRateLimit: (...a: unknown[]) => m.rateLimit(...a) }));
vi.mock('@/lib/supabaseAdmin', () => {
  const chain = (table: string) => {
    let op = 'select';
    let payload: unknown;
    const q: Record<string, unknown> = {};
    for (const method of ['select', 'eq']) q[method] = vi.fn(() => q);
    q.update = vi.fn((value: unknown) => {
      op = 'update';
      payload = value;
      m.calls.push({ table, op, payload: value });
      return q;
    });
    q.maybeSingle = vi.fn(() => {
      if (op === 'update') return Promise.resolve({ data: m.state.updated, error: null });
      if (table === 'trips') return Promise.resolve({ data: m.state.trip, error: null });
      return Promise.resolve({ data: { id: 'e1000000-0000-4000-8000-000000000001' }, error: null });
    });
    return q;
  };
  return { supabaseAdmin: { from: vi.fn((table: string) => chain(table)) } };
});

import { PATCH } from '@/app/api/calendar/events/[eventId]/route';

const EVENT_ID = 'e1000000-0000-4000-8000-000000000001';
const TRIP_ID = 'p1000000-0000-4000-8000-000000000001';

function call(body: unknown) {
  return PATCH(
    new NextRequest(`https://dokkit.space/app/api/calendar/events/${EVENT_ID}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ eventId: EVENT_ID }) },
  );
}

describe('calendar event trip link route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.calls = [];
    m.verifyUser.mockResolvedValue({ ok: true, userId: 'user-1' });
    m.gate.mockResolvedValue({ ok: true });
    m.rateLimit.mockResolvedValue({ allowed: true });
    m.state.trip = { id: TRIP_ID };
    m.state.updated = { id: EVENT_ID, trip_id: TRIP_ID };
  });

  it('links an owned calendar event to an owned trip', async () => {
    const response = await call({ tripId: TRIP_ID });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      verified: true,
      event: { id: EVENT_ID, trip_id: TRIP_ID },
    });
    const update = m.calls.find((entry) => entry.table === 'calendar_events' && entry.op === 'update');
    expect(update?.payload).toEqual({ trip_id: TRIP_ID });
  });

  it('unlinks a calendar event without checking a trip', async () => {
    m.state.updated = { id: EVENT_ID, trip_id: null };
    const response = await call({ tripId: null });
    expect(response.status).toBe(200);
    const update = m.calls.find((entry) => entry.table === 'calendar_events' && entry.op === 'update');
    expect(update?.payload).toEqual({ trip_id: null });
  });

  it('rejects a trip the owner does not have', async () => {
    m.state.trip = null;
    const response = await call({ tripId: TRIP_ID });
    expect(response.status).toBe(400);
  });

  it('rejects an invalid body or id', async () => {
    expect((await call({ tripId: 42 })).status).toBe(400);
    const badId = await PATCH(
      new NextRequest('https://dokkit.space/app/api/calendar/events/%20', {
        method: 'PATCH',
        body: JSON.stringify({ tripId: null }),
      }),
      { params: Promise.resolve({ eventId: 'not-valid' }) },
    );
    expect(badId.status).toBe(400);
  });
});
