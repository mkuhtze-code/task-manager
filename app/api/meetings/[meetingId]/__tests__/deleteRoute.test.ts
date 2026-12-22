import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  claudeAuth: vi.fn(),
  gate: vi.fn(),
  from: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => m.verifyUser(...args) }));
vi.mock('@/lib/claudeAuth', () => ({ authenticateClaudeRequest: (...args: unknown[]) => m.claudeAuth(...args) }));
vi.mock('@/lib/billing/serverEntitlements', () => ({ assertCanUseMeetings: (...args: unknown[]) => m.gate(...args) }));
vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: { from: (...args: unknown[]) => m.from(...args) } }));

import { DELETE } from '@/app/api/meetings/[meetingId]/route';

const ID = 'm1000000-0000-4000-8000-000000000009';

function call(id = ID) {
  return DELETE(
    new NextRequest(`https://dokkit.space/app/api/meetings/${id}`, { method: 'DELETE' }),
    { params: Promise.resolve({ meetingId: id }) },
  );
}

function installDb(result: { data: Record<string, unknown> | null; error: unknown }) {
  const filters: Array<[string, unknown]> = [];
  const query: any = {
    delete: vi.fn(() => query),
    eq: vi.fn((column: string, value: unknown) => {
      filters.push([column, value]);
      return query;
    }),
    select: vi.fn(() => query),
    maybeSingle: vi.fn(async () => result),
  };
  m.from.mockReturnValue(query);
  return { query, filters };
}

describe('meeting DELETE route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.verifyUser.mockResolvedValue({ ok: true, userId: 'owner-1' });
    m.claudeAuth.mockResolvedValue({ ok: false });
    m.gate.mockResolvedValue({ ok: true });
  });

  it('deletes an owned meeting and scopes the delete to the owner', async () => {
    const { query, filters } = installDb({ data: { id: ID }, error: null });
    const response = await call();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, deleted: true, id: ID });
    expect(query.delete).toHaveBeenCalled();
    expect(filters).toContainEqual(['id', ID]);
    expect(filters).toContainEqual(['user_id', 'owner-1']);
  });

  it('returns 404 when the meeting is not owned', async () => {
    installDb({ data: null, error: null });
    expect((await call()).status).toBe(404);
  });

  it('rejects a machine write and a bad id', async () => {
    m.claudeAuth.mockResolvedValue({ ok: true, userId: 'owner-1' });
    expect((await call()).status).toBe(403);
    m.claudeAuth.mockResolvedValue({ ok: false });
    expect((await call('not valid')).status).toBe(400);
  });
});
