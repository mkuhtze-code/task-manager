// @vitest-environment happy-dom
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeferredMount } from '@/components/DeferredMount';
import { runWhenIdle } from '@/lib/browser/idle';

describe('deferred noncritical work', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('mounts after the idle fallback and can mount early on a key press', () => {
    vi.useFakeTimers();
    const { unmount } = render(
      <DeferredMount fallbackMs={250}>
        <p>Overlay ready</p>
      </DeferredMount>,
    );
    expect(screen.queryByText('Overlay ready')).toBeNull();
    act(() => vi.advanceTimersByTime(250));
    expect(screen.getByText('Overlay ready')).toBeTruthy();
    unmount();

    render(
      <DeferredMount fallbackMs={250}>
        <p>Second overlay</p>
      </DeferredMount>,
    );
    act(() => window.dispatchEvent(new Event('keydown')));
    expect(screen.getByText('Second overlay')).toBeTruthy();
  });

  it('runs idle background work once and can cancel before it starts', () => {
    vi.useFakeTimers();
    const run = vi.fn();
    const cancel = runWhenIdle(run, 400);
    act(() => vi.advanceTimersByTime(400));
    expect(run).toHaveBeenCalledTimes(1);
    cancel();

    const cancelledRun = vi.fn();
    const cancelPending = runWhenIdle(cancelledRun, 400);
    cancelPending();
    act(() => vi.advanceTimersByTime(400));
    expect(cancelledRun).not.toHaveBeenCalled();
  });
});
