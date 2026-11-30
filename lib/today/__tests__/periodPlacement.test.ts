import { describe, expect, it } from 'vitest';
import { periodPlacementPatch } from '../periodPlacement';

describe('explicit day-period placement', () => {
  it('persists the chosen period without fabricating a clock time', () => {
    expect(periodPlacementPatch({ status: 'pending', time_role: 'act' }, 'afternoon', '2026-11-30')).toEqual({
      surface_date: '2026-11-30',
      day_period: 'afternoon',
      intended_time: null,
    });
  });

  it('does not mutate completed or trigger-bound tasks', () => {
    expect(periodPlacementPatch({ status: 'done', time_role: 'act' }, 'morning', '2026-11-30')).toBeNull();
    expect(periodPlacementPatch({ status: 'pending', time_role: 'conditional' }, 'morning', '2026-11-30')).toBeNull();
  });

  it('rejects invalid periods and dates as no-ops', () => {
    expect(periodPlacementPatch({ status: 'pending', time_role: 'act' }, 'overnight', '2026-11-30')).toBeNull();
    expect(periodPlacementPatch({ status: 'pending', time_role: 'act' }, 'morning', 'tomorrow')).toBeNull();
  });
});
