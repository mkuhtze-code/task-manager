import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  authenticate: vi.fn(),
}));

vi.mock('@/lib/supabaseAdmin', () => ({
  supabaseAdmin: { from: (...args: unknown[]) => mocks.from(...args) },
}));
vi.mock('@/lib/claudeAuth', () => ({
  authenticateClaudeRequest: (...args: unknown[]) => mocks.authenticate(...args),
}));

import { GET } from '../route';

function query(data: unknown, error: unknown = null) {
  const builder: any = {};
  for (const method of ['select', 'eq', 'neq', 'or', 'lt', 'gt', 'lte', 'gte', 'order', 'limit']) {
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
      trips: { id: 'trip-1', name: 'Riverside site day', intent: 'work' },
      trip_days: {
        id: 'trip-day-1',
        date: '2026-12-02',
        day_start: '08:00',
        day_end: '16:00',
        arrival_time: null,
        departure_time: null,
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
    expect(body.travel).toMatchObject({
      trip: { id: 'trip-1', name: 'Riverside site day', intent: 'work' },
      day: { id: 'trip-day-1', date: '2026-12-02' },
      stops: [{
        id: 'stop-1',
        title: 'Work on site all day',
        location: 'Mellons Bay',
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
    expect(body.capacity).toMatchObject({ availableMins: 0, travelBlockedMins: 420 });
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
      reviewRequired: true,
      autonomousMutation: false,
    });
  });
});
