import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  verify: vi.fn(),
  machine: vi.fn(),
  createSubtask: vi.fn(),
  createMeetingRoute: vi.fn(),
  batch: null as any,
  inserts: [] as Array<[string, any]>,
  updates: [] as Array<[string, any]>,
}));
vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => mocks.verify(...args) }));
vi.mock('@/lib/claudeAuth', () => ({ authenticateClaudeRequest: (...args: unknown[]) => mocks.machine(...args) }));
vi.mock('@/lib/operations/operationalService', () => ({ createSubtask: (...args: unknown[]) => mocks.createSubtask(...args) }));
vi.mock('@/app/api/meetings/route', () => ({ POST: (...args: unknown[]) => mocks.createMeetingRoute(...args) }));
vi.mock('@/lib/supabaseAdmin', () => ({
  supabaseAdmin: { from: (table: string) => makeQuery(table) },
}));

import { POST } from '@/app/api/claude/v1/proposals/[proposalId]/commit/route';

const batchId = '123e4567-e89b-42d3-a456-426614174000';
const createdAt = '2026-12-17T08:43:00.000Z';

function makeQuery(table: string) {
  let op = 'select';
  let payload: any;
  let columns = '';
  const query: any = {
    select: (value = '') => { columns = value; return query; },
    eq: () => query,
    neq: () => query,
    in: () => query,
    order: () => query,
    limit: () => query,
    not: () => query,
    insert: (value: any) => { op = 'insert'; payload = value; mocks.inserts.push([table, value]); return query; },
    update: (value: any) => { op = 'update'; payload = value; mocks.updates.push([table, value]); return query; },
    maybeSingle: async () => {
      if (table === 'integration_proposals') {
        return {
          data: mocks.batch ?? {
            id: batchId,
            user_id: 'owner-1',
            source: 'email',
            status: 'approved',
            expires_at: '2099-01-01T00:00:00.000Z',
            raw_text: 'Subject: Roof repair\nFrom: client@example.com\n\nPlease inspect the leak.',
            proposals: [{
              proposalId: 'proposal-1',
              operation: 'create',
              summary: 'Roof repair at 42 Main St',
              sourceText: 'Please inspect the roof leak and send a quote by Friday.',
              info: 'Please inspect the roof leak and send a quote by Friday.',
              selected: true,
              status: 'pending',
              idempotencyTaskId: 'task-email',
            }],
          },
          error: null,
        };
      }
      if (table === 'inbound_messages') {
        return {
          data: {
            subject: 'Fwd: Roof repair at 42 Main St',
            from_address: 'owner@example.com',
            received_at: createdAt,
            body_text: 'FYI\n\nGet Outlook for Android<https://aka.ms/example>\n\n---------- Forwarded message ---------\nFrom: client@example.com\nSubject: Roof repair at 42 Main St\n\nPlease inspect the roof leak and send a quote by Friday.\n\nSent from my iPhone',
          },
          error: null,
        };
      }
      if (table === 'tasks') {
        return columns.includes('order_index') ? { data: { order_index: 0 }, error: null } : { data: null, error: null };
      }
      return { data: null, error: null };
    },
    single: async () => ({ data: { id: 'task-email' }, error: null }),
    then: (resolve: any, reject: any) => {
      const result = table === 'integration_proposals' && op === 'update'
        ? { data: null, error: null }
        : { data: [], error: null };
      return Promise.resolve(result).then(resolve, reject);
    },
  };
  return query;
}

