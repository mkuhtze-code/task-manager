import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({ verify: vi.fn(), from: vi.fn(), query: null as any }));
vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => mocks.verify(...args) }));
vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: { from: (...args: unknown[]) => mocks.from(...args) } }));

import { POST } from '@/app/api/incoming/proposals/[proposalId]/approve/route';

function makeQuery() {
  const query: any = {};
  for (const method of ['select', 'eq', 'update']) query[method] = vi.fn(() => query);
  query.maybeSingle = vi.fn()
    .mockResolvedValueOnce({
      data: {
        id: '123e4567-e89b-42d3-a456-426614174000',
        status: 'needs_review',
        expires_at: '2099-01-01T00:00:00.000Z',
        proposals: [
          { proposalId: 'proposal-1', selected: true, status: 'pending' },
          { proposalId: 'proposal-2', selected: true, status: 'pending' },
        ],
      },
      error: null,
    })
    .mockResolvedValueOnce({ data: { id: '123e4567-e89b-42d3-a456-426614174000' }, error: null });
  return query;
}

describe('incoming proposal approval', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verify.mockResolvedValue({ ok: true, userId: 'owner-1', email: 'owner@example.com' });
    mocks.query = makeQuery();
    mocks.from.mockReturnValue(mocks.query);
  });

  it('requires an authenticated workspace owner', async () => {
    mocks.verify.mockResolvedValue({ ok: false, error: 'Missing authorization token', status: 401 });
    const id = '123e4567-e89b-42d3-a456-426614174000';
    const response = await POST(new NextRequest('https://dokkit.space/app/api/incoming/proposals/' + id + '/approve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ selectedProposalIds: ['proposal-1'] }),
    }), { params: Promise.resolve({ proposalId: id }) });
    expect(response.status).toBe(401);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('persists the owner’s exact proposal selection before approval', async () => {
    const id = '123e4567-e89b-42d3-a456-426614174000';
    const response = await POST(new NextRequest('https://dokkit.space/app/api/incoming/proposals/' + id + '/approve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: 'Bearer session-token' },
      body: JSON.stringify({ selectedProposalIds: ['proposal-1'] }),
    }), { params: Promise.resolve({ proposalId: id }) });
    expect(response.status).toBe(200);
    expect(mocks.from).toHaveBeenCalledWith('integration_proposals');
    expect(mocks.query.eq).toHaveBeenCalledWith('user_id', 'owner-1');
    expect(mocks.query.eq).toHaveBeenCalledWith('status', 'needs_review');
    const update = mocks.query.update.mock.calls[0][0];
    expect(update.status).toBe('approved');
    expect(update.proposals[0].selected).toBe(true);
    expect(update.proposals[1].selected).toBe(false);
  });
});
