import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const commit = vi.fn(async () => new Response(JSON.stringify({ status: 'committed' }), { status: 200 }));
vi.mock('@/app/api/claude/v1/proposals/[proposalId]/commit/route', () => ({ POST: (...args: unknown[]) => commit(...args) }));

import { POST } from '@/app/api/incoming/proposals/[proposalId]/commit/route';

describe('incoming commit route', () => {
  it('delegates to the shared approved-proposal commit engine', async () => {
    const request = new NextRequest('https://dokkit.space/app/api/incoming/proposals/batch-1/commit', { method: 'POST' });
    const context = { params: Promise.resolve({ proposalId: 'batch-1' }) };
    const response = await POST(request, context);
    expect(commit).toHaveBeenCalledWith(request, context);
    expect(response.status).toBe(200);
  });
});
