import { fmtMins } from '@/lib/timeFormat';

/** Read-only model for the Day dial sheet. All values come from Today's real data. */

export type DayDialState = 'outside' | 'ended' | 'over' | 'full' | 'clear' | 'available';

export type DayDialTaskItem = {
  id: string;
  title: string;
  minutes: number;
  inferred?: boolean;
  /** Real planned interval for this task when the day plan has placed it. */
  startMs?: number | null;
  endMs?: number | null;
  timeRole?: string | null;
  intendedTime?: string | null;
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
  kind?: string;
  recordId?: string;
  href?: string;
  editable?: boolean;
};

export type DayDialDriveBlock = {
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
  driveBlocks?: DayDialDriveBlock[];
  /** Work that is blocked until another task or trigger is done. */
  waiting?: DayDialWaitingItem[];
};

export type DayDialWaitingItem = {
  id: string;
  title: string;
  blockedBy: string | null;
  trigger: string | null;
};

export type DayDialSegmentKind = 'work' | 'meeting' | 'calendar' | 'travel' | 'drive' | 'free';

export type DayDialSegment = {
  id: string;
  kind: DayDialSegmentKind;
  label: string;
  /** Clipped interval inside the rest of the workday. */
  startMs: number;
  endMs: number;
  minutes: number;
  /** Real planned start before clipping to now. */
  realStartMs: number;
  running: boolean;
  startFraction: number;
  endFraction: number;
  taskId?: string;
  commitmentId?: string;
  recordId?: string;
  href?: string;
  editable?: boolean;
  timeRole?: string | null;
  intendedTime?: string | null;
};

