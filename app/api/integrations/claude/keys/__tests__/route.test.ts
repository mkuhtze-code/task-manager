import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { verifyUser, from } = vi.hoisted(() => ({ verifyUser: vi.fn(), from: vi.fn() }));
vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => verifyUser(...args) }));
vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: { from: (...args: unknown[]) => from(...args) } }));

import { POST } from '@/app/api/integrations/claude/keys/route';

function request(body: unknown) {
  return new NextRequest('https://dokkit.space/app/api/integrations/claude/keys', {
    method: 'POST', headers: { authorization: 'Bearer user', 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
}

describe('integration key scopes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    verifyUser.mockResolvedValue({ ok: true, userId: 'user-1' });
    from.mockImplementation(() => {
      const query: any = {
        insert: vi.fn((row: any) => { query.row = row; return query; }),
        select: vi.fn(() => query),
        single: vi.fn(() => Promise.resolve({ data: { id: 'key-1', scopes: query.row?.scopes ?? [] }, error: null })),
      };
      return query;
    });
  });

  it('keeps tasks:delete off a new key by default', async () => {
    const response = await POST(request({ name: 'Claude' }));
    const body = await response.json();
    expect(response.status).toBe(201);
    expect(body.key.scopes).not.toContain('tasks:delete');
    expect(body.key.scopes).toContain('tasks:manage');
    expect(body.token).toMatch(/^dkt_live_/);
  });

  it('adds tasks:delete only with explicit opt-in', async () => {
    const response = await POST(request({ name: 'Claude', allowTaskDelete: true }));
    const body = await response.json();
    expect(response.status).toBe(201);
    expect(body.key.scopes).toContain('tasks:delete');
    expect(body.key.scopes).toContain('tasks:manage');
  });

  it('rejects a non-boolean opt-in before writing', async () => {
    const response = await POST(request({ name: 'Claude', allowTaskDelete: 'yes' }));
    expect(response.status).toBe(400);
    expect(from).not.toHaveBeenCalled();
  });
});
