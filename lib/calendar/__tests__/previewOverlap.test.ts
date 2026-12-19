import { describe, expect, it } from 'vitest';
import { buildDayLens, buildWeekLoads } from '@/lib/calendar/lens';

const DAY = '2026-03-02';
const NEXT = '2026-03-03';
const WORK_START = 8 * 60;
const WORK_END = 16 * 60;

function at(day: string, hour: number, minute = 0): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date, hour, minute, 0, 0);
}

describe('week and day preview overlap regressions', () => {
  it('drops a duplicate event row so it never appears twice', () => {
    const event = {
      id: 'call-1',
      title: 'Supplier call',
      start_at: at(DAY, 10).toISOString(),
      end_at: at(DAY, 11).toISOString(),
      all_day: false,
      location: null,
      status: 'confirmed',
    };
    const lens = buildDayLens({
      date: DAY,
      events: [event, { ...event }],
      workStartMins: WORK_START,
      workEndMins: WORK_END,
    });
    expect(lens.items).toHaveLength(1);
    expect(lens.blockedMins).toBe(60);
  });

  it('excludes a legacy Outlook mirror row once under the shared policy', () => {
    const lens = buildDayLens({
      date: DAY,
      events: [],
      meetings: [{
        id: 'outlook-only',
        text: 'Supplier call',
        start_time: at(DAY, 10).toISOString(),
        duration_mins: 60,
        source: 'outlook',
      }],
      workStartMins: WORK_START,
      workEndMins: WORK_END,
    });
    expect(lens.items).toHaveLength(0);
    expect(lens.excludedMirrorCount).toBe(1);
    expect(lens.blockedMins).toBe(0);
  });

  it('still hides an Outlook mirror when the provider event owns the same block', () => {
    const lens = buildDayLens({
      date: DAY,
      events: [{
        id: 'provider-1',
        title: 'Supplier call',
        start_at: at(DAY, 10).toISOString(),
        end_at: at(DAY, 11).toISOString(),
        all_day: false,
        location: null,
        status: 'confirmed',
      }],
      meetings: [{
        id: 'outlook-mirror',
        text: 'Supplier call',
        start_time: at(DAY, 10).toISOString(),
        duration_mins: 60,
        source: 'outlook',
      }],
      workStartMins: WORK_START,
      workEndMins: WORK_END,
    });
    expect(lens.items).toHaveLength(1);
    expect(lens.excludedMirrorCount).toBe(1);
    expect(lens.blockedMins).toBe(60);
  });

  it('keeps a recurring meeting on its own day only in the week preview', () => {
    const meeting = {
      id: 'tuesday-call',
      text: 'Tuesday call',
      start_time: at(NEXT, 9).toISOString(),
      duration_mins: 60,
      source: 'planned',
    };
    const loads = buildWeekLoads({
      dates: [DAY, NEXT],
      meetings: [meeting],
      events: [],
      workStartMins: WORK_START,
      workEndMins: WORK_END,
    });
    expect(loads[0].blockedMins).toBe(0);
    expect(loads[0].itemCount).toBe(0);
    expect(loads[1].blockedMins).toBe(60);
    expect(loads[1].itemCount).toBe(1);
  });
});
