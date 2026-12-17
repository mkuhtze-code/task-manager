import { describe, expect, it } from 'vitest';
import {
  buildDayDialPreview,
  dayDialEndMs,
  deriveDayDialModel,
  fittingRoomCandidates,
  jumpDayDialPreviewToEnd,
  nextFixedAfterNow,
  normaliseCategoryTotals,
  previewAtFraction,
  previewAtNowPlus,
  previewFixedSentence,
  previewRoomSentence,
  stepDayDialPreview,
  statusMessageForDial,
  type DayDialData,
} from '@/lib/today/dayDial';

const at = (hour: number, minute: number) => new Date(2026, 11, 17, hour, minute, 0, 0).getTime();
const NOW = at(13, 42);

function makeData(overrides: Partial<DayDialData> = {}): DayDialData {
  return {
    nowMs: NOW,
    workStart: '09:00',
    workEnd: '17:00',
    isWorkDay: true,
    committedMins: 33,
    workdayLeftMins: 198,
    taskMins: 20,
    fixedMins: 10,
    travelMins: 3,
    tasks: [
      { id: 'task-1', title: 'Order oak skirting', minutes: 12 },
      { id: 'task-2', title: 'Send quote', minutes: 8, inferred: true },
    ],
    fixedItems: [
      { id: 'meeting-1', recordId: 'meeting-1', title: 'Site visit', timeLabel: '15:00–15:45', editable: true },
    ],
    fixedCommitments: [
      { id: 'meeting-1', title: 'Site visit', startMs: at(15, 0), endMs: at(15, 45) },
    ],
    roomCandidates: [
      { id: 'candidate-1', title: 'Call plumber', minutes: 20 },
      { id: 'candidate-2', title: 'Price extension', minutes: 45 },
      { id: 'candidate-3', title: 'Collect tiles', minutes: 260 },
      { id: 'candidate-4', title: 'No estimate', minutes: 0 },
    ],
    fixedNote: null,
    travelLabel: 'Route 3m',
    hasRoute: false,
    ...overrides,
  };
}

