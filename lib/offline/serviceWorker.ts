const SERVICE_WORKER_URL = '/app/sw.js';
const SERVICE_WORKER_SCOPE = '/app';
let registrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

/** Same-origin Next static files referenced by the cached Today document. */
export function extractNextAssetUrls(html: string): string[] {
  const matches = html.match(/\/app\/_next\/static\/[^"'\s<>)]+/g) ?? [];
  return [...new Set(matches.map((url) => url.replace(/&amp;/g, '&')))];
}

export function registerOfflineShell(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return Promise.resolve(null);
  }
  if (registrationPromise) return registrationPromise;
  registrationPromise = (async () => {
    try {
      const existing = await navigator.serviceWorker.getRegistration(SERVICE_WORKER_SCOPE);
      if (existing) {
        // Check for a newer worker on each open. The old shell had no update
        // check, so a corrected worker could sit unused for days.
        void existing.update().catch(() => undefined);
        return existing;
      }
      const registration = await navigator.serviceWorker.register(SERVICE_WORKER_URL, {
        scope: SERVICE_WORKER_SCOPE,
      });
      void registration.update().catch(() => undefined);
      return registration;
    } catch {
      return null;
    }
  })();
  return registrationPromise;
}

export function scheduleOfflineShellRegistration(): () => void {
  if (typeof window === 'undefined') return () => undefined;
  let cancelled = false;
  let timer: number | undefined;
  let idle: number | undefined;
  const run = () => {
    if (!cancelled) void registerOfflineShell();
  };
  const start = () => {
    timer = window.setTimeout(() => {
      const w = window as Window & {
        requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number;
      };
      if (typeof w.requestIdleCallback === 'function') {
        idle = w.requestIdleCallback(run, { timeout: 1500 });
      } else {
        run();
      }
    }, 800);
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
  return () => {
    cancelled = true;
    window.removeEventListener('load', start);
    if (timer !== undefined) window.clearTimeout(timer);
    const w = window as Window & { cancelIdleCallback?: (id: number) => void };
    if (idle !== undefined && typeof w.cancelIdleCallback === 'function') {
      w.cancelIdleCallback(idle);
    }
  };
}
