import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { authenticate, from, assertCanUseMeetings } = vi.hoisted(() => ({
  authenticate: vi.fn(),
  from: vi.fn(),
  assertCanUseMeetings: vi.fn(),
}));
vi.mock('@/lib/claudeAuth', () => ({ authenticateClaudeRequest: (...args: unknown[]) => authenticate(...args) }));
vi.mock('@/lib/verifyUser', () => ({ verifyUser: vi.fn() }));
vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: { from: (...args: unknown[]) => from(...args) } }));
vi.mock('@/lib/billing/serverEntitlements', () => ({ assertCanUseMeetings: (...args: unknown[]) => assertCanUseMeetings(...args) }));
vi.mock('@/lib/trips/matchTrip', () => ({ findTripMention: vi.fn(() => null) }));

import { POST } from '@/app/api/meetings/route';

function req(body: unknown) {
  return new NextRequest('https://dokkit.space/app/api/meetings', {
    method: 'POST', headers: { authorization: 'Bearer x', 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
}

describe('meeting pressure fixes', () => {
  let existing: any[];
  let inserted: any[];
  let tables: any[];
  beforeEach(() => {
    vi.clearAllMocks();
    existing = [];
    inserted = [];
    tables = [];
    authenticate.mockResolvedValue({ ok: true, userId: 'user-1', tokenId: 'tok', scopes: ['meetings:manage'] });
    assertCanUseMeetings.mockResolvedValue({ ok: true });
    from.mockImplementation((table: string) => {
      const q: any = {};
      const filters: Array<[string, unknown]> = [];
      q.select = vi.fn(() => q);
      q.eq = vi.fn((key: string, value: unknown) => { filters.push([key, value]); return q; });
      q.order = vi.fn(() => q);
      q.limit = vi.fn(() => q);
      q.maybeSingle = vi.fn(async () => {
        if (table === 'meetings') {
          const requestFilter = filters.find(([k]) => k === 'integration_request_id');
          if (requestFilter) return { data: existing.find((row) => row.integration_request_id === requestFilter[1]) ?? null, error: null };
          return { data: null, error: null };
        }
        return { data: null, error: null };
      });
      q.then = (resolve: (value: unknown) => unknown) => {
        if (table === 'meetings') {
          const rows = existing.filter((row) => filters.every(([k, v]) => row[k] === v));
          return Promise.resolve({ data: rows, error: null }).then(resolve);
        }
        return Promise.resolve({ data: [], error: null }).then(resolve);
      };
      q.insert = vi.fn((row: any) => {
        inserted.push(row);
        const saved = { id: 'new-meeting', ...row };
        tables.push(saved);
        const chain: any = { select: vi.fn(() => chain), single: vi.fn(async () => ({ data: saved, error: null })) };
        return chain;
      });
      return q;
    });
  });

  it('replays the same requestId with equivalent timestamp formatting', async () => {
    existing.push({ id: 'm1', text: 'Call', kind: 'meeting', status: 'scheduled', duration_mins: 60, start_time: '2026-12-02T21:00:00+00:00', planned_date: '2026-12-03', trip_id: null, job_id: null, location_text: null, lat: null, lng: null, notes: null, integration_request_id: '11111111-1111-4111-8111-111111111111', source: 'claude', user_id: 'user-1' });
    const res = await POST(req({ text: 'Call', startTime: '2026-12-02T21:00:00.000Z', plannedDate: '2026-12-03', requestId: '11111111-1111-4111-8111-111111111111' }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ id: 'm1', alreadyExisted: true });
    expect(inserted).toHaveLength(0);
  });

  it('does not duplicate an identical MCP meeting with a new requestId', async () => {
    existing.push({ id: 'm1', text: 'Inspection', kind: 'meeting', status: 'scheduled', duration_mins: 60, start_time: '2026-12-02T21:00:00+00:00', planned_date: '2026-12-03', trip_id: null, job_id: null, location_text: null, lat: null, lng: null, notes: null, integration_request_id: '11111111-1111-4111-8111-111111111111', source: 'claude', user_id: 'user-1' });
    const res = await POST(req({ text: 'Inspection', startTime: '2026-12-02T21:00:00.000Z', plannedDate: '2026-12-03', requestId: '22222222-2222-4222-8222-222222222222' }));
    const body = await res.json();
    expect(body).toMatchObject({ id: 'm1', alreadyExisted: true, deduplicated: true });
    expect(inserted).toHaveLength(0);
  });

  it('saves a day-only meeting with plannedDate and no default duration', async () => {
    const res = await POST(req({ text: 'Day-only appointment', plannedDate: '2026-12-22', requestId: '33333333-3333-4333-8333-333333333333' }));
    expect(res.status).toBe(200);
    expect(inserted[0]).toMatchObject({ start_time: null, planned_date: '2026-12-22', duration_mins: 0 });
  });

  it('rejects an MCP meeting with no date', async () => {
    const res = await POST(req({ text: 'Undated', requestId: '44444444-4444-4444-8444-444444444444' }));
    expect(res.status).toBe(400);
    expect(inserted).toHaveLength(0);
  });
});
