import { describe, expect, it } from 'vitest';
import { taskPeriodPatch } from './dayPeriodPlacement';

describe('desktop day period placement', () => {
  it.each([
    ['morning', '09:00'],
    ['midday', '12:00'],
    ['afternoon', '15:00'],
    ['evening', '18:00'],
  ] as const)('persists a %s drop as an intended time on the selected day', (period, intendedTime) => {
    expect(taskPeriodPatch({ id: 'task-1', status: 'pending' }, period, '2026-11-30')).toEqual({
      surface_date: '2026-11-30',
      intended_time: intendedTime,
      ...(period === 'evening' ? {} : {}),
    });
  });

  it('turns a conditional item into an explicit act when the user places it', () => {
    expect(taskPeriodPatch({ id: 'task-conditional', status: 'pending', time_role: 'conditional' }, 'afternoon', '2026-11-30')).toEqual({
      surface_date: '2026-11-30',
      intended_time: '15:00',
      time_role: 'act',
      trigger_condition: null,
    });
  });

  it('does not mutate completed, missing or invalid drop targets', () => {
    expect(taskPeriodPatch(null, 'morning', '2026-11-30')).toBeNull();
    expect(taskPeriodPatch({ id: 'task-1', status: 'done' }, 'morning', '2026-11-30')).toBeNull();
    expect(taskPeriodPatch({ id: 'task-1', status: 'pending' }, 'overnight', '2026-11-30')).toBeNull();
    expect(taskPeriodPatch({ id: 'task-1', status: 'pending' }, 'evening', 'not-a-date')).toBeNull();
    expect(taskPeriodPatch({ id: 'task-1', status: 'pending' }, 'evening', '2026-02-31')).toBeNull();
  });
});
