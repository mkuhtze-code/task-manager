import { describe, expect, it } from 'vitest';
import { clockInTimeZone, dateInTimeZone, zonedWallTimeToIso } from '@/lib/travel/travelTime';

describe('Travel timezone boundaries', () => {
  it('converts a local calendar day into the correct UTC interval', () => {
    expect(zonedWallTimeToIso('2026-12-05', '00:00:00', 'Pacific/Auckland')).toBe('2026-12-04T11:00:00.000Z');
    expect(zonedWallTimeToIso('2026-12-06', '00:00:00', 'Pacific/Auckland')).toBe('2026-12-05T11:00:00.000Z');
  });

  it('handles a 23-hour daylight-saving transition day without fixed 24-hour arithmetic', () => {
    const start = Date.parse(zonedWallTimeToIso('2026-09-27', '00:00:00', 'Pacific/Auckland'));
    const end = Date.parse(zonedWallTimeToIso('2026-09-28', '00:00:00', 'Pacific/Auckland'));
    expect((end - start) / 3_600_000).toBe(23);
  });

  it('returns a meeting clock in the configured workspace timezone', () => {
    expect(clockInTimeZone('2026-12-04T11:30:00.000Z', 'Pacific/Auckland')).toBe('00:30');
  });

  it('resolves the current calendar date in the workspace timezone', () => {
    expect(dateInTimeZone(new Date('2026-12-04T11:30:00.000Z'), 'Pacific/Auckland')).toBe('2026-12-05');
  });

  it('falls back safely for an invalid stored timezone', () => {
    expect(clockInTimeZone('2026-12-04T11:30:00.000Z', 'not/a-zone')).toBe('11:30');
  });
});
