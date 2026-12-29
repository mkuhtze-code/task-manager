/**
 * Runs background work after the first screen has had a chance to settle.
 * Returns a cancel function so effect cleanup always stops a pending task.
 */
export function runWhenIdle(task: () => void, timeoutMs = 1500): () => void {
  let cancelled = false;
  let idleId: number | null = null;
  let timerId: number | null = null;

  const run = () => {
    if (cancelled) return;
    cancelled = true;
    task();
  };

  if (typeof window.requestIdleCallback === 'function') {
    idleId = window.requestIdleCallback(run, { timeout: timeoutMs });
  } else {
    timerId = window.setTimeout(run, Math.min(timeoutMs, 250));
  }

  return () => {
    cancelled = true;
    if (idleId != null && typeof window.cancelIdleCallback === 'function') {
      window.cancelIdleCallback(idleId);
    }
    if (timerId != null) window.clearTimeout(timerId);
  };
}
