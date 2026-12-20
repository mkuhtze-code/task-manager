import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildWaitingOn,
  type OfferEvidence,
  type WaitingEvidence,
  type WaitingRecord,
  type WaitPerson,
} from '@/lib/intelligence/waitingOn';
import { buildWhatNext } from '@/lib/intelligence/dayIntelligence';
import { loadWaitingOn } from '@/lib/intelligence/waitingOnServer';
import type { WorkspaceContext } from '@/lib/context/workspaceContext';

const MILES: WaitPerson = { key: 'user:miles', name: 'Miles Kuhtze' };
const TODAY = '2026-12-20';

const mockState = vi.hoisted(() => ({
  db: null as any,
  getUser: null as any,
}));

vi.mock('@/lib/supabaseAdmin', () => ({
  supabaseAdmin: {
    from: (...args: unknown[]) => mockState.db.from(...args),
    auth: {
      admin: {
        getUserById: (...args: unknown[]) => mockState.getUser(...args),
      },
    },
  },
}));

function makeDb(tables: Record<string, any[]>) {
  const from = vi.fn((table: string) => {
    const query: any = {};
    for (const method of ['select', 'eq', 'neq', 'in', 'or', 'lt', 'gt', 'lte', 'gte', 'order', 'limit', 'not', 'is']) {
      query[method] = vi.fn(() => query);
    }
    query.maybeSingle = vi.fn(async () => ({ data: (tables[table] ?? [])[0] ?? null, error: null }));
    query.single = vi.fn(async () => ({ data: (tables[table] ?? [])[0] ?? null, error: null }));
    query.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve({ data: tables[table] ?? [], error: null }).then(resolve, reject);
    return query;
  });
  return { from };
}

function record(overrides: Partial<WaitingRecord> = {}): WaitingRecord {
  return {
    id: 'wait-1',
    title: 'Sierra Street quote',
    kind: 'quote',
    waitingOn: 'Miles Kuhtze',
    sinceDate: '2026-12-10',
    followUpOn: null,
    followUpDefault: null,
    note: null,
    sourceType: 'offer',
    sourceId: 'offer-sierra',
    followUpTaskId: null,
    resolvedAt: null,
    createdAt: '2026-12-10T00:00:00.000Z',
    closedAt: null,
    closedReason: null,
    closedEvidence: null,
    outcome: null,
    outcomeAt: null,
    askWindowSeenAt: null,
    askWindowConfirmedAt: null,
    ...overrides,
  };
}

function offerEvidence(overrides: Partial<OfferEvidence> = {}): OfferEvidence {
  return {
    id: 'offer-sierra',
    title: 'Sierra Street quote',
    waitingOn: 'Miles Kuhtze',
    status: 'accepted',
    createdAt: '2026-12-10T00:00:00.000Z',
    resolvedAt: '2026-12-15T00:00:00.000Z',
    resultingTaskId: 'task-sierra',
    taskStatus: 'done',
    taskCompletedAt: '2026-12-15T00:00:00.000Z',
    person: MILES,
    ...overrides,
  };
}

function workspaceContext(overrides: {
  waitingItems?: any[];
  taskOffers?: any[];
  teamAssignments?: any[];
  tasks?: any[];
} = {}): WorkspaceContext {
  const domains = {
    tasks: { availability: 'available', source: 'test', note: null },
    jobs: { availability: 'available', source: 'test', note: null },
  } as any;
  return {
    schemaVersion: 1,
    provider: 'server.workspace_context',
    userId: 'owner-1',
    scope: 'base',
    day: TODAY,
    today: TODAY,
    timeZone: 'Pacific/Auckland',
    timeZoneSource: 'workspace',
    nowIso: `${TODAY}T00:00:00.000Z`,
    capturedAt: `${TODAY}T00:00:00.000Z`,
    status: 'available',
    freshness: { capturedAt: `${TODAY}T00:00:00.000Z`, asOf: TODAY },
    localNow: { year: '2026', month: '12', day: '20', hour: '12', minute: '0' },
    domains,
    issues: [],
    records: {
      settings: null,
      tasks: overrides.tasks ?? [],
      jobs: [],
      meetings: [],
      calendarEvents: [],
      focusTask: null,
      activeTrip: null,
      activeTravelDay: null,
      activeTravelStops: [],
      futureMeetings: [],
      futureCalendarEvents: [],
      trips: [],
      futureTrips: [],
      tripDays: [],
      futureTripDays: [],
      activities: [],
      futureActivities: [],
      durationHistory: [],
      savedPlaces: [],
      waitingItems: overrides.waitingItems ?? [],
      taskOffers: overrides.taskOffers ?? [],
      teamAssignments: overrides.teamAssignments ?? [],
      inboundMessages: [],
    },
  } as WorkspaceContext;
}

