'use client';

import { useEffect, useLayoutEffect, useState } from 'react';

/**
 * Phone landscape: wide enough for two panes, short enough that a desktop
 * shell or tall header would crush the content. Keep this query in step with
 * the `@media (orientation: landscape) and (max-height: 520px) and
 * (min-width: 600px)` rules in app/landscape.css.
 */
export const PHONE_LANDSCAPE_QUERY =
  '(orientation: landscape) and (max-height: 520px) and (min-width: 600px)';

const useIsomorphicLayoutEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect;

export function usePhoneLandscape(): { isPhoneLandscape: boolean } {
  const [isPhoneLandscape, setIsPhoneLandscape] = useState(false);

  useIsomorphicLayoutEffect(() => {
    const mediaQuery = window.matchMedia(PHONE_LANDSCAPE_QUERY);
    const update = () => setIsPhoneLandscape(mediaQuery.matches);
    update();
    mediaQuery.addEventListener('change', update);
    return () => mediaQuery.removeEventListener('change', update);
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
      const inset = viewport
        ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
        : 0;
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
