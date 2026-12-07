'use client';

import { useCallback, useLayoutEffect, useRef } from 'react';

/**
 * A — travelling indicator.
 *
 * One shared element moves between tabs instead of each tab lighting up alone.
 * The active tab's geometry is published as CSS custom properties on the tab
 * container; the indicator element interpolates `transform` and `width` from
 * them, so the motion is CSS-driven and respects reduced-motion in styles.
 *
 * Nothing here decides how it looks. This only measures.
 */
export function useTravellingIndicator(activeKey: string) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const tabNodes = useRef(new Map<string, HTMLButtonElement>());
  const refCallbacks = useRef(
    new Map<string, (node: HTMLButtonElement | null) => void>()
  );

  const registerTab = useCallback((key: string) => {
    const cached = refCallbacks.current.get(key);
    if (cached) return cached;
    const callback = (node: HTMLButtonElement | null) => {
      if (node) tabNodes.current.set(key, node);
      else tabNodes.current.delete(key);
    };
    refCallbacks.current.set(key, callback);
    return callback;
  }, []);

  const place = useCallback(() => {
    const container = containerRef.current;
    const active = tabNodes.current.get(activeKey);
    if (!container || !active) return;

    const frame = container.getBoundingClientRect();
    const tab = active.getBoundingClientRect();

    // Hidden (desktop rail) or not laid out yet: leave the last position alone.
    if (tab.width === 0) return;

    container.style.setProperty('--dock-indicator-x', `${tab.left - frame.left}px`);
    container.style.setProperty('--dock-indicator-w', `${tab.width}px`);

    // Only start animating after the first real placement, so the indicator
    // fades into its tab rather than sliding in from the left on load.
    if (container.dataset.indicatorReady !== 'true') {
      container.dataset.indicatorReady = 'true';
    }
  }, [activeKey]);

  useLayoutEffect(() => {
    place();
  });

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    place();

    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => place());

    if (observer) {
      observer.observe(container);
      tabNodes.current.forEach((node) => observer.observe(node));
    }

    window.addEventListener('resize', place);
    window.addEventListener('orientationchange', place);

    // Labels settle after the webfont loads; re-measure without animating a
    // correction if the tab widths shifted.
    let cancelled = false;
    void document.fonts?.ready.then(() => {
      if (!cancelled) place();
    });

    return () => {
      cancelled = true;
      observer?.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('orientationchange', place);
    };
  }, [place]);

  return { containerRef, registerTab };
}

export default useTravellingIndicator;
