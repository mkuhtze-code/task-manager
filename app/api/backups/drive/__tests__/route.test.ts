import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { runConfiguredDriveBackup } = vi.hoisted(() => ({ runConfiguredDriveBackup: vi.fn() }));

vi.mock('@/lib/logError', () => ({ logError: vi.fn() }));
vi.mock('@/lib/admin/errorDigest', () => ({
  isCronAuthorized: (req: NextRequest) => {
    const auth = req.headers.get('authorization') || '';
    const secrets = [process.env.CRON_SECRET, process.env.CRON_CHECK_SECRET].filter(Boolean);
    return secrets.some((secret) => auth === `Bearer ${secret}`);
  },
}));
vi.mock('@/lib/backups/driveBackupRunner', () => ({ runConfiguredDriveBackup }));

import { GET } from '../route';

const originalCronSecret = process.env.CRON_SECRET;
const originalCheckSecret = process.env.CRON_CHECK_SECRET;

function cronRequest(headers: Record<string, string> = {}) {
  return new NextRequest('http://localhost/api/backups/drive', { method: 'GET', headers });
}

describe('Google Drive backup cron route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.CRON_CHECK_SECRET;
    process.env.CRON_SECRET = 'cron-test-secret';
  });

  afterEach(() => {
    if (originalCronSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalCronSecret;
    if (originalCheckSecret === undefined) delete process.env.CRON_CHECK_SECRET;
    else process.env.CRON_CHECK_SECRET = originalCheckSecret;
  });

  it('rejects a request without the cron secret', async () => {
    const res = await GET(cronRequest({ 'user-agent': 'vercel-cron/1.0' }));
    expect(res.status).toBe(401);
    expect(runConfiguredDriveBackup).not.toHaveBeenCalled();
  });

  it('returns skipped when the owner has not turned Drive backup on', async () => {
    runConfiguredDriveBackup.mockResolvedValue({ ok: true, skipped: 'disabled' });
    const res = await GET(cronRequest({ authorization: 'Bearer cron-test-secret' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, skipped: 'disabled' });
  });

  it('returns a reconnect status so the admin page can show the message', async () => {
    runConfiguredDriveBackup.mockResolvedValue({ ok: false, status: 409, error: 'Google Drive needs reconnecting', needsReconnect: true });
    const res = await GET(cronRequest({ authorization: 'Bearer cron-test-secret' }));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ ok: false, status: 409, error: 'Google Drive needs reconnecting', needsReconnect: true });
  });

  it('fails closed when CRON_SECRET is not set, even with a spoofable Vercel header', async () => {
    delete process.env.CRON_SECRET;
    runConfiguredDriveBackup.mockResolvedValue({ ok: true, skipped: 'disabled' });
    const res = await GET(cronRequest({ 'user-agent': 'vercel-cron/1.0', 'x-vercel-cron-schedule': '* * * * *' }));
    expect(res.status).toBe(401);
    expect(runConfiguredDriveBackup).not.toHaveBeenCalled();
  });

  it('accepts CRON_CHECK_SECRET in the Bearer header', async () => {
    delete process.env.CRON_SECRET;
    process.env.CRON_CHECK_SECRET = 'check-secret';
    runConfiguredDriveBackup.mockResolvedValue({ ok: true, skipped: 'disabled' });
    const res = await GET(cronRequest({ authorization: 'Bearer check-secret' }));
    expect(res.status).toBe(200);
  });
});
