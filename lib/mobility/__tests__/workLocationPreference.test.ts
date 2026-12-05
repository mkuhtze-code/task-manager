import { describe, expect, it } from 'vitest';
import { mergeDailyWorkLocationOverride, normalizeWorkLocationChoice, resolveWorkLocationForDate } from '../workLocationPreference';

describe('work location preferences', () => {
  it('uses the recurring weekday preference when no date override exists', () => {
    const result = resolveWorkLocationForDate({
      date: '2026-12-07', // Monday
      weekdayPreferences: { '1': 'office' },
      dailyOverrides: {},
    });
    expect(result.preference).toBe('office');
    expect(result.override).toBeNull();
    expect(result.intended).toBe('office');
    expect(result.source).toBe('weekday_preference');
    expect(result.autonomousChoice).toBeNull();
  });

  it('lets a date-specific intention override the weekday without changing it', () => {
    const result = resolveWorkLocationForDate({
      date: '2026-12-07',
      weekdayPreferences: { '1': 'office' },
      dailyOverrides: { '2026-12-07': 'home' },
    });
    expect(result.preference).toBe('office');
    expect(result.override).toBe('home');
    expect(result.intended).toBe('home');
    expect(result.source).toBe('date_override');
  });

  it('keeps an explicit flexible weekday as no default', () => {
    const result = resolveWorkLocationForDate({
      date: '2026-12-08',
      weekdayPreferences: { '2': 'flexible' },
    });
    expect(result.intended).toBe('flexible');
    expect(result.requiresUserChoice).toBe(true);
  });

  it('clears a date override when the user returns to the weekday default', () => {
    expect(mergeDailyWorkLocationOverride(
      { '2026-12-07': 'home', '2026-12-09': 'office', '2026-01-01': 'office' },
      '2026-12-07',
      null,
      '2026-12-06',
    )).toEqual({ '2026-12-09': 'office' });
  });

  it('normalizes unknown values to flexible and rejects invalid dates', () => {
    expect(normalizeWorkLocationChoice('unexpected')).toBe('flexible');
    expect(() => resolveWorkLocationForDate({ date: 'not-a-date' })).toThrow();
  });
});
