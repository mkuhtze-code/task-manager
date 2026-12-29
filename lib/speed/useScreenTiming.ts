'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  notifyScreenFirstPaint,
  notifyScreenFresh,
} from './screenTiming';
import type { PrimaryScreen } from './screenCache';

export type ScreenRefreshState = {
  settled: boolean;
  ok: boolean;
  version: number;
};

const useIsomorphicLayoutEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect;

/**
 * Marks the first painted frame for a screen and the later point when fresh
 * data has settled. Timings are local only and never gate the screen.
 */
export function useScreenTiming({
  screen,
  userId,
  cacheState,
  refresh,
}: {
  screen: PrimaryScreen;
  userId: string | null;
  cacheState: 'pending' | 'cached' | 'empty';
  refresh: ScreenRefreshState;
}): void {
  const [firstPaintSource, setFirstPaintSource] = useState<'cache' | 'shell' | null>(null);
  const markedRef = useRef(false);

  useIsomorphicLayoutEffect(() => {
    if (cacheState === 'pending') return;
    setFirstPaintSource(cacheState === 'cached' ? 'cache' : 'shell');
  }, [cacheState]);

  useIsomorphicLayoutEffect(() => {
    if (!userId || !firstPaintSource || markedRef.current) return;
    markedRef.current = true;
    const fromCache = firstPaintSource === 'cache';
    let frame = requestAnimationFrame(() => {
      notifyScreenFirstPaint(screen, fromCache);
    });
    return () => cancelAnimationFrame(frame);
  }, [firstPaintSource, screen, userId]);

  useEffect(() => {
    if (!userId || !refresh.settled) return;
    notifyScreenFresh(screen, userId, refresh.ok);
  }, [refresh.ok, refresh.settled, refresh.version, screen, userId]);
}
