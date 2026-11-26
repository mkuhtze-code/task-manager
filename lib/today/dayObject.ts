import type { LiveDayPlan } from '@/lib/thinking/v3/liveDay';

export const DAY_SEGMENTS = [
  { id: 'overnight', label: 'Overnight', range: [0, 360] as const },
  { id: 'morning', label: 'Morning', range: [360, 720] as const },
  { id: 'midday', label: 'Midday', range: [720, 900] as const },
  { id: 'afternoon', label: 'Afternoon', range: [900, 1080] as const },
  { id: 'evening', label: 'Evening', range: [1080, 1440] as const },
];

export type DayObjectRow = {
  task: {
    id: string;
    intended_time: string | null;
    drive_mins_to_next?: number;
    time_role?: string | null;
    trigger_condition?: string | null;
    estimate_mins?: number;
  };
  remainingForThis: number;
  isLocated?: boolean;
  locatedIdx?: number;
};

export type DayObjectCommitment = {
  id: string;
  title: string;
  start_at: string;
  end_at: string;
  all_day: boolean;
  href?: string;
  kind?: 'meeting' | 'calendar';
  jobLabel?: string | null;
};

export type DayObjectSegment<T extends DayObjectRow = DayObjectRow, C extends DayObjectCommitment = DayObjectCommitment> = {
  id: string;
  label: string;
  range: readonly [number, number];
  rows: T[];
  commitments: C[];
  loadMins: number;
};

/** A long, untimed event is a day anchor, not an unplaced flexible task. */
export function isDayAnchorWorkRow<T extends DayObjectRow>(row: T): boolean {
  return row.task.time_role === 'event' &&
    taskMinute(row.task.intended_time) === null &&
    typeof row.task.estimate_mins === 'number' &&
    row.task.estimate_mins >= 240;
}

export function taskMinute(value: unknown): number | null {
  if (typeof value !== 'string' || !/^[0-9]{1,2}:[0-9]{2}$/.test(value)) return null;
  const [hour, minute] = value.split(':').map(Number);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
}

function plannedLoad<T extends DayObjectRow>(items: T[], plan?: LiveDayPlan): number {
  return items.reduce((total, row) => {
    if (row.task.time_role === 'conditional') return total;
    const engineMins = plan?.byId[row.task.id]?.estimatedRemainingMins;
    const minutes = typeof engineMins === 'number' ? engineMins : row.remainingForThis;
    return total + (Number.isFinite(minutes) ? Math.max(0, minutes) : 0);
  }, 0);
}

export function commitmentMinute(value: string): number | null {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.getHours() * 60 + date.getMinutes();
}

export function commitmentDurationMins(commitment: DayObjectCommitment): number {
  if (commitment.all_day) return 0;
  const minutes = Math.round((new Date(commitment.end_at).getTime() - new Date(commitment.start_at).getTime()) / 60000);
  return Number.isFinite(minutes) ? Math.max(0, minutes) : 0;
}

function travelLoad<T extends DayObjectRow>(items: T[], driveFromBaseMins: number): number {
  const located = items.filter((row) => row.isLocated && row.task.time_role !== 'conditional');
  const baseDrive = located.some((row) => row.locatedIdx === 0) && Number.isFinite(driveFromBaseMins)
    ? Math.max(0, driveFromBaseMins)
    : 0;
  return baseDrive + located.reduce((total, row) => {
    const mins = row.task.drive_mins_to_next ?? 0;
    return total + (Number.isFinite(mins) ? Math.max(0, mins) : 0);
  }, 0);
}

function projectedMinute<T extends DayObjectRow>(row: T, plan?: LiveDayPlan): number | null {
  if (row.task.time_role === 'conditional' || !plan || !plan.fitsIds.includes(row.task.id)) return null;
  const ms = plan.byId[row.task.id]?.projectedStartMs;
  if (ms == null || !Number.isFinite(ms)) return null;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date.getHours() * 60 + date.getMinutes();
}
function rowMinute<T extends DayObjectRow>(row: T, plan?: LiveDayPlan): number | null {
  if (row.task.time_role === 'conditional') return null;
  return taskMinute(row.task.intended_time) ?? projectedMinute(row, plan);
}
function disposition<T extends DayObjectRow, C extends DayObjectCommitment>(
  id: string, label: string, rows: T[], drive: number, plan?: LiveDayPlan,
): DayObjectSegment<T, C> | null {
  return rows.length ? { id, label, range: [0, 0], rows, commitments: [],
    loadMins: plannedLoad(rows, plan) + travelLoad(rows, drive) } : null;
}
export function deriveDayObjectSegments<
  T extends DayObjectRow,
  C extends DayObjectCommitment = DayObjectCommitment,
>(
  rows: T[], commitments: C[] = [], driveFromBaseMins = 0, plan?: LiveDayPlan,
): DayObjectSegment<T, C>[] {
  const segments: DayObjectSegment<T, C>[] = DAY_SEGMENTS.map((segment) => {
    const items = rows.filter((row) => {
      const minute = rowMinute(row, plan);
      return minute !== null && minute >= segment.range[0] && minute < segment.range[1];
    });
    const fixedItems = commitments.filter((commitment) => {
      if (commitment.all_day) return false;
      const minute = commitmentMinute(commitment.start_at);
      return minute !== null && minute >= segment.range[0] && minute < segment.range[1];
    });
    return { ...segment, rows: items, commitments: fixedItems,
      loadMins: plannedLoad(items, plan) + travelLoad(items, driveFromBaseMins) + fixedItems.reduce((total, c) => total + commitmentDurationMins(c), 0) };
  });
  const unplaced = rows.filter((row) =>
    row.task.time_role === 'conditional' ||
    (taskMinute(row.task.intended_time) === null && projectedMinute(row, plan) === null)
  );
  const carry = unplaced.filter((row) => plan?.sequence.carryIds.includes(row.task.id) || plan?.byId[row.task.id]?.fit === 'carry_safe');
  const carryIds = new Set(carry.map((row) => row.task.id));
  const rest = unplaced.filter((row) => !carryIds.has(row.task.id));
  const later = rest.filter((row) => plan?.byId[row.task.id]?.fit === 'poor');
  const laterIds = new Set(later.map((row) => row.task.id));
  const restAfterLater = rest.filter((row) => !laterIds.has(row.task.id));
  const blocked = restAfterLater.filter((row) => plan?.byId[row.task.id]?.fit === 'blocked');
  const blockedIds = new Set(blocked.map((row) => row.task.id));
  const needsPlacement = restAfterLater.filter((row) => !blockedIds.has(row.task.id));
  const extra = [
    disposition<T, C>('carry', 'Can move', carry, driveFromBaseMins, plan),
    disposition<T, C>('later', 'Likely later', later, driveFromBaseMins, plan),
    disposition<T, C>('blocked', 'Blocked', blocked, driveFromBaseMins, plan),
    disposition<T, C>('unplaced', 'Needs placement', needsPlacement, driveFromBaseMins, plan),
  ].filter((item): item is DayObjectSegment<T, C> => item !== null);
  return [...segments, ...extra];
}
