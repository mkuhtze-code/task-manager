import type { Entitlements } from './types';

const TTL_MS = 60_000;

type Entry = { entitlements: Entitlements; fetchedAt: number };

const cache = new Map<string, Entry>();
const inflight = new Map<string, Promise<Entitlements>>();
let latest: { userId: string; entry: Entry } | null = null;

export function peekCachedEntitlements(
  userId: string | null | undefined,
  now = Date.now()
): Entitlements | null {
  if (!userId) return null;
  const entry = cache.get(userId);
  if (!entry) return null;
  if (now - entry.fetchedAt > TTL_MS) return null;
  return entry.entitlements;
}

/** The most recent signed-in snapshot, for hooks that do not know the uid yet. */
export function peekLatestEntitlements(now = Date.now()): Entitlements | null {
  if (!latest) return null;
  if (now - latest.entry.fetchedAt > TTL_MS) return null;
  return latest.entry.entitlements;
}

export function loadCachedEntitlements(
  userId: string,
  loader: () => Promise<Entitlements>,
  now = () => Date.now()
): Promise<Entitlements> {
  const hit = peekCachedEntitlements(userId, now());
  if (hit) return Promise.resolve(hit);
  const existing = inflight.get(userId);
  if (existing) return existing;
  const promise = loader().then(
    (entitlements) => {
      const entry = { entitlements, fetchedAt: now() };
      cache.set(userId, entry);
      latest = { userId, entry };
      inflight.delete(userId);
      return entitlements;
    },
    (error) => {
      inflight.delete(userId);
      throw error;
    }
  );
  inflight.set(userId, promise);
  return promise;
}

export function clearEntitlementsCache(): void {
  cache.clear();
  inflight.clear();
  latest = null;
}
