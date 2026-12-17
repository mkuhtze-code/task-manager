import { fmtMins } from '@/lib/timeFormat';

/** Read-only model for the Day dial sheet. All values come from Today's real data. */

export type DayDialState = 'outside' | 'ended' | 'over' | 'full' | 'clear' | 'available';

export type DayDialTaskItem = {
  id: string;
  title: string;
  minutes: number;
  inferred?: boolean;
};

export type DayDialFixedItem = {
  id: string;
  recordId?: string;
  title: string;
  timeLabel: string;
  editable?: boolean;
  allDay?: boolean;
};

export type DayDialTimedCommitment = {
  id: string;
  title: string;
  startMs: number;
  endMs: number;
};

export type DayDialData = {
  nowMs: number;
  workStart: string;
  workEnd: string;
  isWorkDay: boolean;
  committedMins: number;
  workdayLeftMins: number;
  taskMins: number;
  fixedMins: number;
  travelMins: number;
  tasks: DayDialTaskItem[];
  fixedItems: DayDialFixedItem[];
  fixedCommitments: DayDialTimedCommitment[];
  roomCandidates: DayDialTaskItem[];
  fixedNote?: string | null;
  travelLabel?: string | null;
  hasRoute?: boolean;
};

export type DayDialCategoryTotals = {
  tasks: number;
  fixed: number;
  travel: number;
};

export type DayDialModel = {
  state: DayDialState;
  committedMins: number;
  workdayLeftMins: number;
  roomMins: number;
  overMins: number;
  ratio: number;
  percent: number;
  categories: DayDialCategoryTotals;
};

export type DayDialPreviewFixed =
  | { kind: 'running'; item: DayDialTimedCommitment }
  | { kind: 'next'; item: DayDialTimedCommitment }
  | null;

export type DayDialPreview = {
  atMs: number;
  /** True when the preview is at the end of the workday. */
  atEnd: boolean;
  elapsedMins: number;
  workdayLeftMins: number;
  clockLabel: string;
  committedMins: number;
  /** Room if the rest of the day started at this preview time. Negative means over. */
  roomMins: number;
  fixed: DayDialPreviewFixed;
};

