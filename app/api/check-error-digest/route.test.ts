import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  selectRows: vi.fn(),
  adminRows: vi.fn(),
  getUser: vi.fn(),
  sendEmail: vi.fn(),
  logError: vi.fn(),
  digest: vi.fn(),
}));

vi.mock('@/lib/supabaseAdmin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const builder: any = {};
      for (const method of ['select', 'eq', 'gte', 'order', 'limit']) {
        builder[method] = () => builder;
      }
      builder.then = (resolve: (value: unknown) => unknown) =>
        Promise.resolve(
          table === 'admins'
            ? { data: mocks.adminRows(), error: null }
            : mocks.selectRows()
        ).then(resolve);
      return builder;
    },
    auth: { admin: { getUserById: (...args: unknown[]) => mocks.getUser(...args) } },
  },
}));
vi.mock('@/lib/logError', () => ({
  logError: (...args: unknown[]) => mocks.logError(...args),
}));
vi.mock('@/lib/billing/stripe', () => ({
  appBaseUrl: () => 'https://dokkit.space/app',
}));
vi.mock('@/lib/email', () => ({
  contactInbox: () => 'support@dokkit.space',
  sendEmail: (...args: unknown[]) => mocks.sendEmail(...args),
  serverErrorDigestAdmin: (...args: unknown[]) => mocks.digest(...args),
}));

import { GET } from './route';
import { groupErrors } from '@/lib/admin/errorDigest';

const SECRET = 'cron-secret';

function call(secret = SECRET) {
  return GET(
    new NextRequest(
      `https://dokkit.space/app/api/check-error-digest?secret=${secret}`
    )
  );
}

function cronCall(authorization?: string) {
  return GET(
    new NextRequest('https://dokkit.space/app/api/check-error-digest', {
      headers: authorization ? { authorization } : {},
    })
  );
}

const CONTENT = { subject: 'digest', html: '<p>html</p>', text: 'text' };

describe('GET /api/check-error-digest', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_CHECK_SECRET = SECRET;
    delete process.env.CRON_SECRET;
    mocks.selectRows.mockReturnValue({ data: [], error: null });
    mocks.adminRows.mockReturnValue([{ user_id: 'admin-1' }]);
    mocks.getUser.mockResolvedValue({
      data: { user: { email: 'admin@dokkit.space' } },
    });
    mocks.digest.mockReturnValue(CONTENT);
    mocks.sendEmail.mockResolvedValue({ ok: true });
  });

  it('rejects a wrong or missing secret and sends nothing', async () => {
    expect((await call('wrong')).status).toBe(401);
    expect((await call('')).status).toBe(401);
    expect((await cronCall()).status).toBe(401);
    expect((await cronCall('Bearer wrong')).status).toBe(401);
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it('accepts the Vercel cron Bearer header', async () => {
    process.env.CRON_SECRET = 'vercel-secret';

    expect((await cronCall('Bearer vercel-secret')).status).toBe(200);
    expect((await cronCall('Bearer wrong')).status).toBe(401);
  });

  it('does not accept an empty Bearer header', async () => {
    process.env.CRON_SECRET = '';

    expect((await cronCall('Bearer ')).status).toBe(401);
  });

  it('sends nothing when there are no new server errors', async () => {
    const response = await call();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      newErrors: 0,
      sent: 0,
    });
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it('sends one digest to the admin addresses', async () => {
    mocks.selectRows.mockReturnValue({
      data: [
        { route: 'teams:invite', message: 'db down', created_at: '2026-12-13T04:00:00Z' },
        { route: 'teams:invite', message: 'db down', created_at: '2026-12-13T03:00:00Z' },
        { route: 'teams:create', message: 'timeout', created_at: '2026-12-13T02:00:00Z' },
      ],
      error: null,
    });

    const response = await call();

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      ok: true,
      newErrors: 3,
      groups: 2,
      sent: 1,
    });
    expect(mocks.digest).toHaveBeenCalledWith(
      expect.objectContaining({
        total: 3,
        hidden: 0,
        windowHours: 24,
        errorsUrl: 'https://dokkit.space/app/admin/errors',
        groups: [
          { route: 'teams:invite', message: 'db down', count: 2 },
          { route: 'teams:create', message: 'timeout', count: 1 },
        ],
      })
    );
    expect(mocks.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: ['admin@dokkit.space'],
        subject: 'digest',
      })
    );
  });

  it('falls back to the support inbox when no admin has an email', async () => {
    mocks.adminRows.mockReturnValue([]);
    mocks.selectRows.mockReturnValue({
      data: [
        { route: 'teams:create', message: 'db down', created_at: '2026-12-13T02:00:00Z' },
      ],
      error: null,
    });

    await call();

    expect(mocks.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: ['support@dokkit.space'] })
    );
  });

  it('returns 500 and logs when the read fails', async () => {
    mocks.selectRows.mockReturnValue({ data: null, error: new Error('db down') });

    const response = await call();

    expect(response.status).toBe(500);
    expect(mocks.logError).toHaveBeenCalledWith(
      'server',
      'check-error-digest:read',
      expect.any(Error),
      expect.objectContaining({ windowHours: 24 })
    );
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it('returns 500 and logs when the send fails', async () => {
    mocks.selectRows.mockReturnValue({
      data: [
        { route: 'teams:create', message: 'db down', created_at: '2026-12-13T02:00:00Z' },
      ],
      error: null,
    });
    mocks.sendEmail.mockResolvedValue({ ok: false, error: 'no key' });

    const response = await call();

    expect(response.status).toBe(500);
    expect(mocks.logError).toHaveBeenCalledWith(
      'server',
      'check-error-digest:send',
      expect.any(Error),
      expect.objectContaining({ newErrors: 1 })
    );
  });

  it('counts rows per route and message, most frequent first', () => {
    const groups = groupErrors([
      { route: 'b', message: 'x', created_at: '' },
      { route: 'a', message: 'y', created_at: '' },
      { route: 'b', message: 'x', created_at: '' },
      { route: null, message: 'z', created_at: '' },
    ]);

    expect(groups).toEqual([
      { route: 'b', message: 'x', count: 2 },
      { route: '', message: 'z', count: 1 },
      { route: 'a', message: 'y', count: 1 },
    ]);
  });
});