export type DayDialSummary = {
  segments: DayDialSegment[];
  bookedMins: number;
  freeMins: number;
  next: DayDialSegment | null;
  offPlan: string | null;
  nowMs: number;
  endMs: number;
  /** Current time on the ring. The rest-of-day ring starts at the top. */
  nowFraction: number;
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

type RawDialInterval = {
  id: string;
  kind: Exclude<DayDialSegmentKind, 'free'>;
  label: string;
  startMs: number;
  endMs: number;
  realStartMs: number;
  taskId?: string;
  commitmentId?: string;
  recordId?: string;
  href?: string;
  editable?: boolean;
  timeRole?: string | null;
  intendedTime?: string | null;
};

function parseDialClock(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = value.trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function subtractIntervals(
  startMs: number,
  endMs: number,
  blocks: Array<{ startMs: number; endMs: number }>,
): Array<{ startMs: number; endMs: number }> {
  if (endMs <= startMs) return [];
  const sorted = blocks
    .filter((block) => block.endMs > startMs && block.startMs < endMs)
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  const pieces: Array<{ startMs: number; endMs: number }> = [];
  let cursor = startMs;
  for (const block of sorted) {
    if (block.startMs > cursor) pieces.push({ startMs: cursor, endMs: Math.min(block.startMs, endMs) });
    cursor = Math.max(cursor, block.endMs);
    if (cursor >= endMs) break;
  }
  if (cursor < endMs) pieces.push({ startMs: cursor, endMs });
  return pieces.filter((piece) => piece.endMs > piece.startMs);
}

function fixedKind(value: string | undefined): 'meeting' | 'calendar' | 'travel' | 'drive' {
  if (value === 'travel') return 'travel';
  if (value === 'drive') return 'drive';
  if (value === 'calendar') return 'calendar';
  return 'meeting';
}

/**
 * Build the real segments for the rest of the workday: booked work, fixed
 * meetings/calendar events, travel and drive blocks, plus exact free gaps.
 * Fixed blocks win overlaps; work that overlaps a fixed block is trimmed so
 * segments never overlap. The ring starts at now and ends at work end.
 */
export function deriveDayDialSegments(data: DayDialData): DayDialSegment[] {
  const model = deriveDayDialModel(data);
  if (!data.isWorkDay || model.workdayLeftMins <= 0) return [];
  const windowStart = data.nowMs;
  const windowEnd = dayDialEndMs(data);
  const windowMs = windowEnd - windowStart;
  if (!Number.isFinite(windowMs) || windowMs <= 0) return [];

  const rawFixed: RawDialInterval[] = [];
  for (const item of data.fixedCommitments ?? []) {
    if (!Number.isFinite(item.startMs) || !Number.isFinite(item.endMs) || item.endMs <= item.startMs) continue;
    const kind = fixedKind(item.kind);
    rawFixed.push({
      id: `${kind}-${item.id}`,
      kind,
      label: item.title || (kind === 'travel' ? 'Travel' : kind === 'drive' ? 'Drive' : 'Commitment'),
      startMs: item.startMs,
      endMs: item.endMs,
      realStartMs: item.startMs,
      commitmentId: item.id,
      recordId: item.recordId,
      href: item.href,
      editable: item.editable,
    });
  }
  for (const block of data.driveBlocks ?? []) {
    if (!Number.isFinite(block.startMs) || !Number.isFinite(block.endMs) || block.endMs <= block.startMs) continue;
    rawFixed.push({
      id: `drive-${block.id}`,
      kind: 'drive',
      label: block.title || 'Drive',
      startMs: block.startMs,
      endMs: block.endMs,
      realStartMs: block.startMs,
    });
  }

  // Keep fixed blocks chronological and trim any fixed-to-fixed overlap.
  const acceptedFixed: RawDialInterval[] = [];
  let lastFixedEnd = Number.NEGATIVE_INFINITY;
  for (const item of rawFixed.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs)) {
    const start = Math.max(item.startMs, lastFixedEnd);
    if (item.endMs <= start) continue;
    acceptedFixed.push({ ...item, startMs: start });
    lastFixedEnd = item.endMs;
  }

  const fixedBlocks = acceptedFixed.map((item) => ({ startMs: item.startMs, endMs: item.endMs }));
  const rawWork: RawDialInterval[] = [];
  for (const task of data.tasks ?? []) {
    const start = task.startMs;
    if (start == null || !Number.isFinite(start)) continue;
    const end = task.endMs != null && Number.isFinite(task.endMs)
      ? task.endMs
      : start + wholeMinutes(task.minutes) * 60_000;
    if (!Number.isFinite(end) || end <= start) continue;
    rawWork.push({
      id: `work-${task.id}`,
      kind: 'work',
      label: task.title || 'Task',
      startMs: start,
      endMs: end,
      realStartMs: start,
      taskId: task.id,
      timeRole: task.timeRole,
      intendedTime: task.intendedTime,
    });
  }

  const acceptedWork: RawDialInterval[] = [];
  for (const item of rawWork.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs)) {
    const fixedPieces = subtractIntervals(item.startMs, item.endMs, fixedBlocks);
    for (const piece of fixedPieces) {
      const occupied = [
        ...fixedBlocks,
        ...acceptedWork.map((work) => ({ startMs: work.startMs, endMs: work.endMs })),
      ];
      const freePieces = subtractIntervals(piece.startMs, piece.endMs, occupied);
      freePieces.forEach((freePiece, index) => {
        acceptedWork.push({
          ...item,
          id: fixedPieces.length > 1 || freePieces.length > 1
            ? `${item.id}-${acceptedWork.length + index + 1}`
            : item.id,
          startMs: freePiece.startMs,
          endMs: freePiece.endMs,
          realStartMs: item.realStartMs,
        });
      });
    }
  }

  const booked = [...acceptedFixed, ...acceptedWork]
    .map((item) => {
      const start = Math.max(item.startMs, windowStart);
      const end = Math.min(item.endMs, windowEnd);
      if (end <= start) return null;
      return {
        ...item,
        startMs: start,
        endMs: end,
        running: item.startMs <= windowStart && item.endMs > windowStart,
      };
    })
    .filter((item): item is RawDialInterval & { running: boolean } => item !== null)
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

  const toSegment = (
    item: {
      id: string;
      label: string;
      realStartMs: number;
      running?: boolean;
      taskId?: string;
      commitmentId?: string;
      recordId?: string;
      href?: string;
      editable?: boolean;
      timeRole?: string | null;
      intendedTime?: string | null;
    },
    kind: DayDialSegmentKind,
    startMs: number,
    endMs: number,
  ): DayDialSegment => ({
    id: item.id,
    kind,
    label: item.label,
    startMs,
    endMs,
    minutes: Math.round((endMs - startMs) / 60_000),
    realStartMs: item.realStartMs,
    running: Boolean(item.running),
    startFraction: clamp((startMs - windowStart) / windowMs, 0, 1),
    endFraction: clamp((endMs - windowStart) / windowMs, 0, 1),
    taskId: item.taskId,
    commitmentId: item.commitmentId,
    recordId: item.recordId,
    href: item.href,
    editable: item.editable,
    timeRole: item.timeRole,
    intendedTime: item.intendedTime,
  });

  const segments: DayDialSegment[] = [];
  let cursor = windowStart;
  let gapIndex = 0;
  for (const item of booked) {
    if (item.startMs > cursor) {
      segments.push(toSegment({
        id: `free-${gapIndex}`,
        label: 'Free',
        realStartMs: cursor,
      }, 'free', cursor, item.startMs));
      gapIndex += 1;
    }
    segments.push(toSegment(item, item.kind, item.startMs, item.endMs));
    cursor = Math.max(cursor, item.endMs);
  }
  if (cursor < windowEnd) {
    segments.push(toSegment({
      id: `free-${gapIndex}`,
      label: 'Free',
      realStartMs: cursor,
    }, 'free', cursor, windowEnd));
  }
  return segments;
}

