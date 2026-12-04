import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { verifyUser, authenticateClaudeRequest, assertCanUseFeature, from } = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  authenticateClaudeRequest: vi.fn(),
  assertCanUseFeature: vi.fn(),
  from: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => verifyUser(...args) }));
vi.mock('@/lib/claudeAuth', () => ({ authenticateClaudeRequest: (...args: unknown[]) => authenticateClaudeRequest(...args) }));
vi.mock('@/lib/billing/serverEntitlements', () => ({ assertCanUseFeature: (...args: unknown[]) => assertCanUseFeature(...args) }));
vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: { from: (...args: unknown[]) => from(...args) } }));

import { POST } from '@/app/api/jobs/route';

function request(body: unknown) {
  return new NextRequest('https://dokkit.space/app/api/jobs', {
    method: 'POST',
    headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('job creation API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authenticateClaudeRequest.mockResolvedValue({ ok: true, userId: 'owner-1', tokenId: 'key-1', scopes: ['jobs:manage'], authMethod: 'integration_token' });
    verifyUser.mockResolvedValue({ ok: false, error: 'Not a browser session', status: 401 });
    assertCanUseFeature.mockResolvedValue({ ok: true });
    const query: any = {
      insert: vi.fn(() => query),
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
      single: vi.fn().mockResolvedValue({ data: { id: 'job-1', name: 'Riverside' }, error: null }),
    };
    from.mockReturnValue(query);
  });

  it('accepts jobs:manage and uses the authenticated owner for the existing job insert', async () => {
    const response = await POST(request({ name: 'Riverside', client: 'Resi Build', scheduledDate: '2026-12-03', requestId: 'a8d79a38-5205-4ca8-bcf9-611a043ac473' }));
    expect(response.status).toBe(201);
    expect(verifyUser).not.toHaveBeenCalled();
    expect(assertCanUseFeature).toHaveBeenCalledWith('owner-1', 'jobs');
    expect(from).toHaveBeenCalledWith('jobs');
    const query = from.mock.results[0].value;
    expect(query.insert).toHaveBeenCalledWith(expect.objectContaining({ user_id: 'owner-1', name: 'Riverside' }));
  });

  it('replays an existing job only when every persisted field matches the request key', async () => {
    const query = from.mock.results[0].value;
    query.maybeSingle.mockResolvedValue({
      data: { id: 'job-1', name: 'Riverside', client: 'Resi Build', location_text: 'Mellons Bay', lat: -36.9, lng: 174.9, scheduled_date: '2026-12-03' },
      error: null,
    });
    const response = await POST(request({
      name: 'Riverside', client: 'Resi Build', locationText: 'Mellons Bay',
      lat: -36.9, lng: 174.9, scheduledDate: '2026-12-03',
      requestId: 'a8d79a38-5205-4ca8-bcf9-611a043ac473',
    }));
    expect(response.status).toBe(200);
    expect((await response.json()).alreadyExisted).toBe(true);
    expect(query.insert).not.toHaveBeenCalled();
  });

  it('rejects reuse of a job request key with different coordinates', async () => {
    const query = from.mock.results[0].value;
    query.maybeSingle.mockResolvedValue({
      data: { id: 'job-1', name: 'Riverside', client: 'Resi Build', location_text: 'Mellons Bay', lat: -36.9, lng: 174.9, scheduled_date: '2026-12-03' },
      error: null,
    });
    const response = await POST(request({
      name: 'Riverside', client: 'Resi Build', locationText: 'Mellons Bay',
      lat: -36.8, lng: 174.9, scheduledDate: '2026-12-03',
      requestId: 'a8d79a38-5205-4ca8-bcf9-611a043ac473',
    }));
    expect(response.status).toBe(409);
    expect(query.insert).not.toHaveBeenCalled();
  });

  it('recovers the winning job insert when duplicate requests race', async () => {
    const query = from.mock.results[0].value;
    query.maybeSingle
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { id: 'job-1', name: 'Riverside', client: null, location_text: null, lat: null, lng: null, scheduled_date: null }, error: null });
    query.single.mockResolvedValue({ data: null, error: { code: '23505', message: 'duplicate request key' } });
    const response = await POST(request({ name: 'Riverside', requestId: 'a8d79a38-5205-4ca8-bcf9-611a043ac473' }));
    expect(response.status).toBe(200);
    expect((await response.json()).alreadyExisted).toBe(true);
    expect(query.insert).toHaveBeenCalledOnce();
  });

  it('enforces the jobs entitlement before writing', async () => {
    assertCanUseFeature.mockResolvedValue({ ok: false, status: 403, error: 'Jobs requires a Dokkit plan' });
    const response = await POST(request({ name: 'Riverside' }));
    expect(response.status).toBe(403);
    expect(from).not.toHaveBeenCalled();
  });
});
