// @vitest-environment happy-dom
import { act, render, screen, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ authReady: true }));
vi.mock('@/lib/auth/AuthContext', () => ({ useAuth: () => ({ authReady: mocks.authReady }) }));

import DokkitSplash from '@/components/DokkitSplash';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('Dokkit initial app-open splash', () => {
  beforeEach(() => {
    mocks.authReady = true;
    window.sessionStorage.clear();
    document.documentElement.removeAttribute('data-dokkit-splash-seen');
  });

  afterEach(() => {
    window.sessionStorage.clear();
    document.documentElement.removeAttribute('data-dokkit-splash-seen');
    vi.useRealTimers();
  });

  it('is present in server-rendered HTML before React hydration', () => {
    const html = renderToString(<DokkitSplash />);
    expect(html).toContain('Dokkit loading');
    expect(html).toContain('/app/android-chrome-512.png');
    expect(html).toContain('dokkit-wordmark');
  });

  it('shows once and records the current browser session', async () => {
    render(<DokkitSplash />);
    expect(screen.getByRole('status', { name: 'Dokkit loading' })).toBeTruthy();
    await waitFor(() => {
      expect(window.sessionStorage.getItem('dokkit-splash-seen')).toBe('1');
    });
  });

  it('holds the splash until auth is ready, then completes the hand-off', async () => {
    mocks.authReady = false;
    vi.useFakeTimers();
    const view = render(<DokkitSplash />);
    await act(async () => {
      vi.advanceTimersByTime(4000);
    });
    expect(screen.getByRole('status', { name: 'Dokkit loading' })).toBeTruthy();

    mocks.authReady = true;
    view.rerender(<DokkitSplash />);
    await act(async () => {
      vi.advanceTimersByTime(900);
    });
    expect(screen.queryByRole('status', { name: 'Dokkit loading' })).toBeNull();
  });

  it('does not flash on a repeat app open in the same session', async () => {
    window.sessionStorage.setItem('dokkit-splash-seen', '1');
    render(<DokkitSplash />);
    await waitFor(() => {
      expect(screen.queryByRole('status', { name: 'Dokkit loading' })).toBeNull();
    });
  });

  it('has the complete logo, wordmark, backdrop and reduced-motion animation states', () => {
    const css = read('app/components.css');
    const layout = read('app/layout.tsx');
    expect(css).toContain('@keyframes dokkit-logo-land');
    expect(css).toContain('@keyframes dokkit-impact');
    expect(css).toContain('.dokkit-splash-backdrop.exit');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('html[data-dokkit-splash-seen="1"] .dokkit-splash-backdrop');
    expect(layout).toContain('data-dokkit-splash-seen');
    expect(layout).toContain('DokkitShareFilesNative');
  });
});
