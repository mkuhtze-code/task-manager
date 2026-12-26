// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  signInWithOtp: vi.fn(),
  signInWithOAuth: vi.fn(),
  resetPasswordForEmail: vi.fn(),
}));

vi.mock('@/lib/supabaseClient', () => ({
  supabase: { auth: mocks },
}));

vi.mock('@/lib/auth/AuthContext', () => ({
  useAuth: () => ({ session: null, setSession: vi.fn(), authReady: true }),
}));

import { describeAuthError, useTodayAuth } from '@/hooks/useTodayAuth';

function formEvent() {
  return { preventDefault: vi.fn() } as unknown as React.FormEvent;
}

describe('auth error copy', () => {
  it('turns raw Supabase errors into clear messages', () => {
    expect(describeAuthError({ message: 'Invalid login credentials' }, 'Could not sign in.')).toBe(
      'Email or password is not correct.'
    );
    expect(
      describeAuthError({ message: 'Signups not allowed for this instance' }, 'Could not sign in.')
    ).toBe('New sign-ups are closed right now. Please contact support@dokkit.space.');
    expect(
      describeAuthError({ message: 'Error sending confirmation email' }, 'Fallback')
    ).toBe(
      'We could not send the email right now. Try Google or your password instead. If it keeps failing, contact support@dokkit.space.'
    );
    expect(describeAuthError({ message: 'Invalid email address' }, 'Fallback')).toBe(
      'Check the email address and try again.'
    );
    expect(describeAuthError({ message: 'Too many requests: rate limit' }, 'Fallback')).toBe(
      'Too many emails requested. Wait a minute and try again.'
    );
    expect(describeAuthError({ message: 'Something odd' }, 'Could not sign in.')).toBe(
      'Could not sign in. (Something odd)'
    );
    expect(describeAuthError(null, 'Could not sign in.')).toBe('Could not sign in.');
  });
});

describe('useTodayAuth error handling', () => {
  const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;
  const originalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.NEXT_PUBLIC_SITE_URL;
  });

  afterEach(() => {
    if (originalAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
    if (originalSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
    else process.env.NEXT_PUBLIC_SITE_URL = originalSiteUrl;
  });

  it('shows a clear error when password sign-in fails', async () => {
    mocks.signInWithPassword.mockResolvedValue({
      data: { session: null },
      error: { message: 'Invalid login credentials' },
    });
    const { result } = renderHook(() => useTodayAuth());

    await act(async () => {
      await result.current.signInWithPassword(formEvent());
    });

    expect(result.current.signInError).toBe('Email or password is not correct.');
  });

  it('creates a password account and leaves no error when a session returns', async () => {
    mocks.signUp.mockResolvedValue({
      data: { session: { access_token: 't' }, user: { id: 'u1' } },
      error: null,
    });
    const { result } = renderHook(() => useTodayAuth());

    await act(async () => {
      result.current.setEmail('new@example.com');
      result.current.setPassword('secret123');
    });
    await act(async () => {
      await result.current.signUpWithPassword(formEvent());
    });

    expect(mocks.signUp).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'new@example.com', password: 'secret123' })
    );
    expect(result.current.signInError).toBe('');
  });

  it('shows a clear error when account creation fails', async () => {
    mocks.signUp.mockResolvedValue({
      data: { session: null },
      error: { message: 'Signups not allowed for this instance' },
    });
    const { result } = renderHook(() => useTodayAuth());

    await act(async () => {
      await result.current.signUpWithPassword(formEvent());
    });

    expect(result.current.signInError).toBe(
      'New sign-ups are closed right now. Please contact support@dokkit.space.'
    );
  });

  it('shows the error and keeps the form when a magic link fails', async () => {
    mocks.signInWithOtp.mockResolvedValue({
      data: {},
      error: { message: 'Error sending confirmation email' },
    });
    const { result } = renderHook(() => useTodayAuth());

    await act(async () => {
      result.current.setEmail('new@example.com');
    });
    await act(async () => {
      await result.current.handleMagicLink(formEvent());
    });

    expect(mocks.signInWithOtp).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'new@example.com',
        options: expect.objectContaining({ emailRedirectTo: expect.stringMatching(/\/app$/) }),
      })
    );
    expect(result.current.signInError).toMatch(/could not send the email right now/i);
    expect(result.current.magicLinkSent).toBe(false);
  });

  it('shows an error and re-enables Google sign-in when it throws', async () => {
    mocks.signInWithOAuth.mockRejectedValue(new Error('Network down'));
    const { result } = renderHook(() => useTodayAuth());

    await act(async () => {
      await result.current.signInWithGoogle();
    });

    expect(result.current.signInError).toMatch(/Failed to sign in with Google/);
    expect(result.current.signingInWithGoogle).toBe(false);
  });

  it('marks a magic link as sent only on success', async () => {
    mocks.signInWithOtp.mockResolvedValue({ data: {}, error: null });
    const { result } = renderHook(() => useTodayAuth());

    await act(async () => {
      await result.current.handleMagicLink(formEvent());
    });

    expect(result.current.signInError).toBe('');
    expect(result.current.magicLinkSent).toBe(true);
  });

  it('sends magic links to the live www app even when the apex domain is open', async () => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://dokkit.space/app';
    mocks.signInWithOtp.mockResolvedValue({ data: {}, error: null });
    const { result } = renderHook(() => useTodayAuth());

    await act(async () => {
      result.current.setEmail('new@example.com');
    });
    await act(async () => {
      await result.current.handleMagicLink(formEvent());
    });

    expect(mocks.signInWithOtp).toHaveBeenCalledWith(
      expect.objectContaining({
        options: { emailRedirectTo: 'https://www.dokkit.space/app' },
      })
    );
  });

  it('sends password reset links to the live www recovery screen', async () => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://dokkit.space/app';
    mocks.resetPasswordForEmail.mockResolvedValue({ error: null });
    const { result } = renderHook(() => useTodayAuth());

    await act(async () => {
      result.current.setEmail('new@example.com');
    });
    await act(async () => {
      await result.current.handleForgotPassword(formEvent());
    });

    expect(mocks.resetPasswordForEmail).toHaveBeenCalledWith('new@example.com', {
      redirectTo: 'https://www.dokkit.space/app/reset-password',
    });
    expect(result.current.forgotPasswordSent).toBe(true);
  });
});
