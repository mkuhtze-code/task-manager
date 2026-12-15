import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveEntitlements } from '../entitlements';
import {
  clearEntitlementsCache,
  loadCachedEntitlements,
  peekCachedEntitlements,
  peekLatestEntitlements,
} from '../entitlementsCache';

const pro = resolveEntitlements({ accountTier: 'premium', billingStatus: 'active' });
const free = resolveEntitlements({ accountTier: 'free', billingStatus: 'none' });

describe('entitlementsCache', () => {
  beforeEach(() => clearEntitlementsCache());

  it('shares one request between concurrent callers', async () => {
    let resolve!: (value: typeof pro) => void;
    const loader = vi.fn(() => new Promise<typeof pro>((r) => { resolve = r; }));

    const first = loadCachedEntitlements('u1', loader);
    const second = loadCachedEntitlements('u1', loader);
    resolve(pro);

    await expect(Promise.all([first, second])).resolves.toEqual([pro, pro]);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(peekCachedEntitlements('u1')).toEqual(pro);
    expect(peekLatestEntitlements()).toEqual(pro);
  });

  it('reuses the cached value until the TTL ends', async () => {
    let now = 1_000;
    const loader = vi.fn(async () => pro);
    await loadCachedEntitlements('u1', loader, () => now);
    await loadCachedEntitlements('u1', loader, () => now + 30_000);
    expect(loader).toHaveBeenCalledTimes(1);

    const nextLoader = vi.fn(async () => free);
    await loadCachedEntitlements('u1', nextLoader, () => now + 61_000);
    expect(nextLoader).toHaveBeenCalledTimes(1);
    expect(peekCachedEntitlements('u1', now + 61_000)).toEqual(free);
  });

  it('keeps cached values per user', async () => {
    await loadCachedEntitlements('u1', async () => pro);
    expect(peekCachedEntitlements('u2')).toBeNull();
    await loadCachedEntitlements('u2', async () => free);
    expect(peekCachedEntitlements('u1')).toEqual(pro);
    expect(peekCachedEntitlements('u2')).toEqual(free);
  });
});
