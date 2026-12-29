'use client';

import { useEffect, useRef } from 'react';
import { startVisibleInterval } from '@/lib/browser/visibleInterval';

/**
 * React form of startVisibleInterval. Timers stop while the page is hidden and
 * the latest callback runs once when it becomes visible again.
 */
export function useVisibleInterval(
  callback: () => void,
  intervalMs: number | null,
  enabled = true,
): void {
  const callbackRef = useRef(callback);
  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!enabled || intervalMs === null) return undefined;
    return startVisibleInterval(() => callbackRef.current(), intervalMs);
  }, [enabled, intervalMs]);
}
