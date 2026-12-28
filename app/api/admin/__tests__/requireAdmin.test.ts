import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { verifyUser, checkRateLimit, from } = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  checkRateLimit: vi.fn(),
  from: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => verifyUser(...args) }));
vi.mock('@/lib/ratelimit', () => ({ checkRateLimit: (...args: unknown[]) => checkRateLimit(...args) }));
vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: { from: (...args: unknown[]) => from(...args) } }));

import { requireAdmin } from '@/lib/admin/requireAdmin';
import { GET as listUsers } from '@/app/api/admin/users/route';
import { GET as listPlans } from '@/app/api/admin/plans/route';
import { GET as listAudit } from '@/app/api/admin/audit-log/route';
import { GET as activeAnnouncement } from '@/app/api/announcements/active/route';

function req() {
  return new NextRequest('https://dokkit.space/app/api/admin/users', {
    headers: { authorization: 'Bearer token' },
  });
}

function adminQuery(row: unknown) {
  return {
    select: vi.fn(() => adminQuery(row)),
    eq: vi.fn(() => adminQuery(row)),
    maybeSingle: vi.fn().mockResolvedValue({ data: row, error: null }),
  };
}

describe('requireAdmin boundary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    checkRateLimit.mockResolvedValue({ allowed: true, remaining: 10 });
  });

  it('rejects a request with no valid session with 401', async () => {
    verifyUser.mockResolvedValue({ ok: false, error: 'Missing authorization token', status: 401 });
    const res = await requireAdmin(req());
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.response.status).toBe(401);
    expect(from).not.toHaveBeenCalled();
  });

  it('rejects a terminated or invalid account with 403', async () => {
    verifyUser.mockResolvedValue({ ok: false, error: 'This account is no longer active', status: 403 });
    const res = await requireAdmin(req());
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.response.status).toBe(403);
  });

  it('rejects a signed-in non-admin with 403', async () => {
    verifyUser.mockResolvedValue({ ok: true, userId: 'user-1', email: 'user@example.com' });
    from.mockReturnValue(adminQuery(null));
    const res = await requireAdmin(req());
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.response.status).toBe(403);
    expect(from).toHaveBeenCalledWith('admins');
  });

  it('returns 429 when the admin is rate limited', async () => {
    verifyUser.mockResolvedValue({ ok: true, userId: 'owner-1', email: 'owner@example.com' });
    checkRateLimit.mockResolvedValue({ allowed: false, remaining: 0 });
    const res = await requireAdmin(req());
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.response.status).toBe(429);
  });

  it('allows an owner and returns the role', async () => {
    verifyUser.mockResolvedValue({ ok: true, userId: 'owner-1', email: 'owner@example.com' });
    from.mockReturnValue(adminQuery({ user_id: 'owner-1', role: 'owner' }));
    const res = await requireAdmin(req(), 'plans.write');
    expect(res).toEqual({ ok: true, userId: 'owner-1', email: 'owner@example.com', role: 'owner' });
  });

  it('denies an admin on an owner-only permission with 403', async () => {
    verifyUser.mockResolvedValue({ ok: true, userId: 'admin-1', email: 'admin@example.com' });
    from.mockReturnValue(adminQuery({ user_id: 'admin-1', role: 'admin' }));
    const res = await requireAdmin(req(), 'plans.write');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.response.status).toBe(403);
  });

  it('denies a support role on a write permission with 403', async () => {
    verifyUser.mockResolvedValue({ ok: true, userId: 'support-1', email: 'support@example.com' });
    from.mockReturnValue(adminQuery({ user_id: 'support-1', role: 'support' }));
    const res = await requireAdmin(req(), 'users.write');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.response.status).toBe(403);
  });

  it('defaults a pre-migration admin row without role to the least-privileged support role', async () => {
    verifyUser.mockResolvedValue({ ok: true, userId: 'admin-2', email: 'admin2@example.com' });
    from.mockReturnValue(adminQuery({ user_id: 'admin-2' }));
    const allowed = await requireAdmin(req(), 'view');
    expect(allowed.ok).toBe(true);
    if (allowed.ok) expect(allowed.role).toBe('support');
    const denied = await requireAdmin(req(), 'users.write');
    expect(denied.ok).toBe(false);
    const deniedOwner = await requireAdmin(req(), 'plans.write');
    expect(deniedOwner.ok).toBe(false);
  });
});

describe('non-admin users are denied on every admin route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    verifyUser.mockResolvedValue({ ok: true, userId: 'user-1', email: 'user@example.com' });
    checkRateLimit.mockResolvedValue({ allowed: true, remaining: 10 });
    from.mockReturnValue(adminQuery(null));
  });

  it.each([
    ['users list', listUsers],
    ['plans list', listPlans],
    ['audit log', listAudit],
  ])('%s returns 403 for a signed-in non-admin', async (_name, handler) => {
    const res = await handler(req() as any);
    expect(res.status).toBe(403);
  });

  it('announcements/active returns 401 without a session and text only for a signed-in user', async () => {
    verifyUser.mockResolvedValueOnce({ ok: false, error: 'Missing authorization token', status: 401 });
    const denied = await activeAnnouncement(new Request('https://dokkit.space/app/api/announcements/active'));
    expect(denied.status).toBe(401);

    verifyUser.mockResolvedValueOnce({ ok: true, userId: 'user-1', email: 'user@example.com' });
    from.mockReturnValue(adminQuery(null));
    const ok = await activeAnnouncement(new NextRequest('https://dokkit.space/app/api/announcements/active'));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ announcement: null });
  });
});
