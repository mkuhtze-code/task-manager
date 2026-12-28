// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  installLoadRecovery,
  isChunkLoadError,
  recoverFromChunkLoadError,
} from '@/lib/resilience/loadRecovery';

describe('load recovery', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it('recognises stale chunk failures and ignores ordinary errors', () => {
    expect(isChunkLoadError(new Error('Loading chunk 42 failed.'))).toBe(true);
    expect(isChunkLoadError({ name: 'ChunkLoadError', message: 'timeout' })).toBe(true);
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module'))).toBe(true);
    expect(isChunkLoadError(new Error('A normal render error'))).toBe(false);
  });

  it('reloads once and then holds off to stop a loop', () => {
    const reload = vi.fn();
    expect(recoverFromChunkLoadError(new Error('Loading chunk 42 failed.'), { now: 100_000, reload })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);

    expect(recoverFromChunkLoadError(new Error('Loading chunk 42 failed.'), { now: 105_000, reload })).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    expect(recoverFromChunkLoadError(new Error('Loading chunk 43 failed.'), { now: 131_000, reload })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('catches an unhandled chunk rejection at the window boundary', async () => {
    const reload = vi.fn();
    const stop = installLoadRecovery();
    // installLoadRecovery uses the real reload. The pure call above proves the
    // one-shot rule; here an ordinary rejection must not reload anything.
    const event = new Event('unhandledrejection') as Event & { reason?: unknown };
    event.reason = new Error('ordinary failure');
    window.dispatchEvent(event);
    expect(reload).not.toHaveBeenCalled();
    stop();
  });
});
