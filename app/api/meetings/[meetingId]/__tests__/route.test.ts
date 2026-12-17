import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { verifyUser, authenticateClaudeRequest, assertCanUseMeetings, from } = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  authenticateClaudeRequest: vi.fn(),
  assertCanUseMeetings: vi.fn(),
  from: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => verifyUser(...args) }));
vi.mock('@/lib/claudeAuth', () => ({ authenticateClaudeRequest: (...args: unknown[]) => authenticateClaudeRequest(...args) }));
vi.mock('@/lib/billing/serverEntitlements', () => ({ assertCanUseMeetings: (...args: unknown[]) => assertCanUseMeetings(...args) }));
vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: { from: (...args: unknown[]) => from(...args) } }));

import { PATCH } from '@/app/api/meetings/[meetingId]/route';

const MEETING_ID = 'm1000000-0000-4000-8000-000000000009';
const OLD_STAMP = '2026-03-02T09:00:00.000Z';
const NEW_STAMP = '2026-03-02T09:05:00.000Z';

function baseRow(overrides: Record<string, unknown> = {}) {
  return {
    id: MEETING_ID,
    user_id: 'owner-1',
    text: 'Supplier call — oak worktops',
    duration_mins: 30,
    start_time: '2026-03-02T09:30:00.000Z',
    job_id: null,
    location_text: null,
    lat: null,
    lng: null,
    notes: null,
    summary: null,
    kind: 'call',
    status: 'scheduled',
    details: {},
    updated_at: OLD_STAMP,
    ...overrides,
  };
}

