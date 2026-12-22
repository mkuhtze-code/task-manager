import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  gate: vi.fn(),
  ensure: vi.fn(),
  token: vi.fn(),
  tables: {} as Record<string, unknown[]>,
  job: { id: 'job-1', name: 'Kitchen refit', client: null, location_text: null } as Record<string, unknown> | null,
  link: { id: 'link-1', connection_id: 'conn-1', root_id: 'root-1', template_id: null, drive_folder_id: 'new-job', drive_id: null, folder_name: 'Kitchen refit', link_mode: 'provisioned', applied_template_version: null, last_verified_at: '2026-12-22T00:00:00.000Z' },
  upserted: {} as Record<string, unknown>,
}));

vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => m.verifyUser(...args) }));
vi.mock('@/lib/billing/serverEntitlements', () => ({ assertCanUseFeature: (...args: unknown[]) => m.gate(...args) }));
vi.mock('@/lib/googleDrive/client', () => ({ getGoogleDriveAccessToken: (...args: unknown[]) => m.token(...args) }));
vi.mock('@/lib/googleDrive/files', () => ({ ensureDriveFolder: (...args: unknown[]) => m.ensure(...args) }));
vi.mock('@/lib/supabaseAdmin', () => {
  const chain = (table: string) => {
    const q: Record<string, unknown> = {};
    q.select = vi.fn(() => q);
    q.eq = vi.fn(() => q);
    q.order = vi.fn(() => Promise.resolve({ data: m.tables[table] ?? [], error: null }));
    q.maybeSingle = vi.fn(() => Promise.resolve({ data: table === 'jobs' ? m.job : null, error: null }));
    q.upsert = vi.fn((payload: Record<string, unknown>) => {
      m.upserted = payload;
      return q;
    });
    q.single = vi.fn(() => Promise.resolve({ data: { ...m.link, ...m.upserted }, error: null }));
    return q;
  };
  return { supabaseAdmin: { from: vi.fn((table: string) => chain(table)) } };
});

import { POST } from '@/app/api/jobs/[jobId]/drive-provision/route';

function provisionRequest(body: Record<string, unknown>) {
  return new NextRequest('https://dokkit.space/app/api/jobs/job-1/drive-provision', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('Drive provision route with a nested root', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.verifyUser.mockResolvedValue({ ok: true, userId: 'user-1' });
    m.gate.mockResolvedValue({ ok: true });
    m.token.mockResolvedValue('drive-token');
    m.job = { id: 'job-1', name: 'Kitchen refit', client: null, location_text: null };
    m.tables = {
      drive_routing_rules: [],
      drive_roots: [{ id: 'root-1', name: 'Job 12', folder_id: 'lvl3-nested', drive_id: null, connection_id: 'conn-1', location_kind: 'my_drive', is_active: true }],
      drive_folder_templates: [],
    };
    m.upserted = {};
    m.ensure.mockImplementation(async (_token: string, _parentId: string, name: string) => ({
      folder: { id: 'new-' + name, name, driveId: null }, created: true,
    }));
  });

  it('creates the Job folder under a root saved three levels deep', async () => {
    const response = await POST(provisionRequest({ rootId: 'root-1' }));
    expect(response.status).toBe(200);
    expect(m.ensure).toHaveBeenCalledWith('drive-token', 'lvl3-nested', 'Kitchen refit');
    const payload = await response.json();
    expect(payload.link).toMatchObject({ drive_folder_id: 'new-Kitchen refit', root_id: 'root-1' });
  });
});
