'use client';

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { createSingleFlight } from '@/lib/async/singleFlight';
import { useVisibleInterval } from '@/hooks/useVisibleInterval';
import {
  clearActiveTimerNotification,
  showActiveTimerNotification,
} from '@/lib/activeTimerNotify';

const activeTaskFlight = createSingleFlight<{ task: ActiveTaskSnapshot | null } | null>();
let lastActiveTaskFetchAt = 0;
let latestActiveTask: ActiveTaskSnapshot | null = null;
let hasFetchedActiveTask = false;
const REFRESH_COALESCE_MS = 500;

export type ActiveTaskSnapshot = {
  id: string;
  text: string;
  estimate_mins: number;
  logged_mins: number;
  started_at: string;
  user_id: string;
};

function liveLogged(task: ActiveTaskSnapshot, nowMs: number): number {
  const session = (nowMs - new Date(task.started_at).getTime()) / 60000;
  return (task.logged_mins || 0) + Math.max(0, session);
}

function pushNotification(task: ActiveTaskSnapshot, urgent = false) {
  void showActiveTimerNotification({
    taskId: task.id,
    text: task.text,
    startedAt: task.started_at,
    estimateMins: task.estimate_mins || 0,
    loggedMins: task.logged_mins || 0,
    urgent,
  });
}

export function useActiveTask() {
  const [task, setTask] = useState<ActiveTaskSnapshot | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [stopping, setStopping] = useState(false);

  const refresh = useCallback(async (force = false) => {
    if (!force && Date.now() - lastActiveTaskFetchAt < REFRESH_COALESCE_MS && hasFetchedActiveTask) {
      setTask(latestActiveTask);
      return;
    }
    // Fetch once, then let every mounted hook apply the result to its own
    // state. Sharing only the promise left a second hook (for example the
    // desktop timer bar mounting after the phone one) with no task at all.
    const result = await activeTaskFlight.run(async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      const uid = sessionData.session?.user?.id;
      if (!uid) return { task: null };

      const { data, error } = await supabase
        .from('tasks')
        .select('id, text, estimate_mins, logged_mins, started_at, user_id')
        .eq('user_id', uid)
        .eq('status', 'active')
        .not('started_at', 'is', null)
        .order('started_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) {
        console.error('useActiveTask', error);
        return null;
      }
      return { task: data as ActiveTaskSnapshot | null };
    });
    if (!result) return;
    lastActiveTaskFetchAt = Date.now();
    hasFetchedActiveTask = true;
    latestActiveTask = result.task;
    const next = result.task;
    setTask(next);
    if (next) pushNotification(next);
    else void clearActiveTimerNotification();
  }, []);

  useEffect(() => {
    void refresh();

    const { data: sub } = supabase.auth.onAuthStateChange(() => {
      void refresh();
    });

    const onFocus = () => {
      void refresh();
    };
    window.addEventListener('focus', onFocus);

    const onLocal = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      if (
        detail.type === 'started' &&
        detail.taskId &&
        detail.startedAt &&
        detail.text
      ) {
        void showActiveTimerNotification({
          taskId: String(detail.taskId),
          text: String(detail.text),
          startedAt: String(detail.startedAt),
          estimateMins: Number(detail.estimateMins) || 0,
          loggedMins: Number(detail.loggedMins) || 0,
          urgent: true,
        });
      }
      if (detail.type === 'stopped' || detail.type === 'completed') {
        void clearActiveTimerNotification();
      }
      void refresh(true);
    };
    window.addEventListener('dokkit:task-activity', onLocal);

    return () => {
      sub.subscription.unsubscribe();
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('dokkit:task-activity', onLocal);
    };
  }, [refresh]);

  // Polling and the one-second clock stop while the page is hidden. On return
  // they run at once, so the active timer and other-device changes catch up.
  useVisibleInterval(() => { void refresh(); }, 12_000);
  useVisibleInterval(() => setNowMs(Date.now()), 1000, Boolean(task));
  // Quiet shade updates — debounce in showActiveTimerNotification also helps.
  useVisibleInterval(() => { if (task) pushNotification(task); }, 30_000, Boolean(task));

  useEffect(() => {
    if (!task) {
      void clearActiveTimerNotification();
      return;
    }
    setNowMs(Date.now());
    pushNotification(task);

    const onHide = () => {
      if (document.visibilityState === 'visible') return;
      pushNotification(task);
    };
    const onPageHide = () => {
      pushNotification(task);
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [task?.id, task?.started_at, task?.text, task?.estimate_mins, task?.logged_mins]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('stopActive') !== '1') return;
    const taskId = params.get('taskId');
    const url = new URL(window.location.href);
    url.searchParams.delete('stopActive');
    url.searchParams.delete('taskId');
    window.history.replaceState({}, '', url.pathname + url.search + url.hash);

    void (async () => {
      await refresh(true);
      window.dispatchEvent(
        new CustomEvent('dokkit:stop-from-notification', {
          detail: { taskId },
        })
      );
    })();
  }, [refresh]);

  const elapsedMins = task ? liveLogged(task, nowMs) : 0;
  const overEstimate =
    !!task && task.estimate_mins > 0 && elapsedMins > task.estimate_mins;
  const progress =
    task && task.estimate_mins > 0
      ? Math.min(1, elapsedMins / task.estimate_mins)
      : null;

  const stop = useCallback(async () => {
    if (!task || stopping) return;
    setStopping(true);
    try {
      const sessionMins =
        (Date.now() - new Date(task.started_at).getTime()) / 60000;
      const newLogged = (task.logged_mins || 0) + Math.max(0, sessionMins);
      const { error } = await supabase
        .from('tasks')
        .update({
          status: 'pending',
          started_at: null,
          logged_mins: newLogged,
        })
        .eq('id', task.id);
      if (error) {
        console.error(error);
        return;
      }
      setTask(null);
      void clearActiveTimerNotification();
      window.dispatchEvent(
        new CustomEvent('dokkit:task-activity', {
          detail: { type: 'stopped', taskId: task.id, logged_mins: newLogged },
        })
      );
    } finally {
      setStopping(false);
    }
  }, [task, stopping]);

  useEffect(() => {
    function onStopFromNotif(e: Event) {
      const detail = (e as CustomEvent).detail || {};
      if (detail.taskId && task && detail.taskId !== task.id) return;
      void stop();
    }
    window.addEventListener('dokkit:stop-from-notification', onStopFromNotif);
    return () =>
      window.removeEventListener('dokkit:stop-from-notification', onStopFromNotif);
  }, [stop, task]);

  return {
    task,
    elapsedMins,
    overEstimate,
    progress,
    stopping,
    stop,
    refresh,
  };
}

export function notifyTaskActivity(detail?: Record<string, unknown>) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('dokkit:task-activity', { detail: detail || {} })
  );
}
