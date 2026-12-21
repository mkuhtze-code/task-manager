import { describe, expect, it } from 'vitest';
import { buildWaitingOn } from '@/lib/intelligence/waitingOn';
import { suggestReschedule } from '@/lib/intelligence/dayIntelligence';

describe('MCP test 3 date and deadline fixes', () => {
  it('uses the workspace-local date for a closed wait near midnight', () => {
    const record = {
      id: 'wait-1', title: 'Waiting on quote from supplier', kind: 'other' as const,
      waitingOn: 'Supplier Ltd', sinceDate: '2026-12-20',
      createdAt: '2026-12-20T22:25:00.000Z', closedAt: '2026-12-20T22:25:43.799Z',
      closedReason: 'owner_closed' as const, sourceType: 'other' as const, sourceId: null,
    };
    const on21 = buildWaitingOn({ today: '2026-12-21', timeZone: 'Pacific/Auckland', records: [record] });
    expect(on21.closed[0].whenLabel).toBe('today');
    expect(on21.closed[0].line).toContain('closed by you today.');
    const on22 = buildWaitingOn({ today: '2026-12-22', timeZone: 'Pacific/Auckland', records: [record] });
    expect(on22.closed[0].whenLabel).toBe('yesterday');
    expect(on22.closed[0].line).toContain('closed by you yesterday.');
  });

  it('warns when a reschedule suggestion lands after the task deadline', () => {
    const result = suggestReschedule({
      task: {
        id: 't1', text: 'Send the invoice to Pete', estimate_mins: 30,
        surface_date: '2026-12-21', due_date: '2026-12-25', time_role: 'act',
      },
      phrase: 'move to next week',
      now: new Date(2026, 11, 21, 9, 0, 0),
      workStartMins: 8 * 60,
      workEndMins: 16 * 60,
      workDays: [1, 2, 3, 4, 5],
    });
    expect(result.ok).toBe(true);
    expect(result.proposedDate).toBe('2026-12-28');
    expect(result.warning).toContain('deadline');
    expect(result.message).toContain('Fri 25 Dec');
  });

  it('does not add a deadline warning when the new date stays before the deadline', () => {
    const result = suggestReschedule({
      task: {
        id: 't1', text: 'Call Julian', estimate_mins: 30,
        surface_date: '2026-12-21', due_date: '2026-12-24', time_role: 'act',
      },
      phrase: 'push to tomorrow',
      now: new Date(2026, 11, 21, 9, 0, 0),
      workStartMins: 8 * 60,
      workEndMins: 16 * 60,
      workDays: [1, 2, 3, 4, 5],
    });
    expect(result.warning ?? null).toBeNull();
    expect(result.message).not.toContain('deadline');
  });
});
