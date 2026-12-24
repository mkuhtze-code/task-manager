import { describe, expect, it, vi } from 'vitest';
import {
  addDaysToDate, appendTaskNote, deleteAgentTask, listJobs, listTrips, localClockForInstant,
  localDateForZone, readJob, readTask, readTrip, readWeek, searchMeetings, searchTasks,
  setJobLifecycle, setTaskDependency, suggestTaskReschedule, undoAgentTaskDelete, zonedLocalDateTimeToUtc,
} from '@/lib/operations/mcpExpansion';
import { OperationalServiceError } from '@/lib/operations/operationalService';

const ID = '11111111-1111-4111-8111-111111111111';
const REQ = '22222222-2222-4222-8222-222222222222';
const NOW = '2026-12-18T10:00:00.000Z';

function makeDb(tables: Record<string, any[]>, rpcResult: unknown = {}) {
  const calls: Array<{ table: string; filters: Array<[string, unknown]>; update?: unknown }> = [];
  const from = vi.fn((table: string) => {
    const call = { table, filters: [] as Array<[string, unknown]> } as { table: string; filters: Array<[string, unknown]>; update?: unknown };
    calls.push(call);
    let rows = [...(tables[table] ?? [])];
    let limit = 1000;
    const resolveRows = () => {
      let out = rows.filter((row) => call.filters.every(([key, value]) => {
        if (value && typeof value === 'object' && Array.isArray((value as any).values)) return (value as any).values.includes(row[key]);
        return row[key] === value;
      }));
      out = out.slice(0, limit);
      return out;
    };
    const resolveUpdatedRows = () => {
      const out = resolveRows();
      if (call.update) for (const row of out) Object.assign(row, call.update as object);
      return out;
    };
    const q: any = {
      select: vi.fn(() => q),
      eq: vi.fn((key: string, value: unknown) => { call.filters.push([key, value]); return q; }),
      in: vi.fn((key: string, value: unknown[]) => { call.filters.push([key, { values: value }]); return q; }),
      lte: vi.fn((key: string, value: unknown) => { call.filters.push([key, value]); return q; }),
      gte: vi.fn(() => q),
      neq: vi.fn(() => q),
      order: vi.fn(() => q),
      limit: vi.fn((value: number) => { limit = value; return q; }),
      update: vi.fn((patch: unknown) => {
        call.update = patch;
        return q;
      }),
      maybeSingle: vi.fn(() => Promise.resolve({ data: resolveUpdatedRows()[0] ?? null, error: null })),
      single: vi.fn(() => Promise.resolve({ data: resolveUpdatedRows()[0] ?? null, error: null })),
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve({ data: resolveUpdatedRows(), error: null }).then(resolve, reject),
    };
    return q;
  });
  const rpc = vi.fn(async () => ({ data: rpcResult, error: null }));
  return { db: { from, rpc } as any, calls, rpc };
}

