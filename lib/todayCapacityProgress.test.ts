import { describe, expect, it } from 'vitest';
import { deriveTodayCapacityProgress } from '@/lib/todayCapacityPresentation';

describe('deriveTodayCapacityProgress', () => {
  it('derives the committed share from planned work, fixed commitments and travel', () => {
    expect(deriveTodayCapacityProgress({
      usableMins: 480, plannedTaskMins: 180, fixedMins: 60, travelMins: 30,
    })).toEqual({ usableMins: 480, committedMins: 270, progress01: 0.5625 });
  });
  it('clamps over-capacity demand to a full arc', () => {
    expect(deriveTodayCapacityProgress({
      usableMins: 120, plannedTaskMins: 90, fixedMins: 45, travelMins: 30,
    })?.progress01).toBe(1);
  });
  it('uses exact whole-day demand instead of only the interval planner placed subset', () => {
    expect(deriveTodayCapacityProgress({
      usableMins: 480,
      plannedTaskMins: 90,
      fixedMins: 60,
      travelMins: 0,
      committedMins: 615,
    })).toEqual({ usableMins: 480, committedMins: 615, progress01: 1 });
  });
  it('returns an idle face for zero capacity or missing/invalid source values', () => {
    expect(deriveTodayCapacityProgress({ usableMins: 0, plannedTaskMins: 1, fixedMins: 0, travelMins: 0 })).toBeNull();
    expect(deriveTodayCapacityProgress({ usableMins: 120, plannedTaskMins: null, fixedMins: 0, travelMins: 0 })).toBeNull();
    expect(deriveTodayCapacityProgress({ usableMins: 120, plannedTaskMins: 30, fixedMins: 0, travelMins: Number.NaN })).toBeNull();
  });
  it('rejects negative source values', () => {
    expect(deriveTodayCapacityProgress({ usableMins: 120, plannedTaskMins: -5, fixedMins: 0, travelMins: 0 })).toBeNull();
  });
});
