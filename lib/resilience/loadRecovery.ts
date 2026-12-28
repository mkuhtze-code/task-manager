/**
 * Recover once from a stale or missing code chunk after a deployment.
 *
 * A new build replaces hashed script files. A device that kept an old page or
 * old service-worker shell can ask for a file that no longer exists. Reloading
 * gets a fresh document that names the current files. A short cooldown stops a
 * reload loop when the network or the server is the real problem.
 */
const RECOVERY_KEY = 'dokkit:load-recovery-at';
const RECOVERY_COOLDOWN_MS = 30_000;
let lastAttemptAt = 0;

const CHUNK_ERROR_PATTERNS = [
  /ChunkLoadError/i,
  /Loading chunk\s+[\w.-]+\s+failed/i,
  /Loading CSS chunk\s+[\w.-]+\s+failed/i,
  /Failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /Importing a module script failed/i,
  /dynamically imported module.*failed/i,
];

export function isChunkLoadError(error: unknown): boolean {
  const name =
    typeof error === 'object' && error !== null && 'name' in error
      ? String((error as { name?: unknown }).name ?? '')
      : '';
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message?: unknown }).message ?? '')
        : String(error ?? '');
  const text = `${name} ${message}`.trim();
  if (!text) return false;
  return CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(text));
}

export function recoverFromChunkLoadError(
  error: unknown,
  options: { now?: number; reload?: () => void } = {},
): boolean {
  if (!isChunkLoadError(error)) return false;
  if (typeof window === 'undefined') return false;

  const now = options.now ?? Date.now();
  let last = lastAttemptAt;
  try {
    const stored = Number(window.sessionStorage.getItem(RECOVERY_KEY) ?? 0);
    if (Number.isFinite(stored)) last = Math.max(last, stored);
  } catch {
    // Storage can be unavailable in restricted browser modes. The in-memory
    // guard still covers the current page.
  }
  if (now - last < RECOVERY_COOLDOWN_MS) return false;

  lastAttemptAt = now;
  try {
    window.sessionStorage.setItem(RECOVERY_KEY, String(now));
  } catch {
    // A reload still has a chance to recover even when storage is blocked.
  }
  const reload = options.reload ?? (() => window.location.reload());
  reload();
  return true;
}

/** Catch stale-chunk failures that never reach the React error boundary. */
export function installLoadRecovery(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => undefined;
  }

  const onError = (event: ErrorEvent) => {
    const target = event.target as HTMLElement | null;
    if (target && target !== (window as unknown as EventTarget) && target.tagName === 'SCRIPT') {
      recoverFromChunkLoadError('Loading chunk failed');
      return;
    }
    recoverFromChunkLoadError(event.error ?? event.message);
  };

  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    recoverFromChunkLoadError(event.reason);
  };

  window.addEventListener('error', onError, true);
  window.addEventListener('unhandledrejection', onUnhandledRejection);
  return () => {
    window.removeEventListener('error', onError, true);
    window.removeEventListener('unhandledrejection', onUnhandledRejection);
  };
}
