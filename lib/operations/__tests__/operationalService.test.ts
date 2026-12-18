import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fetchDurationMemory, closeCompletionLoop, isStarterTask } = vi.hoisted(() => ({
  fetchDurationMemory: vi.fn(),
  closeCompletionLoop: vi.fn(),
  isStarterTask: vi.fn(),
}));

vi.mock('@/lib/thinking/loadDurationHistory', () => ({ fetchDurationMemory }));
vi.mock('@/lib/thinking/evidence/closeCompletionLoop', () => ({ closeCompletionLoop }));
vi.mock('@/lib/starterPack', () => ({ isStarterTask }));
vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: {} }));

import { applyTaskLifecycle, approveInboxProposals, OperationalServiceError, reviseJob, reviseTripDay, reviseSubtask, reviseInboxProposal, reviseMeeting } from '@/lib/operations/operationalService';

function makeDb(initialTask: Record<string, unknown>, persistedTask: Record<string, unknown>, transition: Record<string, unknown>) {
  const taskQuery: any = {
    select: vi.fn(() => taskQuery),
    eq: vi.fn(() => taskQuery),
    maybeSingle: vi.fn().mockResolvedValue({ data: initialTask, error: null }),
    single: vi.fn().mockResolvedValue({ data: persistedTask, error: null }),
  };
  const subtaskQuery: any = {
    select: vi.fn(() => subtaskQuery),
    eq: vi.fn(() => subtaskQuery),
  };
  const db = {
    from: vi.fn((table: string) => table === 'subtasks' ? subtaskQuery : taskQuery),
    rpc: vi.fn().mockResolvedValue({ data: transition, error: null }),
  };
  return { db, taskQuery, subtaskQuery };
}

const baseTask = {
  id: '11111111-1111-4111-8111-111111111111',
  text: 'Prepare quote',
  status: 'pending',
  source: 'planned',
  estimate_mins: 30,
  logged_mins: 0,
  started_at: null,
  updated_at: '2026-12-04T08:00:00.000Z',
  created_at: '2026-12-03T08:00:00.000Z',
  job_id: null,
  due_today: false,
  intended_time: null,
  surface_date: null,
};

