import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  state: {} as Record<string, any[]>,
  authenticate: vi.fn(),
  listTravelDisruptions: vi.fn(),
}));

vi.mock('@/lib/supabaseAdmin', () => ({
  supabaseAdmin: { from: (table: string) => query(table) },
}));
vi.mock('@/lib/claudeAuth', () => ({
  authenticateClaudeRequest: (...args: unknown[]) => mocks.authenticate(...args),
}));
vi.mock('@/lib/travel/travelDisruptionOperations', () => ({
  listTravelDisruptions: (...args: unknown[]) => mocks.listTravelDisruptions(...args),
}));

function query(table: string) {
  const filters: Array<(row: any) => boolean> = [];
  const builder: any = {};
  const rows = () => (mocks.state[table] ?? []).filter((row) => filters.every((filter) => filter(row)));
  const apply = (column: string, value: any) => {
    if (value == null) return;
    if (Array.isArray(value)) filters.push((row) => value.map(String).includes(String(row[column])));
    else filters.push((row) => String(row[column]) === String(value));
  };
  for (const method of ['select', 'order', 'limit', 'offset']) builder[method] = vi.fn(() => builder);
  builder.eq = vi.fn((column: string, value: any) => { apply(column, value); return builder; });
  builder.in = vi.fn((column: string, value: any[]) => { apply(column, value); return builder; });
  builder.neq = vi.fn((column: string, value: any) => { if (value != null) filters.push((row) => String(row[column]) !== String(value)); return builder; });
  builder.lte = vi.fn((column: string, value: any) => { if (value != null) filters.push((row) => String(row[column] ?? '') <= String(value)); return builder; });
  builder.gte = vi.fn((column: string, value: any) => { if (value != null) filters.push((row) => String(row[column] ?? '') >= String(value)); return builder; });
  builder.lt = vi.fn((column: string, value: any) => { if (value != null) filters.push((row) => String(row[column] ?? '') < String(value)); return builder; });
  builder.gt = vi.fn((column: string, value: any) => { if (value != null) filters.push((row) => String(row[column] ?? '') > String(value)); return builder; });
  builder.or = vi.fn(() => builder);
  builder.insert = vi.fn((payload: any) => {
    const created = (Array.isArray(payload) ? payload : [payload]).map((row) => ({ id: row.id ?? `row-${crypto.randomUUID()}`, ...row }));
    mocks.state[table] = [...(mocks.state[table] ?? []), ...created];
    builder.__created = created;
    return builder;
  });
  builder.update = vi.fn((payload: any) => {
    for (const row of rows()) Object.assign(row, payload);
    builder.__updated = rows();
    return builder;
  });
  builder.delete = vi.fn(() => builder);
  builder.single = vi.fn(async () => ({ data: builder.__created?.[0] ?? builder.__updated?.[0] ?? rows()[0] ?? null, error: null }));
  builder.maybeSingle = vi.fn(async () => ({ data: builder.__created?.[0] ?? builder.__updated?.[0] ?? rows()[0] ?? null, error: null }));
  builder.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve({ data: builder.__created ?? rows(), error: null }).then(resolve, reject);
  return builder;
}

import { GET as dayRead } from '@/app/api/claude/v1/day/route';
import { interpretCapture } from '@/lib/capture/interpret';
import { resolveCaptureProposals, type CaptureGraphContext } from '@/lib/capture/resolve';
import {
  commitCaptureProposals,
  type CaptureCommitOverrides,
  type CaptureMeetingCreate,
  type CaptureTripStopCreate,
  type CaptureWaitCreate,
} from '@/lib/capture/commit';
import { applyListAppendAttachment, listAppendCandidates } from '@/lib/capture/listAppend';
import type { CaptureProposalItem } from '@/lib/capture/proposal';
import { buildDayLens } from '@/lib/calendar/lens';
import { projectOpenWaitsForDay, taskSurfaceState } from '@/lib/surfaces/agreement';
import { taskWaitStatusByTaskId } from '@/lib/intelligence/waitingOn';

const TODAY = '2026-12-20';
const TOMORROW = '2026-12-21';
const USER = 'user-owner';

