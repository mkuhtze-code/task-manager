import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({ verify: vi.fn(), revise: vi.fn() }));
vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => mocks.verify(...args) }));
vi.mock('@/lib/operations/operationalService', async () => {
  const actual = await vi.importActual<typeof import('@/lib/operations/operationalService')>('@/lib/operations/operationalService');
  return { ...actual, reviseInboxProposal: (...args: unknown[]) => mocks.revise(...args) };
});

import { POST } from '@/app/api/incoming/proposals/[proposalId]/revise/route';

const batchId = '123e4567-e89b-42d3-a456-426614174000';

function request(body: unknown) {
  return new NextRequest('https://dokkit.space/app/api/incoming/proposals/' + batchId + '/revise', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', authorization: 'Bearer session-token' },
    body: JSON.stringify(body),
  });
}

describe('incoming capture edit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verify.mockResolvedValue({ ok: true, userId: 'owner-1', email: 'owner@example.com' });
    mocks.revise.mockResolvedValue({ revised: true, batchId, proposalId: 'proposal-1', status: 'needs_review' });
  });

  it('requires an authenticated owner', async () => {
    mocks.verify.mockResolvedValue({ ok: false, error: 'Missing authorization token', status: 401 });
    const response = await POST(request({ proposalId: 'proposal-1', expectedUpdatedAt: 'now', changes: { summary: 'New title' } }), { params: Promise.resolve({ proposalId: batchId }) });
    expect(response.status).toBe(401);
    expect(mocks.revise).not.toHaveBeenCalled();
  });

  it('saves only the allowed capture fields against the current version', async () => {
    const response = await POST(request({
      proposalId: 'proposal-1',
      expectedUpdatedAt: '2026-12-17T08:43:00.000Z',
      changes: {
        summary: 'Roof repair at 42 Main St',
        info: 'Please inspect the leak.',
        surfaceDate: '2026-12-18',
        dueDate: null,
        intendedTime: '08:43',
        estimateMins: 45,
        jobId: null,
        locationText: '42 Main St',
        sourceEmailBody: 'not editable',
      },
    }), { params: Promise.resolve({ proposalId: batchId }) });
    expect(response.status).toBe(200);
    expect((await response.json())).toMatchObject({ revised: true, batchId, proposalId: 'proposal-1', status: 'needs_review' });
    expect(mocks.revise).toHaveBeenCalledWith('owner-1', {
      batchId,
      proposalId: 'proposal-1',
      expectedUpdatedAt: '2026-12-17T08:43:00.000Z',
      changes: {
        summary: 'Roof repair at 42 Main St',
        info: 'Please inspect the leak.',
        surfaceDate: '2026-12-18',
        dueDate: null,
        intendedTime: '08:43',
        estimateMins: 45,
        jobId: null,
        locationText: '42 Main St',
      },
    });
  });

  it('rejects a request with no editable fields', async () => {
    const response = await POST(request({ proposalId: 'proposal-1', expectedUpdatedAt: 'now', changes: { sourceEmailBody: 'no' } }), { params: Promise.resolve({ proposalId: batchId }) });
    expect(response.status).toBe(400);
    expect(mocks.revise).not.toHaveBeenCalled();
  });
});
