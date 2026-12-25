import { describe, expect, it } from 'vitest';
import {
  addMonths,
  blockGeometry,
  clipToDay,
  clockLabel,
  dateKey,
  gridDays,
  hourLabel,
  layoutOverlaps,
  shiftView,
  snapMove,
  startOfWeek,
  timelineWindow,
  viewLabel,
  viewRange,
} from '@/lib/calendar/grid';

const at = (year: number, month: number, day: number, hour = 0, minute = 0) =>
  new Date(year, month - 1, day, hour, minute);

describe('Calendar grid — dates', () => {
  it('starts a week on Monday', () => {
    // 4 March 2026 is a Wednesday; 8 March is a Sunday.
    expect(dateKey(startOfWeek(at(2026, 3, 4)))).toBe('2026-03-02');
    expect(dateKey(startOfWeek(at(2026, 3, 8)))).toBe('2026-03-02');
    expect(dateKey(startOfWeek(at(2026, 3, 2)))).toBe('2026-03-02');
  });

  it('draws whole weeks for a month, and marks the borrowed days', () => {
    // March 2026 starts on a Sunday, so the grid borrows from February and April.
    const days = gridDays('month', at(2026, 3, 15), at(2026, 3, 2));
    expect(days).toHaveLength(42);
    expect(days[0].key).toBe('2026-02-23');
    expect(days[0].inMonth).toBe(false);
    expect(days[days.length - 1].key).toBe('2026-04-05');
    expect(days.filter((day) => day.inMonth)).toHaveLength(31);
    expect(days.filter((day) => day.key === '2026-03-02')[0].isToday).toBe(true);
  });

  it('uses five rows when the month fits them', () => {
    // February 2026 starts on a Sunday and ends on a Saturday.
    const days = gridDays('month', at(2026, 2, 10));
    expect(days).toHaveLength(35);
    expect(days.filter((day) => day.inMonth)).toHaveLength(28);
  });

  it('draws one day and seven days for the shorter views', () => {
    expect(gridDays('day', at(2026, 3, 2)).map((day) => day.key)).toEqual(['2026-03-02']);
    expect(gridDays('week', at(2026, 3, 4)).map((day) => day.key)).toEqual([
      '2026-03-02',
      '2026-03-03',
      '2026-03-04',
      '2026-03-05',
      '2026-03-06',
      '2026-03-07',
      '2026-03-08',
    ]);
  });

  it('ends the visible range at the next boundary, exclusive', () => {
    expect(dateKey(viewRange('week', at(2026, 3, 4)).start)).toBe('2026-03-02');
    expect(dateKey(viewRange('week', at(2026, 3, 4)).end)).toBe('2026-03-09');
    expect(dateKey(viewRange('month', at(2026, 3, 15)).start)).toBe('2026-03-01');
    expect(dateKey(viewRange('month', at(2026, 3, 15)).end)).toBe('2026-04-01');
  });

  it('steps by the period and clamps a month end', () => {
    expect(dateKey(shiftView('day', at(2026, 3, 2), -1))).toBe('2026-03-01');
    expect(dateKey(shiftView('week', at(2026, 3, 2), 1))).toBe('2026-03-09');
    expect(dateKey(shiftView('month', at(2026, 1, 31), 1))).toBe('2026-02-28');
    expect(dateKey(shiftView('month', at(2026, 12, 31), 1))).toBe('2027-01-31');
    expect(dateKey(addMonths(at(2024, 1, 31), 1))).toBe('2024-02-29');
  });

  it('names the period it shows', () => {
    expect(viewLabel('day', at(2026, 3, 2))).toContain('Monday');
    expect(viewLabel('week', at(2026, 3, 4))).toBe('2–8 Mar 2026');
    expect(viewLabel('week', at(2026, 4, 30))).toBe('27 Apr – 3 May 2026');
    expect(viewLabel('week', at(2025, 12, 31))).toBe('29 Dec 2025 – 4 Jan 2026');
    expect(viewLabel('month', at(2026, 3, 15))).toBe('March 2026');
  });
});

