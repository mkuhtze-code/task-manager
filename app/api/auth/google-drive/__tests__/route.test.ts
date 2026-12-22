import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  rows: [] as Record<string, unknown>[],
  connection: null as Record<string, unknown> | null,
  getToken: vi.fn(),
  writes: [] as Array<{ table: string; op: string }>,
}));

vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...a: unknown[]) => m.verifyUser(...a) }));
vi.mock('@/lib/googleDrive/client', () => ({ getGoogleDriveAccessToken: (...a: unknown[]) => m.getToken(...a) }));
vi.mock('@/lib/supabaseAdmin', () => {
  const chain = (table: string) => {
    const q: Record<string, unknown> = {};
    q.select = vi.fn(() => q);
    q.eq = vi.fn(() => q);
    q.order = vi.fn(() => Promise.resolve({ data: m.rows, error: null }));
    q.maybeSingle = vi.fn(() => Promise.resolve({ data: m.connection, error: null }));
    q.upsert = vi.fn(() => {
      m.writes.push({ table, op: 'upsert' });
      return q;
    });
    q.single = vi.fn(() => Promise.resolve({ data: null, error: null }));
    return q;
  };
  return { supabaseAdmin: { from: vi.fn((table: string) => chain(table)) } };
});

import { GET as getStatus } from '@/app/api/auth/google-drive/status/route';
import { POST as postRoot } from '@/app/api/auth/google-drive/roots/route';

const MISSING_SCOPE_ROW = {
  id: 'conn-1',
  connected_email: 'mkuhtze@gmail.com',
  connection_status: 'connected',
  scopes: 'openid https://www.googleapis.com/auth/userinfo.email',
  expires_at: '2026-12-11T22:10:00.000Z',
  refresh_token: 'encrypted-refresh-secret',
  updated_at: '2026-12-10T22:10:00.000Z',
  last_error: null,
};

const DRIVE_SCOPE_ROW = {
  ...MISSING_SCOPE_ROW,
  id: 'conn-2',
  scopes: 'openid email https://www.googleapis.com/auth/drive',
  expires_at: '2099-01-01T00:00:00.000Z',
};

const OLD_FILE_SCOPE_ROW = {
  ...MISSING_SCOPE_ROW,
  id: 'conn-3',
  scopes: 'openid email https://www.googleapis.com/auth/drive.file',
  expires_at: '2099-01-01T00:00:00.000Z',
};

function statusRequest() {
  return new NextRequest('https://www.googleapis.com/app/api/auth/google-drive/status', { method: 'GET' });
}

function rootsRequest(body: unknown) {
  return new NextRequest('https://dokkit.space/app/api/auth/google-drive/roots', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('Google Drive status route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.verifyUser.mockResolvedValue({ ok: true, userId: 'user-1' });
    m.rows = [];
    m.connection = null;
    m.writes = [];
  });

  it('flags a connection that lacks the Drive scope for reconnect and hides tokens', async () => {
    m.rows = [MISSING_SCOPE_ROW];
    const response = await getStatus(statusRequest());
    expect(response.status).toBe(200);
    const payload = await response.json();
    const connection = payload.connections[0];
    expect(connection.has_drive_scope).toBe(false);
    expect(connection.token_stale).toBe(true);
    expect(connection.needs_reconnect).toBe(true);
    expect(connection.healthy).toBe(false);
    expect(connection.reconnect_reason).toBe('missing_drive_scope');
    expect(connection.refresh_token).toBeUndefined();
    expect(JSON.stringify(payload)).not.toContain('encrypted-refresh-secret');
    expect(connection.last_error).toBeNull();
  });

  it('flags an old drive.file connection for reconnect so folder trees can be read', async () => {
    m.rows = [OLD_FILE_SCOPE_ROW];
    const response = await getStatus(statusRequest());
    expect(response.status).toBe(200);
    const connection = (await response.json()).connections[0];
    expect(connection.has_drive_scope).toBe(false);
    expect(connection.needs_reconnect).toBe(true);
    expect(connection.reconnect_reason).toBe('missing_drive_scope');
  });

  it('reports a healthy connection when the Drive scope is granted', async () => {
    m.rows = [DRIVE_SCOPE_ROW];
    const response = await getStatus(statusRequest());
    expect(response.status).toBe(200);
    const connection = (await response.json()).connections[0];
    expect(connection.has_drive_scope).toBe(true);
    expect(connection.token_stale).toBe(false);
    expect(connection.needs_reconnect).toBe(false);
    expect(connection.healthy).toBe(true);
    expect(connection.refresh_token).toBeUndefined();
  });
});

describe('Google Drive roots route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.verifyUser.mockResolvedValue({ ok: true, userId: 'user-1' });
    m.rows = [];
    m.connection = null;
    m.writes = [];
    m.getToken.mockReset();
  });

  it('asks for reconnect when the stored grant lacks Drive permission', async () => {
    m.connection = { id: 'conn-1', connection_status: 'connected', scopes: MISSING_SCOPE_ROW.scopes, expires_at: MISSING_SCOPE_ROW.expires_at, refresh_token: 'encrypted-refresh-secret' };
    const response = await postRoot(rootsRequest({ connectionId: 'conn-1', folderId: 'folder-1' }));
    expect(response.status).toBe(409);
    const payload = await response.json();
    expect(payload.needsReconnect).toBe(true);
    expect(payload.error).toMatch(/reconnect/i);
    expect(payload.error).toMatch(/grant folder access/i);
    expect(payload.error).not.toMatch(/could not verify/i);
    expect(m.getToken).not.toHaveBeenCalled();
    expect(m.writes).toEqual([]);
  });

  it('still requires a connection and folder', async () => {
    const response = await postRoot(rootsRequest({ connectionId: 'conn-1' }));
    expect(response.status).toBe(400);
  });
});