export function wholeMinutes(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function fmtClock24(ms: number): string {
  if (!Number.isFinite(ms)) return '';
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function formatDialTimeLabel(startMs: number, endMs: number, allDay = false): string {
  if (allDay) return 'All day';
  const start = fmtClock24(startMs);
  const end = fmtClock24(endMs);
  if (!start || !end) return '';
  return `${start}–${end}`;
}

/**
 * Round the three real category totals so they add up to the rounded committed
 * total. Any one-minute rounding drift lands on the largest category.
 */
export function normaliseCategoryTotals(
  data: Pick<DayDialData, 'taskMins' | 'fixedMins' | 'travelMins' | 'committedMins'>,
): DayDialCategoryTotals {
  const committed = wholeMinutes(data.committedMins);
  const values = [wholeMinutes(data.taskMins), wholeMinutes(data.fixedMins), wholeMinutes(data.travelMins)];
  let diff = committed - (values[0] + values[1] + values[2]);
  if (diff !== 0) {
    if (diff > 0) {
      let target = 0;
      for (let i = 1; i < values.length; i += 1) {
        if (values[i] > values[target]) target = i;
      }
      values[target] += diff;
    } else {
      let remaining = -diff;
      const order = values
        .map((value, index) => ({ value, index }))
        .sort((a, b) => b.value - a.value || a.index - b.index);
      for (const entry of order) {
        if (remaining <= 0) break;
        const take = Math.min(values[entry.index], remaining);
        values[entry.index] -= take;
        remaining -= take;
      }
      diff = 0;
    }
  }
  return { tasks: values[0], fixed: values[1], travel: values[2] };
}

export function deriveDayDialModel(data: DayDialData): DayDialModel {
  const committedMins = wholeMinutes(data.committedMins);
  const workdayLeftMins = wholeMinutes(data.workdayLeftMins);
  let state: DayDialState;
  if (!data.isWorkDay) state = 'outside';
  else if (workdayLeftMins <= 0) state = 'ended';
  else if (committedMins > workdayLeftMins) state = 'over';
  else if (committedMins === workdayLeftMins) state = 'full';
  else if (committedMins === 0) state = 'clear';
  else state = 'available';

  const roomMins =
    state === 'available' || state === 'full' || state === 'clear'
      ? Math.max(workdayLeftMins - committedMins, 0)
      : 0;
  const overMins = state === 'over' ? committedMins - workdayLeftMins : 0;
  const ratio =
    state === 'outside' || state === 'ended' || workdayLeftMins <= 0
      ? 0
      : clamp(committedMins / workdayLeftMins, 0, 1);
  const percent = state === 'outside' || state === 'ended' ? 0 : Math.round(ratio * 100);

  return {
    state,
    committedMins,
    workdayLeftMins,
    roomMins,
    overMins,
    ratio,
    percent,
    categories: normaliseCategoryTotals(data),
  };
}

export function isPreviewEnabled(model: DayDialModel): boolean {
  return model.state !== 'outside' && model.state !== 'ended' && model.workdayLeftMins > 0;
}

export function dayDialEndMs(data: DayDialData): number {
  return data.nowMs + wholeMinutes(data.workdayLeftMins) * 60_000;
}

export function previewAtNowPlus(data: DayDialData, plusMins: number): number | null {
  const model = deriveDayDialModel(data);
  if (!isPreviewEnabled(model)) return null;
  const endMs = dayDialEndMs(data);
  const target = clamp(data.nowMs + Math.round(plusMins) * 60_000, data.nowMs, endMs);
  if (target <= data.nowMs) return null;
  const elapsedMins = Math.round((target - data.nowMs) / 60_000);
  return data.nowMs + clamp(elapsedMins, 1, model.workdayLeftMins) * 60_000;
}

export function previewAtFraction(data: DayDialData, fraction: number): number | null {
  const model = deriveDayDialModel(data);
  if (!isPreviewEnabled(model)) return null;
  if (!Number.isFinite(fraction)) return null;
  const elapsedMins = clamp(Math.round(clamp(fraction, 0, 1) * model.workdayLeftMins), 0, model.workdayLeftMins);
  if (elapsedMins <= 0) return null;
  return data.nowMs + elapsedMins * 60_000;
}

/** Move the preview by whole minutes. Returns null when it lands back on now (live view). */
export function stepDayDialPreview(
  data: DayDialData,
  currentMs: number | null,
  deltaMins: number,
): number | null {
  const model = deriveDayDialModel(data);
  if (!isPreviewEnabled(model)) return null;
  const base = currentMs == null ? data.nowMs : clamp(currentMs, data.nowMs, dayDialEndMs(data));
  const endMs = dayDialEndMs(data);
  const target = clamp(base + Math.round(deltaMins) * 60_000, data.nowMs, endMs);
  const elapsedMins = clamp(Math.round((target - data.nowMs) / 60_000), 0, model.workdayLeftMins);
  if (elapsedMins <= 0) return null;
  return data.nowMs + elapsedMins * 60_000;
}

export function jumpDayDialPreviewToEnd(data: DayDialData): number | null {
  const model = deriveDayDialModel(data);
  if (!isPreviewEnabled(model)) return null;
  return dayDialEndMs(data);
}

export function nextFixedAfterNow(data: DayDialData): DayDialTimedCommitment | null {
  const model = deriveDayDialModel(data);
  if (!isPreviewEnabled(model)) return null;
  const endMs = dayDialEndMs(data);
  return (
    data.fixedCommitments
      .filter((item) => Number.isFinite(item.startMs) && Number.isFinite(item.endMs) && item.endMs > item.startMs)
      .filter((item) => item.startMs > data.nowMs && item.startMs < endMs)
      .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs)[0] ?? null
  );
}

export function buildDayDialPreview(data: DayDialData, atMs: number | null): DayDialPreview | null {
  if (atMs == null) return null;
  const model = deriveDayDialModel(data);
  if (!isPreviewEnabled(model)) return null;

  const endMs = dayDialEndMs(data);
  const clamped = clamp(atMs, data.nowMs, endMs);
  const elapsedMins = clamp(Math.round((clamped - data.nowMs) / 60_000), 0, model.workdayLeftMins);
  const atMsRounded = data.nowMs + elapsedMins * 60_000;
  const atEnd = elapsedMins >= model.workdayLeftMins;
  const workdayLeftMins = Math.max(model.workdayLeftMins - elapsedMins, 0);
  const valid = data.fixedCommitments
    .filter((item) => Number.isFinite(item.startMs) && Number.isFinite(item.endMs) && item.endMs > item.startMs)
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

  let fixed: DayDialPreviewFixed = null;
  if (!atEnd) {
    const running = valid.find((item) => item.startMs <= atMsRounded && item.endMs > atMsRounded);
    if (running) {
      fixed = { kind: 'running', item: running };
    } else {
      const next = valid.find((item) => item.startMs > atMsRounded && item.startMs < endMs);
      if (next) fixed = { kind: 'next', item: next };
    }
  }

  return {
    atMs: atMsRounded,
    atEnd,
    elapsedMins,
    workdayLeftMins,
    clockLabel: fmtClock24(atMsRounded),
    committedMins: model.committedMins,
    roomMins: workdayLeftMins - model.committedMins,
    fixed,
  };
}

export function fittingRoomCandidates(data: DayDialData, roomMins: number): DayDialTaskItem[] {
  const room = wholeMinutes(roomMins);
  if (room <= 0) return [];
  return data.roomCandidates.filter((task) => {
    const minutes = wholeMinutes(task.minutes);
    return minutes > 0 && minutes <= room;
  });
}

export function statusMessageForDial(
  data: DayDialData,
  model: DayDialModel,
  readLabel?: string | null,
): string {
  switch (model.state) {
    case 'available':
      return readLabel?.trim() || 'Committed work still fits in the time that is left.';
    case 'clear':
      return 'No work is committed for the rest of the workday.';
    case 'full':
      return 'Committed work fills the rest of the workday. There is no room left.';
    case 'over':
      return 'More work is committed than the workday can hold. Move a task or shorten one.';
    case 'outside':
      return 'Today is not a work day. No workday time is left.';
    case 'ended':
      return model.committedMins > 0
        ? `The workday has ended. ${fmtMins(model.committedMins)} of work is still open.`
        : 'The workday has ended.';
  }
}

export function previewRoomSentence(preview: DayDialPreview): string {
  const start = `If the rest of the day starts at ${preview.clockLabel}:`;
  if (preview.committedMins === 0) {
    return `${start} nothing committed, ${fmtMins(preview.workdayLeftMins)} room.`;
  }
  if (preview.roomMins < 0) {
    return `${start} ${fmtMins(preview.committedMins)} committed, ${fmtMins(Math.abs(preview.roomMins))} over.`;
  }
  return `${start} ${fmtMins(preview.committedMins)} committed, ${fmtMins(preview.roomMins)} room.`;
}

export function previewFixedSentence(preview: DayDialPreview): string {
  if (preview.fixed?.kind === 'running') {
    return `Running: ${preview.fixed.item.title} until ${fmtClock24(preview.fixed.item.endMs)}.`;
  }
  if (preview.fixed?.kind === 'next') {
    return `Next fixed: ${preview.fixed.item.title}, ${fmtClock24(preview.fixed.item.startMs)}–${fmtClock24(preview.fixed.item.endMs)}.`;
  }
  return 'No fixed commitments left today.';
}

/** Safe fallback for isolated renders that do not pass Today's full dial data. */
export function makeFallbackDayDialData(input: {
  committedMins: number;
  workdayLeftMins: number;
  isWorkDay: boolean;
  nowMs?: number;
}): DayDialData {
  const nowMs = input.nowMs ?? Date.now();
  const left = wholeMinutes(input.workdayLeftMins);
  return {
    nowMs,
    workStart: '',
    workEnd: '',
    isWorkDay: input.isWorkDay,
    committedMins: input.committedMins,
    workdayLeftMins: left,
    taskMins: input.committedMins,
    fixedMins: 0,
    travelMins: 0,
    tasks: [],
    fixedItems: [],
    fixedCommitments: [],
    roomCandidates: [],
    fixedNote: null,
    travelLabel: null,
    hasRoute: false,
  };
}
