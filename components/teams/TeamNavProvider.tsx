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
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth/AuthContext';
import { authedGet } from '@/lib/authedFetch';
import type { ActiveTeam } from '@/lib/teams/readModel';

type TeamsNavValue = {
  teams: ActiveTeam[];
  /** Teams the caller can manage: owner or admin only. */
  managedTeams: ActiveTeam[];
  hasTeam: boolean;
  ready: boolean;
  refresh: () => Promise<void>;
};

const DEFAULT_VALUE: TeamsNavValue = {
  teams: [],
  managedTeams: [],
  hasTeam: false,
  ready: false,
  refresh: async () => {},
};

const TeamsNavContext = createContext<TeamsNavValue>(DEFAULT_VALUE);

export function useTeamsNav(): TeamsNavValue {
  return useContext(TeamsNavContext);
}

/** Ask the Teams tab to reload its team list after a create or accept. */
export function notifyTeamsChanged() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event('dokkit:teams-changed'));
}

/**
 * Loads team membership for navigation after first paint and when the browser
 * is idle. Today never waits for this request. With no team, no Teams tab
 * renders. There is no setting to turn it on.
 */
export function TeamsNavProvider({ children }: { children: ReactNode }) {
  const { session, authReady } = useAuth();
  const pathname = usePathname() || '/';
  const userId = session?.user?.id ?? null;
  const [teams, setTeams] = useState<ActiveTeam[]>([]);
  const [ready, setReady] = useState(false);

  const onTeamsRoute = pathname === '/teams' || pathname.startsWith('/teams/');

  const refresh = useCallback(async () => {
    if (!userId) {
      setTeams([]);
      setReady(true);
      return;
    }
    try {
      const res = await authedGet<{ teams?: ActiveTeam[]; error?: string }>('/api/teams');
      if (res.ok) setTeams(res.data.teams ?? []);
    } catch {
      // A failed read keeps the last known tabs. It never blocks the page.
    } finally {
      setReady(true);
    }
  }, [userId]);

  useEffect(() => {
    if (!authReady) return;
    if (!userId) {
      setTeams([]);
      setReady(true);
      return;
    }

    let cancelled = false;
    let timer: number | undefined;
    let idle: number | undefined;
    const run = () => {
      if (cancelled) return;
      void refresh();
    };

    const start = () => {
      if (cancelled) return;
      // On a Teams route the tab must settle at once so the icon appears.
      if (onTeamsRoute) {
        run();
        return;
      }
      timer = window.setTimeout(() => {
        const w = window as Window & {
          requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number;
        };
        if (typeof w.requestIdleCallback === 'function') {
          idle = w.requestIdleCallback(run, { timeout: 1500 });
        } else {
          run();
        }
      }, 700);
    };

    if (document.readyState === 'complete') start();
    else window.addEventListener('load', start, { once: true });

    const onChange = () => void refresh();
    window.addEventListener('dokkit:teams-changed', onChange);

    return () => {
      cancelled = true;
      window.removeEventListener('load', start);
      window.removeEventListener('dokkit:teams-changed', onChange);
      if (timer !== undefined) window.clearTimeout(timer);
      const w = window as Window & { cancelIdleCallback?: (id: number) => void };
      if (idle !== undefined && typeof w.cancelIdleCallback === 'function') {
        w.cancelIdleCallback(idle);
      }
    };
  }, [authReady, userId, onTeamsRoute, refresh]);

  const value = useMemo<TeamsNavValue>(() => {
    const managedTeams = teams.filter(
      (team) => team.role === 'owner' || team.role === 'admin'
    );
    return {
      teams,
      managedTeams,
      hasTeam: teams.length > 0,
      ready,
      refresh,
    };
  }, [teams, ready, refresh]);

  return (
    <TeamsNavContext.Provider value={value}>{children}</TeamsNavContext.Provider>
  );
}
