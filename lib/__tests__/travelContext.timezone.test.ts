import { describe, expect, it } from 'vitest';
import { calendarDateOffset, convertTripDayClocksToTimeZone, convertWallClockToTimeZone, localDateStrInTimeZone, zonedDateTime } from '@/lib/travelContext';

describe('Trip-local calendar helpers', () => {
  it('resolves the active calendar date in the Trip timezone, not the device timezone', () => {
    const instant = new Date('2026-12-05T11:30:00.000Z');
    expect(localDateStrInTimeZone(instant, 'Pacific/Auckland')).toBe('2026-12-06');
    expect(localDateStrInTimeZone(instant, 'America/Los_Angeles')).toBe('2026-12-05');
  });

  it('shifts calendar labels across month, year and leap-day boundaries', () => {
    expect(calendarDateOffset('2026-01-01', -1)).toBe('2025-12-31');
    expect(calendarDateOffset('2024-02-28', 1)).toBe('2024-02-29');
    expect(calendarDateOffset('2024-02-29', 1)).toBe('2024-03-01');
  });

  it('converts a Trip-local wall clock to the correct UTC instant', () => {
    expect(zonedDateTime('2026-12-05', '09:30', 'Pacific/Auckland')?.toISOString())
      .toBe('2026-12-04T20:30:00.000Z');
    expect(zonedDateTime('2026-12-05', '09:30', 'Europe/London')?.toISOString())
      .toBe('2026-12-05T09:30:00.000Z');
  });

  it('uses the destination timezone offset across daylight-saving seasons', () => {
    expect(zonedDateTime('2026-07-05', '09:30', 'Europe/London')?.toISOString())
      .toBe('2026-07-05T08:30:00.000Z');
    expect(zonedDateTime('2026-12-05', '09:30', 'Europe/London')?.toISOString())
      .toBe('2026-12-05T09:30:00.000Z');
  });


  it('rebases Trip-local clocks into Today timezone without dropping calendar dates', () => {
    expect(convertWallClockToTimeZone('2026-12-05', '09:30', 'Europe/London', 'America/New_York'))
      .toEqual({ date: '2026-12-05', clock: '04:30' });
    expect(convertTripDayClocksToTimeZone(
      { day_start: '08:00', day_end: '17:00', arrival_time: '13:00', departure_time: '16:00' },
      '2026-12-05',
      'Europe/London',
      'America/New_York',
      '2026-12-05',
    )).toEqual({
      day_start: '03:00',
      day_end: '12:00',
      arrival_time: '08:00',
      departure_time: '11:00',
    });
  });

  it('refuses to force a Trip flight window onto a different workspace calendar date', () => {
    expect(convertTripDayClocksToTimeZone(
      { day_start: '08:00', day_end: '17:00', arrival_time: '09:30', departure_time: '16:00' },
      '2026-12-05',
      'Pacific/Auckland',
      'UTC',
      '2026-12-05',
    )).toBeNull();
  });

  it('rejects malformed calendar labels and wall clocks', () => {
    expect(() => calendarDateOffset('05-12-2026', 1)).toThrow();
    expect(() => calendarDateOffset('2026-02-31', 1)).toThrow();
    expect(zonedDateTime('2026-12-05', '25:00', 'Europe/London')).toBeNull();
    expect(zonedDateTime('2026-02-31', '09:30', 'Europe/London')).toBeNull();
    // The UK clock jumps over 01:00–01:59 on this date.
    expect(zonedDateTime('2026-03-29', '01:30', 'Europe/London')).toBeNull();
  });
});