describe('day dial model', () => {
  it('derives the available readout from real committed and workday-left minutes', () => {
    const model = deriveDayDialModel(makeData());
    expect(model.state).toBe('available');
    expect(model.committedMins).toBe(33);
    expect(model.workdayLeftMins).toBe(198);
    expect(model.roomMins).toBe(165);
    expect(model.overMins).toBe(0);
    expect(model.ratio).toBeCloseTo(33 / 198, 6);
    expect(model.percent).toBe(17);
    expect(model.categories).toEqual({ tasks: 20, fixed: 10, travel: 3 });
  });

  it('reports full when committed equals the workday left', () => {
    const model = deriveDayDialModel(makeData({ committedMins: 198, taskMins: 185 }));
    expect(model.state).toBe('full');
    expect(model.roomMins).toBe(0);
    expect(model.overMins).toBe(0);
    expect(model.ratio).toBe(1);
    expect(model.percent).toBe(100);
  });

  it('reports over and caps the arc at one full circle', () => {
    const model = deriveDayDialModel(makeData({ committedMins: 240, taskMins: 227 }));
    expect(model.state).toBe('over');
    expect(model.overMins).toBe(42);
    expect(model.roomMins).toBe(0);
    expect(model.ratio).toBe(1);
    expect(model.percent).toBe(100);
  });

  it('reports clear with zero committed work and no division by zero', () => {
    const model = deriveDayDialModel(makeData({ committedMins: 0, taskMins: 0, fixedMins: 0, travelMins: 0, fixedCommitments: [] }));
    expect(model.state).toBe('clear');
    expect(model.committedMins).toBe(0);
    expect(model.roomMins).toBe(198);
    expect(model.ratio).toBe(0);
    expect(model.percent).toBe(0);
  });

  it('treats a day off as outside, even when work is still open', () => {
    const model = deriveDayDialModel(makeData({ isWorkDay: false, committedMins: 300, workdayLeftMins: 0 }));
    expect(model.state).toBe('outside');
    expect(model.ratio).toBe(0);
    expect(model.roomMins).toBe(0);
    expect(model.overMins).toBe(0);
  });

  it('treats the end of a workday as ended, not over', () => {
    const model = deriveDayDialModel(makeData({ workdayLeftMins: 0, committedMins: 33 }));
    expect(model.state).toBe('ended');
    expect(model.ratio).toBe(0);
    expect(model.roomMins).toBe(0);
    expect(model.overMins).toBe(0);
  });

  it('rounds whole minutes once, so near-full work reads as full without a 0m overrun', () => {
    const model = deriveDayDialModel(makeData({ committedMins: 197.6, workdayLeftMins: 198, taskMins: 184.6 }));
    expect(model.state).toBe('full');
    expect(model.overMins).toBe(0);
    expect(model.roomMins).toBe(0);
  });

  it('normalises category totals so they add up to committed minutes', () => {
    const totals = normaliseCategoryTotals({ taskMins: 20.4, fixedMins: 10.4, travelMins: 2.4, committedMins: 33.4 });
    expect(totals.tasks + totals.fixed + totals.travel).toBe(33);
    expect(totals).toEqual({ tasks: 21, fixed: 10, travel: 2 });

    const lower = normaliseCategoryTotals({ taskMins: 20, fixedMins: 10, travelMins: 5, committedMins: 32 });
    expect(lower.tasks + lower.fixed + lower.travel).toBe(32);
  });

  it('keeps status copy plain for each state and only uses readLabel while available', () => {
    expect(statusMessageForDial(makeData(), deriveDayDialModel(makeData()), 'You have room for another task.')).toBe(
      'You have room for another task.',
    );
    expect(statusMessageForDial(makeData(), deriveDayDialModel(makeData()), null)).toBe(
      'Committed work still fits in the time that is left.',
    );
    const full = makeData({ committedMins: 198, taskMins: 185 });
    expect(statusMessageForDial(full, deriveDayDialModel(full), 'You have room for another task.')).toBe(
      'Committed work fills the rest of the workday. There is no room left.',
    );
    const over = makeData({ committedMins: 240, taskMins: 227 });
    expect(statusMessageForDial(over, deriveDayDialModel(over))).toBe(
      'More work is committed than the workday can hold. Move a task or shorten one.',
    );
    const clear = makeData({ committedMins: 0, taskMins: 0, fixedMins: 0, travelMins: 0 });
    expect(statusMessageForDial(clear, deriveDayDialModel(clear))).toBe(
      'No work is committed for the rest of the workday.',
    );
    const outside = makeData({ isWorkDay: false });
    expect(statusMessageForDial(outside, deriveDayDialModel(outside))).toBe(
      'Today is not a work day. No workday time is left.',
    );
    const ended = makeData({ workdayLeftMins: 0 });
    expect(statusMessageForDial(ended, deriveDayDialModel(ended))).toBe(
      'The workday has ended. 33m of work is still open.',
    );
    const endedClear = makeData({ workdayLeftMins: 0, committedMins: 0 });
    expect(statusMessageForDial(endedClear, deriveDayDialModel(endedClear))).toBe('The workday has ended.');
  });
});