describe('MCP expansion read models and helpers', () => {
  it('uses workspace-local dates and zone conversion across midnight', () => {
    expect(zonedLocalDateTimeToUtc('2026-12-20T09:00', 'Pacific/Auckland')).toBe('2026-12-19T20:00:00.000Z');
    expect(localDateForZone('2026-12-19T20:00:00.000Z', 'Pacific/Auckland')).toBe('2026-12-20');
    expect(localClockForInstant('2026-12-19T20:00:00.000Z', 'Pacific/Auckland')).toBe('09:00');
    expect(addDaysToDate('2026-12-31', 1)).toBe('2027-01-01');
    expect(zonedLocalDateTimeToUtc('2026-02-30T09:00', 'Pacific/Auckland')).toBeNull();
  });

  it('lists open jobs by default and filters closed jobs', async () => {
    const { db } = makeDb({ jobs: [
      { id: 'j1', user_id: 'u1', status: 'open' },
      { id: 'j2', user_id: 'u1', status: 'closed' },
      { id: 'j3', user_id: 'u1', status: null },
    ] });
    const open = await listJobs('u1', {}, db);
    expect(open.jobs.map((job: any) => job.id)).toEqual(['j1']);
    const closed = await listJobs('u1', { status: 'closed' }, db);
    expect(closed.jobs.map((job: any) => job.id)).toEqual(['j2']);
    const all = await listJobs('u1', { status: 'all' }, db);
    expect(all.jobs.map((job: any) => job.id)).toEqual(['j1', 'j2', 'j3']);
    expect(all.jobs[2].status).toBe('open');
  });

  it('reads one owned job with linked tasks, meetings and counts', async () => {
    const { db } = makeDb({
      jobs: [{ id: ID, user_id: 'u1', name: 'Riverside', status: 'open' }],
      tasks: [{ id: 't1', user_id: 'u1', job_id: ID, status: 'pending' }, { id: 't2', user_id: 'u1', job_id: ID, status: 'done' }],
      meetings: [{ id: 'm1', user_id: 'u1', job_id: ID }],
    });
    const result = await readJob('u1', { jobId: ID }, db);
    expect(result.counts).toEqual({ openTasks: 1, doneTasks: 1, meetings: 1 });
    await expect(readJob('u2', { jobId: ID }, db)).rejects.toBeInstanceOf(OperationalServiceError);
  });

  it('closes and reopens a job only with the current version, and replays target state', async () => {
    const { db, calls } = makeDb({ jobs: [{ id: ID, user_id: 'u1', status: 'open', updated_at: NOW }] });
    const result = await setJobLifecycle('u1', { jobId: ID, expectedUpdatedAt: NOW, action: 'close' }, db);
    expect(result.job.status).toBe('closed');
    expect(calls.some((call) => call.table === 'jobs' && call.update)).toBe(true);
    const replay = await setJobLifecycle('u1', { jobId: ID, expectedUpdatedAt: '2026-01-01T00:00:00.000Z', action: 'close' }, db);
    expect(replay.alreadyApplied).toBe(true);
    await expect(setJobLifecycle('u1', { jobId: ID, expectedUpdatedAt: '2026-01-01T00:00:00.000Z', action: 'reopen' }, db))
      .rejects.toThrow('changed since it was read');
  });

  it('reads task notes and subtasks with priority default', async () => {
    const { db } = makeDb({
      tasks: [{ id: ID, user_id: 'u1', info: 'Existing note', priority: 2, job_id: null }],
      subtasks: [{ id: 's1', user_id: 'u1', task_id: ID, text: 'Measure' }],
    });
    const result = await readTask('u1', { taskId: ID }, db);
    expect(result.task.notes).toBe('Existing note');
    expect(result.task.priority).toBe(2);
    expect(result.task.subtasks).toHaveLength(1);
    await expect(readTask('u2', { taskId: ID }, db)).rejects.toBeInstanceOf(OperationalServiceError);
  });

  it('marks a dependency conditional in the same MCP write and unblocks when the last dependency is removed', async () => {
    const blockerId = REQ;
    const { db, calls } = makeDb({
      tasks: [
        { id: ID, user_id: 'u1', text: 'Order roofing iron', status: 'pending', updated_at: NOW, time_role: 'act', depends_on_task_id: null, trigger_condition: 'when approved' },
        { id: blockerId, user_id: 'u1', text: 'Get roof quote approved', status: 'pending', updated_at: NOW, time_role: 'act', depends_on_task_id: null, trigger_condition: null },
      ],
    });

    const linked = await setTaskDependency('u1', {
      taskId: ID, dependsOnTaskId: blockerId, expectedUpdatedAt: NOW,
    }, db);
    const linkUpdate = calls.filter((call) => call.table === 'tasks' && call.update).at(-1);
    expect(linkUpdate?.update).toMatchObject({
      depends_on_task_id: blockerId,
      time_role: 'conditional',
    });
    expect(linked.task).toMatchObject({
      depends_on_task_id: blockerId,
      time_role: 'conditional',
      ready: false,
      blocked: true,
      blockedBy: ['Get roof quote approved'],
    });

    const blockedRead = await readTask('u1', { taskId: ID }, db);
    expect(blockedRead.task).toMatchObject({
      ready: false,
      blocked: true,
      dependsOnTaskId: blockerId,
      blockingTaskTitle: 'Get roof quote approved',
      blockedBy: ['Get roof quote approved'],
    });

    const removed = await setTaskDependency('u1', {
      taskId: ID, dependsOnTaskId: null, expectedUpdatedAt: linked.task.updated_at,
    }, db);
    const removalUpdate = calls.filter((call) => call.table === 'tasks' && call.update).at(-1);
    expect(removalUpdate?.update).toMatchObject({
      depends_on_task_id: null,
      time_role: 'act',
      trigger_condition: null,
    });
    expect(removed.task).toMatchObject({
      depends_on_task_id: null,
      time_role: 'act',
      ready: true,
      blocked: false,
      blockedBy: [],
    });

    const unblockedRead = await readTask('u1', { taskId: ID }, db);
    expect(unblockedRead.task).toMatchObject({ ready: true, blocked: false, blockedBy: [] });
  });

  it('reads a legacy dependency without a conditional flag as blocked and names the blocker', async () => {
    const blockerId = REQ;
    const { db } = makeDb({
      tasks: [
        { id: blockerId, user_id: 'u1', text: 'Get roof quote approved', status: 'pending', updated_at: NOW },
        { id: ID, user_id: 'u1', text: 'Order roofing iron', status: 'pending', time_role: 'act', depends_on_task_id: blockerId, updated_at: NOW },
      ],
    });

    const result = await readTask('u1', { taskId: ID }, db);
    expect(result.task).toMatchObject({
      ready: false,
      blocked: true,
      dependsOnTaskId: blockerId,
      blockingTaskTitle: 'Get roof quote approved',
      blockedBy: ['Get roof quote approved'],
    });
  });

  it('searches tasks by title and notes with local date filters', async () => {
    const { db } = makeDb({
      user_settings: [{ user_id: 'u1', timezone: 'Pacific/Auckland' }],
      tasks: [
        { id: 't1', user_id: 'u1', text: 'Chase quote', info: '', status: 'pending', surface_date: '2026-12-18', updated_at: NOW },
        { id: 't2', user_id: 'u1', text: 'Other', info: 'Call about quote', status: 'pending', surface_date: '2026-12-21', updated_at: NOW },
        { id: 't3', user_id: 'u1', text: 'Quote done', info: '', status: 'done', surface_date: '2026-12-18', updated_at: NOW },
      ],
    });
    const result = await searchTasks('u1', { query: 'quote', status: 'open', fromDate: '2026-12-14', toDate: '2026-12-20' }, db);
    expect(result.tasks.map((task: any) => task.id)).toEqual(['t1']);
    expect(result.timeZone).toBe('Pacific/Auckland');
  });

  it('searches meetings by notes and day-only local date', async () => {
    const { db } = makeDb({
      user_settings: [{ user_id: 'u1', timezone: 'Pacific/Auckland' }],
      meetings: [
        { id: 'm1', user_id: 'u1', text: 'Site call', notes: 'discuss fencing', summary: null, status: 'scheduled', start_time: '2026-12-17T20:00:00.000Z', updated_at: NOW },
        { id: 'm2', user_id: 'u1', text: 'Day-only call', notes: 'fencing follow up', summary: null, status: 'scheduled', start_time: null, planned_date: '2026-12-19', updated_at: NOW },
      ],
    });
    const result = await searchMeetings('u1', { query: 'fencing', fromDate: '2026-12-18', toDate: '2026-12-18', timeZone: 'Pacific/Auckland' }, db);
    expect(result.meetings.map((meeting: any) => meeting.id)).toEqual(['m1']);
    expect(result.meetings[0].startTimeLocal).toBe('09:00');
  });

  it('reads a week grouped by local date and marks unavailable domains', async () => {
    const { db } = makeDb({
      user_settings: [{ user_id: 'u1', timezone: 'Pacific/Auckland' }],
      tasks: [{ id: 't1', user_id: 'u1', text: 'Open work', status: 'pending', surface_date: '2026-12-14', due_date: null, updated_at: NOW }],
      meetings: [{ id: 'm1', user_id: 'u1', text: 'Late UTC meeting', status: 'scheduled', start_time: '2026-12-14T20:00:00.000Z', planned_date: null, updated_at: NOW }],
    });
    const result = await readWeek('u1', { startDate: '2026-12-14', scopes: ['today:read','tasks:read','meetings:read'] }, db);
    expect(result.availableDomains).toEqual({ tasks: true, meetings: true, jobs: false, travel: false });
    expect(result.days[0].tasks.map((task: any) => task.id)).toEqual(['t1']);
    expect(result.days[0].meetings.map((meeting: any) => meeting.id)).toEqual([]);
    expect(result.days[1].meetings[0].startTimeLocal).toBe('09:00');
  });

  it('places each task once in the week and keeps meeting-only days as dates', async () => {
    const { db } = makeDb({
      user_settings: [{ user_id: 'u1', timezone: 'Pacific/Auckland' }],
      tasks: [
        { id: 'span', user_id: 'u1', text: 'Open all week', status: 'pending', surface_date: '2026-12-14', due_date: '2026-12-18', intended_time: '09:00', updated_at: NOW },
        { id: 'unscheduled', user_id: 'u1', text: 'No date', status: 'pending', surface_date: null, due_date: null, updated_at: NOW },
        { id: 'done', user_id: 'u1', text: 'Done work', status: 'done', surface_date: '2026-12-14', completed_at: '2026-12-15T21:00:00.000Z', updated_at: NOW },
      ],
      meetings: [
        { id: 'm1', user_id: 'u1', text: 'Tuesday call', status: 'scheduled', start_time: '2026-12-14T21:00:00.000Z', planned_date: null, updated_at: NOW },
        { id: 'm1', user_id: 'u1', text: 'Tuesday call', status: 'scheduled', start_time: '2026-12-14T21:00:00.000Z', planned_date: null, updated_at: NOW },
        { id: 'm-cancelled', user_id: 'u1', text: 'Gone', status: 'cancelled', start_time: '2026-12-14T22:00:00.000Z', planned_date: null, updated_at: NOW },
      ],
    });
    const result = await readWeek('u1', { startDate: '2026-12-14', scopes: ['tasks:read','meetings:read'] }, db);
    const daysWithSpan = result.days.filter((day: any) => day.tasks.some((task: any) => task.id === 'span'));
    expect(daysWithSpan.map((day: any) => day.date)).toEqual(['2026-12-14']);
    expect(result.days.flatMap((day: any) => day.tasks.map((task: any) => task.id))).not.toContain('unscheduled');
    expect(result.unscheduledTasks.map((task: any) => task.id)).toContain('unscheduled');
    // Completed at 21:00Z on 15 Dec = 10:00 on 16 Dec in Auckland.
    expect(result.days[2].tasks.map((task: any) => task.id)).toEqual(['done']);
    const meetingDay = result.days[1];
    expect(meetingDay.kind).toBe('meetings');
    expect(meetingDay.tasks).toEqual([]);
    expect(meetingDay.meetings.map((meeting: any) => meeting.id)).toEqual(['m1']);
    expect(meetingDay.meetings[0].startTimeLocal).toBe('10:00');
  });

  it('suggest reschedule reads task and meetings with workspace-local time', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T20:00:00.000Z')); // Tue 15 Dec 09:00 in Auckland
    try {
      const { db } = makeDb({
        user_settings: [{ user_id: 'u1', timezone: 'Pacific/Auckland', work_start: '08:00', work_end: '16:00', work_days: [1,2,3,4,5] }],
        tasks: [{ id: ID, user_id: 'u1', text: 'Quote Henderson', status: 'pending', surface_date: '2026-12-15', due_date: null, intended_time: null, estimate_mins: 30, logged_mins: 0, requires_visit: null, location_text: null, drive_mins_to_next: 0, job_id: null }],
        meetings: [{ id: 'm1', user_id: 'u1', text: 'Early call', status: 'scheduled', start_time: '2026-12-15T19:00:00.000Z', duration_mins: 60 }],
        calendar_events: [], trips: [],
      });
      const result = await suggestTaskReschedule('u1', { taskId: ID, phrase: 'push to tomorrow' }, db);
      expect(result.timeZone).toBe('Pacific/Auckland');
      expect(result.suggestion.proposedDate).toBe('2026-12-16');
      expect(result.suggestion.proposedTime).toBe('09:00');
      expect(result.suggestion.ownerConfirms).toBe(true);
      expect(result.suggestion.message).toContain('Move to Wed 16 Dec at 09:00.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('lists trips and reads one owned trip with day stops', async () => {
    const { db } = makeDb({
      trips: [{ id: ID, user_id: 'u1', name: 'North Island', start_date: '2026-12-18', end_date: '2026-12-20', time_zone: 'Pacific/Auckland' }],
      trip_days: [{ id: 'd1', trip_id: ID, date: '2026-12-18' }],
      activities: [{ id: 'a1', user_id: 'u1', trip_day_id: 'd1', text: 'Site visit' }],
      meetings: [{ id: 'm1', user_id: 'u1', trip_id: ID, text: 'Client call' }],
    });
    expect((await listTrips('u1', {}, db)).trips).toHaveLength(1);
    const trip = await readTrip('u1', { tripId: ID }, db);
    expect(trip.days[0].activities[0].text).toBe('Site visit');
    expect(trip.counts).toEqual({ days: 1, activities: 1, meetings: 1 });
    await expect(readTrip('u2', { tripId: ID }, db)).rejects.toBeInstanceOf(OperationalServiceError);
  });

  it('maps database refusal codes for notes, delete and undo without hiding them', async () => {
    const { db, rpc } = makeDb({});
    rpc.mockResolvedValueOnce({ data: { task: { id: ID, info: 'Old\nNew' }, alreadyApplied: false }, error: null });
    const appended = await appendTaskNote('u1', { taskId: ID, requestId: REQ, expectedUpdatedAt: NOW, note: 'New' }, db);
    expect(appended.notes).toBe('Old\nNew');
    expect(rpc).toHaveBeenCalledWith('dokkit_append_task_note', expect.objectContaining({ p_note: 'New', p_expected_updated_at: NOW }));

    rpc.mockResolvedValueOnce({ data: null, error: { code: '23505', message: 'This requestId was already used for a different operation.' } });
    await expect(appendTaskNote('u1', { taskId: ID, requestId: REQ, expectedUpdatedAt: NOW, note: 'Other' }, db)).rejects.toThrow('different operation');

    const DEL = '44444444-4444-4444-8444-444444444444';
    rpc.mockResolvedValueOnce({ data: { deleted: true, deletionId: DEL, taskId: ID, createdVia: 'claude', alreadyApplied: false }, error: null });
    const tokenId = '33333333-3333-4333-8333-333333333333';
    const deleted = await deleteAgentTask('u1', { taskId: ID, requestId: REQ, expectedUpdatedAt: NOW, reason: 'Duplicate', tokenId, authMethod: 'integration_token' }, db);
    expect(deleted).toMatchObject({ deleted: true, deletionId: DEL, auditRecorded: true, undoAvailable: true });
    expect(rpc).toHaveBeenCalledWith('dokkit_delete_agent_task', expect.objectContaining({ p_token_id: tokenId, p_auth_method: 'integration_token', p_reason: 'Duplicate' }));

    rpc.mockResolvedValueOnce({ data: null, error: { code: '22023', message: 'Only tasks created by the agent can be deleted. Real user tasks are never deleted.' } });
    await expect(deleteAgentTask('u1', { taskId: ID, requestId: REQ, expectedUpdatedAt: NOW }, db)).rejects.toThrow('Real user tasks are never deleted');

    rpc.mockResolvedValueOnce({ data: { restored: true, deletionId: DEL, taskId: ID, task: { id: ID }, alreadyApplied: false }, error: null });
    const undone = await undoAgentTaskDelete('u1', { deletionId: DEL, requestId: REQ }, db);
    expect(undone).toMatchObject({ restored: true, taskId: ID });
    expect(rpc).toHaveBeenCalledWith('dokkit_undo_agent_task_delete', expect.objectContaining({ p_deletion_id: DEL, p_request_id: REQ }));

    await expect(appendTaskNote('u1', { taskId: ID, requestId: REQ, expectedUpdatedAt: NOW, note: '   ' }, db)).rejects.toBeInstanceOf(OperationalServiceError);
    await expect(undoAgentTaskDelete('u1', { deletionId: 'bad', requestId: REQ }, db)).rejects.toBeInstanceOf(OperationalServiceError);
  });
});
