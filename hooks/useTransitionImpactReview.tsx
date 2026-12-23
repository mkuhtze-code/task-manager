'use client';

import { useCallback, useRef, useState } from 'react';
import { authedFetch } from '@/lib/authedFetch';
import TransitionImpactReviewDialog from '@/components/transitions/TransitionImpactReviewDialog';
import { impactNeedsReview } from '@/lib/transitions/impactReview';

type PreviewResult = {
  impacts: Array<{
    transitionId: string;
    changeType?: 'removed';
    before?: { from: { id: string }; to: { id: string }; status: string; slackMins: number | null } | null;
    after: { from: { id: string }; to: { id: string }; status: string; slackMins: number | null };
  }>;
  sequence: Array<{ id: string; title: string }>;
  baselineStatusCounts: Record<string, number>;
  projectedStatusCounts: Record<string, number>;
  overlaps?: Array<{ idA: string; titleA: string; idB: string; titleB: string; overlapMins: number }>;
  dateOnlyChanges?: Array<{
    jobId: string;
    title: string;
    fromDate: string | null;
    toDate: string | null;
    note?: string;
    sourceDayJobs?: Array<{ id: string; name: string }>;
    destinationDayJobs?: Array<{ id: string; name: string }>;
    nextWorkChanges?: Array<{
      date: string;
      role: 'source' | 'destination';
      before: { taskId: string; title: string; windowLabel: string; why: string[]; unknownEstimate: boolean; unknownTravel: boolean } | null;
      after: { taskId: string; title: string; windowLabel: string; why: string[]; unknownEstimate: boolean; unknownTravel: boolean } | null;
    }>;
  }>;
};

type PendingCommit = { commit: () => Promise<unknown>; resolve: (saved: boolean) => void };
type ReviewState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'preview'; result: PreviewResult };

export function useTransitionImpactReview() {
  const [state, setState] = useState<ReviewState | null>(null);
  const pending = useRef<PendingCommit | null>(null);

  const reviewBeforeCommit = useCallback(async (
    date: string | undefined,
    change: Record<string, unknown>,
    commit: () => Promise<unknown>,
    endpoint = '/api/transitions/preview',
    extraBody: Record<string, unknown> = {},
  ): Promise<boolean> => {
    // Check quietly. A clean save must not flash a review dialog.
    setState(null);
    try {
      const result = await authedFetch(endpoint, {
        ...extraBody,
        ...(date ? { date } : {}),
        change,
      });
      if (result?.error || !Array.isArray(result?.impacts)) {
        setState({ kind: 'error', message: result?.error || 'The schedule impact could not be assessed. No changes were saved.' });
        return false;
      }
      if (!impactNeedsReview(result)) {
        setState(null);
        const saved = await commit();
        return saved !== false;
      }
      return await new Promise<boolean>((resolve) => {
        pending.current = { commit, resolve };
        setState({ kind: 'preview', result: result as PreviewResult });
      });
    } catch (error) {
      setState({ kind: 'error', message: error instanceof Error ? error.message : 'The schedule impact could not be assessed. No changes were saved.' });
      return false;
    }
  }, []);

  const confirm = useCallback(async () => {
    const current = pending.current;
    if (!current) return;
    pending.current = null;
    setState({ kind: 'loading' });
    try {
      const saved = await current.commit();
      setState(null);
      current.resolve(saved !== false);
    } catch (error) {
      setState({ kind: 'error', message: error instanceof Error ? error.message : 'The save failed. No success was reported.' });
      current.resolve(false);
    }
  }, []);

  const cancel = useCallback(() => {
    const current = pending.current;
    pending.current = null;
    setState(null);
    current?.resolve(false);
  }, []);

  const dialog = state ? <TransitionImpactReviewDialog state={state} onConfirm={confirm} onCancel={cancel} /> : null;
  return { reviewBeforeCommit, dialog };
}
