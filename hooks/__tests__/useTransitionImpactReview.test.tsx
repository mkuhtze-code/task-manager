// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const authedFetch = vi.fn();
vi.mock('@/lib/authedFetch', () => ({ authedFetch: (...args: unknown[]) => authedFetch(...args) }));

import { useTransitionImpactReview } from '@/hooks/useTransitionImpactReview';

afterEach(() => {
  cleanup();
  authedFetch.mockReset();
});

const cleanPreview = {
  impacts: [{
    transitionId: 'day-base->preview:meeting-1',
    before: null,
    after: { from: { id: 'day-base' }, to: { id: 'preview:meeting-1' }, status: 'unverifiable', slackMins: null },
  }],
  sequence: [],
  baselineStatusCounts: { clear: 0, tight: 0, conflict: 0, unverifiable: 0 },
  projectedStatusCounts: { clear: 0, tight: 0, conflict: 0, unverifiable: 1 },
};

const conflictPreview = {
  ...cleanPreview,
  impacts: [{
    transitionId: 'event-1->meeting-b',
    before: { status: 'clear', from: { id: 'event-1' }, to: { id: 'meeting-b' }, slackMins: 60 },
    after: { from: { id: 'event-1' }, to: { id: 'meeting-b' }, status: 'conflict', slackMins: -30 },
  }],
  baselineStatusCounts: { clear: 1, tight: 0, conflict: 0, unverifiable: 0 },
  projectedStatusCounts: { clear: 0, tight: 0, conflict: 1, unverifiable: 0 },
  overlaps: [{ idA: 'event-1', titleA: 'Event', idB: 'meeting-b', titleB: 'Supplier call', overlapMins: 30 }],
};

describe('useTransitionImpactReview clean saves', () => {
  it('saves a clean meeting straight away and shows no dialog', async () => {
    authedFetch.mockResolvedValue(cleanPreview);
    const commit = vi.fn().mockResolvedValue(true);
    const { result } = renderHook(() => useTransitionImpactReview());

    let saved = false;
    await act(async () => {
      saved = await result.current.reviewBeforeCommit(undefined, {
        operation: 'create', proposalId: 'meeting-1', kind: 'meeting',
        title: 'Site visit', startAt: '2026-12-07T09:00:00.000Z', durationMins: 30,
      }, commit);
    });

    expect(saved).toBe(true);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(result.current.dialog).toBeNull();
  });

  it('still shows review for a real conflict and only saves after Continue', async () => {
    authedFetch.mockResolvedValue(conflictPreview);
    const commit = vi.fn().mockResolvedValue(true);
    const { result } = renderHook(() => useTransitionImpactReview());

    let pending: Promise<boolean>;
    await act(async () => {
      pending = result.current.reviewBeforeCommit(undefined, {
        operation: 'create', proposalId: 'meeting-1', kind: 'meeting',
        title: 'Supplier call', startAt: '2026-12-07T10:00:00.000Z', durationMins: 60,
      }, commit);
      await Promise.resolve();
    });

    expect(commit).not.toHaveBeenCalled();
    expect(result.current.dialog).not.toBeNull();
    expect(JSON.stringify(conflictPreview)).toContain('conflict');
    expect(result.current.dialog).toBeTruthy();

    await act(async () => {
      // Confirm through the dialog's prop handler.
      const dialog = result.current.dialog as ReactElement<{ onConfirm: () => void }>;
      dialog.props.onConfirm();
      await Promise.resolve();
    });

    expect(commit).toHaveBeenCalledTimes(1);
    expect(await pending!).toBe(true);
  });
});
