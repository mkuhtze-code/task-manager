'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth/AuthContext';
import { useEntitlements } from '@/hooks/useEntitlements';
import { hasProAccess } from '@/lib/billing/planGates';
import { lensForPath, NAVIGATION_SPINE } from '@/lib/navigation/spine';
import { prefetchNavRoutes } from '@/lib/navigation/prefetchRoutes';
import { runWhenIdle } from '@/lib/browser/idle';
import {
  prefetchOtherPrimaryScreens,
  shouldSkipPrefetch,
} from '@/lib/speed/prefetchScreens';
import {
  SCREEN_SETTLED_EVENT,
  isPrimaryScreen,
} from '@/lib/speed/screenTiming';
import type { PrimaryScreen } from '@/lib/speed/screenCache';

type SettledDetail = {
  screen?: PrimaryScreen;
  userId?: string | null;
  ok?: boolean;
};

/**
 * Warms the other primary screens after the visible screen has settled.
 * Mounted once by AppChrome so both the phone dock and desktop rail get the
 * same warm data and route payloads.
 */
export default function PrimaryScreenPrefetcher() {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const { session } = useAuth();
  const userId = session?.user?.id ?? null;
  const { entitlements } = useEntitlements(userId);
  const isPro = hasProAccess(entitlements);
  const active = lensForPath(pathname);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    let cancelIdle: () => void = () => undefined;

    const run = () => {
      if (cancelled || shouldSkipPrefetch()) return;
      const otherRoutes = NAVIGATION_SPINE.filter((item) => item.key !== active);
      document.documentElement.dataset.screenPrefetch = 'running';
      prefetchNavRoutes(router, otherRoutes, active ?? 'today', isPro);
      void prefetchOtherPrimaryScreens(userId, active, {
        isPro,
        shouldContinue: () => !cancelled && !shouldSkipPrefetch(),
      }).finally(() => {
        if (!cancelled) document.documentElement.dataset.screenPrefetch = 'done';
      });
    };

    const onSettled = (event: Event) => {
      const detail = (event as CustomEvent<SettledDetail>).detail;
      if (!detail || detail.userId !== userId || !detail.ok) return;
      if (detail.screen !== active) return;
      cancelIdle();
      cancelIdle = runWhenIdle(run, 900);
    };

    window.addEventListener(SCREEN_SETTLED_EVENT, onSettled);
    return () => {
      cancelled = true;
      cancelIdle();
      if (document.documentElement.dataset.screenPrefetch === 'running') {
        delete document.documentElement.dataset.screenPrefetch;
      }
      window.removeEventListener(SCREEN_SETTLED_EVENT, onSettled);
    };
  }, [active, isPro, router, userId]);

  return null;
}

export function screenFromPath(pathname: string): PrimaryScreen | null {
  const lens = lensForPath(pathname);
  return isPrimaryScreen(lens) ? lens : null;
}
