import type { Task } from '@/lib/taskTypes';

/**
 * The two facts every completion path needs from the thinking engine.
 * Kept minimal so a starter task (which never learns) can supply them too.
 */
export type CompletionLoopFacts = {
  actualForDb: number;
  actualSource: 'measured' | 'lifecycle' | null;
};

/**
 * One completion write for every surface (Today, task actions, Job detail).
 *
 * Before this helper, Today stored `trainMins` while the action layer stored
 * `actualForDb`, so the same button press produced different memories on
 * different screens. Now every path writes the same four values:
 *
 * - logged_mins: the clock time the user actually spent (may be fractional)
 * - actual_mins: the value shown back to the user
 * - actual_source: how that value was obtained
 * - completed_at: one timestamp
 *
 * `actual_source` is null when nothing was stored, so a later reader can tell
 * "no duration" apart from "duration the engine inferred".
 */
export function buildCompletionPatch(
  loop: CompletionLoopFacts,
  loggedMins: number,
  completedAt: string = new Date().toISOString()
): Partial<Task> {
  const actualMins = loop.actualForDb > 0 ? Math.round(loop.actualForDb) : null;
  return {
    status: 'done',
    started_at: null,
    logged_mins: Math.max(0, loggedMins),
    actual_mins: actualMins,
    actual_source: actualMins == null ? null : loop.actualSource,
    completed_at: completedAt,
  };
}
