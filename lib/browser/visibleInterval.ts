/**
 * Run a polling callback only while the page is visible.
 *
 * Hidden tabs and backgrounded apps do not need clock ticks or polling. When
 * the page becomes visible again, the callback runs once at once so the screen
 * catches up, then the interval resumes. Listeners are removed on stop.
 */
export type VisibleIntervalOptions = {
  /** Run the callback once when the page becomes visible again. Default true. */
  runOnVisible?: boolean;
};

export function startVisibleInterval(
  callback: () => void,
  intervalMs: number,
  options: VisibleIntervalOptions = {},
): () => void {
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    !Number.isFinite(intervalMs) ||
    intervalMs <= 0
  ) {
    return () => undefined;
  }

  let timer: number | null = null;
  let lastResumeAt = 0;
  const isVisible = () => document.visibilityState !== 'hidden';

  const stop = () => {
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
  };

  const start = () => {
    if (timer !== null || !isVisible()) return;
    timer = window.setInterval(() => {
      if (!isVisible()) {
        stop();
        return;
      }
      callback();
    }, intervalMs);
  };

  const resume = () => {
    if (!isVisible()) return;
    const now = Date.now();
    if (options.runOnVisible !== false && now - lastResumeAt > 250) {
      callback();
    }
    lastResumeAt = now;
    start();
  };

  const onVisibilityChange = () => {
    if (isVisible()) resume();
    else stop();
  };

  const suspend = () => stop();

  start();
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pageshow', resume);
  window.addEventListener('pagehide', suspend);

  return () => {
    stop();
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pageshow', resume);
    window.removeEventListener('pagehide', suspend);
  };
}
