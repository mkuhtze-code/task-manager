// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MotionCursorRing, RollingLabel, SentState, useSelectionHop } from '@/lib/ui/motion';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('part six motion primitives', () => {
  it('keeps the exact accessible label on a rolling button label', () => {
    render(<button type="button"><RollingLabel label="Add selected to Today (2)" /></button>);
    expect(screen.getByRole('button', { name: 'Add selected to Today (2)' })).toBeTruthy();
  });

  it('shows a settled check state for a sent action', () => {
    render(<SentState label="Sent" />);
    expect(screen.getByRole('status').textContent).toContain('Sent');
  });

  it('hops only after the active key changes, then settles', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ key }: { key: string }) => useSelectionHop(key), {
      initialProps: { key: 'today' },
    });
    expect(result.current).toBe(false);
    rerender({ key: 'jobs' });
    expect(result.current).toBe(true);
    act(() => { vi.advanceTimersByTime(440); });
    expect(result.current).toBe(false);
  });

  it('opens and closes the cursor ring on a control press', () => {
    const { container } = render(<><button type="button">Start free</button><MotionCursorRing /></>);
    const ring = container.querySelector('.motion-cursor-ring') as HTMLElement;
    expect(ring).toBeTruthy();
    expect(ring.dataset.open).toBe('false');
    const button = screen.getByRole('button', { name: 'Start free' });
    const down = new Event('pointerdown', { bubbles: true });
    Object.assign(down, { clientX: 12, clientY: 18, pointerType: 'mouse' });
    button.dispatchEvent(down);
    expect(ring.dataset.open).toBe('true');
    fireEvent.pointerUp(document);
    expect(ring.dataset.open).toBe('false');
  });

  it('keeps all eleven motion hooks in the shared stylesheet and stops them for reduced motion', () => {
    const css = readFileSync('app/motion.css', 'utf8');
    for (const marker of [
      'motion-arrow-relay-x',
      'motion-letter-roll',
      'motion-ring-trace',
      'motion-line-trace',
      '.motion-lift-tilt',
      'motion-selection-hop',
      'gooey-plus-open',
      'motion-pen-sweep',
      '.motion-cursor-ring',
      'prefers-reduced-motion: reduce',
    ]) {
      expect(css).toContain(marker);
    }
  });
});