const BATCH_1 =
  "Tomorrow I need to call James about the Henderson quote, finish the materials order for the Albany job, and get back to Sarah about the kitchen measurements. I've got a meeting with the client at 11am in Ellerslie, should take about an hour. I also need to pick up some materials from the supplier before heading to the job site.";
const BATCH_2 =
  "Actually, the Albany materials order needs to happen before I go to the site. James said he would send through the revised measurements today, so I can't finalise his quote until those arrive. Sarah is waiting on me, so I should get that done first. Also, I need to allow about 40 minutes to get to Ellerslie.";

function graphFromState(): CaptureGraphContext {
  return {
    tasks: mocks.state.tasks.map((task) => ({
      id: task.id,
      text: task.text,
      status: task.status,
      jobId: task.job_id ?? null,
      surfaceDate: task.surface_date ?? null,
      dueDate: task.due_date ?? null,
    })),
    jobs: mocks.state.jobs.map((job) => ({
      id: job.id,
      name: job.name,
      client: job.client ?? null,
      aliases: job.location_text ? [job.location_text] : [],
    })),
    places: [],
    meetings: mocks.state.meetings.map((meeting) => ({
      id: meeting.id,
      text: meeting.text,
      startAt: meeting.start_time ?? null,
      durationMins: meeting.duration_mins ?? null,
      jobId: meeting.job_id ?? null,
      locationText: meeting.location_text ?? null,
      status: meeting.status ?? null,
    })),
    activities: mocks.state.activities.map((activity) => ({
      id: activity.id,
      text: activity.text,
      locationText: activity.location_text ?? null,
      jobId: activity.job_id ?? null,
      tripDayId: activity.trip_day_id ?? null,
      date: activity.date ?? null,
      status: activity.status ?? null,
    })),
    people: [{ id: 'person-james', name: 'James', aliases: [] }],
    timeZone: 'Pacific/Auckland',
  };
}