describe('shared task lifecycle service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchDurationMemory.mockResolvedValue({ history: [], clusters: [] });
    closeCompletionLoop.mockReturnValue({ actualForDb: 34, trainMins: 34, source: 'measured', durationTrainingBlocked: false });
    isStarterTask.mockReturnValue(false);
  });

  it('starts a task through the transactional RPC and reads back persisted state', async () => {
    const persisted = { ...baseTask, status: 'active', started_at: '2026-12-04T08:10:00.000Z' };
    const { db } = makeDb(baseTask, persisted, { alreadyApplied: false });
    const result = await applyTaskLifecycle('user-1', {
      taskId: baseTask.id,
      requestId: '22222222-2222-4222-8222-222222222222',
      expectedUpdatedAt: baseTask.updated_at,
      action: 'start',
    }, db as never);

    expect(db.rpc).toHaveBeenCalledWith('dokkit_task_lifecycle', expect.objectContaining({
      p_user_id: 'user-1', p_task_id: baseTask.id, p_action: 'start',
      p_request_id: '22222222-2222-4222-8222-222222222222', p_expected_updated_at: baseTask.updated_at, p_expected_status: 'pending',
    }));
    expect(result.task).toEqual(persisted);
    expect(result.verified).toBe(true);
  });

  it('stops an active timer without replacing previously logged time', async () => {
    const active = { ...baseTask, status: 'active', started_at: '2026-12-04T08:00:00.000Z', logged_mins: 12 };
    const persisted = { ...active, status: 'pending', started_at: null, logged_mins: 22 };
    const { db } = makeDb(active, persisted, { alreadyApplied: false, measuredMins: 22 });
    const result = await applyTaskLifecycle('user-1', {
      taskId: baseTask.id,
      requestId: '33333333-3333-4333-8333-333333333333',
      expectedUpdatedAt: baseTask.updated_at,
      action: 'stop',
    }, db as never);

    expect(db.rpc).toHaveBeenCalledWith('dokkit_task_lifecycle', expect.objectContaining({
      p_action: 'stop', p_expected_status: 'active', p_expected_started_at: active.started_at,
    }));
    expect(result.task.logged_mins).toBe(22);
  });

  it('completes through the duration-learning gate and persists the verified result', async () => {
    const active = { ...baseTask, status: 'active', started_at: new Date(Date.now() - 10 * 60000).toISOString(), logged_mins: 12 };
    const persisted = { ...active, status: 'done', started_at: null, logged_mins: 22, actual_mins: 34, completed_at: new Date().toISOString() };
    const { db, subtaskQuery } = makeDb(active, persisted, { alreadyApplied: false, measuredMins: 22 });
    subtaskQuery.select.mockImplementation(() => subtaskQuery);
    Object.assign(subtaskQuery, { then: (resolve: (value: unknown) => unknown) => resolve({ count: 2, error: null }) });

    const result = await applyTaskLifecycle('user-1', {
      taskId: baseTask.id,
      requestId: '44444444-4444-4444-8444-444444444444',
      expectedUpdatedAt: baseTask.updated_at,
      action: 'complete',
    }, db as never);

    expect(closeCompletionLoop).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'user-1', taskId: baseTask.id, outcomeKind: 'done', realityOutcome: 'done',
      estimateMins: 30, hints: expect.objectContaining({ subtaskCount: 2 }),
    }));
    expect(db.rpc).toHaveBeenCalledWith('dokkit_task_lifecycle', expect.objectContaining({ p_action: 'complete', p_actual_mins: 34 }));
    expect(result.task).toEqual(persisted);
    expect(result.learning).toEqual({ trainMins: 34, source: 'measured', durationTrainingBlocked: false });
  });

  it('does not train starter examples', async () => {
    isStarterTask.mockReturnValue(true);
    const { db } = makeDb(baseTask, { ...baseTask, status: 'done' }, { alreadyApplied: false, measuredMins: 0 });
    await applyTaskLifecycle('user-1', {
      taskId: baseTask.id,
      requestId: '55555555-5555-4555-8555-555555555555',
      expectedUpdatedAt: baseTask.updated_at,
      action: 'complete',
    }, db as never);
    expect(closeCompletionLoop).not.toHaveBeenCalled();
    expect(db.rpc).toHaveBeenCalledWith('dokkit_task_lifecycle', expect.objectContaining({ p_actual_mins: null }));
  });

  it('records no measured time for a never-started completion', async () => {
    const pending = { ...baseTask, status: 'pending', estimate_mins: 0, logged_mins: 0, started_at: null };
    const persisted = { ...pending, status: 'done', actual_mins: null, completed_at: new Date().toISOString() };
    const { db } = makeDb(pending, persisted, { alreadyApplied: false, measuredMins: 0 });
    const result = await applyTaskLifecycle('user-1', {
      taskId: baseTask.id,
      requestId: '12121212-1212-4212-8212-121212121212',
      expectedUpdatedAt: baseTask.updated_at,
      action: 'complete',
    }, db as never);
    expect(closeCompletionLoop).not.toHaveBeenCalled();
    expect(db.rpc).toHaveBeenCalledWith('dokkit_task_lifecycle', expect.objectContaining({ p_actual_mins: null }));
    expect(result.learning).toMatchObject({ trainMins: null, source: 'none' });
  });

  it('rejects a lifecycle request without a valid caller version token', async () => {
    const { db } = makeDb(baseTask, baseTask, {});
    await expect(applyTaskLifecycle('user-1', {
      taskId: baseTask.id,
      requestId: '66666666-6666-4666-8666-666666666666',
      expectedUpdatedAt: 'not-a-timestamp',
      action: 'start',
    }, db as never)).rejects.toBeInstanceOf(OperationalServiceError);
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it('surfaces transactional conflicts instead of claiming success', async () => {
    const { db } = makeDb(baseTask, baseTask, {});
    db.rpc.mockResolvedValue({ data: null, error: { code: '23514', message: 'Another task is already active.' } });
    await expect(applyTaskLifecycle('user-1', {
      taskId: baseTask.id,
      requestId: '66666666-6666-4666-8666-666666666666',
      expectedUpdatedAt: baseTask.updated_at,
      action: 'start',
    }, db as never)).rejects.toBeInstanceOf(OperationalServiceError);
  });
});



