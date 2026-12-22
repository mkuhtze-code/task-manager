import { describe, expect, it, vi } from 'vitest';
import {
  assertCompleteWorkspaceContext,
  buildWorkspaceContextSnapshot,
  captureGraphFromWorkspaceContext,
  loadWorkspaceContext,
  WorkspaceContextError,
} from '@/lib/context/workspaceContext';
import { jobCodesFromName } from '@/lib/capture/resolve';
import { buildWhatNext, suggestReschedule } from '@/lib/intelligence/dayIntelligence';

const mocks = vi.hoisted(() => ({
  durationHistory: [{
    text: 'Done job',
    actual_mins: 45,
    actual_source: 'measured',
    location_text: null,
    lat: null,
    lng: null,
    job_id: null,
    created_at: '2026-11-30T00:00:00.000Z',
    completed_at: '2026-12-01T00:00:00.000Z',
    estimate_mins: 30,
    logged_mins: 0,
    due_today: false,
    surface_date: '2026-12-01',
    source: 'planned',
    intended_time: null,
  }],
}));

vi.mock('@/lib/thinking/loadDurationHistory', () => ({
  fetchDurationHistory: vi.fn(async () => mocks.durationHistory),
}));

function makeDb(tables: Record<string, unknown>, errors: Record<string, string> = {}) {
  const from = vi.fn((table: string) => {
    let rows: any[] = [];
    const readRows = () => {
      const value = tables[table];
      if (Array.isArray(value)) return [...value];
      return value == null ? [] : [value];
    };
    const query: any = {};
    for (const method of ['select', 'eq', 'neq', 'in', 'or', 'lt', 'gt', 'lte', 'gte', 'order', 'limit', 'not']) {
      query[method] = vi.fn(() => query);
    }
    query.maybeSingle = vi.fn(async () => {
      if (errors[table]) return { data: null, error: { message: errors[table] } };
      const value = tables[table];
      if (Array.isArray(value)) return { data: value[0] ?? null, error: null };
      return { data: value ?? null, error: null };
    });
    query.single = vi.fn(async () => {
      if (errors[table]) return { data: null, error: { message: errors[table] } };
      return { data: readRows()[0] ?? null, error: null };
    });
    query.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
      rows = errors[table] ? [] : readRows();
      const result = errors[table]
        ? { data: null, error: { message: errors[table] } }
        : { data: rows, error: null };
      return Promise.resolve(result).then(resolve, reject);
    };
    return query;
  });
  return { db: { from } as any, from };
}

const settings = {
  user_id: 'user-1',
  timezone: 'Pacific/Auckland',
  work_start: '08:00',
  work_end: '16:00',
  work_days: [1, 2, 3, 4, 5],
};

const task = {
  id: 'task-1',
  user_id: 'user-1',
  text: 'Measure the site',
  original_input: 'Measure the site',
  status: 'pending',
  source: 'planned',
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
  due_today: false,
};

const job = {
  id: 'job-1',
  user_id: 'user-1',
  name: 'Riverside',
  client: 'Acme',
  location_text: 'Mellons Bay',
  scheduled_date: '2026-12-02',
  status: 'open',
};

const meeting = {
  id: 'meeting-1',
  user_id: 'user-1',
  text: 'Riverside inspection',
  kind: 'meeting',
  status: 'scheduled',
  duration_mins: 60,
  start_time: '2026-12-02T10:00:00.000Z',
  planned_date: null,
  source: 'manual',
  job_id: 'job-1',
  location_text: 'Mellons Bay',
};

const event = {
  id: 'event-1',
  user_id: 'user-1',
  title: 'Supply pickup',
  start_at: '2026-12-02T13:00:00.000Z',
  end_at: '2026-12-02T13:30:00.000Z',
  all_day: false,
  location: 'Yard',
  status: 'confirmed',
};

const trip = {
  id: 'trip-1',
  user_id: 'user-1',
  name: 'Riverside site day',
  intent: 'work',
  time_zone: 'Pacific/Auckland',
  start_date: '2026-12-02',
  end_date: '2026-12-02',
};

const tripDay = {
  id: 'trip-day-1',
  trip_id: 'trip-1',
  date: '2026-12-02',
  day_start: '08:00',
  day_end: '16:00',
  arrival_time: null,
  departure_time: null,
  drive_from_base_mins: 0,
};

const stop = {
  id: 'stop-1',
  user_id: 'user-1',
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
  trip_day_id: 'trip-day-1',
};