/** All open tasks that are not already booked as a work segment. */
export function unbookedDialTasks(data: DayDialData, segments: DayDialSegment[]): DayDialTaskItem[] {
  const booked = new Set(
    segments.filter((segment) => segment.kind === 'work' && segment.taskId).map((segment) => segment.taskId!),
  );
  const seen = new Set<string>();
  const result: DayDialTaskItem[] = [];
  for (const task of [...(data.tasks ?? []), ...(data.roomCandidates ?? [])]) {
    if (seen.has(task.id) || booked.has(task.id)) continue;
    seen.add(task.id);
    if (wholeMinutes(task.minutes) > 0) result.push(task);
  }
  return result;
}

/** Tasks whose real duration fits inside this exact free gap. */
export function fittingGapTasks(
  data: DayDialData,
  gap: DayDialSegment,
  segments: DayDialSegment[] = deriveDayDialSegments(data),
): DayDialTaskItem[] {
  if (gap.kind !== 'free' || gap.minutes <= 0) return [];
  return unbookedDialTasks(data, segments).filter((task) => {
    const minutes = wholeMinutes(task.minutes);
    return minutes > 0 && minutes <= gap.minutes;
  });
}

export function nextDialBookedSegment(segments: DayDialSegment[], nowMs: number): DayDialSegment | null {
  return segments.find((segment) => segment.kind !== 'free' && segment.endMs > nowMs) ?? null;
}

/**
 * One short, true line when the day is off plan. It only fires on a real
 * conflict in the plan data and always names the item involved.
 */
