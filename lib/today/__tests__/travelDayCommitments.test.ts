import { describe, expect, it } from 'vitest';
import { deriveTravelDayCommitments } from '@/lib/today/travelDayCommitments';

describe('deriveTravelDayCommitments', () => {
  it('projects fixed, estimated stops into the day ledger and planner interval', () => {
    const result = deriveTravelDayCommitments([{
      id: 'stop-1', text: 'Visit site', status: 'pending', fixed_time: '10:30',
      time_type: 'fixed', estimate_mins: 75, job_id: 'job-1',
    }], '2026-12-03', 'trip-1');

    expect(result.display).toHaveLength(1);
    expect(result.display[0]).toMatchObject({
      id: 'travel-stop-1', title: 'Visit site', kind: 'travel', href: '/travel/trip-1',
    });
    expect(result.planning).toHaveLength(1);
    expect(result.planning[0].end.getTime() - result.planning[0].start.getTime()).toBe(75 * 60000);
    expect(result.planning[0].start.getHours()).toBe(10);
    expect(result.planning[0].start.getMinutes()).toBe(30);
  });

  it('keeps flexible or unknown-duration stops visible without inventing a timed block', () => {
    const result = deriveTravelDayCommitments([
      { id: 'stop-2', text: 'Pick up materials', time_type: 'flexible', estimate_mins: 45 },
      { id: 'stop-3', text: 'Call site', fixed_time: '14:00', time_type: 'fixed' },
    ], '2026-12-03', 'trip-1');

    expect(result.display).toHaveLength(2);
    expect(result.planning).toHaveLength(0);
    expect(result.display[0].start_at).toBe(result.display[0].end_at);
    expect(result.display[1].start_at).toBe(result.display[1].end_at);
  });

  it('keeps a fixed-time stop visible at its clock time even when no duration is known', () => {
    const result = deriveTravelDayCommitments([
      { id: 'stop-fixed-point', text: 'Meet site manager', fixed_time: '14:00', time_type: 'fixed' },
    ], '2026-12-03', 'trip-1');

    expect(result.display[0]).toMatchObject({ scheduled: true, start_at: result.display[0].end_at });
    expect(result.planning).toHaveLength(0);
    expect(new Date(result.display[0].start_at).getHours()).toBe(14);
  });

  it('does not treat broad all-day presence as a precise planning interval', () => {
    const result = deriveTravelDayCommitments([
      { id: 'stop-all-day', text: 'On site', fixed_time: '08:00', time_type: 'fixed', presence: 'all_day', estimate_mins: 480 },
    ], '2026-12-03', 'trip-1');

    expect(result.display).toHaveLength(1);
    expect(result.planning).toHaveLength(0);
  });

  it('keeps completed stops as recorded events without reserving future time', () => {
    const result = deriveTravelDayCommitments([
      { id: 'stop-4', text: 'Completed', status: 'done', fixed_time: '09:00', time_type: 'fixed', estimate_mins: 30 },
    ], '2026-12-03', 'trip-1');
    expect(result.display).toHaveLength(1);
    expect(result.display[0].status).toBe('done');
    expect(result.planning).toHaveLength(0);
  });

  it('includes completed stops only when projecting a historical day', () => {
    const stops = [
      { id: 'stop-done', text: 'Completed site visit', status: 'done', fixed_time: '09:00', time_type: 'fixed', estimate_mins: 30 },
    ];
    expect(deriveTravelDayCommitments(stops, '2026-12-03', 'trip-1').display).toHaveLength(0);
    expect(deriveTravelDayCommitments(stops, '2026-12-03', 'trip-1', { includeCompleted: true }).display).toHaveLength(1);
  });

  it('rejects invalid local clock values rather than shifting them', () => {
    const result = deriveTravelDayCommitments([
      { id: 'stop-5', text: 'Bad clock', fixed_time: '25:90', time_type: 'fixed', estimate_mins: 30 },
    ], '2026-12-03', 'trip-1');
    expect(result.planning).toHaveLength(0);
    expect(result.display[0].start_at).toBe(result.display[0].end_at);
  });
});
