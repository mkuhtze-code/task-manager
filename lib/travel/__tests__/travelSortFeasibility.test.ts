import { describe, expect, it } from 'vitest';
import { findFixedTimeConflicts, type SortableActivity } from '@/lib/travelSort';

function stop(overrides: Partial<SortableActivity> = {}): SortableActivity {
  return {
    id: 'stop',
    text: 'Stop',
    time_type: 'fixed',
    fixed_time: '10:00',
    estimate_mins: 30,
    drive_mins_to_next: 0,
    order_index: 0,
    lat: null,
    lng: null,
    ...overrides,
  };
}

describe('fixed-time travel conflict projection', () => {
  it('does not convert an unknown incoming route into a zero-minute route', () => {
    const conflicts = findFixedTimeConflicts([
      stop({ id: 'flex', time_type: 'flexible', fixed_time: null, estimate_mins: 45 }),
      stop({ id: 'appointment', fixed_time: '10:00' }),
    ], 9 * 60);
    expect(conflicts.appointment).toBeUndefined();
  });

  it('still identifies a conflict when the known minimum arrival is already late', () => {
    const conflicts = findFixedTimeConflicts([
      stop({ id: 'first', time_type: 'flexible', fixed_time: null, estimate_mins: 75, drive_mins_to_next: 30 }),
      stop({ id: 'appointment', fixed_time: '10:00' }),
    ], 9 * 60);
    expect(conflicts.appointment).toBe(true);
  });

  it('includes a known base-to-first-stop drive in the conflict calculation', () => {
    const conflicts = findFixedTimeConflicts([
      stop({ id: 'appointment', fixed_time: '09:30', estimate_mins: 30 }),
    ], 9 * 60, 45);
    expect(conflicts.appointment).toBe(true);
  });
});
