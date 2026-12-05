import { describe, expect, it } from 'vitest';
import { deriveTodayCommitmentTransitions } from '@/lib/today/todayCommitmentTransitions';

const row = (id: string, time: string, duration: number, drive?: number, location = true) => ({
  task: {
    id,
    text: id,
    intended_time: time,
    surface_date: '2026-12-05',
    status: 'open',
    time_role: 'act',
    location_text: location ? 'Site ' + id : null,
    drive_mins_to_next: drive ?? null,
  },
  remainingForThis: duration,
  isLocated: location,
  locatedIdx: 0,
});

const base = {
  commitments: [],
  locatedInOrder: [{ id: 'a', drive_mins_to_next: 20 }, { id: 'b' }],
  geoAware: true,
  driveFromBaseMins: 15,
  baseDriveKnown: true,
  verifiedRouteLegIds: ['a'],
  dayStartMins: null,
  viewedDate: '2026-12-05',
};

describe('Today universal commitment transitions', () => {
  it('uses saved route evidence only for adjacent located tasks and keeps the day opening unknown', () => {
    const transitions = deriveTodayCommitmentTransitions({
      ...base,
      rows: [row('a', '09:00', 30, 20), row('b', '10:00', 30)],
    });
    expect(transitions).toHaveLength(2);
    expect(transitions[0]).toMatchObject({
      id: 'day-base->a',
      evidence: { status: 'known', source: 'verified_provider', durationMins: 15 },
      availableMins: null,
      status: 'unverifiable',
    });
    expect(transitions[1]).toMatchObject({
      id: 'a->b',
      evidence: { status: 'known', source: 'verified_provider', durationMins: 20 },
      availableMins: 30,
      slackMins: 10,
      status: 'tight',
    });
  });

  it('breaks route adjacency when a meeting is inserted between located tasks', () => {
    const transitions = deriveTodayCommitmentTransitions({
      ...base,
      rows: [row('a', '09:00', 30, 20), row('b', '11:00', 30)],
      commitments: [{
        id: 'meeting-1',
        title: 'Supplier review',
        start_at: '2026-12-05T10:00:00',
        end_at: '2026-12-05T10:30:00',
        all_day: false,
        kind: 'meeting',
        detail: 'Supplier office',
      }],
    });
    expect(transitions.map((item) => item.id)).toEqual([
      'day-base->a',
      'a->meeting-1',
      'meeting-1->b',
    ]);
    expect(transitions[1].evidence.status).toBe('unknown');
    expect(transitions[2].evidence.status).toBe('unknown');
    expect(transitions[2].status).toBe('unverifiable');
  });

  it('does not promote projected, inferred, conditional, completed or carried times into fixed anchors', () => {
    const transitions = deriveTodayCommitmentTransitions({
      ...base,
      rows: [
        row('projected', 'not-a-clock', 30),
        { task: { id: 'conditional', intended_time: '11:00', time_role: 'conditional', status: 'open' }, remainingForThis: 20 },
        { task: { id: 'done', intended_time: '12:00', status: 'done' }, remainingForThis: 0 },
        { task: { id: 'carried', intended_time: '13:00', surface_date: '2026-12-04', status: 'open' }, remainingForThis: 20 },
        { task: { id: 'future', intended_time: '14:00', surface_date: '2026-12-06', status: 'open' }, remainingForThis: 20 },
        { task: { id: 'future-due', intended_time: '15:00', due_date: '2026-12-06', status: 'open' }, remainingForThis: 20 },
      ],
    });
    expect(transitions).toEqual([]);
  });

  it('uses Trip-local wall-clock anchors for Travel commitments', () => {
    const transitions = deriveTodayCommitmentTransitions({
      ...base,
      rows: [],
      commitments: [{
        id: 'travel-stop',
        title: 'Collect keys',
        start_at: '2026-12-05T00:00:00.000Z',
        end_at: '2026-12-05T00:00:00.000Z',
        all_day: false,
        kind: 'travel',
        calendarDate: '2026-12-05',
        localStartMinute: 780,
        localEndMinute: 810,
        scheduled: true,
      }],
    });
    expect(transitions[0]).toMatchObject({
      id: 'day-base->travel-stop',
      to: { kind: 'travel_stop' },
      availableMins: null,
      status: 'unverifiable',
    });
    expect(transitions[0].to.id).toBe('travel-stop');
  });

  it('does not trust stale cached task legs or a default zero base drive without fresh verification', () => {
    const transitions = deriveTodayCommitmentTransitions({
      ...base,
      baseDriveKnown: false,
      verifiedRouteLegIds: [],
      rows: [row('a', '09:00', 30, 0), row('b', '10:00', 30)],
    });
    expect(transitions[0].evidence).toMatchObject({ status: 'unknown', durationMins: null });
    expect(transitions[1].evidence).toMatchObject({ status: 'unknown', durationMins: null });
  });

  it('does not promote flexible Travel stops into fixed-time anchors', () => {
    const transitions = deriveTodayCommitmentTransitions({
      ...base,
      rows: [],
      commitments: [{
        id: 'flexible-travel',
        title: 'Pick up materials',
        start_at: '2026-12-05T12:00:00.000Z',
        end_at: '2026-12-05T12:00:00.000Z',
        all_day: false,
        kind: 'travel',
        calendarDate: '2026-12-05',
        localStartMinute: 720,
        localEndMinute: 720,
        scheduled: false,
        timeLabel: 'Flexible',
      }],
    });
    expect(transitions).toEqual([]);
  });

  it('does not reinterpret a Travel stop from another Trip-local date in the device timezone', () => {
    const transitions = deriveTodayCommitmentTransitions({
      ...base,
      rows: [],
      commitments: [{
        id: 'other-trip-day',
        title: 'Airport transfer',
        start_at: '2026-12-05T09:00:00',
        end_at: '2026-12-05T10:00:00',
        all_day: false,
        kind: 'travel',
        calendarDate: '2026-12-06',
        localStartMinute: 600,
        localEndMinute: 660,
      }],
    });
    expect(transitions).toEqual([]);
  });

  it('does not calculate a schedule gap when the previous commitment duration is unknown', () => {
    const transitions = deriveTodayCommitmentTransitions({
      ...base,
      rows: [
        { task: { id: 'a', intended_time: '09:00', status: 'open', drive_mins_to_next: 20 }, remainingForThis: Number.NaN },
        row('b', '10:00', 30),
      ],
    });
    expect(transitions[1]).toMatchObject({
      id: 'a->b',
      evidence: { status: 'known', durationMins: 20 },
      availableMins: null,
      status: 'unverifiable',
    });
  });

  it('does not use route legs when Today is not in geo-aware mode', () => {
    const transitions = deriveTodayCommitmentTransitions({
      ...base,
      geoAware: false,
      rows: [row('a', '09:00', 30, 20)],
    });
    expect(transitions[0].evidence.status).toBe('unknown');
  });
});
