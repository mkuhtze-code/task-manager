/**
 * Last-known primary screen data for instant route switches.
 *
 * Reads are synchronous and device-local. Server reads still own auth and RLS;
 * this cache only keeps the last successful result for the signed-in user.
 */

export type PrimaryScreen = 'today' | 'jobs' | 'meetings' | 'travel';

export type ScreenCacheEnvelope<T> = {
  savedAt: number;
  data: T;
};

const PREFIX = 'dokkit.screen-cache.v1';

export function screenCacheKey(userId: string, screen: PrimaryScreen): string {
  return `${PREFIX}:${userId}:${screen}`;
}

export function readScreenCache<T>(
  userId: string | null | undefined,
  screen: PrimaryScreen
): ScreenCacheEnvelope<T> | null {
  if (!userId || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(screenCacheKey(userId, screen));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ScreenCacheEnvelope<T>;
    if (!parsed || typeof parsed !== 'object' || !parsed.data) return null;
    return {
      savedAt: Number(parsed.savedAt) || 0,
      data: parsed.data,
    };
  } catch {
    return null;
  }
}

export function writeScreenCache<T>(
  userId: string | null | undefined,
  screen: PrimaryScreen,
  data: T
): number | null {
  if (!userId || typeof window === 'undefined') return null;
  const savedAt = Date.now();
  try {
    window.localStorage.setItem(
      screenCacheKey(userId, screen),
      JSON.stringify({ savedAt, data } satisfies ScreenCacheEnvelope<T>)
    );
    return savedAt;
  } catch {
    // Storage can be full or unavailable; the screen still works from network.
    return null;
  }
}

export function isScreenCacheFresh(
  userId: string | null | undefined,
  screen: PrimaryScreen,
  maxAgeMs: number
): boolean {
  const cached = readScreenCache<unknown>(userId, screen);
  if (!cached) return false;
  return Date.now() - cached.savedAt <= maxAgeMs;
}
