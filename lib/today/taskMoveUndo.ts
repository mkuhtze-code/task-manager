import { supabase } from '@/lib/supabaseClient';
import { flushSyncQueue, localPatchTask } from '@/lib/offline';
import type { Task } from '@/lib/taskTypes';

export const TASK_MOVE_UNDO_WINDOW_MS = 10_000;
export const TASK_MOVE_UNDONE_EVENT = 'dokkit:today-task-move-undone';

export type TaskMovePatch = {
  taskId: string;
  patch: Partial<Task>;
};

export type TaskMoveUndoEntry = {
  id: number;
  userId: string;
  title: string;
  destination: string;
  patches: TaskMovePatch[];
  createdAt: number;
};

export type TaskMoveUndoState = {
  entry: TaskMoveUndoEntry | null;
  undoing: boolean;
  error: string | null;
};

export type TaskMoveUndoneDetail = {
  patches: TaskMovePatch[];
};

const EMPTY_STATE: TaskMoveUndoState = { entry: null, undoing: false, error: null };
const listeners = new Set<() => void>();
let state: TaskMoveUndoState = EMPTY_STATE;
let timer: ReturnType<typeof setTimeout> | null = null;
let nextEntryId = 0;

function emit() {
  for (const listener of listeners) listener();
}

function clearTimer() {
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
}

function scheduleExpiry(entryId: number, delayMs: number) {
  clearTimer();
  timer = setTimeout(() => {
    timer = null;
    if (state.entry?.id === entryId && !state.undoing) {
      state = EMPTY_STATE;
      emit();
    }
  }, delayMs);
}

export function subscribeTaskMoveUndo(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getTaskMoveUndoSnapshot(): TaskMoveUndoState {
  return state;
}

export function getServerTaskMoveUndoSnapshot(): TaskMoveUndoState {
  return EMPTY_STATE;
}

/** Return only the fields whose values differ, restoring the exact previous values. */
export function buildInverseTaskPatch(before: Task, next: Partial<Task>): Partial<Task> {
  const inverse: Record<string, unknown> = {};
  for (const key of Object.keys(next) as Array<keyof Task>) {
    const nextValue = next[key];
    if (nextValue === undefined) continue;
    if (!Object.is(before[key], nextValue)) {
      const previousValue = before[key];
      inverse[key] = previousValue === undefined ? null : previousValue;
    }
  }
  return inverse as Partial<Task>;
}

/** Restore the old order_index of every task whose position actually changed. */
export function buildOrderInversePatches(
  previousOrder: Array<{ taskId: string; order_index: number }>,
  newOrderIds: string[],
): TaskMovePatch[] {
  return previousOrder.flatMap(({ taskId, order_index }) => {
    const newIndex = newOrderIds.indexOf(taskId);
    if (newIndex < 0 || newIndex === order_index) return [];
    return [{ taskId, patch: { order_index } }];
  });
}

export function formatTaskMoveDate(surfaceDate: string | null | undefined, today: string): string {
  if (!surfaceDate || surfaceDate === today) return 'Today';
  const parsed = new Date(`${surfaceDate}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return surfaceDate;
  return parsed.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

export function formatTaskMoveDateTime(
  surfaceDate: string | null | undefined,
  intendedTime: string | null | undefined,
  today: string,
): string {
  const dateLabel = formatTaskMoveDate(surfaceDate, today);
  return intendedTime ? `${dateLabel} at ${intendedTime}` : dateLabel;
}

export function offerSavedTaskMoveUndo(input: {
  userId: string;
  title: string;
  destination: string;
  patches: TaskMovePatch[];
}): boolean {
  if (!input.userId) return false;
  const patches = input.patches.filter(({ taskId, patch }) => taskId && Object.keys(patch).length > 0);
  if (patches.length === 0) return false;

  clearTimer();
  nextEntryId += 1;
  const entry: TaskMoveUndoEntry = {
    id: nextEntryId,
    userId: input.userId,
    title: input.title.trim() || 'Task',
    destination: input.destination,
    patches,
    createdAt: Date.now(),
  };
  state = { entry, undoing: false, error: null };
  emit();
  scheduleExpiry(entry.id, TASK_MOVE_UNDO_WINDOW_MS);
  return true;
}

export function dismissTaskMoveUndo() {
  clearTimer();
  if (state.entry || state.undoing || state.error) {
    state = EMPTY_STATE;
    emit();
  }
}

/**
 * Persist a single immediate move. No Undo offer exists until the write succeeds.
 */
export async function commitTaskMove(input: {
  userId: string;
  title: string;
  destination: string;
  before: Task;
  nextPatch: Partial<Task>;
  write: () => Promise<boolean> | boolean;
  forceRestoreFields?: Array<keyof Task>;
}): Promise<boolean> {
  const inverse: Record<string, unknown> = { ...buildInverseTaskPatch(input.before, input.nextPatch) };
  for (const key of input.forceRestoreFields ?? []) {
    const value = input.before[key];
    inverse[key] = value === undefined ? null : value;
  }

  let saved = false;
  try {
    saved = Boolean(await input.write());
  } catch {
    saved = false;
  }
  if (!saved) return false;

  if (Object.keys(inverse).length > 0) {
    offerSavedTaskMoveUndo({
      userId: input.userId,
      title: input.title,
      destination: input.destination,
      patches: [{ taskId: input.before.id, patch: inverse as Partial<Task> }],
    });
  }
  return true;
}

async function persistUndo(entry: TaskMoveUndoEntry): Promise<boolean> {
  let allSaved = true;
  let queuedAny = false;

  for (const { taskId, patch } of entry.patches) {
    let queued = false;
    try {
      const next = localPatchTask(entry.userId, taskId, patch);
      queued = Boolean(next);
    } catch {
      queued = false;
    }
    if (queued) {
      queuedAny = true;
      continue;
    }

    const { error } = await supabase
      .from('tasks')
      .update(patch)
      .eq('id', taskId)
      .eq('user_id', entry.userId);
    if (error) allSaved = false;
  }

  if (queuedAny) void flushSyncQueue(entry.userId);
  return allSaved;
}

export async function undoTaskMove(): Promise<boolean> {
  const entry = state.entry;
  if (!entry || state.undoing) return false;

  clearTimer();
  state = { ...state, undoing: true, error: null };
  emit();

  let saved = false;
  try {
    saved = await persistUndo(entry);
  } catch (error) {
    console.error('[Today] task move undo failed', error);
    saved = false;
  }

  if (!saved) {
    if (state.entry?.id === entry.id) {
      state = { ...state, undoing: false, error: 'Could not undo. The task kept its new place.' };
      emit();
      scheduleExpiry(entry.id, 5_000);
    }
    return false;
  }

  if (state.entry?.id === entry.id) {
    state = EMPTY_STATE;
    emit();
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<TaskMoveUndoneDetail>(TASK_MOVE_UNDONE_EVENT, {
        detail: { patches: entry.patches },
      }),
    );
  }
  return true;
}