describe('task lifecycle retry semantics', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchDurationMemory.mockResolvedValue({ history: [], clusters: [] });
    closeCompletionLoop.mockReturnValue({ actualForDb: 34, trainMins: 34, source: 'measured', durationTrainingBlocked: false });
    isStarterTask.mockReturnValue(false);
  });

  it('replays a successful lifecycle request before applying its stale version token', async () => {
    const current = { ...baseTask, status: 'active', started_at: '2026-12-04T08:10:00.000Z', updated_at: '2026-12-04T08:10:00.000Z' };
    const transition = { alreadyApplied: true, requestReplay: true, measuredMins: null };
    const { db } = makeDb(current, current, transition);
    const result = await applyTaskLifecycle('user-1', {
      taskId: baseTask.id,
      requestId: '77777777-7777-4777-8777-777777777777',
      expectedUpdatedAt: baseTask.updated_at,
      action: 'start',
    }, db as never);

    expect(db.rpc).toHaveBeenCalledWith('dokkit_task_lifecycle', expect.objectContaining({
      p_request_id: '77777777-7777-4777-8777-777777777777',
      p_expected_updated_at: baseTask.updated_at,
      p_expected_status: 'active',
      p_expected_started_at: current.started_at,
    }));
    expect(result).toMatchObject({ alreadyApplied: true, requestReplay: true, verified: true, task: current });
  });

  it('rejects a stale lifecycle write when the transactional compare-and-set fails', async () => {
    const current = { ...baseTask, updated_at: '2026-12-04T08:10:00.000Z' };
    const { db } = makeDb(current, current, {});
    db.rpc.mockResolvedValue({
      data: null,
      error: { code: '40001', message: 'Task changed before this operation. Refresh the task and try again.' },
    });

    await expect(applyTaskLifecycle('user-1', {
      taskId: baseTask.id,
      requestId: '88888888-8888-4888-8888-888888888888',
      expectedUpdatedAt: baseTask.updated_at,
      action: 'start',
    }, db as never)).rejects.toMatchObject({ name: 'OperationalServiceError', message: expect.stringContaining('Task changed') });

    expect(db.rpc).toHaveBeenCalledWith('dokkit_task_lifecycle', expect.objectContaining({
      p_expected_updated_at: baseTask.updated_at,
    }));
  });

  it('surfaces request-key collisions instead of treating another operation as a replay', async () => {
    const { db } = makeDb(baseTask, baseTask, {});
    db.rpc.mockResolvedValue({
      data: null,
      error: { code: '23505', message: 'This requestId was already used for a different operation.' },
    });

    await expect(applyTaskLifecycle('user-1', {
      taskId: baseTask.id,
      requestId: '99999999-9999-4999-8999-999999999999',
      expectedUpdatedAt: baseTask.updated_at,
      action: 'start',
    }, db as never)).rejects.toMatchObject({ name: 'OperationalServiceError', message: expect.stringContaining('different operation') });
  });
});

