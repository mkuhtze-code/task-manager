import { describe, expect, it } from 'vitest';
import { parseClockText, to24Hour } from '@/lib/timeFormat';
import { parseThought } from '@/lib/unifiedInput/parse';
import { fmtMeetingWindow, parseTimeInput } from '@/lib/meetingUtils';

describe('clock meridiem table', () => {
  it.each([
    [1, 'am', 1], [2, 'am', 2], [3, 'am', 3], [4, 'am', 4], [5, 'am', 5], [6, 'am', 6],
    [7, 'am', 7], [8, 'am', 8], [9, 'am', 9], [10, 'am', 10], [11, 'am', 11], [12, 'am', 0],
    [1, 'pm', 13], [2, 'pm', 14], [3, 'pm', 15], [4, 'pm', 16], [5, 'pm', 17], [6, 'pm', 18],
    [7, 'pm', 19], [8, 'pm', 20], [9, 'pm', 21], [10, 'pm', 22], [11, 'pm', 23], [12, 'pm', 12],
  ] as const)('%i%s maps to hour %i', (hour, meridiem, expected) => {
    expect(to24Hour(hour, meridiem)).toBe(expected);
    expect(parseClockText(`${hour}${meridiem}`)?.hour).toBe(expected);
    expect(parseClockText(`${hour} ${meridiem}`)?.hour).toBe(expected);
    expect(parseClockText(`${hour}:30${meridiem}`)?.hour).toBe(expected);
    expect(parseClockText(`${hour}:30 ${meridiem}`)?.label).toBe(
      `${String(expected).padStart(2, '0')}:30`,
    );
  });

  it('handles explicit clock formats and noon/midnight', () => {
    expect(parseClockText('2pm')).toMatchObject({ hour: 14, minute: 0, label: '14:00' });
    expect(parseClockText('2 pm')).toMatchObject({ hour: 14, minute: 0 });
    expect(parseClockText('2:30pm')).toMatchObject({ hour: 14, minute: 30, label: '14:30' });
    expect(parseClockText('14:00')).toMatchObject({ hour: 14, minute: 0, label: '14:00' });
    expect(parseClockText('12am')).toMatchObject({ hour: 0, minute: 0, label: '00:00' });
    expect(parseClockText('12pm')).toMatchObject({ hour: 12, minute: 0, label: '12:00' });
    expect(parseClockText('noon')).toMatchObject({ hour: 12, minute: 0, label: '12:00' });
    expect(parseClockText('midnight')).toMatchObject({ hour: 0, minute: 0, label: '00:00' });
    expect(parseClockText('2')).toBeNull();
    expect(parseClockText('13pm')).toBeNull();
    expect(parseTimeInput('2:30pm')).toMatchObject({ hour: 14, minute: 30 });
    expect(parseTimeInput('14:00')).toMatchObject({ hour: 14, minute: 0 });
  });
});

describe('capture and commitment clock parsing', () => {
  it('parses the reported check-in title to 2pm on the right day', () => {
    const parsed = parseThought(
      'Check in to hotel at 2pm tomorrow for the fiji trip',
      '2026-12-18',
    );
    expect(parsed.time).toMatchObject({ hour: 14, minute: 0, label: '14:00' });
    expect(parsed.date).toBe('2026-12-19');
  });

  it('parses noon and midnight in capture text', () => {
    expect(parseThought('Lunch at noon tomorrow', '2026-12-17').time).toMatchObject({ hour: 12, minute: 0 });
    expect(parseThought('Leave at midnight tomorrow', '2026-12-17').time).toMatchObject({ hour: 0, minute: 0 });
  });

  it('keeps a 2pm booking end at 2:30pm, not 2:30am', () => {
    const start = new Date(2026, 11, 19, 14, 0, 0).toISOString();
    expect(fmtMeetingWindow(start, 30)).toMatch(/Sat.*Dec.*19.*2p → 2:30p/);
  });
});
