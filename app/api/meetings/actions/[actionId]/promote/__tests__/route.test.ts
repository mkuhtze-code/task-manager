import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { verifyUser, authenticateClaudeRequest, assertCanUseMeetings, from, commitCaptureProposals } = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  authenticateClaudeRequest: vi.fn(),
  assertCanUseMeetings: vi.fn(),
  from: vi.fn(),
  commitCaptureProposals: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => verifyUser(...args) }));
vi.mock('@/lib/claudeAuth', () => ({ authenticateClaudeRequest: (...args: unknown[]) => authenticateClaudeRequest(...args) }));
vi.mock('@/lib/billing/serverEntitlements', () => ({ assertCanUseMeetings: (...args: unknown[]) => assertCanUseMeetings(...args) }));
vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: { from: (...args: unknown[]) => from(...args) } }));
vi.mock('@/lib/capture/commit', () => ({ commitCaptureProposals: (...args: unknown[]) => commitCaptureProposals(...args) }));

import { POST } from '@/app/api/meetings/actions/[actionId]/promote/route';

const actionId = 'a8d79a38-5205-4ca8-bcf9-611a043ac473';

function request(body: unknown = {}) {
  return new NextRequest(`https://dokkit.space/app/api/meetings/actions/${actionId}/promote`, {
    method: 'POST',
    headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function query(data: unknown) {
  const q: any = {
    select: vi.fn(() => q),
    eq: vi.fn(() => q),
    is: vi.fn(() => q),
    update: vi.fn(() => q),
    maybeSingle: vi.fn().mockResolvedValue({ data, error: null }),
    single: vi.fn().mockResolvedValue({ data, error: null }),
  };
  q.then = (resolve: (value: unknown) => void) => resolve({ data, error: null });
  return q;
}

describe('meeting action promotion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authenticateClaudeRequest.mockResolvedValue({ ok: false });
    verifyUser.mockResolvedValue({ ok: true, userId: 'owner-1' });
    assertCanUseMeetings.mockResolvedValue({ ok: true });
    const action = { id: actionId, user_id: 'owner-1', meeting_id: 'meeting-1', text: 'Send the revised quote', task_id: null };
    const meeting = { id: 'meeting-1', job_id: 'job-1', location_text: 'Riverside' };
    const linked = { task_id: actionId };
    const task = { id: actionId, text: action.text, job_id: 'job-1', status: 'pending' };
    const actionRead = query(action);
    const actionLink = query(linked);
    const meetingRead = query(meeting);
    const taskRead = query(task);
    const jobRead = query({ id: 'job-1' });
    let actionCalls = 0;
    from.mockImplementation((table: string) => {
      if (table === 'meeting_actions') return ++actionCalls === 1 ? actionRead : actionLink;
      if (table === 'meetings') return meetingRead;
      if (table === 'tasks') return taskRead;
      if (table === 'jobs') return jobRead;
      throw new Error('Unexpected table: ' + table);
    });
    commitCaptureProposals.mockResolvedValue({
      completed: true,
      results: [{ proposalId: actionId, status: 'created', taskId: actionId }],
      proposals: [],
    });
  });

  it('creates one canonical task and links it back to the meeting action', async () => {
    const response = await POST(request(), { params: { actionId } });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ verified: true, alreadyPromoted: false, task: { id: actionId, job_id: 'job-1' } });
    expect(commitCaptureProposals).toHaveBeenCalledWith(expect.objectContaining({
      rawText: 'Send the revised quote',
      proposals: [expect.objectContaining({ idempotencyTaskId: actionId, jobId: 'job-1', timeRole: 'act' })],
    }));
    expect(from).toHaveBeenCalledWith('meeting_actions');
    expect(assertCanUseMeetings).toHaveBeenCalledWith('owner-1');
  });

  it('requires explicit confirmation for machine promotion', async () => {
    authenticateClaudeRequest.mockResolvedValue({ ok: true, userId: 'owner-1' });
    const response = await POST(request({ confirmed: false }), { params: { actionId } });
    expect(response.status).toBe(428);
    expect(from).not.toHaveBeenCalled();
    expect(commitCaptureProposals).not.toHaveBeenCalled();
  });

  it('rejects malformed action identifiers before reading data', async () => {
    const response = await POST(request(), { params: { actionId: 'not-a-uuid' } });
    expect(response.status).toBe(400);
    expect(from).not.toHaveBeenCalled();
  });

  it('passes a chosen date through to the promoted task', async () => {
    const response = await POST(request({ date: '2026-03-05' }), { params: { actionId } });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.verified).toBe(true);
    expect(commitCaptureProposals).toHaveBeenCalledWith(expect.objectContaining({
      proposals: [expect.objectContaining({ dueDate: '2026-03-05', timeRole: 'act' })],
    }));
  });

  it('applies a chosen date when the action is already promoted', async () => {
    const action = { id: actionId, user_id: 'owner-1', meeting_id: 'meeting-1', text: 'Send the revised quote', task_id: actionId };
    const task = { id: actionId, text: action.text, job_id: 'job-1', status: 'pending' };
    const actionRead = query(action);
    const taskRead = query(task);
    from.mockImplementation((table: string) => {
      if (table === 'meeting_actions') return actionRead;
      if (table === 'tasks') return taskRead;
      throw new Error('Unexpected table: ' + table);
    });

    const response = await POST(request({ date: '2026-03-05' }), { params: { actionId } });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.alreadyPromoted).toBe(true);
    expect(taskRead.update).toHaveBeenCalledWith({ due_date: '2026-03-05' });
  });
});
