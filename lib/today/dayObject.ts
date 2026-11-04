export const DAY_SEGMENTS = [
  { id: 'overnight', label: 'Overnight', range: [0, 360] as const },
  { id: 'morning', label: 'Morning', range: [360, 720] as const },
  { id: 'midday', label: 'Midday', range: [720, 900] as const },
  { id: 'afternoon', label: 'Afternoon', range: [900, 1080] as const },
  { id: 'evening', label: 'Evening', range: [1080, 1440] as const },
];

export type DayObjectRow = {
  task: { intended_time: string | null; drive_mins_to_next?: number };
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

export function taskMinute(value: unknown): number | null {
  if (typeof value !== 'string' || !/^[0-9]{1,2}:[0-9]{2}$/.test(value)) return null;
  const [hour, minute] = value.split(':').map(Number);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
}

function plannedLoad<T extends DayObjectRow>(items: T[]): number {
  return items.reduce((total, row) => total + (Number.isFinite(row.remainingForThis) ? Math.max(0, row.remainingForThis) : 0), 0);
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
  const located = items.filter((row) => row.isLocated);
  const baseDrive = located.some((row) => row.locatedIdx === 0) && Number.isFinite(driveFromBaseMins)
    ? Math.max(0, driveFromBaseMins)
    : 0;
  return baseDrive + located.reduce((total, row) => {
    const mins = row.task.drive_mins_to_next ?? 0;
    return total + (Number.isFinite(mins) ? Math.max(0, mins) : 0);
  }, 0);
}

export function deriveDayObjectSegments<
  T extends DayObjectRow,
  C extends DayObjectCommitment = DayObjectCommitment,
>(rows: T[], commitments: C[] = [], driveFromBaseMins = 0): DayObjectSegment<T, C>[] {
  const segments: DayObjectSegment<T, C>[] = DAY_SEGMENTS.map((segment) => {
    const items = rows.filter((row) => {
      const minute = taskMinute(row.task.intended_time);
      return minute !== null && minute >= segment.range[0] && minute < segment.range[1];
    });
    const fixedItems = commitments.filter((commitment) => {
      if (commitment.all_day) return false;
      const minute = commitmentMinute(commitment.start_at);
      return minute !== null && minute >= segment.range[0] && minute < segment.range[1];
    });
    return {
      ...segment,
      rows: items,
      commitments: fixedItems,
      loadMins: plannedLoad(items) + travelLoad(items, driveFromBaseMins) + fixedItems.reduce((total, commitment) => total + commitmentDurationMins(commitment), 0),
    };
  });
  const flexible = rows.filter((row) => taskMinute(row.task.intended_time) === null);
  if (flexible.length) {
    segments.push({
      id: 'flexible',
      label: 'Flexible',
      range: [0, 0],
      rows: flexible,
      commitments: [],
      loadMins: plannedLoad(flexible) + travelLoad(flexible, driveFromBaseMins),
    });
  }
  return segments;
}