describe('email proposal commit context', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.inserts.length = 0;
    mocks.updates.length = 0;
    mocks.batch = null;
    mocks.machine.mockResolvedValue({ ok: false });
    mocks.verify.mockResolvedValue({ ok: true, userId: 'owner-1', email: 'owner@example.com' });
  });

  it('writes the clean email, summary and Info onto the created task', async () => {
    const response = await POST(new NextRequest('https://dokkit.space/app/api/claude/v1/proposals/' + batchId + '/commit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: 'Bearer session-token' },
      body: JSON.stringify({ confirmed: true }),
    }), { params: Promise.resolve({ proposalId: batchId }) });
    const payload = await response.json();
    expect(response.status, JSON.stringify(payload)).toBe(200);

    const taskInsert = mocks.inserts.find(([table]) => table === 'tasks')?.[1];
    expect(taskInsert).toMatchObject({
      id: 'task-email',
      text: 'Roof repair at 42 Main St',
      info: 'Please inspect the roof leak and send a quote by Friday.',
      source_email_subject: 'Roof repair at 42 Main St',
      source_email_from: 'client@example.com',
      source_email_received_at: createdAt,
      source_email_summary: 'Please inspect the roof leak and send a quote by Friday.',
      created_via: 'email',
    });
    expect(taskInsert.source_email_body).toContain('Please inspect the roof leak');
    expect(taskInsert.source_email_body).not.toContain('Get Outlook');
    expect(taskInsert.source_email_body).not.toContain('Sent from my iPhone');
    expect(mocks.inserts.filter(([table]) => table === 'tasks')).toHaveLength(1);
    expect(mocks.updates.find(([table]) => table === 'integration_proposals')?.[1]).toMatchObject({ status: 'committed' });
  });

  it('commits a capture subtask with a valid idempotent UUID and the stripped title', async () => {
    mocks.machine.mockResolvedValue({ ok: true, userId: 'owner-1', scopes: ['tasks:manage'], tokenId: 'tok', authMethod: 'oauth' });
    mocks.batch = {
      id: batchId, user_id: 'owner-1', source: 'claude', status: 'needs_review',
      expires_at: '2099-01-01T00:00:00.000Z', raw_text: 'add torch-on membrane to ZZ TEST Buy gaskets for the ladder',
      proposals: [{
        proposalId: 'p-sub', operation: 'create', summary: 'Torch-on membrane',
        sourceText: 'add torch-on membrane to ZZ TEST Buy gaskets for the ladder',
        selected: true, status: 'pending', idempotencyTaskId: 'sub-idem',
        subtaskParentTaskId: 'bca87b20-abe3-4a07-8a27-2c5ff7c219df', subtaskParentName: 'ZZ TEST Buy gaskets for the ladder',
      }],
    };
    mocks.createSubtask.mockResolvedValue({ subtask: { id: 'sub-new' } });
    const response = await POST(new NextRequest('https://dokkit.space/app/api/claude/v1/proposals/' + batchId + '/commit', {
      method: 'POST', headers: { 'Content-Type': 'application/json', authorization: 'Bearer machine-token' },
      body: JSON.stringify({ confirmed: true }),
    }), { params: Promise.resolve({ proposalId: batchId }) });
    const payload = await response.json();
    expect(response.status, JSON.stringify(payload)).toBe(200);
    expect(mocks.createSubtask).toHaveBeenCalledWith('owner-1', expect.objectContaining({
      taskId: 'bca87b20-abe3-4a07-8a27-2c5ff7c219df',
      text: 'Torch-on membrane',
    }));
    const requestId = mocks.createSubtask.mock.calls[0][1].requestId;
    expect(requestId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('creates a capture meeting with the machine authorization and the captured person', async () => {
    mocks.machine.mockResolvedValue({ ok: true, userId: 'owner-1', scopes: ['tasks:manage', 'meetings:manage'], tokenId: 'tok', authMethod: 'oauth' });
    mocks.batch = {
      id: batchId, user_id: 'owner-1', source: 'claude', status: 'needs_review',
      expires_at: '2099-01-01T00:00:00.000Z', raw_text: 'ZZ TEST meeting with Dave Thompson at the Albany yard on Wednesday at 10am',
      proposals: [{
        proposalId: 'p-meeting', operation: 'create', summary: 'ZZ TEST Meet with Dave Thompson',
        sourceText: 'ZZ TEST meeting with Dave Thompson at the Albany yard on Wednesday at 10am',
        selected: true, status: 'pending', idempotencyTaskId: '8cf2e6aa-23bf-4a8a-8a74-7e5a19f0a102',
        meetingKind: 'meeting', meetingPerson: 'Dave Thompson', dueDate: '2026-12-23', intendedTime: '10:00',
        locationText: 'Albany yard', jobId: null, legacyFields: { timeZone: 'Pacific/Auckland' },
      }],
    };
    mocks.createMeetingRoute.mockResolvedValue(new Response(JSON.stringify({ id: 'meeting-new' }), {
      status: 201, headers: { 'content-type': 'application/json' },
    }));
    const response = await POST(new NextRequest('https://dokkit.space/app/api/claude/v1/proposals/' + batchId + '/commit', {
      method: 'POST', headers: { 'Content-Type': 'application/json', authorization: 'Bearer machine-token' },
      body: JSON.stringify({ confirmed: true }),
    }), { params: Promise.resolve({ proposalId: batchId }) });
    const payload = await response.json();
    expect(response.status, JSON.stringify(payload)).toBe(200);
    expect(mocks.createMeetingRoute).toHaveBeenCalledTimes(1);
    const meetingRequest = mocks.createMeetingRoute.mock.calls[0][0];
    expect(meetingRequest.headers.get('authorization')).toBe('Bearer machine-token');
    const meetingBody = await meetingRequest.json();
    expect(meetingBody).toMatchObject({
      text: 'ZZ TEST Meet with Dave Thompson',
      kind: 'meeting',
      plannedDate: '2026-12-23',
      startTime: '2026-12-22T21:00:00.000Z',
      locationText: 'Albany yard',
      participants: ['Dave Thompson'],
    });
  });
});
