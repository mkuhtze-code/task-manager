'use client';

import { useEffect, useRef } from 'react';

type PersistedSurfaceState<T> = {
  version: 1;
  state: T;
  scrollY: number;
  scrollRegions?: Record<string, number>;
};

type PendingWrite = {
  key: string;
  timer: number;
};

const SCROLL_REGION_SELECTORS = {
  navigator: '.desk-workspace__navigator .desk-workspace__region-scroll',
  main: '.desk-workspace__main .desk-workspace__region-scroll',
  inspector: '.desk-workspace__inspector .desk-workspace__region-scroll',
} as const;

function readSnapshot<T>(key: string): PersistedSurfaceState<T> | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<PersistedSurfaceState<T>>;
    if (
      value.version !== 1 ||
      value.state == null ||
      typeof value.scrollY !== 'number' ||
      !Number.isFinite(value.scrollY) ||
      value.scrollY < 0
    ) {
      return null;
    }
    return value as PersistedSurfaceState<T>;
  } catch {
    return null;
  }
}

function readScrollRegions(): Record<string, number> | undefined {
  const positions: Record<string, number> = {};
  for (const [region, selector] of Object.entries(SCROLL_REGION_SELECTORS)) {
    const element = document.querySelector<HTMLElement>(selector);
    if (element) positions[region] = Math.max(0, element.scrollTop || 0);
  }
  return Object.keys(positions).length ? positions : undefined;
}

function restoreScrollRegions(positions?: Record<string, number>) {
  if (!positions) return;
  for (const [region, selector] of Object.entries(SCROLL_REGION_SELECTORS)) {
    const position = positions[region];
    if (typeof position !== 'number' || !Number.isFinite(position) || position < 0) continue;
    const element = document.querySelector<HTMLElement>(selector);
    if (element) element.scrollTop = position;
  }
}

function writeSnapshot<T>(key: string, snapshot: PersistedSurfaceState<T>) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(snapshot));
  } catch {
    // State restoration is best-effort; storage restrictions must not block navigation.
  }
}

/**
 * Preserve a surface's small, non-sensitive view state and scroll positions
 * across client-side navigation. Data and drafts remain owned by their normal
 * stores; this hook only restores presentation state after the surface is ready.
 */
export function useSurfaceReturnState<T>(
  key: string | null,
  state: T,
  restoreState: (state: T) => void,
  ready: boolean,
) {
  const stateRef = useRef(state);
  const restoreRef = useRef(restoreState);
  const restoredKeyRef = useRef<string | null>(null);
  const pendingWriteRef = useRef<PendingWrite | null>(null);

  stateRef.current = state;
  restoreRef.current = restoreState;

  useEffect(() => {
    if (!key || !ready || restoredKeyRef.current === key) return;

    const snapshot = readSnapshot<T>(key);
    if (!snapshot) {
      restoredKeyRef.current = key;
      return;
    }

    restoreRef.current(snapshot.state);

    // Two frames allow restored filters and registered workspace regions to render
    // before scroll offsets are applied, avoiding clamping against an empty pane.
    let secondFrame = 0;
    const firstFrame = window.requestAnimationFrame(() => {
      window.scrollTo(0, snapshot.scrollY);
      secondFrame = window.requestAnimationFrame(() => {
        restoreScrollRegions(snapshot.scrollRegions);
        restoredKeyRef.current = key;
      });
    });
    return () => {
      window.cancelAnimationFrame(firstFrame);
      if (secondFrame) window.cancelAnimationFrame(secondFrame);
    };
  }, [key, ready]);

  useEffect(() => {
    const pending = pendingWriteRef.current;
    // React Strict Mode immediately re-runs effects after a simulated cleanup.
    // Cancel only that same-key write; a real account-key change still saves
    // the previous account's state under its own key.
    if (pending && pending.key === key) {
      window.clearTimeout(pending.timer);
      pendingWriteRef.current = null;
    }
    if (!key) return;

    return () => {
      const snapshot: PersistedSurfaceState<T> = {
        version: 1,
        state: stateRef.current,
        scrollY: Math.max(0, window.scrollY || 0),
        scrollRegions: readScrollRegions(),
      };
      const timer = window.setTimeout(() => {
        writeSnapshot(key, snapshot);
        if (pendingWriteRef.current?.timer === timer) {
          pendingWriteRef.current = null;
        }
      }, 0);
      pendingWriteRef.current = { key, timer };
    };
  }, [key]);
}
