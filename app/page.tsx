'use client';

/**
 * Today route entry.
 * Auth is established by AuthProvider in the root layout.
 * This file only gates on authReady / session, then mounts TodayPage.
 */

import { useEffect } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import PrimaryLoadingShell from '@/components/instrument/PrimaryLoadingShell';
import './today.css';

const loadingShell = () => (
  <div className="auth-shell" aria-busy="true" aria-label="Loading" style={{ minHeight: '100dvh' }} />
);

// Signed-in opens need the day, signed-out opens need the sign-in card. Split
// them so a signed-in phone does not download the sign-in screen or desktop
// chrome before Today can appear.
const TodayPage = dynamic(
  () => import('@/components/today/TodayPage').then((m) => m.TodayPage),
  { ssr: false, loading: () => <PrimaryLoadingShell surface="today" /> },
);
const AuthScreen = dynamic(
  () => import('@/components/AuthScreen').then((m) => m.AuthScreen),
  { ssr: false, loading: loadingShell },
);
import { useTodayAuth } from '@/hooks/useTodayAuth';

// A returning signed-in device starts the Today chunk while auth settles, so
// cold start does not wait for the route chunk after the session check.
if (typeof window !== 'undefined') {
  try {
    if (window.localStorage.getItem('dokkit-has-signed-in') === 'true') {
      void import('@/components/today/TodayPage');
    }
  } catch {
    // Storage can be unavailable; the normal dynamic import still loads.
  }
}

export default function Home() {
  const router = useRouter();
  const {
    session,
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
  } = useTodayAuth();

  useEffect(() => {
    if (!authReady || !session || typeof window === 'undefined') return;
    const returnTo = window.sessionStorage.getItem('dokkit-oauth-return');
    if (returnTo && returnTo.startsWith('/oauth/consent?authorization_id=')) {
      window.sessionStorage.removeItem('dokkit-oauth-return');
      router.replace(returnTo);
    }
  }, [authReady, session, router]);

  // Avoid login flash: do not treat session===null as signed-out until ready.
  if (!authReady) {
    return (
      <div
        className="auth-shell"
        aria-busy="true"
        aria-label="Loading"
        style={{ minHeight: '100dvh' }}
      />
    );
  }

  if (!session) {
    return (
      <AuthScreen
        hasSignedInBefore={hasSignedInBefore}
        isNewUser={isNewUser}
        setIsNewUser={setIsNewUser}
        showForgotPassword={showForgotPassword}
        setShowForgotPassword={setShowForgotPassword}
        signingInWithGoogle={signingInWithGoogle}
        onGoogleSignIn={signInWithGoogle}
        signInError={signInError}
        email={email}
        setEmail={setEmail}
        password={password}
        setPassword={setPassword}
        onPasswordSignIn={signInWithPassword}
        onPasswordSignUp={signUpWithPassword}
        onForgotPassword={handleForgotPassword}
        forgotPasswordSent={forgotPasswordSent}
        setForgotPasswordSent={setForgotPasswordSent}
        magicLinkSent={magicLinkSent}
        setMagicLinkSent={setMagicLinkSent}
        onMagicLink={handleMagicLink}
      />
    );
  }

  return <TodayPage />;
}
