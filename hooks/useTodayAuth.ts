'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { HAS_SIGNED_IN_KEY } from '@/lib/taskTypes';
import { useAuth } from '@/lib/auth/AuthContext';
import {
  APP_HOME_PATH,
  getAppRedirectUrl,
  getAuthOrigin,
  getPasswordRecoveryRedirectUrl,
} from '@/lib/auth/redirectUrls';

/**
 * Turn a Supabase auth error into a short message a person can act on.
 * Raw server text such as "Signups not allowed for this instance" or
 * "Error sending confirmation email" is confusing on the login card.
 */
export function describeAuthError(
  error: { message?: string } | null | undefined,
  fallback: string
): string {
  const message = error?.message?.trim() ?? '';
  if (!message) return fallback;
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Email or password is not correct.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Confirm your email first. Check your inbox for the link.';
  }
  if (lower.includes('signups not allowed') || lower.includes('signup_disabled')) {
    return 'New sign-ups are closed right now. Please contact support@dokkit.space.';
  }
  if (lower.includes('rate limit') || lower.includes('too many')) {
    return 'Too many emails requested. Wait a minute and try again.';
  }
  if (
    lower.includes('error sending') ||
    lower.includes('confirmation email') ||
    lower.includes('smtp') ||
    lower.includes('magic link')
  ) {
    return 'We could not send the email right now. Try Google or your password instead. If it keeps failing, contact support@dokkit.space.';
  }
  if (lower.includes('invalid') && lower.includes('email')) {
    return 'Check the email address and try again.';
  }
  if (lower.includes('email')) {
    return 'Could not send a sign-in link. Check the email address and try again.';
  }
  return `${fallback} (${message})`;
}

/**
 * Today auth UX: session comes from AuthProvider (layout boundary).
 * Form state for AuthScreen stays here so non-Today surfaces stay lean.
 *
 * `returnPath` is the app path that magic-link and Google sign-in come back
 * to. It defaults to the app root. The Account page asks for its own path, so
 * a team invitee lands on the invite they came to accept.
 */
function browserAuthOrigin(): string {
  return getAuthOrigin(window.location.origin);
}

export function useTodayAuth(options: { returnPath?: string } = {}) {
  const returnPath = options.returnPath ?? APP_HOME_PATH;
  const { session, setSession, authReady } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [magicLinkSent, setMagicLinkSent] = useState(false);
  const [forgotPasswordSent, setForgotPasswordSent] = useState(false);
  const [signInError, setSignInError] = useState('');
  const [hasSignedInBefore, setHasSignedInBefore] = useState(false);
  const [isNewUser, setIsNewUser] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [signingInWithGoogle, setSigningInWithGoogle] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setHasSignedInBefore(window.localStorage.getItem(HAS_SIGNED_IN_KEY) === 'true');
    }
  }, []);

  // The Google button opens a Custom Tab. If the person comes back without a
  // session (cancel or failed sign-in), clear "Signing in..." instead of
  // leaving the button stuck disabled.
  useEffect(() => {
    if (!signingInWithGoogle || typeof window === 'undefined') return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const checkReturn = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        supabase.auth
          .getSession()
          .then(({ data }) => {
            if (!data.session) setSigningInWithGoogle(false);
          })
          .catch(() => setSigningInWithGoogle(false));
      }, 900);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') checkReturn();
    };
    window.addEventListener('dokkit-auth-return', checkReturn);
    window.addEventListener('focus', checkReturn);
    window.addEventListener('pageshow', checkReturn);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener('dokkit-auth-return', checkReturn);
      window.removeEventListener('focus', checkReturn);
      window.removeEventListener('pageshow', checkReturn);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [signingInWithGoogle]);

  async function signInWithPassword(e: FormEvent) {
    e.preventDefault();
    setSignInError('');
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setSignInError(describeAuthError(error, 'Could not sign in.'));
    } catch (error) {
      setSignInError(describeAuthError(error as { message?: string }, 'Could not sign in. Check your connection and try again.'));
    }
  }

  async function signUpWithPassword(e: FormEvent) {
    e.preventDefault();
    setSignInError('');
    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: getAppRedirectUrl(browserAuthOrigin(), returnPath) },
      });
      if (error) {
        setSignInError(describeAuthError(error, 'Could not create your account.'));
        return;
      }
      // If email confirmation is required, no session comes back yet.
      if (!data.session) {
        setSignInError('Check your email to confirm your account, then sign in.');
      }
    } catch (error) {
      setSignInError(
        describeAuthError(error as { message?: string }, 'Could not create your account. Check your connection and try again.')
      );
    }
  }

  async function handleForgotPassword(e: FormEvent) {
    e.preventDefault();
    setSignInError('');
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: getPasswordRecoveryRedirectUrl(browserAuthOrigin()),
      });
      if (error) {
        setSignInError(
          describeAuthError(error, 'Could not send a reset email. Check the email address and try again.')
        );
        return;
      }
      setForgotPasswordSent(true);
    } catch (error) {
      setSignInError(
        describeAuthError(error as { message?: string }, 'Could not send a reset email. Check your connection and try again.')
      );
    }
  }

  async function handleMagicLink(e: FormEvent) {
    e.preventDefault();
    setSignInError('');
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: getAppRedirectUrl(browserAuthOrigin(), returnPath) },
      });
      if (error) {
        setSignInError(
          describeAuthError(error, 'Could not send a sign-in link. Please check the email address and try again.')
        );
        return;
      }
      setMagicLinkSent(true);
    } catch (error) {
      setSignInError(
        describeAuthError(error as { message?: string }, 'Could not send a sign-in link. Check your connection and try again.')
      );
    }
  }

  async function signInWithGoogle() {
    setSigningInWithGoogle(true);
    setSignInError('');
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: getAppRedirectUrl(browserAuthOrigin(), returnPath) },
      });
      if (error) {
        setSignInError(describeAuthError(error, 'Failed to sign in with Google.'));
        setSigningInWithGoogle(false);
      }
    } catch (error) {
      setSignInError(
        describeAuthError(error as { message?: string }, 'Failed to sign in with Google. Check your connection and try again.')
      );
      setSigningInWithGoogle(false);
    }
  }

  return {
    session,
    setSession,
    authReady,
    email,
    setEmail,
    password,
    setPassword,
    magicLinkSent,
    setMagicLinkSent,
    forgotPasswordSent,
    setForgotPasswordSent,
    signInError,
    setSignInError,
    hasSignedInBefore,
    isNewUser,
    setIsNewUser,
    showForgotPassword,
    setShowForgotPassword,
    signingInWithGoogle,
    signInWithPassword,
    signUpWithPassword,
    handleForgotPassword,
    handleMagicLink,
    signInWithGoogle,
  };
}
