import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  authenticate: vi.fn(),
  loadWaitingOn: vi.fn(),
  listTravelDisruptions: vi.fn(),
}));

vi.mock('@/lib/supabaseAdmin', () => ({
  supabaseAdmin: { from: (...args: unknown[]) => mocks.from(...args) },
}));
vi.mock('@/lib/claudeAuth', () => ({
  authenticateClaudeRequest: (...args: unknown[]) => mocks.authenticate(...args),
}));
vi.mock('@/lib/intelligence/waitingOnServer', () => ({
  loadWaitingOn: (...args: unknown[]) => mocks.loadWaitingOn(...args),
  localDateInZone: () => '2026-03-02',
}));
vi.mock('@/lib/travel/travelDisruptionOperations', () => ({
  listTravelDisruptions: (...args: unknown[]) => mocks.listTravelDisruptions(...args),
}));

import { GET as dayGET } from '@/app/api/claude/v1/day/route';
import { POST as mcpPOST } from '@/app/api/mcp/route';
import { buildTodayNextTask } from '@/lib/today/todayNextTask';
import type { NextTaskRulePreference } from '@/lib/nextTaskRules';
import type { WaitingOnResult } from '@/lib/intelligence/waitingOn';

const DAY = '2026-03-02';
const USER_ID = 'user-1';
const BEARER = 'Bearer dkt_live_' + 'a'.repeat(44);

const TASK_WRITE = {
  id: 'task-write', text: 'Write quote', status: 'pending', estimate_mins: 30, logged_mins: 0,
  surface_date: DAY, due_date: DAY, intended_time: null, time_role: 'act', job_id: null,
  location_text: null, order_index: 0, created_at: '2026-03-01T19:00:00.000Z', started_at: null,
};
const TASK_CALL = {
  id: 'task-call', text: 'Call client', status: 'pending', estimate_mins: 30, logged_mins: 0,
  surface_date: DAY, due_date: DAY, intended_time: null, time_role: 'act', job_id: null,
  location_text: null, order_index: 1, created_at: '2026-03-01T19:01:00.000Z', started_at: null,
};
const TASK_BLOCKER = {
  id: 'task-blocker', text: 'Send plans', status: 'pending', estimate_mins: 20, logged_mins: 0,
  surface_date: DAY, due_date: null, intended_time: null, time_role: 'act', job_id: null,
  location_text: null, order_index: 2, created_at: '2026-03-01T19:02:00.000Z', started_at: null,
};
const TASK_DEPENDENT = {
  id: 'task-dependent', text: 'Order timber', status: 'pending', estimate_mins: 20, logged_mins: 0,
  surface_date: DAY, due_date: null, intended_time: null, time_role: 'conditional',
  trigger_condition: null, depends_on_task_id: 'task-blocker', job_id: null,
  location_text: null, order_index: 3, created_at: '2026-03-01T19:03:00.000Z', started_at: null,
};
const TASK_WAIT = {
  id: 'task-wait', text: 'Finalise quote', status: 'pending', estimate_mins: 20, logged_mins: 0,
  surface_date: DAY, due_date: null, intended_time: null, time_role: 'act', job_id: null,
  location_text: null, order_index: 4, created_at: '2026-03-01T19:04:00.000Z', started_at: null,
};
const TASK_OUTSIDE = {
  id: 'task-outside', text: 'Evening site check', status: 'pending', estimate_mins: 20, logged_mins: 0,
  surface_date: DAY, due_date: null, intended_time: '19:00', time_role: 'act', job_id: null,
  location_text: null, order_index: 5, created_at: '2026-03-01T19:05:00.000Z', started_at: null,
};
const TASKS = [TASK_WRITE, TASK_CALL, TASK_BLOCKER, TASK_DEPENDENT, TASK_WAIT, TASK_OUTSIDE];

const RULES: NextTaskRulePreference[] = [{
  before_task_id: TASK_CALL.id,
  after_task_id: TASK_WRITE.id,
  before_label: TASK_CALL.text,
  after_label: TASK_WRITE.text,
  evidence_count: 2,
}];

const WAITING_ON = {
  line: '1 item is waiting on someone.',
  items: [{
    id: 'wait-1', title: 'Finalise quote', kind: 'quote', waitingOn: 'James',
    sourceType: 'task', sourceId: TASK_WAIT.id, sinceDate: '2026-03-01',
    reasonLine: 'Waiting on James', whenLabel: 'Since yesterday', line: 'Finalise quote — waiting on James.',
  }],
  closed: [],
  empty: false,
  today: DAY,
  timing: [],
  personTiming: [],
  routeTiming: [],
  personRouteTiming: [],
  windowTiming: [],
  personWindowTiming: [],
  askSuggestion: null,
} as unknown as WaitingOnResult;

