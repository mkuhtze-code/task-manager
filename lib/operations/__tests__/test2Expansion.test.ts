import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/context/workspaceContext', () => ({
  loadWorkspaceContext: vi.fn(),
  WorkspaceContextError: class WorkspaceContextError extends Error {
    code = 'unavailable';
    causeValue = null;
  },
}));

import { loadWorkspaceContext } from '@/lib/context/workspaceContext';
import { suggestTaskReschedule, workspaceTimeZone } from '@/lib/operations/mcpExpansion';

function makeDb(settings: unknown) {
  const from = vi.fn(() => {
    const q: any = {
      select: vi.fn(() => q),
      eq: vi.fn(() => q),
      maybeSingle: vi.fn(() => Promise.resolve({ data: settings, error: null })),
    };
    return q;
  });
  return { from } as any;
}

describe('MCP expansion workspace time zone defaults', () => {
  it('D14: falls back to Pacific/Auckland with an honest source instead of UTC', async () => {
    const db = makeDb(null);
    const zone = await workspaceTimeZone('u1', undefined, db);
    expect(zone).toEqual({ timeZone: 'Pacific/Auckland', source: 'workspace_default' });
  });

  it('D14: keeps an explicit valid workspace setting', async () => {
    const db = makeDb({ timezone: 'Australia/Sydney' });
    const zone = await workspaceTimeZone('u1', undefined, db);
    expect(zone).toEqual({ timeZone: 'Australia/Sydney', source: 'workspace' });
  });

  it('D9: suggestTaskReschedule avoids a fixed-time task on the target day', async () => {
    const focusId = '11111111-1111-4111-8111-111111111111';
    const fixedId = '22222222-2222-4222-8222-222222222222';
    vi.mocked(loadWorkspaceContext).mockResolvedValueOnce({
      timeZone: 'Pacific/Auckland',
      timeZoneSource: 'workspace',
      nowIso: '2026-12-19T18:00:00.000Z',
      records: {
        focusTask: {
          id: focusId, text: 'Call supplier', status: 'pending', surface_date: '2026-12-21',
          due_date: null, intended_time: null, time_role: 'act', estimate_mins: 30,
          logged_mins: 0, job_id: null,
        },
        tasks: [
          {
            id: focusId, text: 'Call supplier', status: 'pending', surface_date: '2026-12-21',
            due_date: null, intended_time: null, time_role: 'act', estimate_mins: 30,
            logged_mins: 0, job_id: null,
          },
          {
            id: fixedId, text: 'Site visit', status: 'pending', surface_date: '2026-12-21',
            due_date: null, intended_time: '08:00', time_role: 'event', estimate_mins: 60,
            logged_mins: 0, job_id: null,
          },
        ],
        jobs: [],
        meetings: [],
        calendarEvents: [],
        trips: [],
        tripDays: [],
        activities: [],
        settings: { work_start: '08:00', work_end: '16:00', work_days: [1, 2, 3, 4, 5] },
      },
    } as never);

    const result = await suggestTaskReschedule('u1', { taskId: focusId, phrase: 'tomorrow morning' }, {} as never);
    expect(result.suggestion.ok).toBe(true);
    expect(result.suggestion.proposedDate).toBe('2026-12-21');
    // The 08:00–09:00 fixed task is part of the day plan, so the free slot starts at 09:00.
    expect(result.suggestion.proposedTime).toBe('09:00');
  });
});
