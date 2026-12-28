// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useVisibleInterval } from '@/hooks/useVisibleInterval';

const originalVisibility = Object.getOwnPropertyDescriptor(document, 'visibilityState');

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('useVisibleInterval', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setVisibility('visible');
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalVisibility) Object.defineProperty(document, 'visibilityState', originalVisibility);
  });

  it('polls while visible and stops while hidden', () => {
    const callback = vi.fn();
    const { unmount } = renderHook(() => useVisibleInterval(callback, 1000));

    act(() => vi.advanceTimersByTime(3000));
    expect(callback).toHaveBeenCalledTimes(3);

    act(() => setVisibility('hidden'));
    act(() => vi.advanceTimersByTime(5000));
    expect(callback).toHaveBeenCalledTimes(3);

    act(() => setVisibility('visible'));
    expect(callback).toHaveBeenCalledTimes(4);
    act(() => vi.advanceTimersByTime(1000));
    expect(callback).toHaveBeenCalledTimes(5);

    unmount();
    act(() => vi.advanceTimersByTime(5000));
    expect(callback).toHaveBeenCalledTimes(5);
  });

  it('does not start when disabled and refreshes once on visible again', () => {
    const callback = vi.fn();
    const view = renderHook(({ enabled }) => useVisibleInterval(callback, 1000, enabled), {
      initialProps: { enabled: false },
    });
    act(() => vi.advanceTimersByTime(5000));
    expect(callback).not.toHaveBeenCalled();

    view.rerender({ enabled: true });
    act(() => vi.advanceTimersByTime(1000));
    expect(callback).toHaveBeenCalledTimes(1);

    // Page show is deduplicated with the visibility change in the same moment.
    act(() => {
      setVisibility('hidden');
      setVisibility('visible');
      window.dispatchEvent(new Event('pageshow'));
    });
    expect(callback).toHaveBeenCalledTimes(2);
  });
});
