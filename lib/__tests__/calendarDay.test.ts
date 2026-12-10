import { describe, expect, it } from 'vitest';
import { calendarDayKey, sameCalendarDay } from '@/lib/calendarDay';
import { buildClusters, type HistoricalTask } from '@/lib/taskIntelligence';
import { buildRuntimeObservations } from '@/lib/thinking/runtimeObservations';

// 23:30 UTC is already the next calendar day in Auckland (UTC+13 in December).
const LATE_UTC = '2026-12-10T23:30:00Z';
const EARLY_UTC = '2026-12-11T00:30:00Z';

describe('calendarDayKey', () => {
  it('answers in the supplied zone, not the runtime local zone', () => {
    expect(calendarDayKey(LATE_UTC, 'UTC')).toBe('2026-12-10');
    expect(calendarDayKey(LATE_UTC, 'Pacific/Auckland')).toBe('2026-12-11');
    expect(calendarDayKey(EARLY_UTC, 'UTC')).toBe('2026-12-11');
    expect(calendarDayKey(EARLY_UTC, 'Pacific/Auckland')).toBe('2026-12-11');
  });

  it('accepts Date and epoch inputs', () => {
    const instant = Date.parse(LATE_UTC);
    expect(calendarDayKey(new Date(instant), 'Pacific/Auckland')).toBe('2026-12-11');
    expect(calendarDayKey(instant, 'Pacific/Auckland')).toBe('2026-12-11');
  });

  it('falls back to local for an unknown zone instead of throwing', () => {
    const local = calendarDayKey(LATE_UTC);
    expect(local).not.toBeNull();
    expect(() => calendarDayKey(LATE_UTC, 'Not/AZone')).not.toThrow();
    expect(calendarDayKey(LATE_UTC, 'Not/AZone')).toBe(local);
  });

  it('never invents a day for missing or malformed input', () => {
    expect(calendarDayKey('not-a-date', 'UTC')).toBeNull();
    expect(calendarDayKey('', 'UTC')).toBeNull();
  });
});

describe('sameCalendarDay', () => {
  it('agrees on the same instant pair only inside the same zone', () => {
    // These two are the same NZ day but different UTC days.
    expect(sameCalendarDay(LATE_UTC, EARLY_UTC, 'Pacific/Auckland')).toBe(true);
    expect(sameCalendarDay(LATE_UTC, EARLY_UTC, 'UTC')).toBe(false);
  });

  it('treats unparsable input as not the same day', () => {
    expect(sameCalendarDay('nope', LATE_UTC, 'UTC')).toBe(false);
    expect(sameCalendarDay(LATE_UTC, 'nope', 'UTC')).toBe(false);
  });

  it('changes a learned same-day rate when the zone changes', () => {
    const history: HistoricalTask[] = [
      { text: 'Fit door hardware', actual_mins: 0, created_at: '2026-12-10T23:00:00Z', completed_at: '2026-12-11T01:00:00Z' },
      { text: 'Fit door hardware', actual_mins: 0, created_at: '2026-12-12T23:00:00Z', completed_at: '2026-12-13T01:00:00Z' },
    ];

    expect(buildClusters(history, { timeZone: 'UTC' })[0].sameDayRate).toBe(0);
    expect(buildClusters(history, { timeZone: 'Pacific/Auckland' })[0].sameDayRate).toBe(1);

    const utc = buildRuntimeObservations(history, { timezone: 'UTC' });
    const auckland = buildRuntimeObservations(history, { timezone: 'Pacific/Auckland' });
    expect(utc.behaviourByLabel['Fit door hardware'].sameDayRate).toBe(0);
    expect(auckland.behaviourByLabel['Fit door hardware'].sameDayRate).toBe(1);
  });
});