const savedPlace = { id: 'place-1', user_id: 'user-1', name: 'Yard', keywords: ['yard', 'depot'] };
const waitingItem = {
  id: 'wait-1',
  title: 'Sierra Street quote',
  kind: 'quote',
  waiting_on: 'Miles Kuhtze',
  since_date: '2026-12-01',
  source_type: 'task',
  source_id: 'task-1',
};
const taskOffer = {
  id: 'offer-1',
  title: 'Sierra Street quote',
  status: 'accepted',
  target_user_id: 'user-2',
  resulting_task_id: 'task-1',
};
const teamAssignment = { id: 'assignment-1', kind: 'job', source_id: 'job-1', title: 'Riverside', status: 'open' };
const inboundMessage = { id: 'message-1', from_address: 'miles@example.com', subject: 'Measurements', received_at: '2026-12-01T00:00:00.000Z' };

const fixture = {
  user_settings: settings,
  tasks: [task],
  jobs: [job],
  saved_places: [savedPlace],
  meetings: [meeting],
  calendar_events: [event],
  trips: [trip],
  trip_days: [tripDay],
  activities: [stop],
  waiting_items: [waitingItem],
  task_offers: [taskOffer],
  team_work_assignments: [teamAssignment],
  inbound_messages: [inboundMessage],
};

