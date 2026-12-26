import { supabase } from '@/lib/supabaseClient';
import type { Tutorial } from './tutorials';
import { tutorials as allTutorials } from './tutorials';

/**
 * Tutorial progress saved to the signed-in account.
 *
 * One row per (user_id, tutorial_slug, step_id) in public.tutorial_progress.
 * The table has RLS so a person can only read and write their own rows, and
 * the same shape can back the web app later.
 */

export const TUTORIAL_PROGRESS_TABLE = 'tutorial_progress';

/** slug -> step id -> true for every completed step. */
export type ProgressMap = Record<string, Record<string, true>>;

export type ProgressRow = {
  tutorial_slug: string;
  step_id: string;
};

// Minimal shape of the Supabase client used here, so tests can pass a fake.
export type ProgressClient = {
  from: (table: string) => any;
};

export function normalizeProgressRows(rows: ProgressRow[] | null | undefined): ProgressMap {
  const map: ProgressMap = {};
  for (const row of rows ?? []) {
    if (!row || typeof row.tutorial_slug !== 'string' || typeof row.step_id !== 'string') continue;
    if (!row.tutorial_slug || !row.step_id) continue;
    if (!map[row.tutorial_slug]) map[row.tutorial_slug] = {};
    map[row.tutorial_slug][row.step_id] = true;
  }
  return map;
}

export function isStepDone(map: ProgressMap, slug: string, stepId: string): boolean {
  return map[slug]?.[stepId] === true;
}

export function setStepInMap(
  map: ProgressMap,
  slug: string,
  stepId: string,
  done: boolean,
): ProgressMap {
  const currentSteps = map[slug] ?? {};
  if (done) {
    if (currentSteps[stepId]) return map;
    return { ...map, [slug]: { ...currentSteps, [stepId]: true } };
  }
  if (!currentSteps[stepId]) return map;
  const nextSteps = { ...currentSteps };
  delete nextSteps[stepId];
  const nextMap = { ...map };
  if (Object.keys(nextSteps).length === 0) delete nextMap[slug];
  else nextMap[slug] = nextSteps;
  return nextMap;
}

export function tutorialStepCounts(tutorial: Tutorial, map: ProgressMap) {
  const total = tutorial.steps.length;
  const done = tutorial.steps.filter((step) => isStepDone(map, tutorial.slug, step.id)).length;
  return { done, total, complete: total > 0 && done === total };
}

export function overallProgress(map: ProgressMap, tutorials: Tutorial[] = allTutorials) {
  let doneSteps = 0;
  let totalSteps = 0;
  let completedTutorials = 0;
  for (const tutorial of tutorials) {
    const counts = tutorialStepCounts(tutorial, map);
    doneSteps += counts.done;
    totalSteps += counts.total;
    if (counts.complete) completedTutorials += 1;
  }
  return {
    doneSteps,
    totalSteps,
    completedTutorials,
    totalTutorials: tutorials.length,
    percent: totalSteps > 0 ? Math.round((doneSteps / totalSteps) * 100) : 0,
  };
}

export async function loadTutorialProgress(
  userId: string,
  client: ProgressClient = supabase,
): Promise<ProgressMap> {
  if (!userId) return {};
  const { data, error } = await client
    .from(TUTORIAL_PROGRESS_TABLE)
    .select('tutorial_slug, step_id')
    .eq('user_id', userId);
  if (error) throw error;
  return normalizeProgressRows(data as ProgressRow[] | null);
}

export async function markStepDone(
  userId: string,
  slug: string,
  stepId: string,
  client: ProgressClient = supabase,
  completedAt: string = new Date().toISOString(),
): Promise<void> {
  if (!userId) throw new Error('A signed-in account is needed to save progress.');
  const { error } = await client
    .from(TUTORIAL_PROGRESS_TABLE)
    .upsert(
      {
        user_id: userId,
        tutorial_slug: slug,
        step_id: stepId,
        completed_at: completedAt,
      },
      { onConflict: 'user_id,tutorial_slug,step_id' },
    );
  if (error) throw error;
}

export async function clearStepDone(
  userId: string,
  slug: string,
  stepId: string,
  client: ProgressClient = supabase,
): Promise<void> {
  if (!userId) throw new Error('A signed-in account is needed to save progress.');
  const { error } = await client
    .from(TUTORIAL_PROGRESS_TABLE)
    .delete()
    .eq('user_id', userId)
    .eq('tutorial_slug', slug)
    .eq('step_id', stepId);
  if (error) throw error;
}
