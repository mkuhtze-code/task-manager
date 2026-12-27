import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { verifyUser, authenticateClaudeRequest, assertCanUseMeetings, from } = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  authenticateClaudeRequest: vi.fn(),
  assertCanUseMeetings: vi.fn(),
  from: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => verifyUser(...args) }));
vi.mock('@/lib/claudeAuth', () => ({ authenticateClaudeRequest: (...args: unknown[]) => authenticateClaudeRequest(...args) }));
vi.mock('@/lib/billing/serverEntitlements', () => ({ assertCanUseMeetings: (...args: unknown[]) => assertCanUseMeetings(...args) }));
vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: { from: (...args: unknown[]) => from(...args) } }));

import { POST } from '@/app/api/meetings/route';

function request(body: unknown) {
  return new NextRequest('https://dokkit.space/app/api/meetings', {
    method: 'POST',
    headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('meeting creation API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authenticateClaudeRequest.mockResolvedValue({ ok: true, userId: 'owner-1', tokenId: 'key-1', scopes: ['meetings:manage'], authMethod: 'integration_token' });
    verifyUser.mockResolvedValue({ ok: false, error: 'Not a browser session', status: 401 });
    assertCanUseMeetings.mockResolvedValue({ ok: true });
    const query: any = {
      insert: vi.fn(() => query),
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
      single: vi.fn().mockResolvedValue({ data: { id: 'meeting-1' }, error: null }),
      order: vi.fn(() => query),
      limit: vi.fn(() => query),
    };
    from.mockReturnValue(query);
  });

  it('accepts meetings:manage and marks the created record as Claude-originated', async () => {
    const response = await POST(request({ text: 'Riverside inspection', durationMins: 60, plannedDate: '2026-12-03', requestId: 'a8d79a38-5205-4ca8-bcf9-611a043ac473' }));
    expect(response.status).toBe(200);
    expect(verifyUser).not.toHaveBeenCalled();
    expect(assertCanUseMeetings).toHaveBeenCalledWith('owner-1');
    expect(from).toHaveBeenCalledWith('meetings');
    const query = from.mock.results[0].value;
    expect(query.insert).toHaveBeenCalledWith(expect.objectContaining({ user_id: 'owner-1', source: 'claude' }));
  });

  it('creates a typed appointment with an explicit tentative state', async () => {
    const response = await POST(request({ text: 'Dentist', kind: 'appointment', status: 'tentative', plannedDate: '2026-12-03', requestId: 'a8d79a38-5205-4ca8-bcf9-611a043ac473' }));
    expect(response.status).toBe(200);
    const query = from.mock.results[0].value;
    expect(query.insert).toHaveBeenCalledWith(expect.objectContaining({ kind: 'appointment', status: 'tentative' }));
  });

  it('rejects unsupported commitment categories before writing', async () => {
    const response = await POST(request({ text: 'Dentist', kind: 'not-a-kind', requestId: 'a8d79a38-5205-4ca8-bcf9-611a043ac473' }));
    expect(response.status).toBe(400);
    expect(from).not.toHaveBeenCalled();
  });

  it('recovers missing attendees when a meeting creation response is retried', async () => {
    const meeting = {
      id: 'meeting-1', text: 'Riverside inspection', duration_mins: 60, start_time: null, planned_date: '2026-12-03',
      job_id: null, location_text: null, lat: null, lng: null, notes: null,
    };
    const meetingQuery: any = {
      select: vi.fn(() => meetingQuery),
      eq: vi.fn(() => meetingQuery),
      maybeSingle: vi.fn().mockResolvedValue({ data: meeting, error: null }),
    };
    let participantResult: any = { data: [{ name: 'Ben' }], error: null };
    const participantQuery: any = {
      select: vi.fn(() => participantQuery),
      eq: vi.fn(() => participantQuery),
      insert: vi.fn(() => {
        participantResult = { data: null, error: null };
        return participantQuery;
      }),
      then: (resolve: (value: unknown) => unknown) => resolve(participantResult),
    };
    from.mockImplementation((table: string) => table === 'meetings' ? meetingQuery : participantQuery);

    const response = await POST(request({
      text: 'Riverside inspection',
      durationMins: 60,
      plannedDate: '2026-12-03',
      participants: ['Ben', 'Sarah'],
      requestId: 'a8d79a38-5205-4ca8-bcf9-611a043ac473',
    }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ id: 'meeting-1', alreadyExisted: true });
    expect(participantQuery.insert).toHaveBeenCalledWith([
      { user_id: 'owner-1', meeting_id: 'meeting-1', name: 'Sarah' },
    ]);
  });

  it('rejects a meeting retry that conflicts with the persisted attendee list', async () => {
    const meeting = {
      id: 'meeting-1', text: 'Riverside inspection', duration_mins: 60, start_time: null, planned_date: '2026-12-03',
      job_id: null, location_text: null, lat: null, lng: null, notes: null,
    };
    const meetingQuery: any = {
      select: vi.fn(() => meetingQuery),
      eq: vi.fn(() => meetingQuery),
      maybeSingle: vi.fn().mockResolvedValue({ data: meeting, error: null }),
    };
    let participantResult: any = { data: [{ name: 'Ben' }], error: null };
    const participantQuery: any = {
      select: vi.fn(() => participantQuery),
      eq: vi.fn(() => participantQuery),
      insert: vi.fn(() => participantQuery),
      then: (resolve: (value: unknown) => unknown) => resolve(participantResult),
    };
    from.mockImplementation((table: string) => table === 'meetings' ? meetingQuery : participantQuery);

    const response = await POST(request({
      text: 'Riverside inspection',
      durationMins: 60,
      plannedDate: '2026-12-03',
      participants: ['Sarah'],
      requestId: 'a8d79a38-5205-4ca8-bcf9-611a043ac473',
    }));

    expect(response.status).toBe(409);
    expect(participantQuery.insert).not.toHaveBeenCalled();
  });

  it('saves a day-only meeting with plannedDate, brief and person', async () => {
    verifyUser.mockResolvedValue({ ok: true, userId: 'owner-1' });
    authenticateClaudeRequest.mockResolvedValue({ ok: false });
    let participantInsert: unknown = null;
    const meetingQuery: any = {
      insert: vi.fn(() => meetingQuery),
      select: vi.fn(() => meetingQuery),
      single: vi.fn().mockResolvedValue({
        data: { id: 'meeting-day', text: 'Call Sam', kind: 'call', start_time: null, planned_date: '2026-12-18', details: { brief: 'the fence' }, updated_at: '2026-12-17T09:00:00.000Z' },
        error: null,
      }),
    };
    const participantQuery: any = {
      select: vi.fn(() => participantQuery),
      eq: vi.fn(() => participantQuery),
      insert: vi.fn((rows: unknown) => { participantInsert = rows; return participantQuery; }),
      then: (resolve: (value: unknown) => unknown) => resolve({ data: [], error: null }),
    };
    from.mockImplementation((table: string) => table === 'meetings' ? meetingQuery : participantQuery);
    const response = await POST(request({
      text: 'Call Sam',
      kind: 'call',
      startTime: null,
      plannedDate: '2026-12-18',
      details: { brief: 'the fence' },
      participants: ['Sam'],
    }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ id: 'meeting-day', planned_date: '2026-12-18' });
    expect(meetingQuery.insert).toHaveBeenCalledWith(expect.objectContaining({
      text: 'Call Sam', kind: 'call', start_time: null, planned_date: '2026-12-18',
      details: { brief: 'the fence' }, notes: null,
    }));
    expect(participantInsert).toEqual([{ user_id: 'owner-1', meeting_id: 'meeting-day', name: 'Sam' }]);
  });

  it('links a booking to an existing trip named in its title', async () => {
    verifyUser.mockResolvedValue({ ok: true, userId: 'owner-1' });
    authenticateClaudeRequest.mockResolvedValue({ ok: false });
    let inserted: Record<string, unknown> | null = null;
    const tripsQuery: any = {
      select: vi.fn(() => tripsQuery),
      eq: vi.fn(() => tripsQuery),
      then: (resolve: (value: unknown) => unknown) => resolve({
        data: [{ id: 'trip-fiji', name: 'Fiji', start_date: '2026-12-19', end_date: '2026-12-26' }],
        error: null,
      }),
    };
    const meetingQuery: any = {
      insert: vi.fn((row: Record<string, unknown>) => { inserted = row; return meetingQuery; }),
      select: vi.fn(() => meetingQuery),
      single: vi.fn().mockResolvedValue({ data: { id: 'meeting-booking', trip_id: 'trip-fiji' }, error: null }),
    };
    const participantQuery: any = {
      select: vi.fn(() => participantQuery),
      eq: vi.fn(() => participantQuery),
      then: (resolve: (value: unknown) => unknown) => resolve({ data: [], error: null }),
    };
    from.mockImplementation((table: string) => {
      if (table === 'trips') return tripsQuery;
      if (table === 'meetings') return meetingQuery;
      return participantQuery;
    });
    const response = await POST(request({
      text: 'Check in to hotel at 2pm tomorrow for the fiji trip',
      kind: 'booking',
      startTime: '2026-12-19T01:00:00.000Z',
      durationMins: 30,
    }));
    expect(response.status).toBe(200);
    expect(inserted).toMatchObject({ kind: 'booking', trip_id: 'trip-fiji' });
    expect(inserted?.trip_id).toBe('trip-fiji');
  });

  it('refuses a timed meeting that overlaps an existing meeting and names it', async () => {
    verifyUser.mockResolvedValue({ ok: true, userId: 'owner-1' });
    authenticateClaudeRequest.mockResolvedValue({ ok: false });
    let inserted = false;
    const meetingQuery: any = {
      select: vi.fn(() => meetingQuery),
      eq: vi.fn(() => meetingQuery),
      then: (resolve: (value: unknown) => unknown) => resolve({
        data: [{ id: 'm-existing', text: 'Site meeting with Dave', status: 'scheduled', start_time: '2026-12-22T01:00:00.000Z', duration_mins: 60 }],
        error: null,
      }),
      insert: vi.fn(() => { inserted = true; return meetingQuery; }),
      single: vi.fn().mockResolvedValue({ data: { id: 'meeting-new' }, error: null }),
    };
    const emptyQuery: any = {
      select: vi.fn(() => emptyQuery), eq: vi.fn(() => emptyQuery),
      then: (resolve: (value: unknown) => unknown) => resolve({ data: [], error: null }),
    };
    from.mockImplementation((table: string) => table === 'meetings' ? meetingQuery : emptyQuery);
    const response = await POST(request({
      text: 'Overlapping meeting', startTime: '2026-12-22T01:30:00.000Z', durationMins: 60,
    }));
    const body = await response.json();
    expect(response.status).toBe(409);
    expect(body.error).toContain('Site meeting with Dave');
    expect(body.field).toBe('startTime');
    expect(body.overlaps[0]).toMatchObject({ id: 'm-existing', title: 'Site meeting with Dave' });
    expect(inserted).toBe(false);
  });

  it('reuses an existing identical undated call instead of creating a duplicate', async () => {
    verifyUser.mockResolvedValue({ ok: true, userId: 'owner-1' });
    authenticateClaudeRequest.mockResolvedValue({ ok: false });
    let inserted = false;
    const existingCall = {
      id: 'meeting-existing-call',
      text: 'Call Julian',
      kind: 'call',
      status: 'scheduled',
      duration_mins: 30,
      start_time: null,
      planned_date: null,
      job_id: null,
      location_text: null,
      lat: null,
      lng: null,
      notes: null,
      details: {},
      updated_at: '2026-12-26T20:13:00.000Z',
    };
    const meetingQuery: any = {
      select: vi.fn(() => meetingQuery),
      eq: vi.fn(() => meetingQuery),
      is: vi.fn(() => meetingQuery),
      order: vi.fn(() => meetingQuery),
      limit: vi.fn(() => meetingQuery),
      then: (resolve: (value: unknown) => unknown) => resolve({ data: [existingCall], error: null }),
      insert: vi.fn(() => { inserted = true; return meetingQuery; }),
    };
    const participantQuery: any = {
      select: vi.fn(() => participantQuery),
      eq: vi.fn(() => participantQuery),
      then: (resolve: (value: unknown) => unknown) => resolve({ data: [], error: null }),
    };
    from.mockImplementation((table: string) => table === 'meetings' ? meetingQuery : participantQuery);

    const response = await POST(request({ text: 'call  julian!', kind: 'call', startTime: null, plannedDate: null }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ id: 'meeting-existing-call', alreadyExisted: true, deduplicated: true });
    expect(meetingQuery.insert).not.toHaveBeenCalled();
    expect(inserted).toBe(false);
  });

  it('rejects a bad plannedDate before writing', async () => {
    verifyUser.mockResolvedValue({ ok: true, userId: 'owner-1' });
    authenticateClaudeRequest.mockResolvedValue({ ok: false });
    const response = await POST(request({ text: 'Call Sam', plannedDate: 'tomorrow' }));
    expect(response.status).toBe(400);
  });

  it('rejects a job link that does not belong to the authenticated owner', async () => {
    const jobQuery: any = {
      select: vi.fn(() => jobQuery),
      eq: vi.fn(() => jobQuery),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    };
    from.mockImplementation((table: string) => {
      if (table === 'jobs') return jobQuery;
      throw new Error('Meeting insert should not run for a foreign job');
    });
    const response = await POST(request({ text: 'Riverside inspection', jobId: 'foreign-job-id', requestId: 'b8d79a38-5205-4ca8-bcf9-611a043ac474' }));
    expect(response.status).toBe(400);
    expect(from).toHaveBeenCalledWith('jobs');
  });
});
