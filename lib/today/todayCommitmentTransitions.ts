import {
  assessCommitmentTransitions,
  type CommitmentTransition,
} from '@/lib/transitions/commitmentTransitions';
import { taskMinute, type DayObjectCommitment, type DayObjectRow } from '@/lib/today/dayObject';
import type { LiveDayPlan } from '@/lib/thinking/v3/liveDay';
import { isWaitingForTrigger } from '@/lib/taskTypes';

type RouteTask = { id: string; drive_mins_to_next?: number | null };

type TodayTransitionRow = DayObjectRow & {
  task: Omit<DayObjectRow['task'], 'drive_mins_to_next'> & {
    status?: string;
    drive_mins_to_next?: number | null;
  };
};

function commitmentWindow(
  commitment: DayObjectCommitment,
  viewedDate: string,
): { minute: number; durationMins: number } | null {
  if (commitment.all_day || commitment.status === 'done' || commitment.scheduled === false) return null;
  if (commitment.kind === 'travel' && commitment.calendarDate) {
    if (
      commitment.scheduled !== true ||
      commitment.calendarDate !== viewedDate ||
      typeof commitment.localStartMinute !== 'number' ||
      !Number.isFinite(commitment.localStartMinute)
    ) return null;
    const end = typeof commitment.localEndMinute === 'number' && Number.isFinite(commitment.localEndMinute)
      ? commitment.localEndMinute
      : commitment.localStartMinute;
    return { minute: commitment.localStartMinute, durationMins: Math.max(0, end - commitment.localStartMinute) };
  }

  const start = new Date(commitment.start_at);
  const end = new Date(commitment.end_at);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) return null;
  const [year, month, day] = viewedDate.split('-').map(Number);
  const dayStart = new Date(year, month - 1, day);
  const dayEnd = new Date(year, month - 1, day + 1);
  const clippedStart = Math.max(start.getTime(), dayStart.getTime());
  const clippedEnd = Math.min(end.getTime(), dayEnd.getTime());
  if (clippedEnd <= clippedStart) return null;
  const localStart = new Date(clippedStart);
  return {
    minute: localStart.getHours() * 60 + localStart.getMinutes(),
    durationMins: Math.max(0, Math.round((clippedEnd - clippedStart) / 60000)),
  };
}

/**
 * Build Today’s fixed commitment sequence from explicit clock anchors only.
 *
 * Projected starts and inferred day-parts are placement guidance, not fixed
 * commitments. They are deliberately excluded. Persisted task route legs are
 * carried only when the two tasks remain adjacent in the saved route order;
 * meetings, calendar events and Travel stops break that adjacency.
 */
export function deriveTodayCommitmentTransitions(args: {
  rows: TodayTransitionRow[];
  commitments: DayObjectCommitment[];
  locatedInOrder: RouteTask[];
  geoAware: boolean;
  driveFromBaseMins: number;
  baseDriveKnown: boolean;
  verifiedRouteLegIds: string[];
  dayStartMins: number | null;
  viewedDate: string;
  liveDayPlan?: LiveDayPlan;
}): CommitmentTransition[] {
  type Entry = {
    id: string;
    kind: 'task' | 'meeting' | 'calendar' | 'travel_stop';
    minute: number;
    durationMins: number | null;
    row?: TodayTransitionRow;
    commitment?: DayObjectCommitment;
    routeIndex?: number;
  };

  const routeIndex = new Map(args.locatedInOrder.map((task, index) => [task.id, index]));
  const verifiedRouteLegIds = new Set(args.verifiedRouteLegIds);
  const entries: Entry[] = [];

  for (const row of args.rows) {
    const task = row.task;
    if (task.status === 'done' || isWaitingForTrigger(task)) continue;
    if (task.surface_date && task.surface_date.slice(0, 10) > args.viewedDate) continue;
    if (task.surface_date && task.surface_date.slice(0, 10) < args.viewedDate) continue;
    if (!task.surface_date && task.due_date && task.due_date.slice(0, 10) > args.viewedDate) continue;
    const minute = taskMinute(task.intended_time);
    if (minute === null) continue;
    const plannedDuration = args.liveDayPlan?.byId[task.id]?.estimatedRemainingMins;
    const duration = typeof plannedDuration === 'number' && Number.isFinite(plannedDuration)
      ? Math.max(0, plannedDuration)
      : Number.isFinite(row.remainingForThis) ? Math.max(0, row.remainingForThis) : null;
    entries.push({
      id: task.id,
      kind: 'task',
      minute,
      durationMins: duration,
      row,
      routeIndex: routeIndex.get(task.id),
    });
  }

  for (const commitment of args.commitments) {
    const window = commitmentWindow(commitment, args.viewedDate);
    if (!window) continue;
    entries.push({
      id: commitment.id,
      kind: commitment.kind === 'travel' ? 'travel_stop' : commitment.kind === 'meeting' ? 'meeting' : 'calendar',
      minute: window.minute,
      durationMins: window.durationMins,
      commitment,
    });
  }

  entries.sort((a, b) => a.minute - b.minute || a.id.localeCompare(b.id));

  const items = entries.map((entry, index) => {
    const previous = index > 0 ? entries[index - 1] : null;
    let incomingTravelMins: number | null = null;
    let evidenceSource: 'saved_itinerary' | 'verified_provider' | undefined;

    if (entry.kind === 'task' && args.geoAware) {
      if (!previous && entry.routeIndex === 0 && args.baseDriveKnown && Number.isFinite(args.driveFromBaseMins) && args.driveFromBaseMins >= 0) {
        incomingTravelMins = args.driveFromBaseMins;
        evidenceSource = 'verified_provider';
      } else if (
        previous?.kind === 'task' &&
        previous.routeIndex !== undefined &&
        entry.routeIndex === previous.routeIndex + 1
      ) {
        const leg = previous.row?.task.drive_mins_to_next;
        if (verifiedRouteLegIds.has(previous.id) && typeof leg === 'number' && Number.isFinite(leg) && leg >= 0) {
          incomingTravelMins = leg;
          evidenceSource = 'verified_provider';
        }
      }
    }

    return {
      id: entry.id,
      kind: entry.kind,
      fixedStartMins: entry.minute,
      durationMins: entry.durationMins,
      incomingTravelMins,
      evidenceSource,
    };
  });

  return assessCommitmentTransitions({ dayStartMins: args.dayStartMins, items });
}