export function deriveDayDialOffPlan(
  data: DayDialData,
  model: DayDialModel = deriveDayDialModel(data),
  segments: DayDialSegment[] = deriveDayDialSegments(data),
): string | null {
  const nowMs = data.nowMs;
  const endMs = dayDialEndMs(data);
  const fixed = (data.fixedCommitments ?? [])
    .filter((item) => Number.isFinite(item.startMs) && Number.isFinite(item.endMs) && item.endMs > item.startMs)
    .map((item) => ({ ...item, kind: fixedKind(item.kind) }))
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  const plannedTasks = (data.tasks ?? [])
    .filter((task) => task.startMs != null && Number.isFinite(task.startMs))
    .map((task) => ({
      ...task,
      startMs: task.startMs!,
      endMs: task.endMs != null && Number.isFinite(task.endMs)
        ? task.endMs
        : task.startMs! + wholeMinutes(task.minutes) * 60_000,
    }))
    .filter((task) => Number.isFinite(task.endMs) && task.endMs > task.startMs)
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

  for (const task of plannedTasks) {
    if (task.endMs <= nowMs) continue;
    const conflict = fixed.find((item) =>
      item.startMs >= task.startMs && item.startMs < task.endMs && item.endMs > nowMs
    );
    if (conflict) return `${task.title} runs past ${conflict.title}.`;
    if (task.endMs > endMs) return `${task.title} runs past the end of the workday.`;
  }

  for (const task of plannedTasks) {
    if (task.timeRole !== 'deadline' || task.endMs <= nowMs) continue;
    const intended = parseDialClock(task.intendedTime);
    if (intended == null) continue;
    const dayStart = new Date(nowMs);
    dayStart.setHours(0, 0, 0, 0);
    const landedAfter = fixed.find((item) => {
      if (item.startMs < dayStart.getTime() || item.endMs > task.startMs || item.endMs <= nowMs) return false;
      const startMinute = new Date(item.startMs).getHours() * 60 + new Date(item.startMs).getMinutes();
      return startMinute > intended;
    });
    if (landedAfter) return `${task.title} now lands after ${landedAfter.title}.`;
  }

  const dayStart = new Date(nowMs);
  dayStart.setHours(0, 0, 0, 0);
  const afternoonStart = dayStart.getTime() + 12 * 60 * 60_000;
  const afternoonEnd = dayStart.getTime() + 17 * 60 * 60_000;
  for (const item of fixed) {
    if (item.kind === 'travel' || item.kind === 'drive' || item.endMs <= nowMs) continue;
    const overlap = Math.min(item.endMs, afternoonEnd) - Math.max(item.startMs, afternoonStart);
    if (overlap >= 120 * 60_000) {
      return `${item.title} takes ${fmtMins(Math.round(overlap / 60_000))} of the afternoon.`;
    }
  }

  const gaps = segments.filter((segment) => segment.kind === 'free');
  if (gaps.length > 0) {
    const candidates = unbookedDialTasks(data, segments);
    if (candidates.length > 0) {
      const largestGap = Math.max(...gaps.map((gap) => gap.minutes));
      if (candidates.every((task) => wholeMinutes(task.minutes) > largestGap)) {
        const shortest = [...candidates].sort((a, b) => wholeMinutes(a.minutes) - wholeMinutes(b.minutes))[0];
        return `No free gap fits ${shortest.title}.`;
      }
    }
  }

  if (model.state === 'over') {
    const booked = new Set(
      segments.filter((segment) => segment.kind === 'work' && segment.taskId).map((segment) => segment.taskId!),
    );
    const unplaced = plannedTasks
      .filter((task) => !booked.has(task.id))
      .sort((a, b) => wholeMinutes(b.minutes) - wholeMinutes(a.minutes))[0];
    if (unplaced) return `No room left today for ${unplaced.title}.`;
  }
  return null;
}

export function deriveDayDialSummary(data: DayDialData): DayDialSummary {
  const segments = deriveDayDialSegments(data);
  const bookedMins = segments
    .filter((segment) => segment.kind !== 'free')
    .reduce((total, segment) => total + segment.minutes, 0);
  const freeMins = segments
    .filter((segment) => segment.kind === 'free')
    .reduce((total, segment) => total + segment.minutes, 0);
  const model = deriveDayDialModel(data);
  return {
    segments,
    bookedMins,
    freeMins,
    next: nextDialBookedSegment(segments, data.nowMs),
    offPlan: deriveDayDialOffPlan(data, model, segments),
    nowMs: data.nowMs,
    endMs: dayDialEndMs(data),
    nowFraction: 0,
  };
}
