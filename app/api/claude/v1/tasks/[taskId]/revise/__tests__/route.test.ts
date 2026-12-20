import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { auth, from, commit } = vi.hoisted(() => ({ auth: vi.fn(), from: vi.fn(), commit: vi.fn() }));
vi.mock('@/lib/claudeAuth', () => ({ authenticateClaudeRequest: (...args: unknown[]) => auth(...args) }));
vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: { from: (...args: unknown[]) => from(...args) } }));
vi.mock('@/app/api/claude/v1/proposals/[proposalId]/commit/route', () => ({ POST: (...args: unknown[]) => commit(...args) }));

import { POST } from '../route';

const taskId = '67748a3d-caa8-4adf-ac97-189e0e2a3e0d';
const requestId = '7e57b5e4-3c6d-4c5b-8a2f-2e9c2a8f31c7';
const updatedAt = '2026-12-02T10:00:00.000Z';

function request(body: unknown) {
  return new NextRequest('https://dokkit.space/app/api/claude/v1/tasks/task-1/revise', {
    method: 'POST',
    headers: { authorization: 'Bearer dkt_live_test', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function setup(taskUpdatedAt = updatedAt, existingBatch: any = null, taskOverrides: Record<string, unknown> = {}) {
  const existing: any = { select: vi.fn(() => existing), eq: vi.fn(() => existing), maybeSingle: vi.fn().mockResolvedValue({ data: existingBatch, error: null }) };
  const task: any = { select: vi.fn(() => task), eq: vi.fn(() => task), maybeSingle: vi.fn().mockResolvedValue({ data: {
    id: taskId, text: 'Replace barge flashing', status: 'pending', updated_at: taskUpdatedAt,
    estimate_mins: 0, surface_date: '2026-12-03', due_date: null, intended_time: null,
    time_role: 'event', location_text: null, job_id: null, trigger_condition: null,
    ...taskOverrides,
  }, error: null }) };
  const insert: any = { insert: vi.fn(() => insert), select: vi.fn(() => insert), single: vi.fn().mockResolvedValue({ data: { id: 'batch-1' }, error: null }) };
  existing.insert = vi.fn(() => insert);
  from.mockImplementation((table: string) => table === 'integration_proposals' ? existing : task);
  commit.mockResolvedValue(new Response(JSON.stringify({ status: 'committed', committed: 1 }), { status: 200, headers: { 'content-type': 'application/json' } }));
  return { existing, task, insert };
}

describe('Claude task revision endpoint', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.mockResolvedValue({ ok: true, userId: 'user-1', tokenId: 'token-1', scopes: ['tasks:manage'] });
  });

  it('requires explicit confirmation before querying or writing', async () => {
    const response = await POST(request({ requestId, expectedUpdatedAt: updatedAt, changes: { estimateMins: 60 } }), { params: Promise.resolve({ taskId }) });
    expect(response.status).toBe(428);
    expect(from).not.toHaveBeenCalled();
  });

  it('rejects forbidden status and deletion fields', async () => {
    const response = await POST(request({ confirmed: true, requestId, expectedUpdatedAt: updatedAt, changes: { status: 'done' } }), { params: Promise.resolve({ taskId }) });
    expect(response.status).toBe(400);
    expect(from).not.toHaveBeenCalled();
  });

  it('stages an update-shaped Capture proposal and delegates the write to the shared commit route', async () => {
    const { existing } = setup();
    const response = await POST(request({
      confirmed: true, requestId, expectedUpdatedAt: updatedAt,
      changes: { estimateMins: 60, locationText: '897 Ridge Road, Riverhead', timeRole: 'act', dueDate: '2026-12-03', surfaceDate: null },
    }), { params: Promise.resolve({ taskId }) });
    expect(response.status).toBe(200);
    expect((await response.json()).updated).toBe(true);
    expect(existing.insert).toHaveBeenCalledWith(expect.objectContaining({
      source: 'claude', request_id: requestId, status: 'needs_review',
      proposals: [expect.objectContaining({
        operation: 'update', existingTaskId: taskId, estimateMins: 60,
        locationText: '897 Ridge Road, Riverhead', timeRole: 'act',
        legacyFields: expect.objectContaining({ expectedUpdatedAt: updatedAt }),
      })],
    }));
    expect(commit).toHaveBeenCalledOnce();
    expect(await commit.mock.calls[0][0].json()).toEqual({ confirmed: true });
  });

  it('rejects stale task versions before staging a revision', async () => {
    const { insert } = setup('2026-12-02T10:05:00.000Z');
    const response = await POST(request({ confirmed: true, requestId, expectedUpdatedAt: updatedAt, changes: { estimateMins: 60 } }), { params: Promise.resolve({ taskId }) });
    expect(response.status).toBe(409);
    expect(insert.insert).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });

  it('treats a retry as successful when the task write landed but proposal status did not', async () => {
    const rawText = JSON.stringify({ taskId, expectedUpdatedAt: updatedAt, changes: { estimateMins: 60 } });
    const { insert } = setup('2026-12-02T10:01:00.000Z', { id: 'batch-existing', raw_text: rawText, status: 'needs_review' }, { estimate_mins: 60 });
    const response = await POST(request({ confirmed: true, requestId, expectedUpdatedAt: updatedAt, changes: { estimateMins: 60 } }), { params: Promise.resolve({ taskId }) });
    expect(response.status).toBe(200);
    expect((await response.json()).alreadyApplied).toBe(true);
    expect(insert.insert).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });

  it('moves a due date that would fall before a later surface date', async () => {
    const { existing } = setup(updatedAt, null, { surface_date: '2026-12-03', due_date: '2026-12-04' });
    const response = await POST(request({
      confirmed: true, requestId, expectedUpdatedAt: updatedAt,
      changes: { surfaceDate: '2026-12-10' },
    }), { params: Promise.resolve({ taskId }) });
    expect(response.status).toBe(200);
    const inserted = existing.insert.mock.calls[0][0];
    expect(inserted.proposals[0]).toMatchObject({ surfaceDate: '2026-12-10', dueDate: '2026-12-10' });
    expect(inserted.proposals[0].dueDate >= inserted.proposals[0].surfaceDate).toBe(true);
  });

  it('rejects an explicit due date before the new surface date', async () => {
    const { insert } = setup(updatedAt, null, { surface_date: '2026-12-03', due_date: '2026-12-04' });
    const response = await POST(request({
      confirmed: true, requestId, expectedUpdatedAt: updatedAt,
      changes: { surfaceDate: '2026-12-10', dueDate: '2026-12-05' },
    }), { params: Promise.resolve({ taskId }) });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe('dueDate cannot be before surfaceDate.');
    expect(insert.insert).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });

  it('leaves a later due date unchanged when the surface date moves', async () => {
    const { existing } = setup(updatedAt, null, { surface_date: '2026-12-03', due_date: '2026-12-20' });
    const response = await POST(request({
      confirmed: true, requestId, expectedUpdatedAt: updatedAt,
      changes: { surfaceDate: '2026-12-10' },
    }), { params: Promise.resolve({ taskId }) });
    expect(response.status).toBe(200);
    expect(existing.insert.mock.calls[0][0].proposals[0]).toMatchObject({ surfaceDate: '2026-12-10', dueDate: '2026-12-20' });
  });

  it('returns an existing committed request without creating a second proposal', async () => {
    const { insert } = setup(updatedAt, { id: 'batch-existing', raw_text: JSON.stringify({ taskId, expectedUpdatedAt: updatedAt, changes: { estimateMins: 60 } }), status: 'committed' });
    const response = await POST(request({ confirmed: true, requestId, expectedUpdatedAt: updatedAt, changes: { estimateMins: 60 } }), { params: Promise.resolve({ taskId }) });
    expect(response.status).toBe(200);
    expect((await response.json()).alreadyExisted).toBe(true);
    expect(insert.insert).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });

  it('recovers a concurrent insert using the same requestId and identical revision details', async () => {
    const rawText = JSON.stringify({ taskId, expectedUpdatedAt: updatedAt, changes: { estimateMins: 60 } });
    const { existing, insert } = setup();
    existing.maybeSingle
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { id: 'batch-winner', raw_text: rawText, status: 'needs_review', expires_at: null }, error: null });
    insert.single.mockResolvedValueOnce({ data: null, error: { code: '23505' } });

    const response = await POST(request({
      confirmed: true, requestId, expectedUpdatedAt: updatedAt, changes: { estimateMins: 60 },
    }), { params: Promise.resolve({ taskId }) });

    expect(response.status).toBe(200);
    expect((await response.json()).updated).toBe(true);
    expect(commit).toHaveBeenCalledOnce();
    expect(await commit.mock.calls[0][1].params).toEqual({ proposalId: 'batch-winner' });
  });

});
