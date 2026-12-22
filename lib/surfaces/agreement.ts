import { isPushedTaskWaiting, isWaitingForTrigger } from '@/lib/taskTypes';
import type { Task } from '@/lib/taskTypes';
import type { WaitingOnResult } from '@/lib/intelligence/waitingOn';

/**
 * Shared cross-surface rules. The same record must give the same state on
 * Today, Calendar, Meetings and the day read.
 */

export type TaskSurfaceState = 'done' | 'waiting' | 'open';

const DONE_TASK_STATUSES = new Set(['done', 'completed', 'closed']);

export function isDoneTaskStatus(status: string | null | undefined): boolean {
  return Boolean(status && DONE_TASK_STATUSES.has(String(status).toLowerCase()));
}

/**
 * One record, one state. A record marked done is done; a wait or a missing
 * dependency never turns a done record into waiting.
 */
export function taskSurfaceState(
  task: Pick<Task, 'status' | 'time_role' | 'depends_on_ready' | 'team_offer_id' | 'team_offer_acknowledged_at'> | null | undefined,
): TaskSurfaceState {
  if (!task) return 'open';
  if (isDoneTaskStatus(task.status)) return 'done';
  if (isWaitingForTrigger(task) || isPushedTaskWaiting(task)) return 'waiting';
  return 'open';
}

/**
 * A wait is open only while its linked task is not done. Apply this before
 * Today or the day read lists waits, so a done record never shows waiting.
 */
export function projectOpenWaitsForDay(
  waitingOn: WaitingOnResult | null | undefined,
  tasks: Array<{ id: string; status?: string | null }>,
): WaitingOnResult | null {
  if (!waitingOn) return null;
  const doneTaskIds = new Set(
    tasks.filter((task) => isDoneTaskStatus(task.status)).map((task) => task.id),
  );
  if (doneTaskIds.size === 0) return waitingOn;
  const items = (waitingOn.items ?? []).filter(
    (item) => !(item.sourceType === 'task' && item.sourceId && doneTaskIds.has(item.sourceId)),
  );
  if (items.length === (waitingOn.items ?? []).length) return waitingOn;
  return {
    ...waitingOn,
    items,
    empty: items.length === 0,
  };
}
