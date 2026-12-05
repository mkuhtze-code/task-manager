import { describe, expect, it } from 'vitest';
import { deriveTravelDayCommitments } from '@/lib/today/travelDayCommitments';
import { deriveDayObjectSegments } from '@/lib/today/dayObject';

describe('Trip-local Travel commitments in Today', () => {
  it('places a fixed stop at its saved Trip-local instant', () => {
    const result = deriveTravelDayCommitments(
      [{
        id: 'stop-1',
        text: 'Supplier visit',
        status: 'pending',
        estimate_mins: 60,
        fixed_time: '09:30',
        time_type: 'fixed',
        presence: 'duration',
      }],
      '2026-12-05',
      'trip-1',
      { timeZone: 'Pacific/Auckland' },
    );

    expect(result.display[0].start_at).toBe('2026-12-04T20:30:00.000Z');
    expect(result.display[0]).toMatchObject({ calendarDate: '2026-12-05', localStartMinute: 570, localEndMinute: 630, timeLabel: '09:30' });
    expect(result.display[0].end_at).toBe('2026-12-04T21:30:00.000Z');
    expect(result.planning[0].start.toISOString()).toBe('2026-12-04T20:30:00.000Z');
  });

  it('anchors flexible stops at noon in the Trip timezone without treating them as fixed capacity', () => {
    const result = deriveTravelDayCommitments(
      [{ id: 'stop-2', text: 'Flexible site visit', status: 'pending', time_type: 'flexible' }],
      '2026-12-05',
      'trip-1',
      { timeZone: 'Pacific/Auckland' },
    );

    expect(result.display[0].start_at).toBe('2026-12-04T23:00:00.000Z');
    expect(result.display[0].scheduled).toBe(false);
    expect(result.display[0]).toMatchObject({ calendarDate: '2026-12-05', localStartMinute: 720, localEndMinute: 720, timeLabel: 'Flexible' });
    expect(result.planning).toHaveLength(0);
  });

  it('places Travel rows by Trip-local wall clock, not the browser clock', () => {
    const projected = deriveTravelDayCommitments(
      [{
        id: 'stop-3',
        text: 'Early supplier meeting',
        status: 'pending',
        estimate_mins: 45,
        fixed_time: '09:30',
        time_type: 'fixed',
        presence: 'duration',
      }],
      '2026-12-05',
      'trip-1',
      { timeZone: 'Pacific/Auckland' },
    );
    const segments = deriveDayObjectSegments([], projected.display, 0, undefined, '2026-12-05');
    const morning = segments.find((segment) => segment.id === 'morning');

    expect(morning?.commitments.map((item) => item.title)).toEqual(['Early supplier meeting']);
    expect(morning?.loadMins).toBe(45);
    const previousDay = deriveDayObjectSegments([], projected.display, 0, undefined, '2026-12-04');
    expect(previousDay.flatMap((segment) => segment.commitments)).toHaveLength(0);
  });

  it('keeps a flexible Travel stop visible without inventing a fixed duration', () => {
    const projected = deriveTravelDayCommitments(
      [{ id: 'stop-4', text: 'Flexible visit', status: 'pending', time_type: 'flexible' }],
      '2026-12-05',
      'trip-1',
      { timeZone: 'Pacific/Auckland' },
    );
    const segments = deriveDayObjectSegments([], projected.display, 0, undefined, '2026-12-05');
    const midday = segments.find((segment) => segment.id === 'midday');

    expect(midday?.commitments[0]).toMatchObject({ title: 'Flexible visit', timeLabel: 'Flexible' });
    expect(midday?.loadMins).toBe(0);
  });
});
