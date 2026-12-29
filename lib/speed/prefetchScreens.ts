/**
 * Idle prefetch for the other primary screens.
 *
 * Runs only after the visible screen has settled. It skips metered or slow
 * connections, skips fresh cache entries, and runs one screen at a time.
 */

import {
  hasTodayCache,
  loadJobsScreen,
  loadMeetingsScreen,
  loadTravelScreen,
  prefetchTodayTasks,
} from './screenData';
import {
  isScreenCacheFresh,
  type PrimaryScreen,
} from './screenCache';
import { NAVIGATION_SPINE } from '@/lib/navigation/spine';

export const PREFETCH_MAX_AGE_MS = 30_000;

type ConnectionLike = {
  saveData?: boolean;
  effectiveType?: string;
};

function readConnection(): ConnectionLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & {
    connection?: ConnectionLike;
    mozConnection?: ConnectionLike;
    webkitConnection?: ConnectionLike;
  };
  return nav.connection ?? nav.mozConnection ?? nav.webkitConnection ?? null;
}

export function shouldSkipPrefetch(input?: {
  online?: boolean;
  connection?: ConnectionLike | null;
}): boolean {
  const online = input?.online ?? (typeof navigator === 'undefined' ? true : navigator.onLine !== false);
  if (!online) return true;
  const connection = input && 'connection' in input ? input.connection : readConnection();
  if (!connection) return false;
  if (connection.saveData === true) return true;
  const type = String(connection.effectiveType || '').toLowerCase();
  return type === 'slow-2g' || type === '2g';
}

function otherPrimaryScreens(active: PrimaryScreen | null): PrimaryScreen[] {
  return NAVIGATION_SPINE
    .map((item) => item.key)
    .filter((key): key is PrimaryScreen => key !== active);
}

async function prefetchOne(userId: string, screen: PrimaryScreen): Promise<void> {
  if (screen === 'today') {
    if (!hasTodayCache(userId)) await prefetchTodayTasks(userId);
    return;
  }
  if (isScreenCacheFresh(userId, screen, PREFETCH_MAX_AGE_MS)) return;
  if (screen === 'jobs') await loadJobsScreen(userId);
  else if (screen === 'meetings') await loadMeetingsScreen(userId);
  else await loadTravelScreen(userId);
}

export async function prefetchOtherPrimaryScreens(
  userId: string,
  active: PrimaryScreen | null,
  options: { shouldContinue?: () => boolean; isPro?: boolean } = {}
): Promise<PrimaryScreen[]> {
  const loaded: PrimaryScreen[] = [];
  for (const screen of otherPrimaryScreens(active)) {
    if (options.shouldContinue && !options.shouldContinue()) break;
    if (options.isPro === false && screen !== 'today') continue;
    try {
      await prefetchOne(userId, screen);
      loaded.push(screen);
    } catch {
      // Prefetch is a warm-up only. A failure must not disturb the visible page.
    }
  }
  return loaded;
}
