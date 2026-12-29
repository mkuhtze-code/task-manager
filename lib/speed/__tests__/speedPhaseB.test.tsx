// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SpeedPanel from '@/components/SpeedPanel';
import {
  isScreenCacheFresh,
  readScreenCache,
  screenCacheKey,
  writeScreenCache,
} from '../screenCache';
import {
  beginScreenSwitch,
  notifyScreenFirstPaint,
  notifyScreenFresh,
  readSpeedStore,
  resetSpeedStoreForTests,
  SPEED_STORAGE_KEY,
} from '../screenTiming';
import { shouldSkipPrefetch, prefetchOtherPrimaryScreens } from '../prefetchScreens';

function seedAuth() {
  window.localStorage.setItem(
    'sb-example-auth-token',
    JSON.stringify({
      access_token: 'visual-access-token',
      refresh_token: 'visual-refresh-token',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'user-1', email: 'owner@example.com' },
    })
  );
}

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState({}, '', '/');
  resetSpeedStoreForTests();
  seedAuth();
});

afterEach(() => {
  cleanup();
  resetSpeedStoreForTests();
  window.localStorage.clear();
});

describe('screen cache', () => {
  it('stores per user and screen and reports freshness', () => {
    const savedAt = writeScreenCache('user-1', 'jobs', { jobs: [{ id: 'j1' }] });
    expect(savedAt).not.toBeNull();
    expect(window.localStorage.getItem(screenCacheKey('user-1', 'jobs'))).toContain('j1');
    expect(readScreenCache<{ jobs: { id: string }[] }>('user-1', 'jobs')?.data.jobs[0].id).toBe('j1');
    expect(readScreenCache('user-2', 'jobs')).toBeNull();
    expect(isScreenCacheFresh('user-1', 'jobs', 60_000)).toBe(true);
    expect(isScreenCacheFresh('user-1', 'jobs', -1)).toBe(false);
  });

  it('ignores malformed storage data', () => {
    window.localStorage.setItem(screenCacheKey('user-1', 'travel'), '{not-json');
    expect(readScreenCache('user-1', 'travel')).toBeNull();
  });
});

describe('screen timing store', () => {
  it('records tap to paint, fresh data, cache use and keeps only 20 switches', () => {
    for (let i = 0; i < 25; i += 1) {
      const target = i % 2 === 0 ? 'meetings' : 'jobs';
      window.history.replaceState({}, '', target === 'meetings' ? '/jobs' : '/meetings');
      beginScreenSwitch(target);
      notifyScreenFirstPaint(target, true);
      notifyScreenFresh(target, 'user-1', true);
    }
    const store = readSpeedStore();
    expect(store.switches).toHaveLength(20);
    expect(store.switches.at(-1)).toMatchObject({
      screen: 'meetings',
      from: 'jobs',
      fromCache: true,
      freshFailed: false,
    });
    expect(store.switches.at(-1)?.firstPaintMs).not.toBeNull();
    expect(store.switches.at(-1)?.freshMs).not.toBeNull();
    expect(store.coldStartMs).not.toBeNull();
  });

  it('records a failed refresh without personal data', () => {
    window.history.replaceState({}, '', '/app/jobs');
    beginScreenSwitch('travel');
    notifyScreenFirstPaint('travel', false);
    notifyScreenFresh('travel', 'user-1', false);
    const raw = window.localStorage.getItem(SPEED_STORAGE_KEY) || '';
    const last = readSpeedStore().switches.at(-1);
    expect(last).toMatchObject({ screen: 'travel', from: 'jobs', fromCache: false, freshFailed: true });
    expect(raw).not.toContain('user-1');
    expect(raw).not.toContain('owner@example.com');
    expect(raw).not.toContain('access_token');
  });
});

describe('prefetch policy', () => {
  it('skips offline, save-data and slow connections', () => {
    expect(shouldSkipPrefetch({ online: false, connection: null })).toBe(true);
    expect(shouldSkipPrefetch({ online: true, connection: { saveData: true, effectiveType: '4g' } })).toBe(true);
    expect(shouldSkipPrefetch({ online: true, connection: { effectiveType: '2g' } })).toBe(true);
    expect(shouldSkipPrefetch({ online: true, connection: { effectiveType: 'slow-2g' } })).toBe(true);
    expect(shouldSkipPrefetch({ online: true, connection: { effectiveType: '4g' } })).toBe(false);
    expect(shouldSkipPrefetch({ online: true, connection: null })).toBe(false);
  });

  it('does not read pro screens for a free account or after cancellation', async () => {
    expect(await prefetchOtherPrimaryScreens('user-1', 'today', { isPro: false })).toEqual([]);
    expect(
      await prefetchOtherPrimaryScreens('user-1', 'today', {
        isPro: true,
        shouldContinue: () => false,
      })
    ).toEqual([]);
  });
});

describe('SpeedPanel', () => {
  it('shows the local switch table and cold start without network calls', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    window.localStorage.setItem(
      SPEED_STORAGE_KEY,
      JSON.stringify({
        switches: [
          {
            id: '1',
            screen: 'jobs',
            from: 'today',
            tappedAt: 100,
            firstPaintMs: 42,
            freshMs: 210,
            fromCache: true,
            freshFailed: false,
          },
          {
            id: '2',
            screen: 'meetings',
            from: 'jobs',
            tappedAt: 500,
            firstPaintMs: 28,
            freshMs: 320,
            fromCache: true,
            freshFailed: true,
          },
        ],
        coldStartMs: 510,
        launchAt: 1700000000000,
      })
    );

    render(<SpeedPanel />);
    expect(screen.queryByTestId('speed-cold-start')).toBeNull();
    fireEvent.click(screen.getByTestId('speed-panel-toggle'));

    expect((await screen.findByTestId('speed-cold-start')).textContent).toContain('510 ms');
    expect(screen.getByText('Jobs')).toBeTruthy();
    expect(screen.getByText('42 ms')).toBeTruthy();
    expect(screen.getByText('210 ms')).toBeTruthy();
    expect(screen.getByText('320 ms · refresh failed')).toBeTruthy();
    expect(screen.getAllByText('Yes')).toHaveLength(2);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
