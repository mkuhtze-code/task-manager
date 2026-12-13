'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { HAS_SIGNED_IN_KEY } from '@/lib/taskTypes';
import { useAuth } from '@/lib/auth/AuthContext';
import {
  APP_HOME_PATH,
  getAppRedirectUrl,
  getPasswordRecoveryRedirectUrl,
} from '@/lib/auth/redirectUrls';

/**
 * Today auth UX: session comes from AuthProvider (layout boundary).
 * Form state for AuthScreen stays here so non-Today surfaces stay lean.
 *
 * `returnPath` is the app path that magic-link and Google sign-in come back
 * to. It defaults to the app root. The Account page asks for its own path, so
 * a team invitee lands on the invite they came to accept.
 */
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

  async function signInWithPassword(e: FormEvent) {
    e.preventDefault();
    setSignInError('');
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setSignInError(error.message);
  }

  async function handleForgotPassword(e: FormEvent) {
    e.preventDefault();
    setSignInError('');
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: getPasswordRecoveryRedirectUrl(window.location.origin),
    });
    if (error) {
      setSignInError(error.message);
      return;
    }
    setForgotPasswordSent(true);
  }

  async function handleMagicLink(e: FormEvent) {
    e.preventDefault();
    setSignInError('');
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: getAppRedirectUrl(window.location.origin, returnPath) },
    });
    if (error) {
      setSignInError(
        'Could not send a sign-in link. Please check the email address and try again.'
      );
      return;
    }
    setMagicLinkSent(true);
  }

  async function signInWithGoogle() {
    setSigningInWithGoogle(true);
    setSignInError('');
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: getAppRedirectUrl(window.location.origin, returnPath) },
    });
    if (error) {
      setSignInError('Failed to sign in with Google.');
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
    handleForgotPassword,
    handleMagicLink,
    signInWithGoogle,
  };
}
