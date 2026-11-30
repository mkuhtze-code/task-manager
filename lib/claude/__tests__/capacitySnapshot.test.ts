import { describe, expect, it } from 'vitest';
import { buildClaudeCapacitySnapshot, zonedDayBounds } from '../capacitySnapshot';

describe('Claude day capacity snapshot', () => {
  it('uses real work hours, overlapping commitments and persisted task estimates', () => {
    const snapshot = buildClaudeCapacitySnapshot({
      date: '2026-11-30',
      timezone: 'Pacific/Auckland',
      now: new Date('2026-11-29T20:00:00.000Z'),
      workDays: [1, 2, 3, 4, 5],
      workStart: '08:00',
      workEnd: '16:00',
      tasks: [
        { status: 'pending', estimate_mins: 90, logged_mins: 15, time_role: 'act', surface_date: null },
        { status: 'pending', estimate_mins: 0, logged_mins: 0, time_role: 'act', surface_date: null },
        { status: 'pending', estimate_mins: 40, logged_mins: 0, time_role: 'conditional', surface_date: null },
      ],
      meetings: [
        { start_time: '2026-11-29T21:00:00.000Z', duration_mins: 60, source: 'manual' },
        { start_time: null, duration_mins: 30, source: 'manual' },
      ],
      calendarEvents: [
        { start_at: '2026-11-29T22:00:00.000Z', end_at: '2026-11-29T23:00:00.000Z' },
      ],
    });
    expect(snapshot.remainingWorkWindowMinutes).toBe(420);
    expect(snapshot.blockedCommitmentMinutes).toBe(120);
    expect(snapshot.untimedMeetingMinutes).toBe(30);
    expect(snapshot.availableMinutes).toBe(270);
    expect(snapshot.estimatedRemainingTaskMinutes).toBe(75);
    expect(snapshot.knownEstimateTaskCount).toBe(1);
    expect(snapshot.unknownEstimateTaskCount).toBe(1);
  });

  it('returns no remaining capacity on non-workdays and past dates', () => {
    const base = {
      timezone: 'Pacific/Auckland',
      now: new Date('2026-11-29T20:00:00.000Z'),
      workDays: [1, 2, 3, 4, 5],
      workStart: '08:00',
      workEnd: '16:00',
      tasks: [],
      meetings: [],
      calendarEvents: [],
    };
    expect(buildClaudeCapacitySnapshot({ ...base, date: '2026-11-29' }).remainingWorkWindowMinutes).toBe(0);
    expect(buildClaudeCapacitySnapshot({ ...base, date: '2026-11-27' }).remainingWorkWindowMinutes).toBe(0);
  });

  it('calculates Auckland day boundaries across daylight-saving offset', () => {
    const bounds = zonedDayBounds('2026-11-30', 'Pacific/Auckland');
    expect(new Date(bounds.start).toISOString()).toBe('2026-11-29T11:00:00.000Z');
    expect(new Date(bounds.end).toISOString()).toBe('2026-11-30T11:00:00.000Z');
  });
});
