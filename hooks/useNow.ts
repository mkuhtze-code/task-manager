'use client';

import { useCallback, useEffect, useState } from 'react';
import { useVisibleInterval } from '@/hooks/useVisibleInterval';

/**
 * Clock for live remaining time and the day rail.
 *
 * The interval stops while the page is hidden. When the page becomes visible
 * again, or the window gains focus, the clock catches up at once.
 */
export function useNow(intervalMs = 5000): Date {
  const [now, setNow] = useState(() => new Date());
  const refresh = useCallback(() => setNow(new Date()), []);

  useVisibleInterval(refresh, intervalMs);

  useEffect(() => {
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [refresh]);

  return now;
}