describe('day dial preview', () => {
  it('maps a preview point to the real clock time and workday left', () => {
    const data = makeData();
    const preview = buildDayDialPreview(data, at(14, 30));
    expect(preview).toMatchObject({
      elapsedMins: 48,
      workdayLeftMins: 150,
      clockLabel: '14:30',
      atEnd: false,
      committedMins: 33,
      roomMins: 117,
    });
    expect(preview?.fixed?.kind).toBe('next');
    expect(previewFixedSentence(preview!)).toBe('Next fixed: Site visit, 15:00–15:45.');
    expect(previewRoomSentence(preview!)).toBe(
      'If the rest of the day starts at 14:30: 33m committed, 1h 57m room.',
    );
  });

  it('names a running fixed commitment until it ends', () => {
    const preview = buildDayDialPreview(makeData(), at(15, 10));
    expect(preview?.fixed?.kind).toBe('running');
    expect(previewFixedSentence(preview!)).toBe('Running: Site visit until 15:45.');
  });

  it('says when no fixed commitments are left', () => {
    const preview = buildDayDialPreview(makeData(), at(15, 50));
    expect(preview?.fixed).toBeNull();
    expect(previewFixedSentence(preview!)).toBe('No fixed commitments left today.');
  });

  it('clamps before now and after work end', () => {
    const data = makeData();
    const before = buildDayDialPreview(data, at(12, 0));
    expect(before?.clockLabel).toBe('13:42');
    expect(before?.elapsedMins).toBe(0);
    expect(before?.roomMins).toBe(165);

    const after = buildDayDialPreview(data, at(19, 0));
    expect(after?.atMs).toBe(dayDialEndMs(data));
    expect(after?.clockLabel).toBe('17:00');
    expect(after?.atEnd).toBe(true);
    expect(after?.workdayLeftMins).toBe(0);
    expect(after?.roomMins).toBe(-33);
    expect(after?.fixed).toBeNull();
  });

  it('reports over and zero-committed previews honestly', () => {
    const over = buildDayDialPreview(
      makeData({ committedMins: 180, taskMins: 167 }),
      at(16, 30),
    );
    expect(over?.roomMins).toBe(-150);
    expect(previewRoomSentence(over!)).toBe('If the rest of the day starts at 16:30: 3h committed, 2h 30m over.');

    const clear = buildDayDialPreview(
      makeData({ committedMins: 0, taskMins: 0, fixedMins: 0, travelMins: 0 }),
      at(14, 30),
    );
    expect(previewRoomSentence(clear!)).toBe(
      'If the rest of the day starts at 14:30: nothing committed, 2h 30m room.',
    );
  });

  it('steps in 5 and 15 minute moves and clamps at now and work end', () => {
    const data = makeData();
    expect(stepDayDialPreview(data, null, 5)).toBe(NOW + 5 * 60_000);
    expect(stepDayDialPreview(data, null, -5)).toBeNull();
    expect(stepDayDialPreview(data, NOW + 5 * 60_000, -5)).toBeNull();
    expect(stepDayDialPreview(data, null, 15)).toBe(NOW + 15 * 60_000);
    expect(stepDayDialPreview(data, NOW + 190 * 60_000, 15)).toBe(dayDialEndMs(data));
    expect(stepDayDialPreview(data, null, 500)).toBe(dayDialEndMs(data));
    expect(jumpDayDialPreviewToEnd(data)).toBe(dayDialEndMs(data));
  });

  it('maps ring fractions to minutes and treats the top as now', () => {
    const data = makeData();
    expect(previewAtFraction(data, 0)).toBeNull();
    expect(previewAtFraction(data, 0.5)).toBe(NOW + 99 * 60_000);
    expect(previewAtFraction(data, 1)).toBe(dayDialEndMs(data));
    expect(previewAtFraction(data, Number.NaN)).toBeNull();
    expect(previewAtNowPlus(data, 60)).toBe(NOW + 60 * 60_000);
    expect(previewAtNowPlus(data, 999)).toBe(dayDialEndMs(data));
  });

  it('picks the next real fixed commitment after now, not one already running', () => {
    const running = { id: 'running', title: 'Morning call', startMs: at(13, 30), endMs: at(14, 0) };
    const data = makeData({ fixedCommitments: [running, ...makeData().fixedCommitments] });
    expect(nextFixedAfterNow(data)?.id).toBe('meeting-1');
    const onlyRunning = makeData({ fixedCommitments: [running] });
    expect(nextFixedAfterNow(onlyRunning)).toBeNull();
  });

  it('disables preview when the day is outside or ended', () => {
    const outside = makeData({ isWorkDay: false });
    const ended = makeData({ workdayLeftMins: 0 });
    for (const data of [outside, ended]) {
      expect(buildDayDialPreview(data, at(14, 30))).toBeNull();
      expect(stepDayDialPreview(data, null, 5)).toBeNull();
      expect(jumpDayDialPreviewToEnd(data)).toBeNull();
      expect(nextFixedAfterNow(data)).toBeNull();
    }
  });
});

describe('room candidates', () => {
  it('lists only real uncommitted tasks that fit, in their existing order', () => {
    const fitting = fittingRoomCandidates(makeData(), 165);
    expect(fitting.map((task) => task.id)).toEqual(['candidate-1', 'candidate-2']);
  });

  it('does not claim a task fits when room is zero or the task has no time', () => {
    expect(fittingRoomCandidates(makeData(), 0)).toEqual([]);
    expect(fittingRoomCandidates(makeData(), 19)).toEqual([]);
  });
});
