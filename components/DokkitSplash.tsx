'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth/AuthContext';

/**
 * First-open brand reveal.
 *
 * The splash is server-rendered so it is present on the very first paint.
 * A tiny root-layout head script suppresses it before paint on repeat opens
 * in the same browser session. The reveal hands off only after auth resolves.
 */
export default function DokkitSplash() {
  const { authReady } = useAuth();
  const [phase, setPhase] = useState(0);
  const [sequenceDone, setSequenceDone] = useState(false);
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
    }

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      setSequenceDone(true);
      return;
    }

    // Keep this in sync with the 80ms CSS animation delay below.
    const logoAnimationDelayMs = 80;
    const img = document.getElementById('dokkitLogoImg');
    const land = img && typeof img.getAnimations === 'function'
      ? img.getAnimations().find(
          (animation) =>
            (animation as { animationName?: string }).animationName === 'dokkit-logo-land'
        )
      : undefined;
    let cssStart = performance.now();
    if (land?.startTime != null) {
      // Animation.startTime is CSSNumberish (number | string) in current DOM typings.
      const animationStart = Number(land.startTime);
      if (Number.isFinite(animationStart)) {
        cssStart = animationStart - logoAnimationDelayMs;
      }
    }
    const at = (target: number) => Math.max(0, cssStart + target - performance.now());

    const wordmark = window.setTimeout(() => setPhase(1), at(260));
    const finishSequence = window.setTimeout(() => setSequenceDone(true), at(700));

    return () => {
      window.clearTimeout(wordmark);
      window.clearTimeout(finishSequence);
    };
  }, []);

  useEffect(() => {
    if (!authReady || !sequenceDone || gone) return;

    setPhase(2);
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const remove = window.setTimeout(() => setGone(true), reducedMotion ? 40 : 220);
    return () => window.clearTimeout(remove);
  }, [authReady, sequenceDone, gone]);

  if (gone) return null;

  const backdropClass = phase >= 2 ? 'dokkit-splash-backdrop exit' : 'dokkit-splash-backdrop';
  const logoClass = phase >= 1 ? 'dokkit-splash-scene dokkit-splash-scene--logo exit' : 'dokkit-splash-scene dokkit-splash-scene--logo';
  const wordClass = phase >= 1 ? 'dokkit-splash-scene dokkit-splash-scene--word in' : 'dokkit-splash-scene dokkit-splash-scene--word';

  return (
    <div
      className={backdropClass}
      role="status"
      aria-label="Dokkit loading"
      aria-live="polite"
      onClick={() => setSequenceDone(true)}
    >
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
