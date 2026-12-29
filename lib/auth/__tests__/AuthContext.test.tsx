// @vitest-environment happy-dom
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  unsubscribe: vi.fn(),
}));

vi.mock('@/lib/supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: mocks.getSession,
      onAuthStateChange: mocks.onAuthStateChange,
    },
  },
}));

import { AUTH_READY_TIMEOUT_MS, AuthProvider, useAuth } from '@/lib/auth/AuthContext';

function Probe() {
  const { authReady, session } = useAuth();
  return <p>{authReady ? (session ? 'signed-in' : 'signed-out') : 'waiting'}</p>;
}

describe('AuthProvider recovery', () => {
  afterEach(() => {
    vi.useRealTimers();
    window.localStorage.clear();
    vi.clearAllMocks();
  });

  it('settles as signed out when the session read hangs or rejects', async () => {
    vi.useFakeTimers();
    mocks.getSession.mockReturnValue(new Promise(() => undefined));
    mocks.onAuthStateChange.mockReturnValue({
      data: { subscription: { unsubscribe: mocks.unsubscribe } },
    });

    render(<AuthProvider><Probe /></AuthProvider>);
    expect(screen.getByText('waiting')).toBeTruthy();

    await act(async () => {
      vi.advanceTimersByTime(AUTH_READY_TIMEOUT_MS);
    });
    expect(screen.getByText('signed-out')).toBeTruthy();
  });

  it('still adopts a session that arrives through the listener', async () => {
    vi.useFakeTimers();
    let listener: ((event: string, session: unknown) => void) | null = null;
    mocks.getSession.mockReturnValue(new Promise(() => undefined));
    mocks.onAuthStateChange.mockImplementation((callback) => {
      listener = callback;
      return { data: { subscription: { unsubscribe: mocks.unsubscribe } } };
    });

    render(<AuthProvider><Probe /></AuthProvider>);
    await act(async () => {
      vi.advanceTimersByTime(AUTH_READY_TIMEOUT_MS);
    });
    expect(screen.getByText('signed-out')).toBeTruthy();

    act(() => listener?.('SIGNED_IN', { user: { id: 'user-1' } }));
    expect(screen.getByText('signed-in')).toBeTruthy();
  });
});
