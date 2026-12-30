'use client';

import './patterns.css';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import GearMenu from '@/components/GearMenu';
import PageHeader from '@/components/PageHeader';
import UtilityDone from '@/components/instrument/nav/UtilityDone';
import AnalyticsView from '@/components/analytics/AnalyticsView';
import {
  generatePatterns,
  type GeneratePatternsResult,
  type PatternActionRow,
  type PatternCard,
  type PatternJob,
  type PatternMeeting,
  type PatternPrediction,
  type PatternTask,
} from '@/lib/patterns/generatePatterns';
import {
  applyPatternAction,
  loadPatternActions,
  undoPatternAction,
} from '@/lib/patterns/patternActions';

const EMPTY_RESULT: GeneratePatternsResult = { patterns: [], archive: [], waiting: [] };

const TASK_PAGE_SIZE = 1000;
const MEETING_PAGE_SIZE = 1000;
const JOB_PAGE_SIZE = 1000;
const PREDICTION_PAGE_SIZE = 1000;

type LoadResult<T> = { data: T[]; error: unknown };

/** Load every finished task, or every open task, newest first. */
async function loadTasks(userId: string, mode: 'done' | 'open'): Promise<LoadResult<PatternTask>> {
  const all: PatternTask[] = [];
  const seen = new Set<string>();
  const maxPages = mode === 'done' ? 5 : 3;
  for (let page = 0; page < maxPages; page += 1) {
    const from = page * TASK_PAGE_SIZE;
    const to = from + TASK_PAGE_SIZE - 1;
    let query = supabase.from('tasks').select('*').eq('user_id', userId);
    if (mode === 'done') {
      query = query
        .eq('status', 'done')
        .not('completed_at', 'is', null)
        .order('completed_at', { ascending: false });
    } else {
      query = query.in('status', ['pending', 'active']).order('created_at', { ascending: false });
    }
    const { data, error } = await query.range(from, to);
    if (error) return { data: all, error };
    const rows = (data as PatternTask[]) || [];
    let added = 0;
    for (const row of rows) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      all.push(row);
      added += 1;
    }
    if (rows.length < TASK_PAGE_SIZE || added === 0) break;
  }
  return { data: all, error: null };
}

async function loadPaged<T>(
  build: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>,
  pageSize: number,
  maxPages: number
): Promise<LoadResult<T>> {
  const all: T[] = [];
  const seen = new Set<string>();
  for (let page = 0; page < maxPages; page += 1) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const { data, error } = await build(from, to);
    if (error) return { data: all, error };
    const rows = (data as T[]) || [];
    let added = 0;
    for (const row of rows) {
      const id = (row as { id?: string })?.id;
      if (id && seen.has(id)) continue;
      if (id) seen.add(id);
      all.push(row);
      added += 1;
    }
    if (rows.length < pageSize || added === 0) break;
  }
  return { data: all, error: null };
}

