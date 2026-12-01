import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { verifyUser, authenticateClaudeRequest, assertCanUseMeetings, from } = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  authenticateClaudeRequest: vi.fn(),
  assertCanUseMeetings: vi.fn(),
  from: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => verifyUser(...args) }));
vi.mock('@/lib/claudeAuth', () => ({ authenticateClaudeRequest: (...args: unknown[]) => authenticateClaudeRequest(...args) }));
vi.mock('@/lib/billing/serverEntitlements', () => ({ assertCanUseMeetings: (...args: unknown[]) => assertCanUseMeetings(...args) }));
vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: { from: (...args: unknown[]) => from(...args) } }));

import { POST } from '@/app/api/meetings/route';

function request(body: unknown) {
  return new NextRequest('https://dokkit.space/app/api/meetings', {
    method: 'POST',
    headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('meeting creation API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authenticateClaudeRequest.mockResolvedValue({ ok: true, userId: 'owner-1', tokenId: 'key-1', scopes: ['meetings:manage'], authMethod: 'integration_token' });
    verifyUser.mockResolvedValue({ ok: false, error: 'Not a browser session', status: 401 });
    assertCanUseMeetings.mockResolvedValue({ ok: true });
    const query: any = {
      insert: vi.fn(() => query),
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
      single: vi.fn().mockResolvedValue({ data: { id: 'meeting-1' }, error: null }),
    };
    from.mockReturnValue(query);
  });

  it('accepts meetings:manage and marks the created record as Claude-originated', async () => {
    const response = await POST(request({ text: 'Riverside inspection', durationMins: 60, requestId: 'a8d79a38-5205-4ca8-bcf9-611a043ac473' }));
    expect(response.status).toBe(200);
    expect(verifyUser).not.toHaveBeenCalled();
    expect(assertCanUseMeetings).toHaveBeenCalledWith('owner-1');
    expect(from).toHaveBeenCalledWith('meetings');
    const query = from.mock.results[0].value;
    expect(query.insert).toHaveBeenCalledWith(expect.objectContaining({ user_id: 'owner-1', source: 'claude' }));
  });

  it('rejects a job link that does not belong to the authenticated owner', async () => {
    const jobQuery: any = {
      select: vi.fn(() => jobQuery),
      eq: vi.fn(() => jobQuery),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    };
    from.mockImplementation((table: string) => {
      if (table === 'jobs') return jobQuery;
      throw new Error('Meeting insert should not run for a foreign job');
    });
    const response = await POST(request({ text: 'Riverside inspection', jobId: 'foreign-job-id', requestId: 'b8d79a38-5205-4ca8-bcf9-611a043ac474' }));
    expect(response.status).toBe(400);
    expect(from).toHaveBeenCalledWith('jobs');
  });
});
