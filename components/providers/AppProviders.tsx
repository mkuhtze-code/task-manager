'use client';

import type { ReactNode } from 'react';

import ErrorBoundary from '@/components/ErrorBoundary';
import DokkitSplash from '@/components/DokkitSplash';
import { AuthProvider } from '@/lib/auth/AuthContext';
import { TodayHeaderProvider } from '@/components/today/TodayHeaderState';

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
  return (
    <ErrorBoundary>
      <AuthProvider>
        <DokkitSplash />
        <TodayHeaderProvider>{children}</TodayHeaderProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