export default function Analytics() {
  const [session, setSession] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [doneTasks, setDoneTasks] = useState<PatternTask[]>([]);
  const [openTasks, setOpenTasks] = useState<PatternTask[]>([]);
  const [meetings, setMeetings] = useState<PatternMeeting[]>([]);
  const [jobs, setJobs] = useState<PatternJob[]>([]);
  const [predictions, setPredictions] = useState<PatternPrediction[]>([]);
  const [actions, setActions] = useState<PatternActionRow[]>([]);
  const [timeZone, setTimeZone] = useState<string | null>(null);
  const [workDays, setWorkDays] = useState<number[] | null>(null);
  const [loadedAt, setLoadedAt] = useState<string>(() => new Date().toISOString());
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
  }, []);

  const loadData = useCallback(async () => {
    if (!session?.user?.id) return;
    setLoading(true);
    setError(null);
    const userId = session.user.id;

    const doneRes = await loadTasks(userId, 'done');
    if (doneRes.error) {
      console.error(doneRes.error);
      setError("Couldn't load — tap to retry");
      setLoading(false);
      return;
    }

    const openRes = await loadTasks(userId, 'open');
    if (openRes.error) {
      console.error(openRes.error);
      setError("Couldn't load — tap to retry");
      setLoading(false);
      return;
    }

    const [meetingRes, jobRes, predictionRes, settingsRes, patternActions] = await Promise.all([
      loadPaged<PatternMeeting>(
        (from, to) =>
          supabase
            .from('meetings')
            .select(
              'id, text, duration_mins, start_time, planned_date, status, kind, location_text, job_id, created_at'
            )
            .eq('user_id', userId)
            .order('created_at', { ascending: false })
            .range(from, to),
        MEETING_PAGE_SIZE,
        3
      ),
      loadPaged<PatternJob>(
        (from, to) =>
          supabase
            .from('jobs')
            .select('id, name, client, location_text')
            .eq('user_id', userId)
            .range(from, to),
        JOB_PAGE_SIZE,
        2
      ),
      loadPaged<PatternPrediction>(
        (from, to) =>
          supabase
            .from('prediction_log')
            .select(
              'id, task_text, cluster_label, estimated_mins, suggested_mins, actual_mins, actual_source, logged_at, completed_at'
            )
            .eq('user_id', userId)
            .order('completed_at', { ascending: false })
            .range(from, to),
        PREDICTION_PAGE_SIZE,
        3
      ),
      supabase.from('user_settings').select('*').eq('user_id', userId).maybeSingle(),
      loadPatternActions(supabase, userId),
    ]);

    const settingsRow = (settingsRes as { data?: Record<string, unknown> | null })?.data ?? null;

    setDoneTasks(doneRes.data);
    setOpenTasks(openRes.data);
    setMeetings(meetingRes.data);
    setJobs(jobRes.data);
    setPredictions(predictionRes.data);
    setActions(patternActions);
    setTimeZone(
      typeof settingsRow?.timezone === 'string' ? (settingsRow.timezone as string) : null
    );
    setWorkDays(
      Array.isArray(settingsRow?.work_days)
        ? (settingsRow.work_days as unknown[]).filter((d): d is number => typeof d === 'number')
        : null
    );
    setLoadedAt(new Date().toISOString());
    setLoading(false);
  }, [session]);

  useEffect(() => {
    if (session) void loadData();
  }, [session, loadData]);

  const result = useMemo(
    () =>
      generatePatterns({
        tasks: doneTasks,
        meetings,
        jobs,
        predictions,
        actions,
        now: loadedAt,
        timeZone,
        workDays,
      }),
    [doneTasks, meetings, jobs, predictions, actions, loadedAt, timeZone, workDays]
  );

  const userId = session?.user?.id ?? null;

  async function refreshActions() {
    if (!userId) return;
    setActions(await loadPatternActions(supabase, userId));
  }

  async function handleApply(card: PatternCard) {
    if (!userId) return;
    setBusyKey(card.id);
    setActionError(null);
    const res = await applyPatternAction({ client: supabase, userId, card });
    if (!res.ok) {
      setActionError('Could not save that change. Try again.');
    } else {
      await refreshActions();
    }
    setBusyKey(null);
  }

  async function handleDismiss(card: PatternCard) {
    if (!userId) return;
    setBusyKey(card.id);
    setActionError(null);
    const res = await applyPatternAction({
      client: supabase,
      userId,
      card,
      action: {
        kind: 'dismiss',
        buttonLabel: 'Not true',
        preview: '',
        payload: {},
      },
    });
    if (!res.ok) {
      setActionError('Could not hide that pattern. Try again.');
    } else {
      await refreshActions();
    }
    setBusyKey(null);
  }

  async function handleUndo(action: PatternActionRow) {
    if (!userId) return;
    setBusyKey(`action:${action.id}`);
    setActionError(null);
    const res = await undoPatternAction({ client: supabase, userId, action });
    if (!res.ok) {
      setActionError('Could not undo that change. Try again.');
    } else {
      await refreshActions();
    }
    setBusyKey(null);
  }

  if (!session) {
    return (
      <div className="app-shell patterns-shell">
        <div className="app-header">
          <div className="app-header-left">
            <UtilityDone href="/" />
            <h1 className="app-title">Analytics</h1>
          </div>
        </div>
        <p className="pk-sign-in">Sign in to see analytics.</p>
      </div>
    );
  }

  return (
    <div className="app-shell patterns-shell">
      <PageHeader
        surface="patterns"
        className="pk-header"
        eyebrow="Analytics"
        eyebrowClassName="pk-kicker"
        title="Patterns"
        titleClassName="pk-title"
        supporting={<p>Work completed, time patterns and what comes next.</p>}
        actions={
          <>
            <GearMenu userId={userId} />
            <UtilityDone href="/" />
          </>
        }
      />

      <AnalyticsView
        loading={loading}
        error={error}
        onRetry={() => void loadData()}
        doneTasks={doneTasks}
        openTasks={openTasks}
        meetings={meetings}
        jobs={jobs}
        predictions={predictions}
        now={loadedAt}
        timeZone={timeZone}
        patternsResult={loading ? EMPTY_RESULT : result}
        busyKey={busyKey}
        actionError={actionError}
        onApply={(card) => void handleApply(card)}
        onDismiss={(card) => void handleDismiss(card)}
        onUndo={(action) => void handleUndo(action)}
      />
    </div>
  );
}
