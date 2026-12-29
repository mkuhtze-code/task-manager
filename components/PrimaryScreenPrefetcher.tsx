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
 * same warm data and route chunks.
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
      prefetchNavRoutes(router, otherRoutes, active ?? 'today', isPro);
      // Route prefetch fetches the screen payload. Import the route entry too
      // so its client code is compiled before the tap, not during it.
      if (active !== 'today') {
        void import('@/app/page').catch(() => undefined);
      }
      if (isPro) {
        if (active !== 'jobs') void import('@/app/jobs/page').catch(() => undefined);
        if (active !== 'meetings') void import('@/app/meetings/page').catch(() => undefined);
        if (active !== 'travel') void import('@/app/travel/page').catch(() => undefined);
      }
      // Today's body is loaded separately after auth. Warm it too so returning
      // to Today does not wait for its code.
      if (active && active !== 'today') {
        void import('@/components/today/TodayPage').catch(() => undefined);
      }
      void prefetchOtherPrimaryScreens(userId, active, {
        isPro,
        shouldContinue: () => !cancelled && !shouldSkipPrefetch(),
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
      window.removeEventListener(SCREEN_SETTLED_EVENT, onSettled);
    };
  }, [active, isPro, router, userId]);

  return null;
}

export function screenFromPath(pathname: string): PrimaryScreen | null {
  const lens = lensForPath(pathname);
  return isPrimaryScreen(lens) ? lens : null;
}
