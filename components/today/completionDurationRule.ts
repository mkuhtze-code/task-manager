import { isStarterTask } from '@/lib/starterPack';

/**
 * The one rule for asking the time, shared by Today, Jobs and Travel.
 *
 * Ask only when an estimate exists, the timer recorded nothing, and the work
 * is not starter content. Skip is always allowed, so the rule never blocks a
 * completion.
 */
export function shouldAskCompletionDuration(input: {
  estimateMins?: number | null;
  /** Total timer time in minutes, including a live session. */
  loggedMins?: number | null;
  source?: string | null;
}): boolean {
  if (!(Number(input.estimateMins ?? 0) > 0)) return false;
  if (isStarterTask({ source: input.source ?? null })) return false;
  return !(Number(input.loggedMins ?? 0) >= 1);
}
