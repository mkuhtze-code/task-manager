'use client';

import './patterns.css';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import GearMenu from '@/components/GearMenu';
import UtilityDone from '@/components/instrument/nav/UtilityDone';
import PatternsView from '@/components/patterns/PatternsView';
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

export default function Analytics() {
  const [session, setSession] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tasks, setTasks] = useState<PatternTask[]>([]);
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

    const { data: taskData, error: taskErr } = await supabase
      .from('tasks')
      .select('*')
      .eq('user_id', userId)
      .eq('status', 'done')
      .order('completed_at', { ascending: false })
      .limit(1000);

    if (taskErr) {
      console.error(taskErr);
      setError("Couldn't load — tap to retry");
      setLoading(false);
      return;
    }

    const [{ data: meetingData }, { data: jobData }, { data: predictionData }, settingsRes, patternActions] =
      await Promise.all([
        supabase
          .from('meetings')
          .select(
            'id, text, duration_mins, start_time, planned_date, status, kind, location_text, job_id, created_at'
          )
          .eq('user_id', userId)
          .limit(500),
        supabase
          .from('jobs')
          .select('id, name, client, location_text')
          .eq('user_id', userId)
          .limit(500),
        supabase
          .from('prediction_log')
          .select(
            'id, task_text, cluster_label, estimated_mins, suggested_mins, actual_mins, actual_source, logged_at, completed_at'
          )
          .eq('user_id', userId)
          .order('completed_at', { ascending: false })
          .limit(500),
        supabase
          .from('user_settings')
          .select('*')
          .eq('user_id', userId)
          .maybeSingle(),
        loadPatternActions(supabase, userId),
      ]);

    const settingsRow = (settingsRes as { data?: Record<string, unknown> | null })?.data ?? null;

    setTasks((taskData as PatternTask[]) || []);
    setMeetings((meetingData as PatternMeeting[]) || []);
    setJobs((jobData as PatternJob[]) || []);
    setPredictions((predictionData as PatternPrediction[]) || []);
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
        tasks,
        meetings,
        jobs,
        predictions,
        actions,
        now: loadedAt,
        timeZone,
        workDays,
      }),
    [tasks, meetings, jobs, predictions, actions, loadedAt, timeZone, workDays]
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
            <h1 className="app-title">Patterns</h1>
          </div>
        </div>
        <p className="pk-sign-in">Sign in to see patterns.</p>
      </div>
    );
  }

  return (
    <div className="app-shell patterns-shell">
      <header className="pk-header">
        <div className="pk-header-row">
          <UtilityDone href="/" />
          <div className="pk-title-block">
            <span className="pk-kicker">Understanding</span>
            <h1 className="pk-title">Patterns</h1>
          </div>
          <div className="pk-header-right">
            <GearMenu userId={userId} />
          </div>
        </div>
      </header>

      <PatternsView
        loading={loading}
        error={error}
        onRetry={() => void loadData()}
        result={loading ? EMPTY_RESULT : result}
        busyKey={busyKey}
        actionError={actionError}
        onApply={(card) => void handleApply(card)}
        onDismiss={(card) => void handleDismiss(card)}
        onUndo={(action) => void handleUndo(action)}
      />
    </div>
  );
}
