import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  rateLimit: vi.fn(),
  root: null as Record<string, unknown> | null,
  connection: null as Record<string, unknown> | null,
  token: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => m.verifyUser(...args) }));
vi.mock('@/lib/ratelimit', () => ({ checkRateLimit: (...args: unknown[]) => m.rateLimit(...args) }));
vi.mock('@/lib/googleDrive/client', () => ({ getGoogleDriveAccessToken: (...args: unknown[]) => m.token(...args) }));
vi.mock('@/lib/supabaseAdmin', () => {
  const chain = (table: string) => {
    const q: Record<string, unknown> = {};
    q.select = vi.fn(() => q);
    q.eq = vi.fn(() => q);
    q.maybeSingle = vi.fn(() => Promise.resolve({
      data: table === 'drive_roots' ? m.root : m.connection,
      error: null,
    }));
    return q;
  };
  return { supabaseAdmin: { from: vi.fn((table: string) => chain(table)) } };
});

import { POST } from '@/app/api/drive/browse/route';

const FOLDER = 'application/vnd.google-apps.folder';
const HEALTHY_CONNECTION = {
  id: 'conn-1',
  connection_status: 'connected',
  scopes: 'openid email https://www.googleapis.com/auth/drive.file',
  expires_at: '2099-01-01T00:00:00.000Z',
  refresh_token: 'encrypted-refresh-secret',
};

const NAMES: Record<string, string> = {
  'root-folder': 'Main root',
  lvl1: 'Projects',
  lvl2: '2026',
  lvl3: 'Job 12',
};
const CHILDREN: Record<string, Array<{ id: string; name: string }>> = {
  'root-folder': [{ id: 'lvl1', name: 'Projects' }],
  lvl1: [{ id: 'lvl2', name: '2026' }],
  lvl2: [{ id: 'lvl3', name: 'Job 12' }],
  lvl3: [],
};

function browseRequest(body: Record<string, unknown>) {
  return new NextRequest('https://dokkit.space/app/api/drive/browse', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function jsonResponse(payload: unknown) {
  return { ok: true, status: 200, json: async () => payload, text: async () => JSON.stringify(payload) };
}

describe('Drive browse route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.verifyUser.mockResolvedValue({ ok: true, userId: 'user-1' });
    m.rateLimit.mockResolvedValue({ allowed: true });
    m.token.mockResolvedValue('drive-token');
    m.root = { id: 'root-row', name: 'Main root', folder_id: 'root-folder', connection_id: 'conn-1', is_active: true };
    m.connection = HEALTHY_CONNECTION;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('browses a saved root and nested folders by folder id with no depth limit', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.includes('/files?')) {
        const query = decodeURIComponent(new URL(url).searchParams.get('q') || '');
        const parent = query.match(/'([^']+)' in parents/)?.[1] || '';
        return jsonResponse({ files: (CHILDREN[parent] ?? []).map((item) => ({ ...item, mimeType: FOLDER })) });
      }
      const id = decodeURIComponent(url.match(/\/files\/([^?]+)/)?.[1] || '');
      return jsonResponse({ id, name: NAMES[id], mimeType: FOLDER });
    }));

    const rootResponse = await POST(browseRequest({ rootId: 'root-row', connectionId: 'conn-1' }));
    expect(rootResponse.status).toBe(200);
    const rootPayload = await rootResponse.json();
    expect(rootPayload.folder).toMatchObject({ id: 'root-folder', name: 'Main root' });
    expect(rootPayload.items.map((item: { name: string }) => item.name)).toEqual(['Projects']);

    const firstResponse = await POST(browseRequest({ folderId: 'lvl1', connectionId: 'conn-1' }));
    expect(firstResponse.status).toBe(200);
    expect((await firstResponse.json()).items.map((item: { name: string }) => item.name)).toEqual(['2026']);

    const secondResponse = await POST(browseRequest({ folderId: 'lvl2', connectionId: 'conn-1' }));
    expect(secondResponse.status).toBe(200);
    expect((await secondResponse.json()).items.map((item: { name: string }) => item.name)).toEqual(['Job 12']);

    const thirdResponse = await POST(browseRequest({ folderId: 'lvl3', connectionId: 'conn-1' }));
    expect(thirdResponse.status).toBe(200);
    expect((await thirdResponse.json()).items).toEqual([]);
  });

  it('reads the saved nested root folder id, not a top-level default', async () => {
    m.root = { id: 'root-row', name: 'Job 12', folder_id: 'lvl3', connection_id: 'conn-1', is_active: true };
    vi.stubGlobal('fetch', vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.includes('/files?')) return jsonResponse({ files: [] });
      const id = decodeURIComponent(url.match(/\/files\/([^?]+)/)?.[1] || '');
      return jsonResponse({ id, name: NAMES[id], mimeType: FOLDER });
    }));

    const response = await POST(browseRequest({ rootId: 'root-row' }));
    expect(response.status).toBe(200);
    expect((await response.json()).folder).toMatchObject({ id: 'lvl3', name: 'Job 12' });
  });
});