describe('versioned entity revisions', () => {
  it('revises a Job with optimistic concurrency and verifies the persisted record', async () => {
    const expectedUpdatedAt = '2026-12-04T08:00:00.000Z';
    const current = { id: '77777777-7777-4777-8777-777777777777', user_id: 'user-1', name: 'Old name', updated_at: expectedUpdatedAt };
    const saved = { ...current, name: 'New name', updated_at: '2026-12-04T08:05:00.000Z' };
    const query: any = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      update: vi.fn(() => query),
      maybeSingle: vi.fn().mockResolvedValueOnce({ data: current, error: null }).mockResolvedValueOnce({ data: saved, error: null }),
      single: vi.fn().mockResolvedValue({ data: saved, error: null }),
    };
    const db = { from: vi.fn(() => query) };
    const result = await reviseJob('user-1', {
      jobId: current.id,
      expectedUpdatedAt,
      changes: { name: 'New name' },
    }, db as never);

    expect(query.update).toHaveBeenCalledWith(expect.objectContaining({ name: 'New name', updated_at: expect.any(String) }));
    expect(result.record).toEqual(saved);
    expect(result.alreadyApplied).toBe(false);
    expect(result.verified).toBe(true);
  });

  it('accepts a safe retry only when the requested values are already persisted', async () => {
    const current = { id: '88888888-8888-4888-8888-888888888888', user_id: 'user-1', name: 'New name', updated_at: '2026-12-04T08:05:00.000Z' };
    const query: any = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      update: vi.fn(() => query),
      maybeSingle: vi.fn().mockResolvedValue({ data: current, error: null }),
    };
    const db = { from: vi.fn(() => query) };
    const result = await reviseJob('user-1', {
      jobId: current.id,
      expectedUpdatedAt: '2026-12-04T08:00:00.000Z',
      changes: { name: 'New name' },
    }, db as never);
    expect(result.record).toEqual(current);
    expect(result.alreadyApplied).toBe(true);
    expect(query.update).not.toHaveBeenCalled();
  });

  it('rejects a stale Job revision when current values differ', async () => {
    const current = { id: '99999999-9999-4999-8999-999999999999', user_id: 'user-1', name: 'Changed elsewhere', updated_at: '2026-12-04T08:05:00.000Z' };
    const query: any = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      update: vi.fn(() => query),
      maybeSingle: vi.fn().mockResolvedValue({ data: current, error: null }),
    };
    const db = { from: vi.fn(() => query) };
    await expect(reviseJob('user-1', {
      jobId: current.id,
      expectedUpdatedAt: '2026-12-04T08:00:00.000Z',
      changes: { name: 'Another name' },
    }, db as never)).rejects.toBeInstanceOf(OperationalServiceError);
    expect(query.update).not.toHaveBeenCalled();
  });
});


  it('revises a Trip day only inside its owned Trip and verifies the saved record', async () => {
    const expectedUpdatedAt = '2026-12-04T08:00:00.000Z';
    const current = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', trip_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', date: '2026-12-05', day_start: '08:00:00', day_end: '20:00:00', updated_at: expectedUpdatedAt };
    const saved = { ...current, notes: 'Meet the site team', updated_at: '2026-12-04T08:05:00.000Z' };
    const dayQuery: any = {
      select: vi.fn(() => dayQuery), eq: vi.fn(() => dayQuery), update: vi.fn(() => dayQuery),
      maybeSingle: vi.fn().mockResolvedValueOnce({ data: current, error: null }).mockResolvedValueOnce({ data: saved, error: null }),
      single: vi.fn().mockResolvedValue({ data: saved, error: null }),
    };
    const tripQuery: any = { select: vi.fn(() => tripQuery), eq: vi.fn(() => tripQuery), maybeSingle: vi.fn().mockResolvedValue({ data: { id: current.trip_id, start_date: '2026-12-05', end_date: '2026-12-08' }, error: null }) };
    const db = { from: vi.fn((table: string) => table === 'trip_days' ? dayQuery : tripQuery) };
    const result = await reviseTripDay('user-1', { tripDayId: current.id, expectedUpdatedAt, changes: { notes: 'Meet the site team' } }, db as never);
    expect(dayQuery.update).toHaveBeenCalledWith(expect.objectContaining({ notes: 'Meet the site team', updated_at: expect.any(String) }));
    expect(result.record).toEqual(saved);
    expect(result.verified).toBe(true);
  });

  it('rejects moving a Trip day outside the parent Trip range', async () => {
    const current = { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', trip_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', date: '2026-12-05', day_start: '08:00:00', day_end: '20:00:00', updated_at: '2026-12-04T08:00:00.000Z' };
    const dayQuery: any = { select: vi.fn(() => dayQuery), eq: vi.fn(() => dayQuery), maybeSingle: vi.fn().mockResolvedValue({ data: current, error: null }) };
    const tripQuery: any = { select: vi.fn(() => tripQuery), eq: vi.fn(() => tripQuery), maybeSingle: vi.fn().mockResolvedValue({ data: { id: current.trip_id, start_date: '2026-12-05', end_date: '2026-12-08' }, error: null }) };
    const db = { from: vi.fn((table: string) => table === 'trip_days' ? dayQuery : tripQuery) };
    await expect(reviseTripDay('user-1', { tripDayId: current.id, expectedUpdatedAt: current.updated_at, changes: { date: '2026-12-09' } }, db as never)).rejects.toBeInstanceOf(OperationalServiceError);
  });