function request(body: unknown) {
  return new NextRequest(`https://dokkit.space/app/api/meetings/${MEETING_ID}`, {
    method: 'PATCH',
    headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

type DbOptions = {
  current?: Record<string, unknown> | null;
  currentError?: unknown;
  saved?: Record<string, unknown> | null;
  saveError?: unknown;
  verified?: Record<string, unknown> | null;
  verifyError?: unknown;
  latest?: Record<string, unknown> | null;
};

function installDb(options: DbOptions = {}) {
  const state = {
    calls: [] as string[],
    updatePayload: undefined as Record<string, unknown> | undefined,
    updateFilters: [] as Array<[string, unknown]>,
  };
  const current = options.current === undefined ? baseRow() : options.current;
  let mode: 'read' | 'update' = 'read';
  let updateMaybeCalls = 0;
  const query: any = {
    select: vi.fn(() => query),
    eq: vi.fn((column: string, value: unknown) => {
      if (mode === 'update') state.updateFilters.push([column, value]);
      return query;
    }),
    update: vi.fn((payload: Record<string, unknown>) => {
      state.calls.push('update');
      state.updatePayload = payload;
      mode = 'update';
      return query;
    }),
    maybeSingle: vi.fn(async () => {
      if (mode === 'update') {
        updateMaybeCalls += 1;
        if (updateMaybeCalls === 1) {
          return { data: options.saved === undefined ? { ...current, ...state.updatePayload } : options.saved, error: options.saveError ?? null };
        }
        return { data: options.latest === undefined ? current : options.latest, error: null };
      }
      return { data: current, error: options.currentError ?? null };
    }),
    single: vi.fn(async () => {
      if (mode === 'update') {
        const verified = options.verified === undefined
          ? { ...current, ...state.updatePayload }
          : options.verified;
        return { data: verified, error: options.verifyError ?? null };
      }
      return { data: options.latest === undefined ? current : options.latest, error: null };
    }),
  };
  from.mockImplementation((table: string) => {
    if (table === 'jobs') {
      const jobs: any = {
        select: vi.fn(() => jobs),
        eq: vi.fn(() => jobs),
        maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
      };
      return jobs;
    }
    void table;
    return query;
  });
  return { query, state };
}

describe('commitment revision PATCH — details', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    verifyUser.mockResolvedValue({ ok: true, userId: 'owner-1' });
    authenticateClaudeRequest.mockResolvedValue({ ok: false });
    assertCanUseMeetings.mockResolvedValue({ ok: true });
  });

  it('stores validated kind-specific details with the revision token', async () => {
    const current = baseRow();
    const saved = baseRow({
      details: { phone: '+44 7700 900123', joinUrl: 'https://meet.example.com/room', brief: 'Cover the lead time.' },
      updated_at: NEW_STAMP,
    });
    const { query, state } = installDb({ current, saved, verified: saved });

    const response = await PATCH(
      request({
        expectedUpdatedAt: OLD_STAMP,
        details: {
          phone: '  +44 7700 900123 ',
          joinUrl: 'https://meet.example.com/room',
          brief: 'Cover the lead time.',
        },
      }),
      { params: Promise.resolve({ meetingId: MEETING_ID }) }
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ verified: true, alreadyApplied: false, meeting: saved });
    expect(state.updatePayload).toMatchObject({
      details: {
        phone: '+44 7700 900123',
        joinUrl: 'https://meet.example.com/room',
        brief: 'Cover the lead time.',
      },
      updated_at: expect.any(String),
    });
    expect(state.updateFilters.slice(0, 3)).toEqual([
      ['id', MEETING_ID],
      ['user_id', 'owner-1'],
      ['updated_at', OLD_STAMP],
    ]);
    expect(query.update).toHaveBeenCalledTimes(1);
  });

  it('keeps hidden fields when the kind changes in the same revision', async () => {
    const details = {
      brief: 'Cover the lead time.',
      phone: '+44 7700 900123',
      joinUrl: 'https://meet.example.com/room',
      reference: 'BVC-48217',
      provider: 'Bath Van Centre',
      cost: '£240',
      bookingUrl: 'https://book.example.com/bvc-48217',
    };
    const current = baseRow();
    const saved = baseRow({ kind: 'booking', details, updated_at: NEW_STAMP });
    const { state } = installDb({ current, saved, verified: saved });

    const response = await PATCH(
      request({ expectedUpdatedAt: OLD_STAMP, kind: 'booking', details }),
      { params: Promise.resolve({ meetingId: MEETING_ID }) }
    );

    expect(response.status).toBe(200);
    expect(state.updatePayload).toMatchObject({ kind: 'booking', details });
  });

  it('rejects unknown fields, non-text values, bad links and long values before reading', async () => {
    const { query } = installDb();
    const badBodies = [
      { details: { agenda: 'Unknown field' } },
      { details: { brief: 42 } },
      { details: { joinUrl: 'javascript:alert(1)' } },
      { details: { bookingUrl: 'ftp://example.com/file' } },
      { details: { phone: 'call me' } },
      { details: { brief: 'x'.repeat(2001) } },
      { details: [] },
      { details: 'text' },
    ];

    for (const payload of badBodies) {
      const response = await PATCH(request({ expectedUpdatedAt: OLD_STAMP, ...payload }), {
        params: Promise.resolve({ meetingId: MEETING_ID }),
      });
      expect(response.status).toBe(400);
    }
    expect(query.update).not.toHaveBeenCalled();
    expect(query.maybeSingle).not.toHaveBeenCalled();
  });

  it('returns 409 when the revision changed and the details differ', async () => {
    const current = baseRow({
      updated_at: NEW_STAMP,
      details: { brief: 'Different brief.' },
    });
    const { query } = installDb({ current });

    const response = await PATCH(
      request({ expectedUpdatedAt: OLD_STAMP, details: { brief: 'My brief.' } }),
      { params: Promise.resolve({ meetingId: MEETING_ID }) }
    );
    const body = await response.json();

    expect(response.status).toBe(409);
    expect(body.error).toMatch(/changed since it was read/i);
    expect(query.update).not.toHaveBeenCalled();
  });

  it('treats a retry with identical details as already applied, regardless of key order', async () => {
    const details = { phone: '+44 7700 900123', brief: 'Cover the lead time.' };
    const current = baseRow({
      updated_at: NEW_STAMP,
      details: { brief: 'Cover the lead time.', phone: '+44 7700 900123' },
    });
    const { query } = installDb({ current });

    const response = await PATCH(
      request({ expectedUpdatedAt: OLD_STAMP, details }),
      { params: Promise.resolve({ meetingId: MEETING_ID }) }
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ alreadyApplied: true, verified: true, meeting: current });
    expect(query.update).not.toHaveBeenCalled();
  });

  it('does not confuse missing and extra detail fields on a retry', async () => {
    const current = baseRow({ updated_at: NEW_STAMP, details: { brief: 'Cover the lead time.' } });
    const { query } = installDb({ current });

    const response = await PATCH(
      request({
        expectedUpdatedAt: OLD_STAMP,
        details: { brief: 'Cover the lead time.', phone: '+44 7700 900123' },
      }),
      { params: Promise.resolve({ meetingId: MEETING_ID }) }
    );

    expect(response.status).toBe(409);
    expect(query.update).not.toHaveBeenCalled();
  });

  it('recovers an ambiguous save when the stored row already matches', async () => {
    const details = { provider: 'Bath Van Centre', reference: 'BVC-48217' };
    const current = baseRow({ kind: 'booking' });
    const latest = baseRow({ kind: 'booking', details, updated_at: NEW_STAMP });
    const { query } = installDb({ current, saved: null, latest });

    const response = await PATCH(
      request({ expectedUpdatedAt: OLD_STAMP, kind: 'booking', details }),
      { params: Promise.resolve({ meetingId: MEETING_ID }) }
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ alreadyApplied: true, verified: true, meeting: latest });
    expect(query.update).toHaveBeenCalledTimes(1);
    expect(query.single).not.toHaveBeenCalled();
  });

  it('still saves ordinary revisions without sending details', async () => {
    const current = baseRow({ details: { brief: 'Keep me.' } });
    const saved = baseRow({ status: 'completed', details: { brief: 'Keep me.' }, updated_at: NEW_STAMP });
    const { state } = installDb({ current, saved, verified: saved });

    const response = await PATCH(
      request({ expectedUpdatedAt: OLD_STAMP, status: 'completed' }),
      { params: Promise.resolve({ meetingId: MEETING_ID }) }
    );

    expect(response.status).toBe(200);
    expect(state.updatePayload).toMatchObject({ status: 'completed' });
    expect(state.updatePayload).not.toHaveProperty('details');
  });
});
