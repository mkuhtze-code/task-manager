'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import {
  clearStepDone,
  isStepDone,
  loadTutorialProgress,
  markStepDone,
  setStepInMap,
  type ProgressMap,
} from '@/lib/help/progress';
import { recordPendingCompletion, takePendingCompletions } from '@/lib/help/activity';

/**
 * Account-scoped tutorial progress.
 *
 * Loads the signed-in person's completed steps, then applies any completion
 * detected by a real action since the tutorial was last open. Ticking a step
 * by hand saves to the same table.
 */
export function useHelpProgress() {
  const [userId, setUserId] = useState<string | null>(null);
  const [progress, setProgress] = useState<ProgressMap>({});
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const progressRef = useRef<ProgressMap>({});

  const applyProgress = useCallback((next: ProgressMap) => {
    progressRef.current = next;
    setProgress(next);
  }, []);

  const load = useCallback(async () => {
    let uid: string | null = null;
    try {
      const { data } = await supabase.auth.getSession();
      uid = data.session?.user?.id ?? null;
    } catch {
      uid = null;
    }
    setUserId(uid);
    if (!uid) {
      applyProgress({});
      setReady(true);
      return;
    }
    try {
      let map = await loadTutorialProgress(uid);
      const pending = takePendingCompletions();
      for (const item of pending) {
        if (isStepDone(map, item.slug, item.stepId)) continue;
        try {
          await markStepDone(uid, item.slug, item.stepId);
          map = setStepInMap(map, item.slug, item.stepId, true);
        } catch {
          // Keep the completion for the next visit rather than losing it.
          recordPendingCompletion(item);
        }
      }
      applyProgress(map);
      setError('');
    } catch {
      setError('Couldn’t load your tutorial progress. Check your connection and try again.');
    } finally {
      setReady(true);
    }
  }, [applyProgress]);

  useEffect(() => {
    void load();
  }, [load]);

  const setStepDone = useCallback(
    async (slug: string, stepId: string, done: boolean): Promise<boolean> => {
      if (!userId) {
        setError('Sign in to save your tutorial progress.');
        return false;
      }
      const previous = progressRef.current;
      const next = setStepInMap(previous, slug, stepId, done);
      if (next === previous) return true;
      // Optimistic display; a failed save restores the previous state.
      applyProgress(next);
      try {
        if (done) await markStepDone(userId, slug, stepId);
        else await clearStepDone(userId, slug, stepId);
        setError('');
        return true;
      } catch {
        applyProgress(previous);
        setError('Couldn’t save that. Check your connection and try again.');
        return false;
      }
    },
    [userId, applyProgress],
  );

  return { userId, progress, ready, error, setError, setStepDone, reload: load };
}
