import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { verifyUser, loadEntitlementsForUser } = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  loadEntitlementsForUser: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({ verifyUser }));
vi.mock('@/lib/billing/serverEntitlements', () => ({ loadEntitlementsForUser }));

import { GET } from '../route';

function request() {
  return new Request('http://localhost/api/entitlements/owner', {
    headers: { authorization: 'Bearer token' },
  }) as never;
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllEnvs());

describe('GET /api/entitlements/owner', () => {
  it('rejects a request without a valid session', async () => {
    verifyUser.mockResolvedValue({ ok: false, status: 401, error: 'Missing authorization token' });
    const res = await GET(request());
    expect(res.status).toBe(401);
    expect(loadEntitlementsForUser).not.toHaveBeenCalled();
  });

  it('returns isOwner true only when the server says owner', async () => {
    verifyUser.mockResolvedValue({ ok: true, userId: 'owner-id', email: null });
    loadEntitlementsForUser.mockResolvedValue({ isOwner: true });
    const res = await GET(request());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ isOwner: true });
    expect(loadEntitlementsForUser).toHaveBeenCalledWith('owner-id');
  });

  it('returns isOwner false for a non-owner', async () => {
    verifyUser.mockResolvedValue({ ok: true, userId: 'member-id', email: null });
    loadEntitlementsForUser.mockResolvedValue({ isOwner: false });
    const res = await GET(request());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ isOwner: false });
  });
});