function query(data: unknown, error: unknown = null) {
  const builder: any = {};
  for (const method of ['select', 'eq', 'neq', 'or', 'in', 'lt', 'gt', 'lte', 'gte', 'is', 'order', 'limit', 'range']) {
    builder[method] = vi.fn(() => builder);
  }
  builder.maybeSingle = vi.fn(async () => ({ data, error }));
  builder.single = vi.fn(async () => ({ data, error }));
  builder.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve({ data, error }).then(resolve, reject);
  return builder;
}

function mcpCall(name: string, id: number) {
  return new NextRequest('https://dokkit.space/app/api/mcp', {
    method: 'POST',
    headers: { authorization: BEARER, 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id,
      method: 'tools/call',
      params: { name, arguments: { date: DAY, timeZone: 'UTC' } },
    }),
  });
}

describe('what-next parity across Today, the day read and MCP', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-02T09:00:00.000Z'));
    mocks.authenticate.mockResolvedValue({ ok: true, userId: USER_ID, tokenId: 'token-1', scopes: ['today:read'] });
    mocks.loadWaitingOn.mockResolvedValue(WAITING_ON);
    mocks.listTravelDisruptions.mockResolvedValue({ disruptions: [] });
    const tables: Record<string, unknown> = {
      user_settings: { timezone: 'UTC', work_start: '08:00', work_end: '16:00', work_days: [1] },
      tasks: TASKS,
      jobs: [],
      meetings: [],
      calendar_events: [],
      trips: [],
      trip_days: [],
      activities: [],
      waiting_items: [],
      task_offers: [],
      team_work_assignments: [],
      inbound_messages: [],
      next_task_rules: RULES.map((rule, index) => ({
        id: `rule-${index + 1}`,
        user_id: USER_ID,
        before_task_id: rule.before_task_id,
        after_task_id: rule.after_task_id,
        before_label: rule.before_label,
        after_label: rule.after_label,
        evidence_count: rule.evidence_count,
        created_at: '2026-03-01T19:00:00.000Z',
        updated_at: '2026-03-01T19:00:00.000Z',
      })),
    };
    mocks.from.mockImplementation((table: string) => query(tables[table] ?? []));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('picks the same task and skip reasons on all three surfaces for one fixture day', async () => {
    const today = buildTodayNextTask({
      tasks: TASKS,
      rules: RULES,
      waitingOn: WAITING_ON,
      commitments: [],
      now: new Date(2026, 2, 2, 9, 0),
      workStartMins: 8 * 60,
      workEndMins: 16 * 60,
      workDays: [1],
      jobNameById: {},
    });

    const dayResponse = await dayGET(new NextRequest(
      'https://dokkit.space/app/api/claude/v1/day?date=2026-03-02&timeZone=UTC',
    ));
    const dayBody = await dayResponse.json();

    const mcpNextResponse = await mcpPOST(mcpCall('dokkit_what_next', 1));
    const mcpNextBody = await mcpNextResponse.json();
    const mcpNext = mcpNextBody.result.structuredContent.whatNext;

    const mcpReadResponse = await mcpPOST(mcpCall('dokkit_read_day', 2));
    const mcpReadBody = await mcpReadResponse.json();
    const mcpReadNext = mcpReadBody.result.structuredContent.whatNext;

    expect(dayResponse.status).toBe(200);
    expect(mcpNextResponse.status).toBe(200);
    expect(mcpReadResponse.status).toBe(200);

    // The saved rule puts Call client before Write quote. Both surfaces use it.
    expect(today.taskId).toBe(TASK_CALL.id);
    expect(dayBody.whatNext.taskId).toBe(today.taskId);
    expect(mcpNext.taskId).toBe(today.taskId);
    expect(mcpReadNext.taskId).toBe(today.taskId);
    expect(dayBody.whatNext.skipReasons).toEqual(today.skipReasons);
    expect(mcpNext).toEqual(dayBody.whatNext);
    expect(mcpReadNext).toEqual(dayBody.whatNext);

    const reasons = new Map<string, string>(
      today.skipReasons.map((item) => [item.taskId, item.reason]),
    );
    expect(reasons.get(TASK_DEPENDENT.id)).toBe('Waiting for Send plans');
    expect(reasons.get(TASK_WAIT.id)).toBe('Waiting on James');
    expect(reasons.get(TASK_OUTSIDE.id)).toBe('Outside working hours');
    expect(reasons.get(TASK_WRITE.id)).toBe('After "Call client"');
  });
});
