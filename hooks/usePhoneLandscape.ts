'use client';

import { useEffect, useLayoutEffect, useState } from 'react';

/**
 * Phone landscape: wide enough for two panes, short enough that a desktop
 * shell or tall header would crush the content. Keep this query in step with
 * the `@media (orientation: landscape) and (max-height: 520px) and
 * (min-width: 600px), (min-aspect-ratio: 4/3) and (max-height: 520px) and
 * (min-width: 600px)` rules in app/surfaces.css.
 *
 * The shape fallback lets a wide, short viewport show the two-pane layout even
 * when a rotation event is missed or `orientation` is slow to update.
 */
export const PHONE_LANDSCAPE_WIDTH_PX = 600;
export const PHONE_LANDSCAPE_MAX_HEIGHT_PX = 520;
export const PHONE_LANDSCAPE_ASPECT_RATIO = 4 / 3;
export const PHONE_LANDSCAPE_QUERY =
  '(orientation: landscape) and (max-height: 520px) and (min-width: 600px), ' +
  '(min-aspect-ratio: 4/3) and (max-height: 520px) and (min-width: 600px)';

/** True for a wide, short screen shape, whatever the rotation event said. */
export function isPhoneLandscapeShape(width: number, height: number): boolean {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return false;
  const short = height <= PHONE_LANDSCAPE_MAX_HEIGHT_PX;
  const wideEnough = width >= PHONE_LANDSCAPE_WIDTH_PX;
  const sideways = width > height || width / height >= PHONE_LANDSCAPE_ASPECT_RATIO;
  return short && wideEnough && sideways;
}

function readPhoneLandscape(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (typeof window.matchMedia === 'function' && window.matchMedia(PHONE_LANDSCAPE_QUERY).matches) {
      return true;
    }
  } catch {
    // Use the real viewport size below if matchMedia is unavailable.
  }
  const width = Number(window.innerWidth ?? 0);
  const height = Number(window.innerHeight ?? 0);
  return isPhoneLandscapeShape(width, height);
}

const useIsomorphicLayoutEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect;

export function usePhoneLandscape(): { isPhoneLandscape: boolean } {
  const [isPhoneLandscape, setIsPhoneLandscape] = useState(false);

  useIsomorphicLayoutEffect(() => {
    const update = () => setIsPhoneLandscape(readPhoneLandscape());
    let mediaQuery: MediaQueryList | null = null;
    try {
      mediaQuery = typeof window.matchMedia === 'function' ? window.matchMedia(PHONE_LANDSCAPE_QUERY) : null;
    } catch {
      mediaQuery = null;
    }
    const timers: number[] = [];
    const scheduleUpdate = () => {
      update();
      timers.push(window.setTimeout(update, 120), window.setTimeout(update, 480));
    };
    update();
    mediaQuery?.addEventListener?.('change', update);
    mediaQuery?.addListener?.(update);
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', scheduleUpdate);
    window.visualViewport?.addEventListener('resize', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      mediaQuery?.removeEventListener?.('change', update);
      mediaQuery?.removeListener?.(update);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', scheduleUpdate);
      window.visualViewport?.removeEventListener('resize', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);

  return { isPhoneLandscape };
}

/**
 * Track the on-screen keyboard with visualViewport and publish its height as
 * `--kb-inset` on the root. Landscape sheets use it to keep focused fields
 * above the keyboard. Also nudge a focused field into the middle of the
 * visual viewport so a sticky header or the keyboard never hides it.
 */
export function useKeyboardViewport(active: boolean): void {
  useEffect(() => {
    if (!active || typeof window === 'undefined') return;
    const root = document.documentElement;
    const viewport = window.visualViewport;

    const update = () => {
      const viewportInset = viewport
        ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
        : 0;
      // Android publishes the overlay keyboard height as --ime-inset because
      // its WebView window does not resize under edge-to-edge.
      const nativeInset = Number.parseFloat(getComputedStyle(root).getPropertyValue('--ime-inset')) || 0;
      const inset = Math.max(viewportInset, nativeInset);
      root.style.setProperty('--kb-inset', `${Math.round(inset)}px`);
      root.classList.toggle('is-keyboard-open', inset > 80);
    };

    const focusIn = (event: FocusEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      const tag = target.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT' && !target.isContentEditable) return;
      window.setTimeout(() => {
        target.scrollIntoView({ block: 'center', inline: 'nearest' });
      }, 120);
    };

    update();
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    document.addEventListener('focusin', focusIn);
    return () => {
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      document.removeEventListener('focusin', focusIn);
      root.style.removeProperty('--kb-inset');
      root.classList.remove('is-keyboard-open');
    };
  }, [active]);
}
