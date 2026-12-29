'use client';

import { useEffect, useState, type ReactNode } from 'react';

/**
 * Mounts noncritical overlays after the first screen is interactive.
 * A pointer or key action mounts them at once, and a bounded idle timeout
 * makes sure they still arrive on a quiet page.
 */
export function DeferredMount({
  children,
  timeoutMs = 800,
  fallbackMs = 250,
}: {
  children: ReactNode;
  timeoutMs?: number;
  fallbackMs?: number;
}) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (ready) return;
    let cancelled = false;
    let idleId: number | null = null;
    let timerId: number | null = null;

    const show = () => {
      if (cancelled) return;
      cancelled = true;
      setReady(true);
    };

    const schedule = () => {
      if (cancelled) return;
      if (typeof window.requestIdleCallback === 'function') {
        idleId = window.requestIdleCallback(show, { timeout: timeoutMs });
      } else {
        timerId = window.setTimeout(show, fallbackMs);
      }
    };

    schedule();
    window.addEventListener('pointerdown', show, { passive: true });
    window.addEventListener('keydown', show);
    window.addEventListener('touchstart', show, { passive: true });

    return () => {
      cancelled = true;
      if (idleId != null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId);
      }
      if (timerId != null) window.clearTimeout(timerId);
      window.removeEventListener('pointerdown', show);
      window.removeEventListener('keydown', show);
      window.removeEventListener('touchstart', show);
    };
  }, [ready, timeoutMs, fallbackMs]);

  return ready ? <>{children}</> : null;
}