async function commitReport(proposals: CaptureProposalItem[], rawText: string) {
  const appended: Array<{ parent: string; text: string }> = [];
  const result = await commitCaptureProposals({
    rawText,
    proposals,
    context: { supportsUpdates: true, defaultEstimateMins: 0 },
    write: async (overrides: CaptureCommitOverrides) => {
      if (overrides.updateTaskId) {
        const task = mocks.state.tasks.find((item) => item.id === overrides.updateTaskId);
        if (!task) throw new Error('Missing update target');
        Object.assign(task, {
          text: overrides.text,
          surface_date: overrides.surfaceDate,
          due_date: overrides.dueDate,
          intended_time: overrides.intendedTime,
          estimate_mins: overrides.estimateMins,
          job_id: overrides.jobId,
          location_text: overrides.locationText,
          info: overrides.info ?? task.info,
          depends_on_task_id: overrides.dependsOnTaskId ?? task.depends_on_task_id,
          updated_at: new Date().toISOString(),
        });
        return task.id;
      }
      const id = overrides.idempotencyTaskId;
      mocks.state.tasks.push({
        id,
        user_id: USER,
        text: overrides.text,
        status: 'pending',
        estimate_mins: overrides.estimateMins,
        logged_mins: 0,
        surface_date: overrides.surfaceDate,
        due_date: overrides.dueDate,
        intended_time: overrides.intendedTime,
        time_role: overrides.timeRole,
        trigger_condition: overrides.triggerCondition,
        job_id: overrides.jobId,
        location_text: overrides.locationText,
        info: overrides.info ?? '',
        depends_on_task_id: overrides.dependsOnTaskId ?? null,
        order_index: mocks.state.tasks.length,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
      return id;
    },
    createMeeting: async (meeting: CaptureMeetingCreate) => {
      const id = meeting.idempotencyTaskId ?? crypto.randomUUID();
      const startTime = meeting.date && meeting.time
        ? new Date(`${meeting.date}T${meeting.time}:00+13:00`).toISOString()
        : null;
      mocks.state.meetings.push({
        id,
        user_id: USER,
        text: meeting.text,
        kind: meeting.kind,
        status: 'scheduled',
        duration_mins: meeting.estimateMins ?? 0,
        start_time: startTime,
        planned_date: meeting.date,
        source: 'manual',
        job_id: meeting.jobId,
        location_text: meeting.locationText,
        notes: meeting.info ?? null,
        updated_at: new Date().toISOString(),
      });
      return id;
    },
    updateMeeting: async (meeting) => {
      const row = mocks.state.meetings.find((item) => item.id === meeting.meetingId);
      if (!row) throw new Error('Missing meeting');
      Object.assign(row, {
        text: meeting.text,
        duration_mins: meeting.estimateMins ?? row.duration_mins,
        location_text: meeting.locationText,
        updated_at: new Date().toISOString(),
      });
      return row.id;
    },
    createTripStop: async (stop: CaptureTripStopCreate) => {
      const id = stop.idempotencyTaskId ?? crypto.randomUUID();
      mocks.state.activities.push({
        id,
        user_id: USER,
        trip_day_id: 'day-tomorrow',
        text: stop.text,
        activity_type: 'stop',
        stop_kind: stop.jobId ? 'work' : 'other',
        presence: 'duration',
        estimate_mins: stop.estimateMins ?? 0,
        location_text: stop.locationText,
        job_id: stop.jobId,
        status: 'pending',
        time_type: 'flexible',
        order_index: mocks.state.activities.length,
      });
      return id;
    },
    createWait: async (wait: CaptureWaitCreate) => {
      const id = `wait-${mocks.state.waiting_items.length + 1}`;
      mocks.state.waiting_items.push({
        id,
        user_id: USER,
        title: wait.title,
        kind: wait.kind,
        waiting_on: wait.waitingOn,
        since_date: wait.sinceDate,
        follow_up_on: wait.followUpOn,
        follow_up_default: wait.followUpDefault,
        note: wait.note,
        source_type: wait.sourceType,
        source_id: wait.sourceId,
        created_at: new Date().toISOString(),
      });
      return id;
    },
    appendSubtask: async (parentTaskId, text) => {
      appended.push({ parent: parentTaskId, text });
      return true;
    },
  });
  return { result, appended };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-20T00:00:00.000Z'));
  mocks.authenticate.mockResolvedValue({ ok: true, userId: USER, scopes: ['today:read', 'travel:read'] });
  mocks.listTravelDisruptions.mockResolvedValue({ disruptions: [] });
  mocks.state = {
    user_settings: [{
      user_id: USER,
      timezone: 'Pacific/Auckland',
      work_start: '08:00',
      work_end: '17:00',
      work_days: [1, 2, 3, 4, 5, 6, 0],
      carry_style: 'calm',
      day_shape: 'balanced',
    }],
    jobs: [
      { id: 'job-albany', user_id: USER, name: 'Albany job', client: null, location_text: null, status: 'active' },
      { id: 'job-henderson', user_id: USER, name: 'Henderson', client: 'James', location_text: null, status: 'active' },
    ],
    tasks: [],
    meetings: [],
    waiting_items: [],
    calendar_events: [],
    trips: [{ id: 'trip-1', user_id: USER, name: 'Capture day', intent: 'work', time_zone: 'Pacific/Auckland', start_date: TOMORROW, end_date: TOMORROW }],
    trip_days: [{ id: 'day-tomorrow', trip_id: 'trip-1', date: TOMORROW, day_start: '08:00', day_end: '17:00', arrival_time: null, departure_time: null, drive_from_base_mins: 0 }],
    activities: [],
    saved_places: [],
    duration_history: [],
    accounts: [],
    subscriptions: [],
  };
});

afterEach(() => vi.useRealTimers());

describe('report day dump end to end — real capture, commit and day read', () => {
  it('captures every act once, keeps fixed meetings and files supplier pickup as a trip stop', async () => {
    const interpreted = interpretCapture({ text: BATCH_1, source: 'text', todayIso: TODAY });
    const resolved = resolveCaptureProposals({ rawText: BATCH_1, proposals: interpreted.proposals, context: graphFromState() });

    expect(resolved).toHaveLength(5);
    expect(resolved.filter((proposal) => /call James/i.test(proposal.summary))).toHaveLength(1);
    expect(resolved.some((proposal) => /^work$/i.test(proposal.summary.trim()))).toBe(false);
    expect(resolved.every((proposal) => !proposal.blocked)).toBe(true);
    expect(resolved.every((proposal) => !/[?]$/.test(proposal.summary))).toBe(true);

    const call = resolved.find((proposal) => /call James/i.test(proposal.summary))!;
    expect(call).toMatchObject({ actKind: 'meeting', meetingKind: 'call', meetingPerson: 'James', jobId: 'job-henderson' });

    const meeting = resolved.find((proposal) => proposal.meetingKind === 'meeting')!;
    expect(meeting).toMatchObject({
      actKind: 'meeting', summary: 'Client meeting', surfaceDate: TOMORROW, intendedTime: '11:00',
      estimateMins: 60, locationText: 'Ellerslie', timeRole: 'event',
    });

    const pickup = resolved.find((proposal) => /pick up/i.test(proposal.summary))!;
    expect(pickup.actKind).toBe('trip_stop');
    expect(pickup.travelRequirement).toMatchObject({ origin: 'supplier', destination: 'job site', durationMins: null });

    const { result } = await commitReport(resolved, BATCH_1);
    expect(result.completed).toBe(true);
    expect(mocks.state.meetings).toHaveLength(2);
    expect(mocks.state.tasks).toHaveLength(2);
    expect(mocks.state.activities).toHaveLength(1);
    expect(mocks.state.activities[0]).toMatchObject({ activity_type: 'stop', text: 'Pick up some materials from the supplier' });
    expect(mocks.state.tasks.find((task) => /materials order for the Albany job/i.test(task.text))).toMatchObject({ job_id: 'job-albany' });
    expect(mocks.state.tasks.find((task) => /Sarah/i.test(task.text))).toBeTruthy();
  });

  it('attaches the later corrections, dependency, wait and travel leg to the first records without copies', async () => {
    const batch1 = resolveCaptureProposals({
      rawText: BATCH_1,
      proposals: interpretCapture({ text: BATCH_1, source: 'text', todayIso: TODAY }).proposals,
      context: graphFromState(),
    });
    await commitReport(batch1, BATCH_1);
    const orderTask = mocks.state.tasks.find((task) => /materials order for the Albany job/i.test(task.text))!;
    const sarahTask = mocks.state.tasks.find((task) => /Sarah/i.test(task.text))!;
    const savedMeeting = mocks.state.meetings.find((meeting) => meeting.kind === 'meeting')!;

    const resolved = resolveCaptureProposals({
      rawText: BATCH_2,
      proposals: interpretCapture({ text: BATCH_2, source: 'text', todayIso: TODAY }).proposals,
      context: graphFromState(),
    });

    const order = resolved.find((proposal) => /Albany materials order/i.test(`${proposal.summary} ${proposal.sourceText ?? ''}`))!;
    expect(order).toMatchObject({ existingTaskId: orderTask.id, summary: orderTask.text, jobId: 'job-albany' });

    const site = resolved.find((proposal) => /go to the site/i.test(proposal.summary))!;
    expect(site).toMatchObject({ actKind: 'trip_stop', dependsOnProposalId: order.proposalId, dependsOnTaskId: orderTask.id });
    expect(site.dueDate ?? null).toBeNull();

    const sarah = resolved.find((proposal) => /Sarah/i.test(proposal.summary))!;
    expect(sarah).toMatchObject({ existingTaskId: sarahTask.id, summary: 'get back to Sarah about the kitchen measurements.' });
    expect(sarah.estimateMins ?? null).toBeNull();

    const quote = resolved.find((proposal) => /Finalise James's quote/i.test(proposal.summary))!;
    const wait = resolved.find((proposal) => proposal.waiting)!;
    expect(wait.waiting).toMatchObject({ waitingOn: 'James', blocksProposalId: quote.proposalId, forInformation: expect.stringMatching(/revised measurements/i) });
    expect(wait.actKind).toBe('wait');

    const travel = resolved.find((proposal) => /Travel to Ellerslie/i.test(proposal.summary))!;
    expect(travel).toMatchObject({
      actKind: 'trip_stop', estimateMins: 40, surfaceDate: TOMORROW, existingMeetingId: savedMeeting.id,
      travelRequirement: { destination: 'Ellerslie', durationMins: 40 },
    });

    const taskCountBefore = mocks.state.tasks.length;
    const meetingCountBefore = mocks.state.meetings.length;
    const { result } = await commitReport(resolved, BATCH_2);
    expect(result.completed).toBe(true);
    expect(mocks.state.tasks).toHaveLength(taskCountBefore + 1); // only the new quote task
    expect(mocks.state.tasks.filter((task) => /Sarah/i.test(task.text))).toHaveLength(1);
    expect(mocks.state.tasks.find((task) => task.id === orderTask.id)?.text).toBe(orderTask.text);
    expect(mocks.state.meetings).toHaveLength(meetingCountBefore);
    expect(mocks.state.waiting_items).toHaveLength(1);
    expect(mocks.state.waiting_items[0]).toMatchObject({ waiting_on: 'James', source_type: 'task', source_id: mocks.state.tasks.find((task) => /Finalise James's quote/i.test(task.text))?.id });
    expect(mocks.state.activities).toHaveLength(3);
    expect(mocks.state.activities).toEqual(expect.arrayContaining([
      expect.objectContaining({ text: 'go to the site.', activity_type: 'stop' }),
      expect.objectContaining({ text: 'Travel to Ellerslie', estimate_mins: 40, location_text: 'Ellerslie' }),
    ]));
  });

  it('keeps the add-X-to-list path and the Ryobi drill example working', async () => {
    mocks.state.tasks.push({ id: 'task-archtech', user_id: USER, text: 'Archtech', status: 'pending', info: null, job_id: null });
    const text = 'Add Ryobi drill to Archtech list';
    const interpreted = interpretCapture({ text, source: 'text', todayIso: TODAY });
    const resolved = resolveCaptureProposals({ rawText: text, proposals: interpreted.proposals, context: graphFromState() });
    const attached = applyListAppendAttachment({
      text,
      proposals: resolved,
      candidates: listAppendCandidates(mocks.state.tasks.map((task) => ({ id: task.id, text: task.text, info: task.info ?? null })), graphFromState().tasks),
    });
    expect(attached[0]).toMatchObject({ summary: 'Ryobi drill', subtaskParentTaskId: 'task-archtech' });
    const { result, appended } = await commitReport(attached, text);
    expect(result.completed).toBe(true);
    expect(appended).toEqual([{ parent: 'task-archtech', text: 'Ryobi drill' }]);
  });

  it('shows the same captured meeting, tasks, waiting and trip stops in the day read', async () => {
    const batch1 = resolveCaptureProposals({
      rawText: BATCH_1,
      proposals: interpretCapture({ text: BATCH_1, source: 'text', todayIso: TODAY }).proposals,
      context: graphFromState(),
    });
    await commitReport(batch1, BATCH_1);
    const batch2 = resolveCaptureProposals({
      rawText: BATCH_2,
      proposals: interpretCapture({ text: BATCH_2, source: 'text', todayIso: TODAY }).proposals,
      context: graphFromState(),
    });
    await commitReport(batch2, BATCH_2);

    const response = await dayRead(new NextRequest(`https://dokkit.space/app/api/claude/v1/day?date=${TOMORROW}&timeZone=Pacific/Auckland`));
    const body = await response.json();
    expect(response.status).toBe(200);

    expect(body.commitments).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'meeting', title: 'Client meeting', place: 'Ellerslie', startAt: '2026-12-20T22:00:00.000Z' }),
    ]));
    expect(body.openWork).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: 'finish the materials order for the Albany job', job: expect.objectContaining({ id: 'job-albany' }) }),
      expect.objectContaining({ title: 'get back to Sarah about the kitchen measurements.' }),
      expect.objectContaining({ title: "Finalise James's quote", job: expect.objectContaining({ id: 'job-henderson' }) }),
    ]));
    expect(body.travel.stops).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: 'Pick up some materials from the supplier', stopKind: 'other', location: 'supplier' }),
      expect.objectContaining({ title: 'go to the site.', stopKind: 'other', location: 'site' }),
      expect.objectContaining({ title: 'Travel to Ellerslie', location: 'Ellerslie', estimateMins: 40 }),
    ]));
    expect(JSON.stringify(body.waitingOn)).toMatch(/revised measurements/i);
  });

  it('keeps one state per record: done never waits and a wait never looks done', async () => {
    mocks.state.tasks.push(
      {
        id: 'task-open', user_id: USER, text: 'Finalise quote', status: 'pending', estimate_mins: 20,
        logged_mins: 0, surface_date: TOMORROW, due_date: null, intended_time: null, time_role: 'act',
        job_id: null, location_text: null, order_index: 0, created_at: '2026-12-20T00:00:00.000Z',
      },
      {
        id: 'task-done', user_id: USER, text: 'Send invoice', status: 'done', estimate_mins: 20,
        logged_mins: 20, surface_date: TOMORROW, due_date: null, intended_time: null, time_role: 'act',
        job_id: null, location_text: null, order_index: 1, created_at: '2026-12-20T00:00:00.000Z',
        completed_at: '2026-12-20T01:00:00.000Z',
      },
    );
    mocks.state.waiting_items.push(
      {
        id: 'wait-open', user_id: USER, title: 'Waiting for quote', kind: 'other', waiting_on: 'James',
        since_date: TOMORROW, source_type: 'task', source_id: 'task-open', created_at: '2026-12-20T00:00:00.000Z',
      },
      {
        id: 'wait-stale', user_id: USER, title: 'Stale wait', kind: 'other', waiting_on: 'Sarah',
        since_date: TOMORROW, source_type: 'task', source_id: 'task-done', created_at: '2026-12-20T00:00:00.000Z',
      },
    );

    const response = await dayRead(new NextRequest(`https://dokkit.space/app/api/claude/v1/day?date=${TOMORROW}&timeZone=Pacific/Auckland`));
    const body = await response.json();
    expect(response.status).toBe(200);

    const dayWaitIds = body.waitingOn.items.map((item: { id: string }) => item.id);
    expect(dayWaitIds).toContain('wait-open');
    expect(dayWaitIds).not.toContain('wait-stale');
    expect(body.openWork.map((task: { id: string }) => task.id)).toEqual(['task-open']);
    expect(body.openWork[0].status).not.toBe('done');

    // Today uses the same projection over the same waiting read and tasks.
    const todayWaits = projectOpenWaitsForDay(body.waitingOn, mocks.state.tasks);
    const todayTaskWaits = taskWaitStatusByTaskId(todayWaits);
    expect(todayTaskWaits['task-open']?.open?.id).toBe('wait-open');
    expect(todayTaskWaits['task-done']).toBeUndefined();
    expect(taskSurfaceState(mocks.state.tasks.find((task) => task.id === 'task-open'))).not.toBe('done');
    expect(taskSurfaceState(mocks.state.tasks.find((task) => task.id === 'task-done'))).toBe('done');
    expect(taskSurfaceState(mocks.state.tasks.find((task) => task.id === 'task-done'))).not.toBe('waiting');
  });

  it('reports the same task, meeting, trip stop, wait and dependency across surfaces', async () => {
    const meetingStart = '2026-12-21T10:00:00.000Z';
    mocks.state.tasks.push(
      {
        id: 'task-blocker', user_id: USER, text: 'Order materials', status: 'pending', estimate_mins: 30,
        logged_mins: 0, surface_date: TOMORROW, due_date: null, intended_time: '09:30', time_role: 'act',
        job_id: 'job-albany', location_text: null, order_index: 0, created_at: '2026-12-20T00:00:00.000Z',
      },
      {
        id: 'task-dependent', user_id: USER, text: 'Fit materials', status: 'pending', estimate_mins: 30,
        logged_mins: 0, surface_date: TOMORROW, due_date: null, intended_time: null, time_role: 'conditional',
        trigger_condition: 'when materials arrive', depends_on_task_id: 'task-blocker', job_id: 'job-albany',
        location_text: null, order_index: 1, created_at: '2026-12-20T00:00:00.000Z',
      },
    );
    mocks.state.meetings.push({
      id: 'meeting-site', user_id: USER, text: 'Client site visit', kind: 'meeting', status: 'scheduled',
      duration_mins: 60, start_time: meetingStart, planned_date: TOMORROW, source: 'manual',
      job_id: 'job-albany', location_text: 'Ellerslie', notes: null, updated_at: '2026-12-20T00:00:00.000Z',
    });
    mocks.state.activities.push({
      id: 'stop-supplier', user_id: USER, trip_day_id: 'day-tomorrow', text: 'Pick up materials',
      activity_type: 'stop', stop_kind: 'work', presence: 'duration', estimate_mins: 30,
      location_text: 'Supplier', job_id: 'job-albany', status: 'pending', time_type: 'flexible', order_index: 0,
    });
    mocks.state.waiting_items.push({
      id: 'wait-materials', user_id: USER, title: 'Waiting for materials confirmation', kind: 'other',
      waiting_on: 'James', since_date: TOMORROW, source_type: 'task', source_id: 'task-blocker',
      created_at: '2026-12-20T00:00:00.000Z',
    });

    const response = await dayRead(new NextRequest(`https://dokkit.space/app/api/claude/v1/day?date=${TOMORROW}&timeZone=Pacific/Auckland`));
    const body = await response.json();
    expect(response.status).toBe(200);

    const dayMeeting = body.commitments.find((item: { id: string }) => item.id === 'meeting-site');
    const dayTask = body.openWork.find((item: { id: string }) => item.id === 'task-blocker');
    const dayDependent = body.openWork.find((item: { id: string }) => item.id === 'task-dependent');
    const dayStop = body.travel.stops.find((item: { id: string }) => item.id === 'stop-supplier');
    const dayWait = body.waitingOn.items.find((item: { id: string }) => item.id === 'wait-materials');

    expect(dayMeeting).toMatchObject({ title: 'Client site visit', startAt: meetingStart, jobId: 'job-albany' });
    expect(dayTask).toMatchObject({ title: 'Order materials', intendedTime: '09:30', job: { id: 'job-albany', name: 'Albany job' } });
    expect(dayDependent).toMatchObject({
      title: 'Fit materials', dependsOnTaskId: 'task-blocker', blockingTaskTitle: 'Order materials', blocked: true,
      job: { id: 'job-albany', name: 'Albany job' },
    });
    expect(dayStop).toMatchObject({ title: 'Pick up materials', job: { id: 'job-albany', name: 'Albany job' } });
    expect(dayWait).toMatchObject({ sourceType: 'task', sourceId: 'task-blocker', waitingOn: 'James' });

    // Calendar day reads the same meeting and task fields from the same records.
    const lens = buildDayLens({
      date: TOMORROW,
      meetings: mocks.state.meetings.map((meeting) => ({
        id: meeting.id, text: meeting.text, start_time: meeting.start_time, duration_mins: meeting.duration_mins,
        status: meeting.status, job_id: meeting.job_id, location_text: meeting.location_text,
      })),
      tasks: mocks.state.tasks,
      jobs: mocks.state.jobs,
      workStartMins: 8 * 60,
      workEndMins: 17 * 60,
    });
    const calendarMeeting = lens.items.find((item) => item.recordId === 'meeting-site');
    const calendarTask = lens.items.find((item) => item.recordId === 'task-blocker');
    expect(calendarMeeting).toMatchObject({
      title: 'Client site visit', jobId: 'job-albany', layer: 'meetings',
    });
    expect(calendarMeeting?.startAt.toISOString()).toBe(meetingStart);
    expect(calendarTask).toMatchObject({ title: 'Order materials', jobId: 'job-albany', layer: 'tasks' });
    expect(calendarTask?.startAt.getHours()).toBe(9);
    expect(calendarTask?.startAt.getMinutes()).toBe(30);

    // Meetings page and Today read the same stored fields and shared state rule.
    const meetingsRow = mocks.state.meetings.find((meeting) => meeting.id === 'meeting-site');
    expect(meetingsRow).toMatchObject({ text: 'Client site visit', job_id: 'job-albany', start_time: meetingStart, status: 'scheduled' });
    const todayWaits = projectOpenWaitsForDay(body.waitingOn, mocks.state.tasks);
    expect(taskWaitStatusByTaskId(todayWaits)['task-blocker']?.open?.id).toBe('wait-materials');
    expect(taskSurfaceState(mocks.state.tasks.find((task) => task.id === 'task-dependent'))).toBe('waiting');
    expect(taskSurfaceState(mocks.state.tasks.find((task) => task.id === 'task-blocker'))).toBe('open');
  });
});
