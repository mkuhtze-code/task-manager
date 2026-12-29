/**
 * Device-local screen timing record for the owner-only Speed panel.
 *
 * Records screen names, timings and cache use only. No user id, task text,
 * email, URL or other personal data is stored here, and nothing is uploaded.
 */

import { lensForPath, type SpineLens } from '@/lib/navigation/spine';
import type { PrimaryScreen } from './screenCache';

export type ScreenSwitchRecord = {
  id: string;
  screen: PrimaryScreen;
  from: PrimaryScreen | null;
  tappedAt: number;
  firstPaintMs: number | null;
  freshMs: number | null;
  fromCache: boolean;
  freshFailed: boolean;
};

export type SpeedStore = {
  switches: ScreenSwitchRecord[];
  coldStartMs: number | null;
  launchAt: number | null;
};

export const SPEED_STORAGE_KEY = 'dokkit.speed.v1';
export const SCREEN_SETTLED_EVENT = 'dokkit:screen-settled';
export const SPEED_UPDATED_EVENT = 'dokkit:speed-updated';

const EMPTY_STORE: SpeedStore = { switches: [], coldStartMs: null, launchAt: null };
let memoryStore: SpeedStore | null = null;
let switchSequence = 0;
let launchMarked = false;

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function readStore(): SpeedStore {
  if (typeof window === 'undefined') return EMPTY_STORE;
  if (memoryStore) return memoryStore;
  try {
    const raw = window.localStorage.getItem(SPEED_STORAGE_KEY);
    if (!raw) {
      memoryStore = { ...EMPTY_STORE, switches: [] };
      return memoryStore;
    }
    const parsed = JSON.parse(raw) as Partial<SpeedStore>;
    memoryStore = {
      switches: Array.isArray(parsed.switches) ? parsed.switches.slice(-20) : [],
      coldStartMs: typeof parsed.coldStartMs === 'number' ? parsed.coldStartMs : null,
      launchAt: typeof parsed.launchAt === 'number' ? parsed.launchAt : null,
    };
  } catch {
    memoryStore = { ...EMPTY_STORE, switches: [] };
  }
  return memoryStore;
}

function persist(store: SpeedStore): void {
  memoryStore = store;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SPEED_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Timing is diagnostic only; storage failure must never affect navigation.
  }
  window.dispatchEvent(new Event(SPEED_UPDATED_EVENT));
}

function latestPendingIndex(store: SpeedStore, screen: PrimaryScreen): number {
  for (let index = store.switches.length - 1; index >= 0; index -= 1) {
    const item = store.switches[index];
    if (item.screen === screen && item.firstPaintMs === null) return index;
  }
  return -1;
}

function screenFromWindowPath(pathname: string): PrimaryScreen | null {
  // The app ships under basePath `/app`; browser pathnames include it while
  // Next's usePathname() does not.
  const path = pathname === '/app' || pathname.startsWith('/app/') ? pathname.slice(4) || '/' : pathname;
  return lensForPath(path);
}

export function beginScreenSwitch(target: PrimaryScreen): void {
  if (typeof window === 'undefined') return;
  const from = screenFromWindowPath(window.location.pathname);
  if (from === target) return;
  const store = readStore();
  switchSequence += 1;
  const record: ScreenSwitchRecord = {
    id: `${Date.now()}-${switchSequence}`,
    screen: target,
    from,
    tappedAt: now(),
    firstPaintMs: null,
    freshMs: null,
    fromCache: false,
    freshFailed: false,
  };
  persist({ ...store, switches: [...store.switches, record].slice(-20) });
}

export function notifyScreenFirstPaint(screen: PrimaryScreen, fromCache: boolean): void {
  if (typeof window === 'undefined') return;
  const store = readStore();
  const at = now();
  let coldStartMs = store.coldStartMs;
  let launchAt = store.launchAt;
  if (!launchMarked) {
    launchMarked = true;
    coldStartMs = Math.round(at);
    launchAt = Date.now();
  }
  const index = latestPendingIndex(store, screen);
  if (index < 0) {
    if (coldStartMs !== store.coldStartMs || launchAt !== store.launchAt) {
      persist({ ...store, coldStartMs, launchAt });
    }
    return;
  }
  const switches = store.switches.slice();
  const current = switches[index];
  switches[index] = {
    ...current,
    firstPaintMs: Math.max(0, Math.round(at - current.tappedAt)),
    fromCache,
  };
  persist({ ...store, switches, coldStartMs, launchAt });
}

export function notifyScreenFresh(
  screen: PrimaryScreen,
  userId: string | null,
  ok: boolean
): void {
  if (typeof window === 'undefined') return;
  const store = readStore();
  const at = now();
  const switches = store.switches.slice();
  for (let index = switches.length - 1; index >= 0; index -= 1) {
    const current = switches[index];
    if (current.screen !== screen || current.freshMs !== null) continue;
    switches[index] = {
      ...current,
      freshMs: Math.max(0, Math.round(at - current.tappedAt)),
      freshFailed: !ok,
    };
    break;
  }
  persist({ ...store, switches });
  window.dispatchEvent(
    new CustomEvent(SCREEN_SETTLED_EVENT, {
      detail: { screen, userId, ok },
    })
  );
}

export function readSpeedStore(): SpeedStore {
  return readStore();
}

/** Test-only reset; production code never needs to clear owner timings. */
export function resetSpeedStoreForTests(): void {
  memoryStore = null;
  switchSequence = 0;
  launchMarked = false;
}

export function isPrimaryScreen(value: string | null | undefined): value is PrimaryScreen {
  return value === 'today' || value === 'jobs' || value === 'meetings' || value === 'travel';
}

export function screenLabel(screen: SpineLens | PrimaryScreen): string {
  if (screen === 'today') return 'Today';
  if (screen === 'jobs') return 'Jobs';
  if (screen === 'meetings') return 'Meetings';
  return 'Travel';
}
