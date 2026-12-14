import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { verifyUser, assertCanUseMeetings, from } = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  assertCanUseMeetings: vi.fn(),
  from: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => verifyUser(...args) }));
vi.mock('@/lib/billing/serverEntitlements', () => ({
  assertCanUseMeetings: (...args: unknown[]) => assertCanUseMeetings(...args),
}));
vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: { from: (...args: unknown[]) => from(...args) } }));

import { POST } from '@/app/api/meetings/[meetingId]/time/route';

const meetingId = 'b3f0d1c2-3a4b-4c5d-8e6f-708192a3b4c5';
const marker = `meeting-time:${meetingId}`;

function request(body: unknown = {}) {
  return new NextRequest(`https://dokkit.space/app/api/meetings/${meetingId}/time`, {
    method: 'POST',
    headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function query(data: unknown) {
  const q: any = {
    select: vi.fn(() => q),
    eq: vi.fn(() => q),
    update: vi.fn(() => q),
    insert: vi.fn(() => q),
    maybeSingle: vi.fn().mockResolvedValue({ data, error: null }),
    single: vi.fn().mockResolvedValue({ data, error: null }),
  };
  q.then = (resolve: (value: unknown) => void) => resolve({ data, error: null });
  return q;
}

const meeting = {
  id: meetingId,
  text: 'Survey with the Bramble builder',
  job_id: 'job-1',
  location_text: 'Bramble Close, Bath',
  lat: null,
  lng: null,
  start_time: '2026-03-02T09:30:00.000Z',
  duration_mins: 45,
  status: 'scheduled',
};

function wire(source: unknown, opts: { existing?: unknown; after?: unknown; job?: unknown } = {}) {
  const meetingRead = query(source);
  const jobRead = query(opts.job === undefined ? { id: 'job-1' } : opts.job);
  const taskCheck = query(opts.existing ?? null);
  const taskWrite = query(opts.after ?? null);
  let taskCalls = 0;
  from.mockImplementation((table: string) => {
    if (table === 'meetings') return meetingRead;
    if (table === 'jobs') return jobRead;
    if (table === 'tasks') return ++taskCalls === 1 ? taskCheck : taskWrite;
    throw new Error('Unexpected table: ' + table);
  });
  return { taskCheck, taskWrite };
}

describe('meeting job time', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    verifyUser.mockResolvedValue({ ok: true, userId: 'owner-1' });
    assertCanUseMeetings.mockResolvedValue({ ok: true });
  });

  it('writes one done task with the answered minutes on the linked Job', async () => {
    const { taskWrite } = wire(meeting, {
      after: { id: meetingId, job_id: 'job-1', status: 'done', actual_mins: 45 },
    });

    const response = await POST(request({ minutes: 45 }), { params: { meetingId } });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ verified: true, minutes: 45, task: { id: meetingId, job_id: 'job-1' } });
    expect(taskWrite.insert).toHaveBeenCalledWith(expect.objectContaining({
      id: meetingId,
      user_id: 'owner-1',
      job_id: 'job-1',
      status: 'done',
      actual_mins: 45,
      logged_mins: 45,
      actual_source: 'measured',
      original_input: marker,
    }));
  });

  it('corrects the same row when the answer changes', async () => {
    const { taskWrite } = wire(meeting, {
      existing: { id: meetingId, original_input: marker },
      after: { id: meetingId, job_id: 'job-1', status: 'done', actual_mins: 30 },
    });

    const response = await POST(request({ minutes: 30 }), { params: { meetingId } });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.minutes).toBe(30);
    expect(taskWrite.update).toHaveBeenCalledWith(expect.objectContaining({
      actual_mins: 30,
      logged_mins: 30,
      status: 'done',
      job_id: 'job-1',
    }));
    expect(taskWrite.insert).not.toHaveBeenCalled();
  });

  it('refuses a record that has not ended', async () => {
    wire({ ...meeting, start_time: '2999-01-01T00:00:00.000Z' });
    const response = await POST(request({ minutes: 45 }), { params: { meetingId } });
    expect(response.status).toBe(409);
    expect(from).not.toHaveBeenCalledWith('tasks');
  });

  it('refuses a record with no linked Job', async () => {
    wire({ ...meeting, job_id: null });
    const response = await POST(request({ minutes: 45 }), { params: { meetingId } });
    expect(response.status).toBe(409);
    expect(from).not.toHaveBeenCalledWith('tasks');
  });

  it('rejects a bad answer before reading data', async () => {
    const response = await POST(request({ minutes: 0 }), { params: { meetingId } });
    expect(response.status).toBe(400);
    expect(from).not.toHaveBeenCalled();
  });

  it('refuses to overwrite a task that is not the time entry', async () => {
    const { taskWrite } = wire(meeting, { existing: { id: meetingId, original_input: 'a real task' } });
    const response = await POST(request({ minutes: 45 }), { params: { meetingId } });
    expect(response.status).toBe(409);
    expect(taskWrite.update).not.toHaveBeenCalled();
    expect(taskWrite.insert).not.toHaveBeenCalled();
  });
});