describe('server workspace context provider', () => {
  it('gives day planning the same workspace values as the previous separate assembly', async () => {
    const { db } = makeDb(fixture);
    const context = await loadWorkspaceContext({
      userId: 'user-1',
      scope: 'day',
      day: '2026-12-02',
      timeZone: 'UTC',
      now: new Date('2026-12-02T08:00:00.000Z'),
      includeFuture: true,
      includeDurationHistory: true,
      includeSavedPlaces: true,
    }, db);

    expect(context.status).toBe('available');
    expect(context.records.tasks).toEqual([task]);
    expect(context.records.jobs).toEqual([job]);
    expect(context.records.meetings).toEqual([meeting]);
    expect(context.records.calendarEvents).toEqual([event]);
    expect(context.records.activeTrip).toMatchObject({ id: trip.id, local_date: '2026-12-02' });
    expect(context.records.activeTravelDay).toMatchObject({ id: tripDay.id, date: tripDay.date });
    expect(context.records.activeTravelStops).toEqual([stop]);
    expect(context.records.durationHistory).toEqual(mocks.durationHistory);
    expect(context.records.waitingItems).toEqual([waitingItem]);
    expect(context.records.taskOffers).toEqual([taskOffer]);
    expect(context.records.teamAssignments).toEqual([teamAssignment]);
    expect(context.records.inboundMessages).toEqual([inboundMessage]);
    expect(context.domains.waiting.availability).toBe('available');

    const snapshot = buildWorkspaceContextSnapshot(context, {
      surface: 'claude.read_day',
      travelProjection: { blockedMins: 120, taskCapacity: 300 },
    });
    expect(snapshot.slices.tasks).toMatchObject({
      availability: 'available',
      knownCount: 1,
      items: [{ id: 'task-1', text: 'Measure the site', jobId: 'job-1', estimateMins: 60 }],
    });
    expect(snapshot.slices.jobs).toMatchObject({
      knownCount: 1,
      items: [{ id: 'job-1', name: 'Riverside', locationText: 'Mellons Bay' }],
    });
    expect(snapshot.slices.meetings).toMatchObject({
      knownCount: 1,
      items: [{ id: 'meeting-1', jobId: 'job-1', durationMins: 60 }],
    });
    expect(snapshot.slices.calendar).toMatchObject({
      knownCount: 1,
      items: [{ id: 'event-1', title: 'Supply pickup', locationText: 'Yard' }],
    });
    expect(snapshot.slices.travel).toMatchObject({
      availability: 'available',
      knownCount: 1,
      items: [{
        tripId: 'trip-1',
        plannedMins: 120,
        remainingMins: 300,
        stops: [{ id: 'stop-1', jobId: 'job-1', presence: 'all_day' }],
      }],
    });
  });

  it('gives waiting-on the same open tasks and job clients', async () => {
    const { db } = makeDb(fixture);
    const context = await loadWorkspaceContext({
      userId: 'user-1',
      scope: 'base',
      day: '2026-12-02',
      timeZone: 'Pacific/Auckland',
      maxTasks: 500,
    }, db);

    expect(context.records.tasks.slice(0, 500)).toEqual([task]);
    const jobClients = Object.fromEntries(
      (context.records.jobs as Array<{ id: string; client: string | null }>)
        .filter((row) => typeof row.client === 'string' && row.client.trim())
        .map((row) => [row.id, row.client?.trim()]),
    );
    expect(jobClients).toEqual({ 'job-1': 'Acme' });
  });

  it('gives what-next and reschedule the same tasks, commitments and settings', async () => {
    const { db } = makeDb(fixture);
    const context = await loadWorkspaceContext({
      userId: 'user-1',
      scope: 'lookahead',
      timeZone: 'Pacific/Auckland',
      now: new Date('2026-12-02T08:00:00.000Z'),
      focusTaskId: task.id,
      strictWorkspaceTimeZone: false,
    }, db);

    const input = {
      now: new Date('2026-12-02T08:00:00.000Z'),
      workStartMins: 8 * 60,
      workEndMins: 16 * 60,
      workDays: [1, 2, 3, 4, 5],
      jobNameById: { 'job-1': 'Riverside' },
    };
    const fromProvider = buildWhatNext({ ...input, tasks: context.records.tasks as any });
    const legacy = buildWhatNext({ ...input, tasks: [task] as any });
    expect(fromProvider).toEqual(legacy);

    const rescheduleInput = {
      phrase: 'push to tomorrow',
      now: new Date('2026-12-02T08:00:00.000Z'),
      commitments: [{
        start: new Date('2026-12-02T10:00:00.000Z'),
        end: new Date('2026-12-02T11:00:00.000Z'),
        title: 'Riverside inspection',
        kind: 'meeting' as const,
      }],
      workStartMins: 8 * 60,
      workEndMins: 16 * 60,
      workDays: [1, 2, 3, 4, 5],
    };
    const providerSuggestion = suggestReschedule({ ...rescheduleInput, task: context.records.focusTask as any });
    const legacySuggestion = suggestReschedule({ ...rescheduleInput, task: task as any });
    expect(providerSuggestion).toEqual(legacySuggestion);
    expect(context.records.settings).toMatchObject({
      work_start: '08:00', work_end: '16:00', work_days: [1, 2, 3, 4, 5],
    });
  });

  it('gives capture commit the same task, job and place graph', async () => {
    const { db } = makeDb(fixture);
    const context = await loadWorkspaceContext({
      userId: 'user-1',
      scope: 'base',
      day: '2026-12-02',
      timeZone: 'UTC',
      includeSavedPlaces: true,
      orderTasks: false,
    }, db);

    expect(captureGraphFromWorkspaceContext(context)).toEqual({
      tasks: [{
        id: task.id,
        text: task.text,
        status: task.status,
        jobId: task.job_id,
        surfaceDate: task.surface_date,
        dueDate: task.due_date,
      }],
      jobs: [{
        id: job.id,
        name: job.name,
        aliases: [job.location_text],
        client: job.client,
        codes: jobCodesFromName(job.name),
      }],
      places: [
        { id: savedPlace.id, name: savedPlace.name, keywords: savedPlace.keywords },
        { id: job.id, name: job.location_text },
      ],
      meetings: [],
      activities: [],
      people: [
        { id: 'client:acme', name: 'Acme', aliases: [job.name] },
      ],
      timeZone: 'UTC',
    });
  });

  it('fails loudly when a required domain cannot be read', async () => {
    const { db } = makeDb(fixture, { tasks: 'tasks are unavailable' });
    await expect(loadWorkspaceContext({
      userId: 'user-1',
      scope: 'day',
      day: '2026-12-02',
      timeZone: 'UTC',
    }, db)).rejects.toMatchObject({
      name: 'WorkspaceContextError',
      code: 'context_unavailable',
      domain: 'tasks',
    });
  });

  it('reports partial context explicitly and refuses to treat it as complete', async () => {
    const { db } = makeDb(fixture, { saved_places: 'saved places are unavailable' });
    const context = await loadWorkspaceContext({
      userId: 'user-1',
      scope: 'base',
      day: '2026-12-02',
      timeZone: 'UTC',
      includeSavedPlaces: true,
      orderTasks: false,
    }, db);

    expect(context.status).toBe('partial');
    expect(context.issues).toEqual([expect.objectContaining({
      domain: 'savedPlaces',
      message: expect.stringContaining('saved places are unavailable'),
    })]);
    expect(context.records.savedPlaces).toEqual([]);
    expect(() => assertCompleteWorkspaceContext(context)).toThrow(WorkspaceContextError);
    expect(() => assertCompleteWorkspaceContext(context, ['savedPlaces'])).toThrow(/savedPlaces/);
    expect(() => assertCompleteWorkspaceContext(context, ['tasks', 'jobs'])).not.toThrow();
  });

  it('rejects an invalid date or timezone instead of returning empty data', async () => {
    const { db } = makeDb(fixture);
    await expect(loadWorkspaceContext({
      userId: 'user-1', scope: 'day', day: '2026-02-30', timeZone: 'UTC',
    }, db)).rejects.toMatchObject({ code: 'invalid_day' });
    await expect(loadWorkspaceContext({
      userId: 'user-1', scope: 'day', day: '2026-12-02', timeZone: 'Not/AZone',
    }, db)).rejects.toMatchObject({ code: 'invalid_time_zone' });
  });
});