describe('subtask and Incoming revision concurrency', () => {
  it('revises a subtask against its returned updated_at token', async () => {
    const expectedUpdatedAt = '2026-12-04T08:00:00.000Z';
    const current = { id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', task_id: baseTask.id, user_id: 'user-1', text: 'Old step', mins: 10, done: false, updated_at: expectedUpdatedAt };
    const saved = { ...current, text: 'New step', updated_at: '2026-12-04T08:05:00.000Z' };
    const taskQuery: any = { select: vi.fn(() => taskQuery), eq: vi.fn(() => taskQuery), maybeSingle: vi.fn().mockResolvedValue({ data: { id: baseTask.id }, error: null }) };
    const subtaskQuery: any = {
      select: vi.fn(() => subtaskQuery), eq: vi.fn(() => subtaskQuery), update: vi.fn(() => subtaskQuery),
      maybeSingle: vi.fn().mockResolvedValueOnce({ data: current, error: null }).mockResolvedValueOnce({ data: saved, error: null }),
      single: vi.fn().mockResolvedValue({ data: saved, error: null }),
    };
    const db = { from: vi.fn((table: string) => table === 'tasks' ? taskQuery : subtaskQuery) };
    const result = await reviseSubtask('user-1', { taskId: baseTask.id, subtaskId: current.id, expectedUpdatedAt, changes: { text: 'New step' } }, db as never);
    expect(subtaskQuery.update).toHaveBeenCalledWith(expect.objectContaining({ text: 'New step', updated_at: expect.any(String) }));
    expect(result.subtask).toEqual(saved);
    expect(result.verified).toBe(true);
  });

  it('rejects a stale Incoming proposal edit before overwriting the batch', async () => {
    const batch = {
      id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
      status: 'needs_review',
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      updated_at: '2026-12-04T08:05:00.000Z',
      proposals: [{ proposalId: 'p1', summary: 'Original', status: 'pending', selected: true }],
    };
    const query: any = { select: vi.fn(() => query), eq: vi.fn(() => query), in: vi.fn(() => query), update: vi.fn(() => query), maybeSingle: vi.fn().mockResolvedValue({ data: batch, error: null }) };
    const db = { from: vi.fn(() => query) };
    await expect(reviseInboxProposal('user-1', {
      batchId: batch.id, proposalId: 'p1', expectedUpdatedAt: '2026-12-04T08:00:00.000Z', changes: { summary: 'Changed' },
    }, db as never)).rejects.toBeInstanceOf(OperationalServiceError);
    expect(query.update).not.toHaveBeenCalled();
  });
});

describe('Meeting commitment revision', () => {
  it('rejects unsupported commitment categories before touching the database', async () => {
    const db = { from: vi.fn() };
    await expect(reviseMeeting('user-1', {
      meetingId: '11111111-1111-4111-8111-111111111111',
      expectedUpdatedAt: '2026-12-04T08:00:00.000Z',
      changes: { kind: 'invalid' as never },
    }, db as never)).rejects.toBeInstanceOf(OperationalServiceError);
    expect(db.from).not.toHaveBeenCalled();
  });
});

describe('Incoming approval retry recovery', () => {
  function makeBatchDb(batch: Record<string, unknown>) {
    const query: any = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      in: vi.fn(() => query),
      update: vi.fn(() => query),
      maybeSingle: vi.fn().mockResolvedValue({ data: batch, error: null }),
      single: vi.fn().mockResolvedValue({ data: batch, error: null }),
    };
    return { db: { from: vi.fn(() => query) }, query };
  }

  it('replays the same selection after approval changed the batch version', async () => {
    const batch = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      status: 'approved',
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      updated_at: '2026-12-04T08:05:00.000Z',
      proposals: [
        { proposalId: 'p1', summary: 'First item', status: 'created', selected: false, approvalSelected: true },
        { proposalId: 'p2', summary: 'Second item', status: 'pending', selected: true, approvalSelected: true },
        { proposalId: 'p3', summary: 'Not selected', status: 'pending', selected: false, approvalSelected: false },
      ],
    };
    const { db, query } = makeBatchDb(batch);
    const result = await approveInboxProposals('user-1', {
      batchId: batch.id,
      proposalIds: ['p1', 'p2'],
      expectedUpdatedAt: '2026-12-04T08:00:00.000Z',
    }, db as never);

    expect(result).toMatchObject({ alreadyApproved: true, alreadyCommitted: false, batchId: batch.id });
    expect(query.update).not.toHaveBeenCalled();
  });

  it('replays an already committed selection even after the batch review expiry', async () => {
    const batch = {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      status: 'committed',
      expires_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-04T08:05:00.000Z',
      proposals: [
        { proposalId: 'p1', summary: 'First item', status: 'created', selected: false, approvalSelected: true },
        { proposalId: 'p2', summary: 'Second item', status: 'created', selected: false, approvalSelected: true },
        { proposalId: 'p3', summary: 'Not selected', status: 'pending', selected: false, approvalSelected: false },
      ],
    };
    const { db, query } = makeBatchDb(batch);
    const result = await approveInboxProposals('user-1', {
      batchId: batch.id,
      proposalIds: ['p1', 'p2'],
      expectedUpdatedAt: '2026-12-04T08:00:00.000Z',
    }, db as never);

    expect(result).toMatchObject({ alreadyApproved: true, alreadyCommitted: true, batchId: batch.id });
    expect(query.update).not.toHaveBeenCalled();
  });

  it('does not treat a different selection as an approval replay', async () => {
    const batch = {
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      status: 'approved',
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      updated_at: '2026-12-04T08:05:00.000Z',
      proposals: [
        { proposalId: 'p1', summary: 'Approved item', status: 'pending', selected: true },
        { proposalId: 'p2', summary: 'Other item', status: 'pending', selected: false },
      ],
    };
    const { db, query } = makeBatchDb(batch);
    await expect(approveInboxProposals('user-1', {
      batchId: batch.id,
      proposalIds: ['p2'],
      expectedUpdatedAt: '2026-12-04T08:00:00.000Z',
    }, db as never)).rejects.toBeInstanceOf(OperationalServiceError);
    expect(query.update).not.toHaveBeenCalled();
  });

  it('preserves the exact selected IDs when first approving a batch', async () => {
    const batch = {
      id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      status: 'needs_review',
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      updated_at: '2026-12-04T08:00:00.000Z',
      proposals: [
        { proposalId: 'p1', summary: 'Already created', status: 'created', selected: false },
        { proposalId: 'p2', summary: 'Selected item', status: 'pending', selected: false },
        { proposalId: 'p3', summary: 'Not selected', status: 'pending', selected: true },
      ],
    };
    const saved = { id: batch.id };
    const verified = { ...batch, status: 'approved', proposals: [
      { proposalId: 'p1', summary: 'Already created', status: 'created', selected: false },
      { proposalId: 'p2', summary: 'Selected item', status: 'pending', selected: true },
      { proposalId: 'p3', summary: 'Not selected', status: 'pending', selected: false },
    ] };
    const query: any = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      in: vi.fn(() => query),
      update: vi.fn(() => query),
      maybeSingle: vi.fn().mockResolvedValueOnce({ data: batch, error: null }).mockResolvedValueOnce({ data: saved, error: null }),
      single: vi.fn().mockResolvedValue({ data: verified, error: null }),
    };
    const db = { from: vi.fn(() => query) };
    const result = await approveInboxProposals('user-1', {
      batchId: batch.id,
      proposalIds: ['p2'],
      expectedUpdatedAt: batch.updated_at,
    }, db as never);

    expect(result).toMatchObject({ alreadyApproved: false, alreadyCommitted: false, batchId: batch.id });
    expect(query.update).toHaveBeenCalledWith(expect.objectContaining({
      proposals: [
        expect.objectContaining({ proposalId: 'p1', selected: false, approvalSelected: false }),
        expect.objectContaining({ proposalId: 'p2', selected: true, approvalSelected: true }),
        expect.objectContaining({ proposalId: 'p3', selected: false, approvalSelected: false }),
      ],
      status: 'approved',
    }));
  });
});

