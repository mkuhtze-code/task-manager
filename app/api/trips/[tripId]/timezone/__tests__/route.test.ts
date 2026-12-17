import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { verifyUser, authenticateClaudeRequest, from, maybeSingle, single, update } = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  authenticateClaudeRequest: vi.fn(),
  from: vi.fn(),
  maybeSingle: vi.fn(),
  single: vi.fn(),
  update: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => verifyUser(...args) }));
vi.mock('@/lib/claudeAuth', () => ({ authenticateClaudeRequest: (...args: unknown[]) => authenticateClaudeRequest(...args) }));
vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: { from: (...args: unknown[]) => from(...args) } }));

import { PATCH } from '@/app/api/trips/[tripId]/timezone/route';

const tripId = '11111111-1111-4111-8111-111111111111';
const updatedAt = '2026-12-05T01:00:00.000Z';
function request(body: unknown) {
  return new NextRequest(`https://dokkit.space/app/api/trips/${tripId}/timezone`, {
    method: 'PATCH',
    headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('trip timezone revision API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authenticateClaudeRequest.mockResolvedValue({ ok: false, status: 403, error: 'Missing travel:manage' });
    verifyUser.mockResolvedValue({ ok: true, userId: 'owner-1' });
    const builder = {
      select: vi.fn().mockReturnThis(),
      update: update.mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle,
      single,
    };
    from.mockReturnValue(builder);
    maybeSingle.mockResolvedValueOnce({
      data: { id: tripId, user_id: 'owner-1', time_zone: 'Pacific/Auckland', updated_at: updatedAt },
      error: null,
    }).mockResolvedValueOnce({
      data: { id: tripId, user_id: 'owner-1', time_zone: 'Europe/London', updated_at: '2026-12-05T01:02:00.000Z' },
      error: null,
    });
    single.mockResolvedValue({
      data: { id: tripId, user_id: 'owner-1', time_zone: 'Europe/London', updated_at: '2026-12-05T01:02:00.000Z' },
      error: null,
    });
  });

  it('validates and verifies a timezone change with an optimistic concurrency token', async () => {
    const response = await PATCH(request({ timeZone: 'Europe/London', expectedUpdatedAt: updatedAt }), { params: Promise.resolve({ tripId }) });
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.verified).toBe(true);
    expect(body.trip.time_zone).toBe('Europe/London');
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ time_zone: 'Europe/London' }));
  });

  it('rejects invalid IANA timezone values before reading or writing', async () => {
    const response = await PATCH(request({ timeZone: 'Mars/Olympus', expectedUpdatedAt: updatedAt }), { params: Promise.resolve({ tripId }) });
    expect(response.status).toBe(400);
    expect(from).not.toHaveBeenCalled();
  });

  it('requires the current trip version', async () => {
    const response = await PATCH(request({ timeZone: 'Europe/London' }), { params: Promise.resolve({ tripId }) });
    expect(response.status).toBe(400);
    expect(from).not.toHaveBeenCalled();
  });
});
