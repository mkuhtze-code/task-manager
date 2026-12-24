import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  authenticate: vi.fn(),
  listTravelDisruptions: vi.fn(),
}));

vi.mock('@/lib/supabaseAdmin', () => ({
  supabaseAdmin: { from: (...args: unknown[]) => mocks.from(...args) },
}));
vi.mock('@/lib/travel/travelDisruptionOperations', () => ({
  listTravelDisruptions: (...args: unknown[]) => mocks.listTravelDisruptions(...args),
}));
vi.mock('@/lib/claudeAuth', () => ({
  authenticateClaudeRequest: (...args: unknown[]) => mocks.authenticate(...args),
}));

import { GET } from '../route';

function query(data: unknown, error: unknown = null) {
  const builder: any = {};
  for (const method of ['select', 'eq', 'neq', 'or', 'in', 'lt', 'gt', 'lte', 'gte', 'order', 'limit']) {
    builder[method] = vi.fn(() => builder);
  }
  builder.maybeSingle = vi.fn(async () => ({ data, error }));
  builder.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve({ data, error }).then(resolve, reject);
  return builder;
}

describe('read-only day API travel projection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-02T08:00:00.000Z'));
    mocks.authenticate.mockResolvedValue({ ok: true, userId: 'user-1', scopes: ['today:read', 'travel:read'] });
    mocks.listTravelDisruptions.mockResolvedValue({ disruptions: [] });

    const dataByTable: Record<string, unknown> = {
      user_settings: {
        timezone: 'UTC',
        work_start: '08:00',
        work_end: '16:00',
        work_days: [3],
      },
      tasks: [{
        id: 'task-1',
        text: 'Measure the site',
        original_input: 'Measure the site',
        status: 'pending',
        estimate_mins: 60,
        logged_mins: 0,
        surface_date: '2026-12-02',
        due_date: null,
        intended_time: null,
        time_role: 'act',
        job_id: 'job-1',
        location_text: null,
        order_index: 0,
        created_at: '2026-12-01T20:00:00.000Z',
        started_at: null,
      }],
      meetings: [{
        id: 'meeting-1',
        text: 'Riverside inspection',
        duration_mins: 60,
        start_time: '2026-12-02T10:00:00.000Z',
        source: 'manual',
        job_id: 'job-1',
        location_text: 'Mellons Bay',
      }],
      calendar_events: [],
      jobs: [{ id: 'job-1', name: 'Riverside', location_text: 'Mellons Bay' }],
      trips: [{ id: 'trip-1', name: 'Riverside site day', intent: 'work', time_zone: 'Pacific/Auckland', start_date: '2026-12-02', end_date: '2026-12-02' }],
      trip_days: {
        id: 'trip-day-1',
        date: '2026-12-02',
        day_start: '08:00',
        day_end: '16:00',
        arrival_time: null,
        departure_time: null,
        drive_from_base_mins: 0,
      },
      activities: [{
        id: 'stop-1',
        text: 'Work on site all day',
        status: 'pending',
        stop_kind: 'work',
        presence: 'all_day',
        estimate_mins: 480,
        job_id: 'job-1',
        activity_type: 'stop',
        location_text: 'Mellons Bay',
        time_type: 'flexible',
        fixed_time: null,
        drive_mins_to_next: 0,
        order_index: 0,
      }],
    };

    mocks.from.mockImplementation((table: string) => query(dataByTable[table] ?? []));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns the canonical trip-day and applies the same work-presence capacity reduction as Today', async () => {
    const request = new NextRequest(
      'https://dokkit.space/app/api/claude/v1/day?date=2026-12-02&timeZone=UTC',
    );
    const response = await GET(request);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(body.waitingOn.timing).toHaveLength(5);
    expect(body.waitingOn.timing.find((item: { kind: string }) => item.kind === 'quote')).toMatchObject({
      source: 'default',
      normalDays: 7,
      sampleCount: 0,
    });
    expect(body.travel).toMatchObject({
      trip: { id: 'trip-1', name: 'Riverside site day', intent: 'work', timeZone: 'Pacific/Auckland', localDate: '2026-12-02' },
      day: { id: 'trip-day-1', date: '2026-12-02', baseDriveMins: 0 },
      stops: [{
        id: 'stop-1',
        title: 'Work on site all day',
        location: 'Mellons Bay',
        timeType: 'flexible',
        fixedTime: null,
        driveMinsToNext: 0,
        orderIndex: 0,
        job: { id: 'job-1', name: 'Riverside', location: 'Mellons Bay' },
      }],
      impact: { mode: 'all_day', blockedMins: 420, requestedBlockedMins: 480, workStopCount: 1 },
    });
    expect(body.capacity).toMatchObject({
      availableMins: 0,
      travelBlockedMins: 420,
      workStart: '08:00',
      workEnd: '16:00',
      status: 'overloaded',
    });
    expect(body.commitments).toMatchObject([{
      type: 'meeting',
      title: 'Riverside inspection',
      jobId: 'job-1',
      place: 'Mellons Bay',
    }]);
    expect(body.openWork[0]).toMatchObject({
      id: 'task-1',
      intendedTime: null,
      job: { id: 'job-1', name: 'Riverside', location: 'Mellons Bay' },
      place: null,
    });
    expect(body.universalContext).toMatchObject({
      schemaVersion: 1,
      surface: 'claude.read_day',
      timeZone: 'UTC',
      slices: {
        tasks: { availability: 'available', knownCount: 1, items: [{ id: 'task-1', jobId: 'job-1' }] },
        jobs: { availability: 'available', knownCount: 1, items: [{ id: 'job-1', name: 'Riverside' }] },
        meetings: { availability: 'available', knownCount: 1, items: [{ id: 'meeting-1', jobId: 'job-1' }] },
        travel: { availability: 'available', knownCount: 1, items: [{ tripId: 'trip-1', timeZone: 'Pacific/Auckland' }] },
      },
    });
    expect(body.universalContext.slices.travel.items[0].stops[0]).toMatchObject({
      id: 'stop-1', jobId: 'job-1', stopKind: 'work', presence: 'all_day',
    });
    expect(body.universalContext.slices.calendar.availability).toBe('available');
  });

  it('shows a dependent task as blocked with the blocking task title', async () => {
    mocks.from.mockImplementation((table: string) => {
      if (table === 'tasks') return query([
        { id: 'blocker-1', text: 'Get roof quote approved', status: 'pending', estimate_mins: 10, logged_mins: 0, surface_date: '2026-12-02', due_date: null, intended_time: null, time_role: 'act', job_id: null, location_text: null, order_index: 0 },
        { id: 'dependent-1', text: 'Order roofing iron', status: 'pending', estimate_mins: 10, logged_mins: 0, surface_date: '2026-12-02', due_date: null, intended_time: null, time_role: 'conditional', trigger_condition: 'when approved', depends_on_task_id: 'blocker-1', job_id: null, location_text: null, order_index: 1 },
      ]);
      if (table === 'user_settings') return query({ timezone: 'UTC', work_start: '08:00', work_end: '16:00', work_days: [3] });
      return query([]);
    });
    const response = await GET(new NextRequest('https://dokkit.space/app/api/claude/v1/day?date=2026-12-02&timeZone=UTC'));
    const body = await response.json();
    const dependent = body.openWork.find((task: { id: string }) => task.id === 'dependent-1');
    expect(dependent).toMatchObject({ blocked: true, blockingTaskTitle: 'Get roof quote approved', dependsOnTaskId: 'blocker-1' });
    expect(body.constraints.find((task: { id: string }) => task.id === 'dependent-1')).toMatchObject({
      blocked: true, blockingTaskTitle: 'Get roof quote approved',
    });
  });

  it('treats a legacy dependency without a conditional flag as blocked on read and names the blocker', async () => {
    mocks.from.mockImplementation((table: string) => {
      if (table === 'tasks') return query([
        { id: 'blocker-1', text: 'Get roof quote approved', status: 'pending', estimate_mins: 10, logged_mins: 0, surface_date: '2026-12-02', due_date: null, intended_time: null, time_role: 'act', job_id: null, location_text: null, order_index: 0 },
        { id: 'dependent-1', text: 'Order roofing iron', status: 'pending', estimate_mins: 10, logged_mins: 0, surface_date: '2026-12-02', due_date: null, intended_time: null, time_role: 'act', trigger_condition: null, depends_on_task_id: 'blocker-1', job_id: null, location_text: null, order_index: 1 },
      ]);
      if (table === 'user_settings') return query({ timezone: 'UTC', work_start: '08:00', work_end: '16:00', work_days: [3] });
      return query([]);
    });
    const response = await GET(new NextRequest('https://dokkit.space/app/api/claude/v1/day?date=2026-12-02&timeZone=UTC'));
    const body = await response.json();
    const dependent = body.openWork.find((task: { id: string }) => task.id === 'dependent-1');
    const blocker = body.openWork.find((task: { id: string }) => task.id === 'blocker-1');
    expect(dependent).toMatchObject({
      blocked: true,
      ready: false,
      blockedBy: ['Get roof quote approved'],
      blockingTaskTitle: 'Get roof quote approved',
      placementState: 'waiting',
    });
    expect(blocker).toMatchObject({ blocked: false, ready: true, blockedBy: [] });
    expect(body.constraints.find((task: { id: string }) => task.id === 'dependent-1')).toMatchObject({
      blocked: true,
      ready: false,
      blockedBy: ['Get roof quote approved'],
    });
    expect(body.whatNext.taskId).toBe('blocker-1');
    expect(body.capacity.recordedEstimateDemandMins).toBe(10);
  });

  it('uses the active Trip-local date when workspace and destination dates differ', async () => {
    vi.setSystemTime(new Date('2026-12-02T11:30:00.000Z'));
    mocks.from.mockImplementation((table: string) => {
      if (table === 'trips') return query([{
        id: 'trip-1',
        name: 'Auckland site day',
        intent: 'work',
        time_zone: 'Pacific/Auckland',
        start_date: '2026-12-03',
        end_date: '2026-12-03',
      }]);
      if (table === 'trip_days') return query({
        id: 'trip-day-3',
        date: '2026-12-03',
        day_start: '08:00',
        day_end: '16:00',
        arrival_time: null,
        departure_time: null,
      });
      if (table === 'activities') return query([{
        id: 'stop-3',
        text: 'Work on site',
        status: 'pending',
        stop_kind: 'work',
        presence: 'all_day',
        estimate_mins: 480,
        job_id: null,
        activity_type: 'stop',
        location_text: null,
      }]);
      return query(table === 'user_settings' ? {
        timezone: 'UTC', work_start: '08:00', work_end: '16:00', work_days: [3],
      } : []);
    });

    const response = await GET(new NextRequest('https://dokkit.space/app/api/claude/v1/day?timeZone=UTC'));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.day).toBe('2026-12-02');
    expect(body.travel).toMatchObject({
      trip: { id: 'trip-1', timeZone: 'Pacific/Auckland', localDate: '2026-12-03' },
      day: { id: 'trip-day-3', date: '2026-12-03' },
    });
    // The following Trip-local day is visible to the agent, but must not
    // consume capacity belonging to the workspace's current calendar day.
    expect(body.travel.impact).toBeNull();
    expect(body.capacity.travelBlockedMins).toBe(0);
  });

  it('returns only travel presence impact when the credential lacks travel:read', async () => {
    mocks.authenticate.mockResolvedValue({ ok: true, userId: 'user-1', scopes: ['today:read'] });
    const request = new NextRequest(
      'https://dokkit.space/app/api/claude/v1/day?date=2026-12-02&timeZone=UTC',
    );
    const response = await GET(request);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.travel).toMatchObject({
      present: true,
      impact: { mode: 'all_day', blockedMins: 420, workStopCount: 1 },
    });
    expect(body.travel).not.toHaveProperty('trip');
    expect(body.travel).not.toHaveProperty('day');
    expect(body.travel).not.toHaveProperty('stops');
    expect(body.universalContext.slices.travel).toMatchObject({
      availability: 'partial',
      knownCount: null,
      items: [],
    });
    expect(body.universalContext.slices.travel.provenance.note).toContain('withheld by the credential scope');
    expect(body.capacity).toMatchObject({ availableMins: 0, travelBlockedMins: 420 });
  });

  it('exposes requested-day placements from the deterministic planner', async () => {
    const originalFrom = mocks.from.getMockImplementation();
    const task = {
      id: 'planner-task', text: 'Prepare quote', original_input: 'Prepare quote',
      status: 'pending', source: 'planned', estimate_mins: 45, logged_mins: 0,
      surface_date: '2026-12-02', due_date: null, intended_time: null, time_role: 'act',
      job_id: null, location_text: null, order_index: 0, created_at: '2026-12-01T20:00:00.000Z',
      started_at: null, due_today: false,
    };
    mocks.from.mockImplementation((table: string) => table === 'tasks' ? query([task]) : table === 'trips' ? query(null) : table === 'trip_days' || table === 'activities' ? query([]) : originalFrom?.(table) ?? query([]));
    const response = await GET(new NextRequest('https://dokkit.space/app/api/claude/v1/day?date=2026-12-02&timeZone=UTC'));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.dayPlan).toMatchObject({
      authority: 'deterministic_multi_day_allocator',
      scope: '14_day_horizon',
      requestedDate: '2026-12-02',
      placedTaskIds: ['planner-task'],
    });
    expect(body.dayPlan.days).toHaveLength(14);
    expect(body.dayPlan.days[0]).toMatchObject({ date: '2026-12-02', placedTaskIds: ['planner-task'] });
    expect(body.dayPlan.assignments).toEqual(expect.arrayContaining([expect.objectContaining({ taskId: 'planner-task', fixed: false })]));
  });

  it('keeps deadline clock metadata out of timed placement and returns it separately', async () => {
    const originalFrom = mocks.from.getMockImplementation();
    const task = {
      id: 'deadline-task', text: 'Send quote', original_input: 'Send quote by 5pm',
      status: 'pending', source: 'planned', estimate_mins: 30, logged_mins: 0,
      surface_date: '2026-12-02', due_date: '2026-12-02', intended_time: '17:00',
      time_role: 'deadline', job_id: null, location_text: null, order_index: 0,
      created_at: '2026-12-01T20:00:00.000Z', started_at: null, due_today: false,
    };
    mocks.from.mockImplementation((table: string) => table === 'tasks' ? query([task]) : table === 'trips' ? query(null) : table === 'trip_days' || table === 'activities' ? query([]) : originalFrom?.(table) ?? query([]));
    const response = await GET(new NextRequest('https://dokkit.space/app/api/claude/v1/day?date=2026-12-02&timeZone=UTC'));
    const body = await response.json();

    expect(body.openWork[0]).toMatchObject({ intendedTime: null, deadlineTime: '17:00', period: null });
    expect(body.dayPlan.placedTaskIds).toContain('deadline-task');
    expect(body.dayPlan.assignments).toEqual(expect.arrayContaining([expect.objectContaining({ taskId: 'deadline-task', fixed: false })]));
  });

  it('keeps trip stops out of task creation and preserves explicit stop and Job locations separately', async () => {
    const request = new NextRequest(
      'https://dokkit.space/app/api/claude/v1/day?date=2026-12-02&timeZone=UTC',
    );
    const response = await GET(request);
    const body = await response.json();

    expect(body.openWork).toHaveLength(1);
    expect(body.openWork[0].place).toBeNull();
    expect(body.travel.stops[0].location).toBe('Mellons Bay');
    expect(body.travel.stops[0].job.location).toBe('Mellons Bay');
    expect(body.writeContract).toMatchObject({
      scope: 'capture_and_confirmed_scoped_writes',
      captureReviewRequired: true,
      directWriteConfirmationRequired: true,
      directConfirmedWrites: 'separate_scoped_tools',
      autonomousMutation: false,
    });
  });

  it('does not mark an unscheduled task carried forward just because it was created earlier', async () => {
    const originalFrom = mocks.from.getMockImplementation();
    const task = {
      id: 'unscheduled-old-task', text: 'Review supplier quote', original_input: 'Review supplier quote',
      status: 'pending', estimate_mins: 30, logged_mins: 0, surface_date: null, due_date: null,
      intended_time: null, time_role: 'act', job_id: null, location_text: null, order_index: 0,
      created_at: '2026-11-28T20:00:00.000Z', started_at: null,
    };
    mocks.from.mockImplementation((table: string) => table === 'tasks' ? query([task]) : originalFrom?.(table) ?? query([]));
    const response = await GET(new NextRequest('https://dokkit.space/app/api/claude/v1/day?date=2026-12-02&timeZone=UTC'));
    const body = await response.json();
    expect(body.openWork[0]).toMatchObject({ id: task.id, isCarriedForward: false });
  });

  it('clears previous-day intended time from carried-forward day placement', async () => {
    const originalFrom = mocks.from.getMockImplementation();
    const task = {
      id: 'carried-task', text: 'Pick up supplies', original_input: 'Pick up supplies at 3pm today',
      status: 'pending', estimate_mins: 30, logged_mins: 0, surface_date: '2026-12-01', due_date: null,
      intended_time: '14:00', time_role: 'act', job_id: null, location_text: null, order_index: 0,
      created_at: '2026-11-28T20:00:00.000Z', started_at: null,
    };
    mocks.from.mockImplementation((table: string) => table === 'tasks' ? query([task]) : originalFrom?.(table) ?? query([]));
    const response = await GET(new NextRequest('https://dokkit.space/app/api/claude/v1/day?date=2026-12-02&timeZone=UTC'));
    const body = await response.json();
    expect(body.openWork[0]).toMatchObject({
      id: task.id, isCarriedForward: true, intendedTime: null, period: null, placementState: 'unscheduled',
    });
    expect(body.capacity).toMatchObject({ placedTaskEstimateMins: 0 });
  });

  it('keeps future-due unscheduled reminders visible but excludes them from this day demand', async () => {
    const originalFrom = mocks.from.getMockImplementation();
    const task = (id: string, due_date: string | null, estimate_mins: number) => ({
      id, text: id, original_input: id, status: 'pending', estimate_mins, logged_mins: 0,
      surface_date: null, due_date, intended_time: null, time_role: 'act', job_id: null,
      location_text: null, order_index: 0, created_at: '2026-11-28T20:00:00.000Z', started_at: null,
    });
    mocks.from.mockImplementation((table: string) => table === 'tasks'
      ? query([task('today-work', null, 25), task('future-reminder', '2026-12-07', 30)])
      : originalFrom?.(table) ?? query([]));
    const response = await GET(new NextRequest('https://dokkit.space/app/api/claude/v1/day?date=2026-12-02&timeZone=UTC'));
    const body = await response.json();
    expect(body.openWork.map((item: { id: string }) => item.id)).toEqual(['today-work', 'future-reminder']);
    expect(body.capacity).toMatchObject({
      recordedEstimateDemandMins: 25, placedTaskEstimateMins: 0, unestimatedTaskCount: 0,
    });
  });
});
