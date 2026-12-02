import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  verifyUser: vi.fn(),
}));

vi.mock('@/lib/supabaseAdmin', () => ({
  supabaseAdmin: { from: (...args: unknown[]) => mocks.from(...args) },
}));
vi.mock('@/lib/verifyUser', () => ({
  verifyUser: (...args: unknown[]) => mocks.verifyUser(...args),
}));

import { GET } from './route';

function query(data: unknown, error: unknown = null) {
  const builder: any = {};
  for (const method of ['select', 'eq', 'in', 'gt', 'order', 'limit']) {
    builder[method] = vi.fn(() => builder);
  }
  builder.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve({ data, error }).then(resolve, reject);
  return builder;
}

describe('Incoming attention summary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyUser.mockResolvedValue({ ok: true, userId: 'user-1' });
    mocks.from.mockImplementation((table: string) => {
      if (table !== 'integration_proposals') throw new Error('Summary must not load linked email or attachment data.');
      return query([
        { proposals: [
          { status: 'pending' },
          { status: 'blocked' },
          { status: 'created' },
          { status: 'excluded' },
        ] },
        { proposals: [{ status: 'pending' }] },
      ]);
    });
  });

  it('counts reviewable proposals without loading email messages or signed attachments', async () => {
    const request = new NextRequest('https://dokkit.space/app/api/incoming/proposals?summary=1');
    const response = await GET(request);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({ count: 3 });
    expect(mocks.from).toHaveBeenCalledOnce();
    expect(mocks.from).toHaveBeenCalledWith('integration_proposals');
    expect(mocks.from.mock.results[0].value.select).toHaveBeenCalledWith('proposals');
  });
});
