// @vitest-environment happy-dom
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const recovery = vi.hoisted(() => ({ recoverFromChunkLoadError: vi.fn() }));
vi.mock('@/lib/resilience/loadRecovery', () => ({
  recoverFromChunkLoadError: recovery.recoverFromChunkLoadError,
}));

import ErrorBoundary from '@/components/ErrorBoundary';

function Broken({ error }: { error: Error }): never {
  throw error;
}

describe('ErrorBoundary chunk recovery', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    recovery.recoverFromChunkLoadError.mockReset();
  });

  it('shows a reloading state when a stale chunk recovers', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    recovery.recoverFromChunkLoadError.mockReturnValue(true);
    render(
      <ErrorBoundary>
        <Broken error={new Error('Loading chunk 42 failed.')} />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('status').textContent).toContain('Reloading Dokkit');
    expect(recovery.recoverFromChunkLoadError).toHaveBeenCalledTimes(1);
  });

  it('keeps the recovery card for an ordinary error', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    recovery.recoverFromChunkLoadError.mockReturnValue(false);
    render(
      <ErrorBoundary>
        <Broken error={new Error('ordinary failure')} />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert').textContent).toContain("Something didn't load right");
  });
});
