import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  rows: [] as Record<string, unknown>[],
  connection: null as Record<string, unknown> | null,
  getToken: vi.fn(),
  writes: [] as Array<{ table: string; op: string }>,
  rootRow: null as Record<string, unknown> | null,
  singleRow: null as Record<string, unknown> | null,
}));

vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...a: unknown[]) => m.verifyUser(...a) }));
vi.mock('@/lib/googleDrive/client', () => ({ getGoogleDriveAccessToken: (...a: unknown[]) => m.getToken(...a) }));
vi.mock('@/lib/supabaseAdmin', () => {
  const chain = (table: string) => {
    const q: Record<string, unknown> = {};
    q.select = vi.fn(() => q);
    q.eq = vi.fn(() => q);
    q.order = vi.fn(() => Promise.resolve({ data: m.rows, error: null }));
    q.maybeSingle = vi.fn(() => Promise.resolve({ data: table === 'drive_roots' ? m.rootRow : m.connection, error: null }));
    q.upsert = vi.fn(() => {
      m.writes.push({ table, op: 'upsert' });
      return q;
    });
    q.single = vi.fn(() => Promise.resolve({ data: m.singleRow, error: null }));
    q.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve({ data: null, error: null, count: 0 }).then(resolve, reject);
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
  scopes: 'openid email https://www.googleapis.com/auth/drive.file',
  expires_at: '2099-01-01T00:00:00.000Z',
};

const OLD_FULL_SCOPE_ROW = {
  ...MISSING_SCOPE_ROW,
  id: 'conn-3',
  scopes: 'openid email https://www.googleapis.com/auth/drive',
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

  it('flags an old full-drive connection for reconnect so Drive narrows to drive.file', async () => {
    m.rows = [OLD_FULL_SCOPE_ROW];
    const response = await getStatus(statusRequest());
    expect(response.status).toBe(200);
    const connection = (await response.json()).connections[0];
    expect(connection.has_drive_scope).toBe(false);
    expect(connection.needs_reconnect).toBe(true);
    expect(connection.reconnect_reason).toBe('missing_drive_scope');
  });

  it('reports a healthy connection when the drive.file scope is granted', async () => {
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
    m.rootRow = null;
    m.singleRow = null;
    m.getToken.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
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

  it('rejects an old full-drive connection when saving a picked root', async () => {
    m.connection = OLD_FULL_SCOPE_ROW;
    const response = await postRoot(rootsRequest({ connectionId: 'conn-3', folderId: 'folder-1' }));
    expect(response.status).toBe(409);
    const payload = await response.json();
    expect(payload.needsReconnect).toBe(true);
    expect(payload.error).toMatch(/reconnect/i);
    expect(m.getToken).not.toHaveBeenCalled();
    expect(m.writes).toEqual([]);
  });

  it('saves a Drive folder picked three levels deep as the root and keeps its folder id', async () => {
    m.connection = DRIVE_SCOPE_ROW;
    m.rootRow = null;
    m.singleRow = {
      id: 'root-1', name: 'Job 12', folder_id: 'nested-3', drive_id: null,
      location_kind: 'my_drive', route_key: 'job-12', is_default: true, is_active: true,
    };
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ id: 'nested-3', name: 'Job 12', mimeType: 'application/vnd.google-apps.folder', driveId: null }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const response = await postRoot(rootsRequest({ connectionId: 'conn-2', folderId: 'nested-3' }));
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload.root).toMatchObject({ folder_id: 'nested-3', name: 'Job 12', location_kind: 'my_drive' });
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toContain('/files/nested-3');
    expect(m.writes).toEqual([{ table: 'drive_roots', op: 'upsert' }]);
  });
});
