import { describe, expect, it } from 'vitest';
import type { Task } from '@/lib/taskTypes';
import { tasksForRealityCheck, buildRealityPrefillMaps, validateRealityUpdates, totalEstimateAfterPartial, historyObservationForUpdate, shouldShowCloseDayOnToday } from '@/lib/realityCapture';

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: 't1',
    text: 'Update website',
    status: 'pending',
    source: 'came_up',
    estimate_mins: 30,
    logged_mins: 0,
    started_at: null,
    due_today: false,
    order_index: 0,
    created_at: '2026-10-20T09:00:00.000Z',
    surface_date: null,
    intended_time: null,
    location_text: null,
    lat: null,
    lng: null,
    drive_mins_to_next: 0,
    route_polyline: null,
    info: '',
    job_id: null,
    original_input: null,
    ...overrides,
  };
}

describe('tasksForRealityCheck', () => {
  it('excludes completed and future-scheduled tasks while keeping today and unscheduled work', () => {
    const today = '2026-10-25';
    const tasks = [
      task({ id: 'unscheduled', surface_date: null }),
      task({ id: 'today', surface_date: today }),
      task({ id: 'future', surface_date: '2026-10-26' }),
      task({ id: 'done', status: 'done', surface_date: today }),
    ];

    expect(tasksForRealityCheck(tasks, today).map((item) => item.id)).toEqual([
      'unscheduled',
      'today',
    ]);
  });

  it('normalizes date-time values before deciding whether work is scheduled later', () => {
    const today = '2026-10-25';
    const tasks = [
      task({ id: 'today-datetime', surface_date: '2026-10-25T15:00:00.000Z' }),
      task({ id: 'future-datetime', surface_date: '2026-10-26T09:00:00.000Z' }),
    ];

    expect(tasksForRealityCheck(tasks, today).map((item) => item.id)).toEqual([
      'today-datetime',
    ]);
  });
});

describe('tasksForRealityCheck conditional work', () => {
  it('keeps encounter-triggered follow-ups out of the end-of-day reshape', () => {
    const conditional = task({ time_role: 'conditional', trigger_condition: 'when I next see James' });
    const ordinary = task({ id: 'ordinary', text: 'Email Sarah' });
    expect(tasksForRealityCheck([conditional, ordinary], '2026-11-05').map((item) => item.id))
      .toEqual(['ordinary']);
  });
});


describe('shouldShowCloseDayOnToday', () => {
  const base = {
    isWorkDay: true,
    hasWorkEnd: true,
    hasClosableWork: true,
    nowMinutesOfDay: 9 * 60,
    workEndMinutes: 16 * 60,
  };

  it('stays hidden during the day and appears in the last 30 minutes before the configured workday end', () => {
    expect(shouldShowCloseDayOnToday(base)).toBe(false);
    expect(shouldShowCloseDayOnToday({ ...base, nowMinutesOfDay: 15 * 60 + 29 })).toBe(false);
    expect(shouldShowCloseDayOnToday({ ...base, nowMinutesOfDay: 15 * 60 + 30 })).toBe(true);
    expect(shouldShowCloseDayOnToday({ ...base, nowMinutesOfDay: 15 * 60 + 45 })).toBe(true);
    expect(shouldShowCloseDayOnToday({ ...base, nowMinutesOfDay: 16 * 60 + 5 })).toBe(true);
  });

  it('uses the configured workday end rather than a fixed clock', () => {
    expect(shouldShowCloseDayOnToday({ ...base, workEndMinutes: 17 * 60 + 30, nowMinutesOfDay: 17 * 60 })).toBe(true);
    expect(shouldShowCloseDayOnToday({ ...base, workEndMinutes: 17 * 60 + 30, nowMinutesOfDay: 16 * 60 + 59 })).toBe(false);
  });

  it('hides the prompt when there is no work that can be closed', () => {
    expect(shouldShowCloseDayOnToday({ ...base, hasClosableWork: false, nowMinutesOfDay: 15 * 60 + 45 })).toBe(false);
  });

  it('keeps the prompt in the menu only when no workday end is set or the day is not a work day', () => {
    expect(shouldShowCloseDayOnToday({ ...base, hasWorkEnd: false, nowMinutesOfDay: 15 * 60 + 45 })).toBe(false);
    expect(shouldShowCloseDayOnToday({ ...base, isWorkDay: false, nowMinutesOfDay: 15 * 60 + 45 })).toBe(false);
    expect(shouldShowCloseDayOnToday({ ...base, workEndMinutes: Number.NaN, nowMinutesOfDay: 15 * 60 + 45 })).toBe(false);
  });
});

describe('Reality Check evidence defaults and validation', () => {
  it('uses recorded time as a suggested Done outcome rather than silently defaulting to Carry', () => {
    const maps = buildRealityPrefillMaps([
      task({ id: 'timed', logged_mins: 35 }),
      task({ id: 'untimed', logged_mins: 0 }),
    ]);
    expect(maps.outcomes).toEqual({ timed: 'done', untimed: 'carried' });
    expect(maps.actualMins.timed).toBe(35);
  });

  it('does not promote lifecycle fallback estimates into measured duration history', () => {
    const unmeasured = historyObservationForUpdate(
      task({ estimate_mins: 30, logged_mins: 0 }),
      { taskId: 't1', outcome: 'done', actualMins: null }
    );
    const measured = historyObservationForUpdate(
      task({ estimate_mins: 30, logged_mins: 18 }),
      { taskId: 't1', outcome: 'done', actualMins: 18 }
    );

    expect(unmeasured).toBeNull();
    expect(measured?.actual_mins).toBe(18);
  });

  it('requires explicit positive whole-minute remaining work for partial outcomes', () => {
    expect(validateRealityUpdates([{ taskId: 't1', outcome: 'partial', remainingMins: null }]))
      .toBe('Enter a positive whole-minute estimate for the work still remaining.');
    expect(validateRealityUpdates([{ taskId: 't1', outcome: 'partial', remainingMins: 12.5 }]))
      .toBe('Enter a positive whole-minute estimate for the work still remaining.');
    expect(validateRealityUpdates([{ taskId: 't1', outcome: 'partial', remainingMins: 25 }]))
      .toBeNull();
  });

  it('rejects duplicate or unidentified tasks and invalid recorded minutes', () => {
    expect(validateRealityUpdates([
      { taskId: 't1', outcome: 'done' },
      { taskId: 't1', outcome: 'carried' },
    ])).toContain('more than once');
    expect(validateRealityUpdates([{ taskId: ' ', outcome: 'carried' }]))
      .toContain('missing its identity');
    expect(validateRealityUpdates([{ taskId: 't1', outcome: 'done', actualMins: 0 }]))
      .toContain('positive whole number');
    expect(validateRealityUpdates([{ taskId: 't1', outcome: 'done', actualMins: 12.5 }]))
      .toContain('positive whole number');
  });

  it('keeps partial estimates as total effort so spent time is subtracted only once', () => {
    expect(totalEstimateAfterPartial(35, 25)).toBe(60);
    expect(totalEstimateAfterPartial(0, 25)).toBe(25);
    expect(() => totalEstimateAfterPartial(1.5, 25)).toThrow('non-negative whole number');
    expect(() => totalEstimateAfterPartial(10, 0)).toThrow('positive whole number');
  });

  it('accepts unmeasured Done outcomes without inventing duration', () => {
    expect(validateRealityUpdates([{ taskId: 't1', outcome: 'done', actualMins: null }]))
      .toBeNull();
  });
});
