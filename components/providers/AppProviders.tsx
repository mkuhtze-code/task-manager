'use client';

import { useEffect, type ReactNode } from 'react';
import dynamic from 'next/dynamic';

import ErrorBoundary from '@/components/ErrorBoundary';
import DokkitSplash from '@/components/DokkitSplash';
import NativeSessionBridge from '@/components/NativeSessionBridge';
import AndroidWidgetBridge from '@/components/AndroidWidgetBridge';
import { DeferredMount } from '@/components/DeferredMount';
import { AuthProvider } from '@/lib/auth/AuthContext';
import { TodayHeaderProvider } from '@/components/today/TodayHeaderState';
import { TeamsNavProvider } from '@/components/teams/TeamNavProvider';
import { installLoadRecovery } from '@/lib/resilience/loadRecovery';

// Noncritical root overlays are split out and mounted after the first screen.
const OpenInDokkitBanner = dynamic(() => import('@/components/OpenInDokkitBanner'));
const MotionCursorRing = dynamic(() => import('@/lib/ui/motion').then((m) => m.MotionCursorRing));
const AppConfirmHost = dynamic(() => import('@/lib/ui/confirm').then((m) => m.AppConfirmHost));

/**
 * Client-side providers mounted from the root layout.
 *
 * ErrorBoundary sits outside AuthProvider so a provider-level
 * rendering failure still receives the recovery surface.
 */
export default function AppProviders({
  children,
}: {
  children: ReactNode;
}) {
  // The boot script in app/layout.tsx sets the theme before paint. React can
  // render the root tree again after hydration, which drops an attribute that
  // is not in its tree, so the stored choice is put back when the client owns
  // the document. Without this a dark page can turn light on a client refresh.
  useEffect(() => installLoadRecovery(), []);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem('dokkit-theme');
      const dark =
        stored === 'dark' ||
        ((!stored || stored === 'system') &&
          Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches));
      if (dark) document.documentElement.setAttribute('data-theme', 'dark');
      else document.documentElement.removeAttribute('data-theme');
    } catch {
      /* storage can be unavailable; the boot script already did its best */
    }
  }, []);

  return (
    <ErrorBoundary>
      <AuthProvider>
        <NativeSessionBridge />
        <AndroidWidgetBridge />
        <DokkitSplash />
        <TodayHeaderProvider>
          <TeamsNavProvider>{children}</TeamsNavProvider>
        </TodayHeaderProvider>
        <DeferredMount>
          <OpenInDokkitBanner />
          <MotionCursorRing />
          <AppConfirmHost />
        </DeferredMount>
      </AuthProvider>
    </ErrorBoundary>
  );
}
