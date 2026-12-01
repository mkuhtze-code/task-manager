import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  verify: vi.fn(),
  from: vi.fn(),
  query: null as any,
}));

vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => mocks.verify(...args) }));
vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: { from: (...args: unknown[]) => mocks.from(...args) } }));

import { GET } from '@/app/api/incoming/proposals/route';

describe('incoming proposal queue', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verify.mockResolvedValue({ ok: true, userId: 'owner-1', email: 'owner@example.com' });
    const query: any = {};
    query.select = vi.fn(() => query);
    query.eq = vi.fn(() => query);
    query.in = vi.fn(() => query);
    query.gt = vi.fn(() => query);
    query.order = vi.fn(() => query);
    query.limit = vi.fn(() => query);
    query.then = (resolve: (value: unknown) => unknown) => Promise.resolve({
      data: [{ id: 'batch-1', user_id: 'owner-1', source: 'email', status: 'needs_review' }],
      error: null,
    }).then(resolve);
    mocks.query = query;
    mocks.from.mockReturnValue(query);
  });

  it('requires an authenticated workspace owner', async () => {
    mocks.verify.mockResolvedValue({ ok: false, error: 'Missing authorization token', status: 401 });
    const response = await GET(new NextRequest('https://dokkit.space/app/api/incoming/proposals'));
    expect(response.status).toBe(401);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('returns only the signed-in owner’s unexpired review batches', async () => {
    const response = await GET(new NextRequest('https://dokkit.space/app/api/incoming/proposals', {
      headers: { authorization: 'Bearer session-token' },
    }));
    expect(response.status).toBe(200);
    expect(mocks.from).toHaveBeenCalledWith('integration_proposals');
    expect(mocks.query.eq).toHaveBeenCalledWith('user_id', 'owner-1');
    expect(mocks.query.in).toHaveBeenCalledWith('status', ['needs_review', 'approved']);
    expect(mocks.query.gt).toHaveBeenCalledWith('expires_at', expect.any(String));
    expect((await response.json()).proposals).toHaveLength(1);
  });
});
