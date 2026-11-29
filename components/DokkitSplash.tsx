'use client';

import { useEffect, useState } from 'react';

/**
 * First-open brand reveal.
 *
 * The splash is server-rendered so it is present on the very first paint,
 * rather than appearing after React hydration. The root-layout head script
 * hides it before paint on repeat opens in the same browser session.
 */
export default function DokkitSplash() {
  const [phase, setPhase] = useState(0);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    try {
      if (sessionStorage.getItem('dokkit-splash-seen') === '1') {
        setGone(true);
        return;
      }
      sessionStorage.setItem('dokkit-splash-seen', '1');
    } catch {
      // Storage can be unavailable in private/restricted browsing contexts.
      // The first-open reveal should still work in that case.
    }

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      const finish = window.setTimeout(() => setGone(true), 350);
      return () => window.clearTimeout(finish);
    }

    // Align the scene hand-off to the logo's CSS animation start, not
    // hydration time. This keeps the wordmark reveal attached to the mark.
    const img = document.getElementById('dokkitLogoImg');
    const land = img && typeof img.getAnimations === 'function'
      ? img.getAnimations().find(
          (animation) =>
            (animation as { animationName?: string }).animationName === 'dokkit-logo-land'
        )
      : undefined;
    let cssStart = performance.now();
    if (land?.startTime != null && land.effect) {
      cssStart = land.startTime - (land.effect.getTiming().delay ?? 0);
    }
    const at = (target: number) => Math.max(0, cssStart + target - performance.now());

    const wordmark = window.setTimeout(() => setPhase(1), at(1120));
    const fade = window.setTimeout(() => setPhase(2), at(2850));
    const remove = window.setTimeout(() => setGone(true), at(3650));

    return () => {
      window.clearTimeout(wordmark);
      window.clearTimeout(fade);
      window.clearTimeout(remove);
    };
  }, []);

  if (gone) return null;

  const backdropClass = phase >= 2 ? 'dokkit-splash-backdrop exit' : 'dokkit-splash-backdrop';
  const logoClass = phase >= 1 ? 'dokkit-splash-scene dokkit-splash-scene--logo exit' : 'dokkit-splash-scene dokkit-splash-scene--logo';
  const wordClass = phase >= 1 ? 'dokkit-splash-scene dokkit-splash-scene--word in' : 'dokkit-splash-scene dokkit-splash-scene--word';

  return (
    <div className={backdropClass} role="status" aria-label="Dokkit loading" aria-live="polite">
      <div className={logoClass} id="dokkitLogoScene" aria-hidden="true">
        <div className="dokkit-impact" />
        <img id="dokkitLogoImg" src="/app/android-chrome-512.png" alt="" />
      </div>

      <div className={wordClass} id="dokkitWordScene">
        <h1 className="dokkit-wordmark">Dokkit</h1>
      </div>
    </div>
  );
}
