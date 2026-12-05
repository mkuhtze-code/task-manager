import { describe, expect, it } from 'vitest';
import { analyzeTravelDay, parseTravelClock } from '@/lib/travel/travelFeasibility';
describe('travel day feasibility', () => {
  it('calculates latest departure and slack from known incoming travel', () => {
    const result = analyzeTravelDay({ dayStartMins: 480, dayEndMins: 1020, stops: [
      { id: 'site-a', durationMins: 60, driveFromPreviousMins: 20 },
      { id: 'appointment', fixedTime: '10:00', durationMins: 45, driveFromPreviousMins: 25 },
    ] });
    expect(result.stops[1]).toMatchObject({ status: 'tight', earliestArrivalMins: 585, fixedTimeMins: 600, slackMins: 15, latestDepartureMins: 575 });
    expect(result.tightIds).toEqual(['appointment']);
  });
  it('distinguishes an impossible transition from an unknown one', () => {
    const conflict = analyzeTravelDay({ dayStartMins: 540, dayEndMins: 1020, stops: [
      { id: 'late', fixedTime: '09:30', durationMins: 30, driveFromPreviousMins: 45 },
    ] });
    expect(conflict.hardConflictIds).toEqual(['late']);
    const unknown = analyzeTravelDay({ dayStartMins: 540, dayEndMins: 1020, stops: [
      { id: 'uncertain', fixedTime: '10:00', durationMins: 30, driveFromPreviousMins: null },
    ] });
    expect(unknown.hardConflictIds).toEqual([]);
    expect(unknown.unverifiableIds).toEqual(['uncertain']);
    expect(unknown.stops[0].latestDepartureMins).toBeNull();

    const certain = analyzeTravelDay({ dayStartMins: 540, dayEndMins: 1020, stops: [
      { id: 'already-late', durationMins: 75, driveFromPreviousMins: 0 },
      { id: 'unknown-but-impossible', fixedTime: '10:00', durationMins: 30, driveFromPreviousMins: null },
    ] });
    expect(certain.hardConflictIds).toEqual(['unknown-but-impossible']);
  });
  it('uses a fixed appointment as a clock anchor after an unknown route', () => {
    const result = analyzeTravelDay({ dayStartMins: 480, dayEndMins: 1020, stops: [
      { id: 'first', durationMins: 30, driveFromPreviousMins: null },
      { id: 'anchor', fixedTime: '10:00', durationMins: 30, driveFromPreviousMins: 10 },
      { id: 'next', fixedTime: '11:00', durationMins: 15, driveFromPreviousMins: 15 },
    ] });
    expect(result.unverifiableIds).toEqual(['anchor']);
    expect(result.stops[2]).toMatchObject({ status: 'tight', earliestArrivalMins: 645, slackMins: 15 });
    expect(result.tightIds).toEqual(['next']);
  });
  it('reports day-end overrun only when the full path is known', () => {
    const result = analyzeTravelDay({ dayStartMins: 480, dayEndMins: 600, stops: [
      { id: 'one', durationMins: 75, driveFromPreviousMins: 15 },
      { id: 'two', durationMins: 45, driveFromPreviousMins: 30 },
    ] });
    expect(result.projectedEndMins).toBe(645);
    expect(result.dayEndOverrunMins).toBe(45);
    expect(result.totalKnownDriveMins).toBe(45);
  });
  it('rejects malformed wall-clock values', () => {
    expect(parseTravelClock('24:00')).toBeNull();
    expect(parseTravelClock('9:30')).toBeNull();
    expect(parseTravelClock('09:30')).toBe(570);
  });
});
