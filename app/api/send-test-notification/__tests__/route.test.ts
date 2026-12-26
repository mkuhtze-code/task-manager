import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  checkRateLimit: vi.fn(),
  deliverFcmToUser: vi.fn(),
  from: vi.fn(),
  sendNotification: vi.fn(),
  logError: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({ verifyUser: mocks.verifyUser }));
vi.mock('@/lib/ratelimit', () => ({ checkRateLimit: mocks.checkRateLimit }));
vi.mock('@/lib/fcm/deliverToUser', () => ({ deliverFcmToUser: mocks.deliverFcmToUser }));
vi.mock('@/lib/logError', () => ({ logError: mocks.logError }));
vi.mock('@/lib/supabaseAdmin', () => ({
  supabaseAdmin: { from: mocks.from },
}));
vi.mock('@/lib/webpush', () => ({
  default: { sendNotification: mocks.sendNotification },
  HIGH_PRIORITY_OPTIONS: { urgency: 'high' },
}));

import { POST } from '@/app/api/send-test-notification/route';

function request() {
  return new NextRequest('https://dokkit.space/app/api/send-test-notification', {
    method: 'POST',
    headers: { authorization: 'Bearer token', 'content-type': 'application/json' },
    body: '{}',
  });
}

function installDb(subs: Array<Record<string, unknown>>) {
  mocks.from.mockImplementation((table: string) => {
    if (table === 'push_subscriptions') {
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.eq = () => chain;
      chain.delete = () => chain;
      chain.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
        Promise.resolve({ data: subs, error: null }).then(resolve, reject);
      return chain;
    }
    const chain: Record<string, unknown> = {};
    chain.select = () => chain;
    chain.eq = () => chain;
    chain.maybeSingle = () => Promise.resolve({ data: { notification_style: 'default' }, error: null });
    return chain;
  });
}

beforeEach(() => {
  mocks.verifyUser.mockResolvedValue({ ok: true, userId: 'user-1' });
  mocks.checkRateLimit.mockResolvedValue({ allowed: true });
  mocks.deliverFcmToUser.mockResolvedValue({
    attempted: 0,
    sent: 0,
    failed: 0,
    notConfigured: false,
  });
  mocks.sendNotification.mockResolvedValue({});
  mocks.logError.mockResolvedValue(undefined);
  mocks.from.mockReset();
  vi.stubEnv('VAPID_SUBJECT', '');
  vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', '');
  vi.stubEnv('VAPID_PRIVATE_KEY', '');
  vi.stubEnv('FIREBASE_SERVICE_ACCOUNT_JSON', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('POST /api/send-test-notification', () => {
  it('reports the missing server setup instead of a generic or connection error', async () => {
    installDb([]);
    const res = await POST(request());
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toContain('FIREBASE_SERVICE_ACCOUNT_JSON');
    expect(body.error).toContain('VAPID_SUBJECT');
    expect(body.error).toContain('NEXT_PUBLIC_VAPID_PUBLIC_KEY');
    expect(body.error).toContain('VAPID_PRIVATE_KEY');
  });

  it('names the missing VAPID variables when a web push subscription exists', async () => {
    installDb([{ id: 'sub-1', endpoint: 'https://push.example/1', p256dh: 'p', auth: 'a' }]);
    const res = await POST(request());
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toContain('VAPID_SUBJECT, NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY');
    expect(mocks.sendNotification).not.toHaveBeenCalled();
  });

  it('reports missing FIREBASE_SERVICE_ACCOUNT_JSON when a web FCM token exists', async () => {
    installDb([]);
    mocks.deliverFcmToUser.mockResolvedValue({
      attempted: 1,
      sent: 0,
      failed: 1,
      notConfigured: true,
      error: 'FIREBASE_SERVICE_ACCOUNT_JSON is not configured',
    });
    const res = await POST(request());
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toContain('FIREBASE_SERVICE_ACCOUNT_JSON');
  });

  it('sends through web push when VAPID is configured', async () => {
    vi.stubEnv('VAPID_SUBJECT', 'mailto:owner@dokkit.space');
    vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', 'public');
    vi.stubEnv('VAPID_PRIVATE_KEY', 'private');
    installDb([{ id: 'sub-1', endpoint: 'https://push.example/1', p256dh: 'p', auth: 'a' }]);
    const res = await POST(request());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, channel: 'vapid', sent: 1 });
  });
});
