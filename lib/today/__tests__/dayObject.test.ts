import { describe, expect, it } from 'vitest';
import { deriveDayObjectSegments, taskMinute } from '@/lib/today/dayObject';

function row(time: string | null, remainingForThis: number, id = time ?? 'flex') {
  return { task: { id, intended_time: time }, remainingForThis };
}

describe('Today day-object segmentation', () => {
  it('parses only valid 24-hour clock times', () => {
    expect(taskMinute('00:00')).toBe(0);
    expect(taskMinute('06:00')).toBe(360);
    expect(taskMinute('23:59')).toBe(1439);
    expect(taskMinute('24:00')).toBeNull();
    expect(taskMinute('9:60')).toBeNull();
    expect(taskMinute('9am')).toBeNull();
    expect(taskMinute(null)).toBeNull();
  });

  it('always ends the day with a Flexible segment, even when empty', () => {
    const segments = deriveDayObjectSegments([row('08:00', 20, 'timed')]);
    expect(segments.map((segment) => segment.id)).toEqual([
      'overnight', 'morning', 'midday', 'afternoon', 'evening', 'flexible',
    ]);
    expect(segments.at(-1)?.rows).toEqual([]);
  });

  it('places clock-time boundaries into the correct segment', () => {
    const segments = deriveDayObjectSegments([
      row('00:00', 5, 'overnight-start'),
      row('05:59', 10, 'overnight-end'),
      row('06:00', 20, 'morning-start'),
      row('11:59', 30, 'morning-end'),
      row('12:00', 40, 'midday-start'),
      row('15:00', 50, 'afternoon-start'),
      row('18:00', 60, 'evening-start'),
      row('23:59', 70, 'evening-end'),
      row('24:00', 80, 'invalid'),
      row(null, 90, 'untimed'),
    ]);
    expect(segments.map((segment) => [segment.id, segment.rows.map((item) => item.task.id)])).toEqual([
      ['overnight', ['overnight-start', 'overnight-end']],
      ['morning', ['morning-start', 'morning-end']],
      ['midday', ['midday-start']],
      ['afternoon', ['afternoon-start']],
      ['evening', ['evening-start', 'evening-end']],
      ['flexible', ['invalid', 'untimed']],
    ]);
  });

  it('weights segment load by planned remaining minutes, not row count', () => {
    const segments = deriveDayObjectSegments([
      row('08:00', 150, 'long'),
      row('10:00', 15, 'short'),
      row(null, 60, 'flex'),
    ]);
    expect(segments.find((segment) => segment.id === 'morning')?.loadMins).toBe(165);
    expect(segments.find((segment) => segment.id === 'flexible')?.loadMins).toBe(60);
  });

  it('does not report negative or non-finite remaining estimates as load', () => {
    expect(deriveDayObjectSegments([row('08:00', -5), row('09:00', Number.NaN)]).find((segment) => segment.id === 'morning')?.loadMins).toBe(0);
  });

  it('includes route legs in the structural load of their stop segment', () => {
    const base = row('10:00', 30, 'stop');
    const located = {
      ...base,
      isLocated: true,
      locatedIdx: 0,
      task: { ...base.task, drive_mins_to_next: 20 },
    };
    expect(deriveDayObjectSegments([located], [], 15).find((segment) => segment.id === 'morning')?.loadMins).toBe(65);
  });

  it('places timed commitments into the same segments and includes their duration in structural load', () => {
    const segments = deriveDayObjectSegments(
      [row('10:00', 30, 'task')],
      [
        { id: 'meeting', title: 'Review', start_at: '2026-11-04T10:30:00', end_at: '2026-11-04T11:15:00', all_day: false },
        { id: 'holiday', title: 'Holiday', start_at: '2026-11-04T00:00:00', end_at: '2026-11-04T23:59:00', all_day: true },
      ],
    );
    const morning = segments.find((segment) => segment.id === 'morning');
    expect(morning?.commitments.map((item) => item.id)).toEqual(['meeting']);
    expect(morning?.loadMins).toBe(75);
    expect(segments.find((segment) => segment.id === 'overnight')?.commitments).toEqual([]);
  });
});