describe('Calendar grid — blocks on a day', () => {
  it('clips a block to the day it is drawn on', () => {
    expect(clipToDay(at(2026, 3, 2, 9, 30), at(2026, 3, 2, 10, 15), at(2026, 3, 2))).toEqual({
      startMins: 570,
      endMins: 615,
    });
    expect(clipToDay(at(2026, 3, 1, 23), at(2026, 3, 2, 1), at(2026, 3, 2))).toEqual({
      startMins: 0,
      endMins: 60,
    });
    expect(clipToDay(at(2026, 3, 1, 22), at(2026, 3, 3, 2), at(2026, 3, 2))).toEqual({
      startMins: 0,
      endMins: 1440,
    });
    expect(clipToDay(at(2026, 3, 3, 9), at(2026, 3, 3, 10), at(2026, 3, 2))).toBeNull();
  });

  it('draws the work window, widened for blocks outside it', () => {
    expect(timelineWindow([], 8 * 60, 16 * 60)).toEqual({
      startMins: 480,
      endMins: 960,
      hours: 8,
    });

    const early = timelineWindow([{ startMins: 390, endMins: 450 }], 480, 960);
    expect(early.startMins).toBe(360);

    const late = timelineWindow([{ startMins: 1320, endMins: 1440 }], 480, 960);
    expect(late.endMins).toBe(1440);
    expect(late.hours).toBe(16);

    // An all-day block must not stretch the axis; its own band holds it.
    const allDay = timelineWindow([{ startMins: 0, endMins: 1440, allDay: true }], 480, 960);
    expect(allDay).toEqual({ startMins: 480, endMins: 960, hours: 8 });
  });

  it('keeps touching blocks full width and splits real overlaps', () => {
    const touching = layoutOverlaps([
      { startMins: 540, endMins: 600 },
      { startMins: 600, endMins: 660 },
    ]);
    expect(touching.map((placement) => placement.columns)).toEqual([1, 1]);

    const overlap = layoutOverlaps([
      { startMins: 600, endMins: 660 },
      { startMins: 630, endMins: 690 },
    ]);
    expect(overlap.map((placement) => placement.column)).toEqual([0, 1]);
    expect(overlap.map((placement) => placement.columns)).toEqual([2, 2]);

    const separate = layoutOverlaps([
      { startMins: 540, endMins: 600 },
      { startMins: 570, endMins: 630 },
      { startMins: 660, endMins: 720 },
    ]);
    expect(separate[2].columns).toBe(1);
    expect(separate[2].column).toBe(0);
  });

  it('uses a third column when a block spans two existing ones', () => {
    const placements = layoutOverlaps([
      { startMins: 540, endMins: 720 },
      { startMins: 570, endMins: 600 },
      { startMins: 585, endMins: 660 },
    ]);
    expect(placements.map((placement) => placement.column)).toEqual([0, 1, 2]);
    expect(placements.map((placement) => placement.columns)).toEqual([3, 3, 3]);
  });

  it('places a block by its share of the drawn hours', () => {
    const window = { startMins: 480, endMins: 960, hours: 8 };
    const geometry = blockGeometry(
      { item: { startMins: 540, endMins: 600 }, startMins: 540, endMins: 600, column: 0, columns: 1 },
      window
    );
    expect(geometry.top).toBe('12.5%');
    expect(geometry.height).toBe('12.5%');
    expect(geometry.left).toBe('calc(0% + 3px)');
    expect(geometry.width).toBe('calc(100% - 6px)');

    const split = blockGeometry(
      { item: { startMins: 540, endMins: 600 }, startMins: 540, endMins: 600, column: 1, columns: 2 },
      window
    );
    expect(split.left).toBe('calc(50% + 3px)');
    expect(split.width).toBe('calc(50% - 6px)');
  });

  it('snaps a move to a quarter hour and keeps it in the drawn window', () => {
    const window = { startMins: 480, endMins: 960, hours: 8 };

    expect(snapMove(600, 16, 60, window)).toBe(615);
    expect(snapMove(600, -20, 60, window)).toBe(585);
    // A block cannot start before the axis or end past it.
    expect(snapMove(600, -600, 60, window)).toBe(480);
    expect(snapMove(900, 120, 60, window)).toBe(900);
    // The whole block must fit, so a two-hour block stops at 2p.
    expect(snapMove(780, 120, 120, window)).toBe(840);
  });

  it('labels clock minutes the way the rows read them', () => {
    expect(clockLabel(at(2026, 3, 2, 13, 5))).toBe('1:05p');
    expect(clockLabel(at(2026, 3, 2, 0, 0))).toBe('12:00a');
    expect(clockLabel(at(2026, 3, 2, 12, 30))).toBe('12:30p');
    expect(hourLabel(8)).toBe('8 AM');
    expect(hourLabel(12)).toBe('12 PM');
    expect(hourLabel(0)).toBe('12 AM');
    expect(hourLabel(23)).toBe('11 PM');
  });
});
