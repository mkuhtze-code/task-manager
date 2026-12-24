import { buildWhatNext, type BuildWhatNextInput, type WhatNextSuggestion } from '@/lib/intelligence/dayIntelligence';
import type { WaitingOnResult } from '@/lib/intelligence/waitingOn';

/**
 * Short blocker reasons from the same open-wait projection Today shows.
 * A task linked to an open wait is skipped by the shared next-task rule.
 */
export function waitBlockedTaskReasons(
  waitingOn: WaitingOnResult | null | undefined,
): Record<string, string> {
  const reasons: Record<string, string> = {};
  for (const item of waitingOn?.items ?? []) {
    if (item.sourceType !== 'task' || !item.sourceId) continue;
    const who = item.waitingOn?.trim();
    reasons[item.sourceId] = who ? `Waiting on ${who}` : 'Waiting on someone or something';
  }
  return reasons;
}

/** Today's entry into the one shared what-next function. */
export function buildTodayNextTask(
  input: Omit<BuildWhatNextInput, 'blockedTaskIds' | 'blockedReasons'> & {
    waitingOn?: WaitingOnResult | null;
  },
): WhatNextSuggestion {
  const blockedReasons = waitBlockedTaskReasons(input.waitingOn);
  return buildWhatNext({
    ...input,
    blockedTaskIds: Object.keys(blockedReasons),
    blockedReasons,
  });
}
