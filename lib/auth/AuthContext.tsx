'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { supabase } from '@/lib/supabaseClient';
import { HAS_SIGNED_IN_KEY } from '@/lib/taskTypes';

/**
 * Auth must never hold the whole app on a blank screen. If the session read
 * hangs, settle as signed out after this short wait. The auth listener still
 * delivers a real session if it resolves later.
 */
export const AUTH_READY_TIMEOUT_MS = 5000;

export type AuthContextValue = {
  /** Supabase session, or null when signed out. */
  session: any;
  setSession: (s: any) => void;
  /**
   * False until the first getSession() resolves (or onAuthStateChange
   * delivers a definitive state). Consumers must not treat session===null
   * as signed-out until authReady is true — that is the login-flash bug.
   */
  authReady: boolean;
};

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Establishes auth once at the app boundary. Today and other surfaces
 * consume this instead of each calling getSession() on mount.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSessionState] = useState<any>(null);
  const [authReady, setAuthReady] = useState(false);

  const setSession = useCallback((s: any) => {
    setSessionState(s);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const settle = (nextSession: any) => {
      if (cancelled) return;
      clearTimer();
      setSessionState(nextSession);
      setAuthReady(true);
    };

    // A failed or stalled read must not leave the splash or an empty app
    // forever. Marking the boundary ready lets the sign-in screen or shell
    // render; a late session still arrives through the listener below.
    timer = setTimeout(() => {
      if (cancelled) return;
      timer = null;
      setAuthReady(true);
    }, AUTH_READY_TIMEOUT_MS);

    supabase.auth
      .getSession()
      .then(({ data }) => settle(data?.session ?? null))
      .catch(() => {
        if (!cancelled) {
          clearTimer();
          setAuthReady(true);
        }
      });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, s) => {
      settle(s);
    });

    return () => {
      cancelled = true;
      clearTimer();
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (session && typeof window !== 'undefined') {
      window.localStorage.setItem(HAS_SIGNED_IN_KEY, 'true');
    }
  }, [session]);

  const value = useMemo(
    () => ({ session, setSession, authReady }),
    [session, setSession, authReady]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