const USERS: Record<string, { name: string; email: string }> = {
  'owner-1': { name: 'Owner Person', email: 'owner@example.com' },
  'user-miles': { name: 'Miles Kuhtze', email: 'miles@example.com' },
};

beforeEach(() => {
  mockState.db = makeDb({});
  mockState.getUser = vi.fn(async (id: string) => {
    const user = USERS[id] ?? { name: 'Team member', email: `${id}@example.com` };
    return {
      data: { user: { id, email: user.email, user_metadata: { full_name: user.name } } },
      error: null,
    };
  });
});

describe('waiting reconciliation — one closure, one history sample, no contradiction', () => {
  it('shows the Sierra Street quote closed once, with the stored closure taking authority', () => {
    const result = buildWaitingOn({
      today: TODAY,
      records: [
        record({
          id: 'wait-sierra-closed',
          closedAt: '2026-12-16T00:00:00.000Z',
          closedReason: 'team_task_completed',
          person: MILES,
        }),
      ],
      offers: [
        {
          id: 'offer-sierra',
          title: 'Sierra Street quote',
          waitingOn: 'Miles Kuhtze',
          sinceDate: '2026-12-10',
          offerState: 'accepted',
          person: MILES,
        },
      ],
      evidence: {
        offers: [offerEvidence()],
      },
    });

    const sierraClosed = result.closed.filter((item) => /Sierra Street quote/i.test(item.title));
    expect(sierraClosed).toHaveLength(1);
    expect(sierraClosed[0]).toMatchObject({
      recorded: true,
      closedReason: 'team_task_completed',
      closedAt: '2026-12-16T00:00:00.000Z',
    });
    expect(result.items.filter((item) => /Sierra Street quote/i.test(item.title))).toHaveLength(0);

    // One real event: the locked closure is not counted twice in learning.
    const milesTiming = result.personTiming.find((item) => item.key === MILES.key && item.kind === 'quote');
    expect(milesTiming).toMatchObject({ sampleCount: 1, learnedDays: null, source: 'kind' });
    const quoteRoute = result.routeTiming.find((item) => item.kind === 'quote');
    expect(quoteRoute).toMatchObject({ route: null, source: 'none', sampleCount: 1 });
  });

  it('collapses repeated pushed-task notifications and repeated follow-up projections', () => {
    const duplicatedClosed = buildWaitingOn({
      today: TODAY,
      records: [],
      offers: [
        { id: 'offer-a', title: 'Sierra Street quote', waitingOn: 'Miles Kuhtze', sinceDate: '2026-12-10', offerState: 'accepted', person: MILES },
        { id: 'offer-b', title: 'Sierra Street quote', waitingOn: 'Miles Kuhtze', sinceDate: '2026-12-11', offerState: 'accepted', person: MILES },
      ],
      evidence: {
        offers: [
          offerEvidence({ id: 'offer-a', taskCompletedAt: '2026-12-15T00:00:00.000Z' }),
          offerEvidence({ id: 'offer-b', taskCompletedAt: '2026-12-16T00:00:00.000Z', resolvedAt: '2026-12-16T00:00:00.000Z' }),
        ],
      },
    });
    expect(duplicatedClosed.closed.filter((item) => /Sierra Street quote/i.test(item.title))).toHaveLength(1);

    const duplicatedOpen = buildWaitingOn({
      today: TODAY,
      offers: [
        { id: 'offer-a', title: 'Sierra Street quote', waitingOn: 'Miles Kuhtze', sinceDate: '2026-12-10', offerState: 'accepted', person: MILES },
        { id: 'offer-b', title: 'Sierra Street quote', waitingOn: 'Miles Kuhtze', sinceDate: '2026-12-11', offerState: 'accepted', person: MILES },
      ],
      evidence: {
        offers: [
          offerEvidence({ id: 'offer-a', taskStatus: 'pending', taskCompletedAt: null }),
          offerEvidence({ id: 'offer-b', taskStatus: 'pending', taskCompletedAt: null }),
        ],
      },
    });
    expect(duplicatedOpen.items.filter((item) => /Sierra Street quote/i.test(item.title))).toHaveLength(1);
  });

  it('does not claim a person norm or task preference from one duplicated signal', () => {
    const result = buildWaitingOn({
      today: TODAY,
      records: [
        record({
          id: 'wait-quote-late',
          title: 'Sierra Street quote',
          kind: 'quote',
          waitingOn: 'Miles Kuhtze',
          sinceDate: '2026-12-05',
          followUpDefault: 'task',
          person: MILES,
        }),
        record({
          id: 'wait-sierra-old',
          sourceId: 'offer-old',
          closedAt: '2026-12-06T00:00:00.000Z',
          closedReason: 'team_task_completed',
          sinceDate: '2026-12-06',
          followUpDefault: 'task',
          person: MILES,
        }),
      ],
      evidence: {
        offers: [
          offerEvidence({
            id: 'offer-old',
            createdAt: '2026-12-06T00:00:00.000Z',
            resolvedAt: '2026-12-06T00:00:00.000Z',
            taskCompletedAt: '2026-12-06T00:00:00.000Z',
          }),
        ],
      },
    });

    const item = result.items.find((wait) => wait.id === 'wait-quote-late')!;
    expect(item.late).toBe(true);
    expect(item.lateLine).not.toMatch(/Normal for Miles/i);
    expect(item.routeSuggestion ?? null).toBeNull();
    const milesTiming = result.personTiming.find((entry) => entry.key === MILES.key && entry.kind === 'quote');
    expect(milesTiming).toMatchObject({ sampleCount: 1, learnedDays: null });
    const route = result.routeTiming.find((entry) => entry.kind === 'quote');
    expect(route).toMatchObject({ route: null, source: 'none', sampleCount: 1 });
  });

  it('keeps what-next consistent with an open waiting record linked to a task', async () => {
    const tasks = [
      {
        id: 'task-sierra-open',
        text: 'Finalise the Sierra Street quote',
        status: 'pending',
        source: 'came_up',
        estimate_mins: 30,
        logged_mins: 0,
        due_today: true,
        order_index: 0,
        surface_date: TODAY,
        due_date: TODAY,
        intended_time: null,
        time_role: 'act',
        job_id: null,
        location_text: null,
        requires_visit: null,
        drive_mins_to_next: 0,
      },
      {
        id: 'task-supplier',
        text: 'Call the supplier',
        status: 'pending',
        source: 'came_up',
        estimate_mins: 30,
        logged_mins: 0,
        due_today: true,
        order_index: 1,
        surface_date: TODAY,
        due_date: TODAY,
        intended_time: null,
        time_role: 'act',
        job_id: null,
        location_text: null,
        requires_visit: null,
        drive_mins_to_next: 0,
      },
    ];
    const unblocked = buildWhatNext({
      tasks,
      now: new Date(2026, 11, 20, 12, 0, 0),
      workStartMins: 0,
      workEndMins: 1440,
      workDays: [0, 1, 2, 3, 4, 5, 6],
    });
    expect(unblocked.title).toBe('Finalise the Sierra Street quote');
    const blocked = buildWhatNext({
      tasks,
      blockedTaskIds: ['task-sierra-open'],
      now: new Date(2026, 11, 20, 12, 0, 0),
      workStartMins: 0,
      workEndMins: 1440,
      workDays: [0, 1, 2, 3, 4, 5, 6],
    });
    expect(blocked.title).toBe('Call the supplier');

    mockState.db = makeDb({
      tasks: [
        ...tasks,
        {
          id: 'task-sierra-closed',
          status: 'completed',
          completed_at: '2026-12-15T00:00:00.000Z',
          job_id: null,
        },
      ],
    });
    const workspace = workspaceContext({
      tasks,
      waitingItems: [
        {
          id: 'wait-sierra-open',
          title: 'Sierra Street quote',
          kind: 'quote',
          waiting_on: 'Client',
          since_date: '2026-12-15',
          follow_up_on: null,
          follow_up_default: null,
          note: null,
          source_type: 'task',
          source_id: 'task-sierra-open',
          follow_up_task_id: null,
          resolved_at: null,
          created_at: '2026-12-15T00:00:00.000Z',
          closed_at: null,
          closed_reason: null,
          closed_evidence: null,
          outcome: null,
          outcome_at: null,
          ask_window_seen_at: null,
          ask_window_confirmed_at: null,
          updated_at: '2026-12-15T00:00:00.000Z',
        },
        {
          id: 'wait-sierra-closed',
          title: 'Sierra Street quote',
          kind: 'quote',
          waiting_on: 'Miles Kuhtze',
          since_date: '2026-12-10',
          follow_up_on: null,
          follow_up_default: 'task',
          note: null,
          source_type: 'offer',
          source_id: 'offer-sierra',
          follow_up_task_id: null,
          resolved_at: null,
          created_at: '2026-12-10T00:00:00.000Z',
          closed_at: '2026-12-16T00:00:00.000Z',
          closed_reason: 'team_task_completed',
          closed_evidence: null,
          outcome: null,
          outcome_at: null,
          ask_window_seen_at: null,
          ask_window_confirmed_at: null,
          updated_at: '2026-12-16T00:00:00.000Z',
        },
      ],
      taskOffers: [
        {
          id: 'offer-sierra',
          title: 'Sierra Street quote',
          status: 'accepted',
          target_user_id: 'user-miles',
          resulting_task_id: 'task-sierra-closed',
          job_id: null,
          created_at: '2026-12-10T00:00:00.000Z',
          resolved_at: '2026-12-15T00:00:00.000Z',
        },
      ],
    });

    const result = await loadWaitingOn('owner-1', {
      today: TODAY,
      timeZone: 'Pacific/Auckland',
      workspaceContext: workspace,
    });

    expect(result.items.filter((item) => /Sierra Street quote/i.test(item.title) && item.id.startsWith('offer:'))).toHaveLength(0);
    expect(result.closed.filter((item) => /Sierra Street quote/i.test(item.title))).toHaveLength(1);
    expect(result.evidence?.nextOnToday).toBe('Call the supplier');
    expect(result.evidence?.nextOnToday).not.toMatch(/Sierra Street quote/i);
    const milesTiming = result.personTiming.find((entry) => entry.key === 'user:user-miles');
    expect(milesTiming).toMatchObject({ sampleCount: 1, learnedDays: null });
  });

  it('hides an open offer when a closed projection of the same task exists', () => {
    const result = buildWaitingOn({
      today: TODAY,
      offers: [
        { id: 'offer-open', title: 'chase up Sierra Street quote', waitingOn: 'Miles Kuhtze', sinceDate: '2026-12-10', offerState: 'pending', person: MILES },
      ],
      evidence: {
        offers: [
          { id: 'offer-open', title: 'chase up Sierra Street quote', waitingOn: 'Miles Kuhtze', status: 'pending', createdAt: '2026-12-10T00:00:00.000Z', person: MILES },
          offerEvidence({
            id: 'offer-done',
            title: 'chase up Sierra Street quote',
            createdAt: '2026-12-10T00:00:00.000Z',
            resolvedAt: '2026-12-17T00:00:00.000Z',
            taskCompletedAt: '2026-12-17T00:00:00.000Z',
          }),
        ],
      },
    });

    expect(result.items.filter((item) => /Sierra Street quote/i.test(item.title))).toHaveLength(0);
    const closed = result.closed.filter((item) => /Sierra Street quote/i.test(item.title));
    expect(closed).toHaveLength(1);
    expect(closed[0].closedReason).toBe('team_task_completed');
    expect(result.line).toBe('Nothing is waiting on anyone.');
  });

  it('hides an open offer when a recorded wait for the same task is already closed', () => {
    const result = buildWaitingOn({
      today: TODAY,
      records: [
        record({
          id: 'wait-sierra-closed',
          title: 'chase up Sierra Street quote',
          kind: 'team_task',
          waitingOn: 'Miles Kuhtze',
          sourceType: 'other',
          sourceId: null,
          closedAt: '2026-12-17T00:00:00.000Z',
          closedReason: 'team_task_completed',
          person: MILES,
        }),
      ],
      offers: [
        { id: 'offer-open', title: 'chase up Sierra Street quote', waitingOn: 'Miles Kuhtze', sinceDate: '2026-12-10', offerState: 'pending', person: MILES },
      ],
      evidence: {
        offers: [
          { id: 'offer-open', title: 'chase up Sierra Street quote', waitingOn: 'Miles Kuhtze', status: 'pending', createdAt: '2026-12-10T00:00:00.000Z', person: MILES },
        ],
      },
    });

    expect(result.items.filter((item) => /Sierra Street quote/i.test(item.title))).toHaveLength(0);
    expect(result.closed.filter((item) => /Sierra Street quote/i.test(item.title))).toHaveLength(1);
  });

  it('collapses a recorded wait and a matching open offer for one task', () => {
    const result = buildWaitingOn({
      today: TODAY,
      records: [
        record({
          id: 'wait-sierra-open',
          title: 'chase up Sierra Street quote',
          kind: 'quote',
          waitingOn: 'Miles Kuhtze',
          sinceDate: '2026-12-15',
          sourceType: 'other',
          sourceId: null,
          followUpDefault: null,
          person: MILES,
        }),
      ],
      offers: [
        { id: 'offer-sierra-open', title: 'chase up Sierra Street quote', waitingOn: 'Miles Kuhtze', sinceDate: '2026-12-15', offerState: 'pending', person: MILES },
      ],
      evidence: {
        offers: [
          { id: 'offer-sierra-open', title: 'chase up Sierra Street quote', waitingOn: 'Miles Kuhtze', status: 'pending', createdAt: '2026-12-15T00:00:00.000Z', person: MILES },
        ],
      },
    });

    const sierra = result.items.filter((item) => /Sierra Street quote/i.test(item.title));
    expect(sierra).toHaveLength(1);
    expect(sierra[0].id).toBe('wait-sierra-open');
  });

  it('never shows a chase or handover that waits on the owner', () => {
    const result = buildWaitingOn({
      today: TODAY,
      owner: { id: 'user-miles', name: 'Miles Kuhtze', email: 'miles@example.com' },
      records: [
        record({
          id: 'wait-self-handover',
          title: 'Job handover: Maritime Terrace',
          kind: 'other',
          waitingOn: 'Miles Kuhtze',
          sinceDate: '2026-12-15',
          sourceType: 'job',
          sourceId: null,
          person: MILES,
        }),
        record({
          id: 'wait-self-email',
          title: 'Reply on Sierra Street quote',
          kind: 'email',
          waitingOn: 'miles@example.com',
          sinceDate: '2026-12-15',
          sourceType: 'other',
          sourceId: null,
        }),
      ],
      offers: [
        { id: 'offer-self', title: 'chase up Sierra Street quote', waitingOn: 'Miles Kuhtze', sinceDate: '2026-12-15', offerState: 'pending', person: MILES },
      ],
      assignments: [
        { id: 'assignment-self', kind: 'job', title: 'Maritime Terrace', waitingOn: 'Miles Kuhtze', sinceDate: '2026-12-15', person: MILES },
      ],
      evidence: {
        offers: [
          { id: 'offer-self', title: 'chase up Sierra Street quote', waitingOn: 'Miles Kuhtze', status: 'pending', createdAt: '2026-12-15T00:00:00.000Z', person: MILES },
        ],
        assignments: [
          { id: 'assignment-self', kind: 'job', title: 'Maritime Terrace', waitingOn: 'Miles Kuhtze', status: 'open', createdAt: '2026-12-15T00:00:00.000Z', person: MILES },
        ],
      },
    });

    expect(result.items).toHaveLength(0);
    expect(result.closed).toHaveLength(0);
    expect(result.line).toBe('Nothing is waiting on anyone.');
  });

  it('drops owner-waiting handovers through the server loader too', async () => {
    const workspace = workspaceContext({
      waitingItems: [
        {
          id: 'wait-self-handover',
          title: 'Job handover: Maritime Terrace',
          kind: 'team_task',
          waiting_on: 'Miles Kuhtze',
          since_date: '2026-12-15',
          follow_up_on: null,
          follow_up_default: null,
          note: null,
          source_type: 'job',
          source_id: null,
          follow_up_task_id: null,
          resolved_at: null,
          created_at: '2026-12-15T00:00:00.000Z',
          closed_at: null,
          closed_reason: null,
          closed_evidence: null,
          outcome: null,
          outcome_at: null,
          ask_window_seen_at: null,
          ask_window_confirmed_at: null,
          updated_at: '2026-12-15T00:00:00.000Z',
        },
      ],
      taskOffers: [
        {
          id: 'offer-self',
          title: 'chase up Sierra Street quote',
          status: 'pending',
          target_user_id: 'user-miles',
          created_by: 'user-miles',
          job_id: null,
          resulting_task_id: null,
          source_task_id: null,
          created_at: '2026-12-15T00:00:00.000Z',
          resolved_at: null,
        },
      ],
      teamAssignments: [
        {
          id: 'assignment-self',
          team_id: 'team-1',
          created_by: 'user-miles',
          target_user_id: 'user-miles',
          kind: 'job',
          source_id: 'job-maritime',
          title: 'Maritime Terrace',
          status: 'open',
          created_at: '2026-12-15T00:00:00.000Z',
        },
      ],
    });

    const result = await loadWaitingOn('user-miles', {
      today: TODAY,
      timeZone: 'Pacific/Auckland',
      workspaceContext: workspace,
    });

    expect(result.items).toHaveLength(0);
    expect(result.closed).toHaveLength(0);
  });
});
