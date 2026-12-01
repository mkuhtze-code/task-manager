import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { verifyUser, authenticateClaudeRequest, assertCanUseFeature, rpc } = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  authenticateClaudeRequest: vi.fn(),
  assertCanUseFeature: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => verifyUser(...args) }));
vi.mock('@/lib/claudeAuth', () => ({ authenticateClaudeRequest: (...args: unknown[]) => authenticateClaudeRequest(...args) }));
vi.mock('@/lib/billing/serverEntitlements', () => ({ assertCanUseFeature: (...args: unknown[]) => assertCanUseFeature(...args) }));
vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: { rpc: (...args: unknown[]) => rpc(...args) } }));

import { POST } from '@/app/api/trips/route';

const requestId = '7e57b5e4-3c6d-4c5b-8a2f-2e9c2a8f31c7';
function request(body: unknown) {
  return new NextRequest('https://dokkit.space/app/api/trips', {
    method: 'POST',
    headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('trip creation API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authenticateClaudeRequest.mockResolvedValue({ ok: false, status: 403, error: 'Missing travel:manage' });
    verifyUser.mockResolvedValue({ ok: true, userId: 'owner-1' });
    assertCanUseFeature.mockResolvedValue({ ok: true });
    rpc.mockResolvedValue({
      data: {
        tripId: 'trip-1',
        name: 'Auckland site visits',
        startDate: '2026-12-03',
        endDate: '2026-12-05',
        intent: 'work',
        daysCreated: 3,
        alreadyExisted: false,
      },
      error: null,
    });
  });

  it('creates the trip and calendar days through the owner-scoped transactional RPC', async () => {
    const response = await POST(request({
      requestId,
      name: 'Auckland site visits',
      startDate: '2026-12-03',
      endDate: '2026-12-05',
      intent: 'work',
    }));
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body.trip.tripId).toBe('trip-1');
    expect(rpc).toHaveBeenCalledWith('create_trip_with_days', {
      p_user_id: 'owner-1',
      p_request_id: requestId,
      p_name: 'Auckland site visits',
      p_start_date: '2026-12-03',
      p_end_date: '2026-12-05',
      p_intent: 'work',
    });
  });

  it('returns an existing trip on an idempotent retry', async () => {
    rpc.mockResolvedValue({
      data: { tripId: 'trip-1', daysCreated: 0, alreadyExisted: true },
      error: null,
    });
    const response = await POST(request({
      requestId,
      name: 'Auckland site visits',
      startDate: '2026-12-03',
      endDate: '2026-12-05',
      intent: 'work',
    }));

    expect(response.status).toBe(200);
    expect((await response.json()).trip.alreadyExisted).toBe(true);
  });

  it('requires a stable UUID request key and valid date range', async () => {
    const missingKey = await POST(request({ name: 'Trip', startDate: '2026-12-03', endDate: '2026-12-05' }));
    expect(missingKey.status).toBe(400);
    const invalidDate = await POST(request({ requestId, name: 'Trip', startDate: '2026-02-30', endDate: '2026-12-05' }));
    expect(invalidDate.status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('enforces the travel entitlement before creating anything', async () => {
    assertCanUseFeature.mockResolvedValue({ ok: false, status: 403, error: 'Travel requires a Dokkit plan' });
    const response = await POST(request({
      requestId,
      name: 'Auckland site visits',
      startDate: '2026-12-03',
      endDate: '2026-12-05',
    }));
    expect(response.status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('accepts travel:manage machine authority without falling back to a browser session', async () => {
    authenticateClaudeRequest.mockResolvedValue({
      ok: true,
      userId: 'owner-2',
      tokenId: 'key-1',
      scopes: ['travel:manage'],
      authMethod: 'integration_token',
    });
    const response = await POST(request({
      requestId,
      name: 'Auckland site visits',
      startDate: '2026-12-03',
      endDate: '2026-12-05',
    }));
    expect(response.status).toBe(201);
    expect(verifyUser).not.toHaveBeenCalled();
    expect(rpc.mock.calls[0][1].p_user_id).toBe('owner-2');
  });
});
