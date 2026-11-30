'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useSurfaceMode } from '@/hooks/useSurfaceMode';
import { useEntitlements } from '@/hooks/useEntitlements';
import { useProRedirect } from '@/hooks/useProRedirect';
import ProPlanGate from '@/components/ProPlanGate';
import { useDesktopWorkspaceKeys } from '@/hooks/useDesktopWorkspaceKeys';
import { registerDesktopPrimaryAction } from '@/lib/captureOpen';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';
import type { Meeting } from '@/lib/meetingTypes';
import { fmtMeetingWindow } from '@/lib/meetingUtils';
import type { Job } from '@/lib/jobTypes';
import type { Subtask, Task } from '@/lib/taskTypes';
import { fmtMins, localDateStr, parseMins, isScheduledForLater } from '@/lib/timeFormat';
import { doneTasksOf, groupJobTasks, isJobDone, jobProgress, jobNextTask, onTodayCount } from '@/lib/jobUtils';
import { TaskCard } from '@/components/TaskCard';
import { TaskDetailSheet } from '@/components/TaskDetailSheet';
import { CaptureSheet } from '@/components/CaptureSheet';
import type { CaptureCommitOverrides } from '@/lib/capture/commit';
import { JobEditSheet } from '@/components/JobSheets';
import UpLink from '@/components/instrument/nav/UpLink';
import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { CheckIcon, ChevronIcon, MapPinIcon } from '@/components/icons';
import JobFilesPanel from '@/components/JobFilesPanel';
import JobObservationsPanel from '@/components/JobObservationsPanel';
import JobSwitcher from '@/components/JobSwitcher';
import PillReveal from '@/components/PillReveal';
import JobTripPill from '@/components/JobTripPill';
import JobSiteDays from '@/components/JobSiteDays';
import {
  buildClusters,
  suggestEstimate,
  suggestLocation,
  suggestsLocation,
  suggestJob,
  suggestLocationMemory,
  type HistoricalTask,
} from '@/lib/taskIntelligence';
import { closeCompletionLoop, historyRowFromCompletion } from '@/lib/thinking/evidence/closeCompletionLoop';
import { isStarterTask } from '@/lib/starterPack';
import { decideCaptureContext } from '@/lib/thinking/decisions/captureContext';
import { decidePersonalGravity } from '@/lib/thinking/decisions/personalGravity';
import type { SurfaceEvent } from '@/lib/thinking/types';
import { parseThought, type ThoughtParts } from '@/lib/unifiedInput/parse';
import {
  resolveJobAndLocation,
  deriveAliasTerm,
  type JobLocationResolution,
  type JobLocationCandidate,
  type EntityAliasMemory,
  type EntityRelationshipMemory,
} from '@/lib/unifiedInput/resolve';

// The Job detail page is a LENS over the same Tasks Today shows.

export default function JobDetailPage() {
  const router = useRouter();
  const params = useParams<{ jobId: string }>();
  const jobId = params.jobId;
  const { isDesktop } = useSurfaceMode();

  const [session, setSession] = useState<any>(null);
  const { entitlements, loading: entLoading } = useEntitlements(session?.user?.id);
  const canJobs = entitlements.canUseJobs;
  useProRedirect(!entLoading && Boolean(session), canJobs, 'jobs');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadSequenceRef = useRef(0);
  const [job, setJob] = useState<Job | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [jobMeetings, setJobMeetings] = useState<Meeting[]>([]);
  const [subtasksByTask, setSubtasksByTask] = useState<Record<string, Subtask[]>>({});
  const [jobs, setJobs] = useState<Job[]>([]);
  const [editOpen, setEditOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  /** Mobile-only section focus: tasks | evidence | more */
  const [mobileTab, setMobileTab] = useState<'tasks' | 'evidence' | 'more'>('tasks');
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [subDraftText, setSubDraftText] = useState<Record<string, string>>({});
  const [subDraftTime, setSubDraftTime] = useState<Record<string, string>>({});

  const [captureOpen, setCaptureOpen] = useState(false);
  const [captureText, setCaptureText] = useState('');
  const [captureTime, setCaptureTime] = useState('');
  const [captureLocation, setCaptureLocation] = useState('');
  const [captureLocationCoords, setCaptureLocationCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [manualLocationToggle, setManualLocationToggle] = useState(false);
  const [showReminderField, setShowReminderField] = useState(false);
  const [captureSurfaceDate, setCaptureSurfaceDate] = useState('');
  const [captureJobId, setCaptureJobId] = useState<string | null>(null);
  const [captureError, setCaptureError] = useState('');

  const [thought, setThought] = useState<ThoughtParts | null>(null);
  const [locationResolution, setLocationResolution] = useState<JobLocationResolution | null>(null);
  const [intendedTime, setIntendedTime] = useState('');
  const [confirmedJobId, setConfirmedJobId] = useState<string | null>(null);
  const [confirmedLocation, setConfirmedLocation] = useState<{ text: string; lat: number | null; lng: number | null } | null>(null);
  const [declinedResolution, setDeclinedResolution] = useState(false);
  // Confirmation/skip decisions belong to the exact capture text that
  // produced them. Resolver refreshes must not erase an explicit decision,
  // but changing the text must invalidate the old decision.
  const confirmedInputRef = useRef<string | null>(null);
  const [entityAliases, setEntityAliases] = useState<EntityAliasMemory[]>([]);

  const [history, setHistory] = useState<HistoricalTask[]>([]);
  const clusters = useMemo(() => buildClusters(history), [history]);
  const [surfaceEvents, setSurfaceEvents] = useState<SurfaceEvent[]>([]);
  const gravityDecision = useMemo(
    () => decidePersonalGravity(surfaceEvents),
    [surfaceEvents]
  );

  const activeEntityIds = useMemo(() => new Set(jobs.map((j) => j.id)), [jobs]);

  const entityMemory = useMemo<EntityRelationshipMemory>(
    () => ({
      aliases: entityAliases.filter((a) => a.active),
      activeEntityIds,
    }),
    [entityAliases, activeEntityIds]
  );

  useEffect(() => {
    const raw = captureText.trim();
    if (raw.length === 0) {
      setThought(null);
      setLocationResolution(null);
      setIntendedTime('');
      confirmedInputRef.current = null;
      setConfirmedJobId(null);
      setConfirmedLocation(null);
      setDeclinedResolution(false);
      return;
    }
    const parsed = parseThought(raw);
    setThought(parsed);
    const resolution = resolveJobAndLocation(parsed, jobs, entityMemory);
    setLocationResolution(resolution);
    setIntendedTime(parsed.time ? parsed.time.label : '');

    // An explicit Yes/Skip decision belongs to this exact capture text.
    // Re-running the resolver must not silently undo that decision.
    const sameConfirmedInput = confirmedInputRef.current === raw;

    if (!sameConfirmedInput) {
      confirmedInputRef.current = null;
      setConfirmedJobId(null);
      setConfirmedLocation(null);
      setDeclinedResolution(false);
    }

    if (resolution.state === 'known' && !sameConfirmedInput) {
      const c = resolution.candidate;
      setConfirmedJobId(c.jobId);
      setConfirmedLocation({
        text: c.matchedField === 'location' && c.locationText ? c.locationText : c.jobName,
        lat: c.lat,
        lng: c.lng,
      });
    }
    if (resolution.state === 'none' && parsed.locationHint && parsed.locationHint.length > 0) {
      setCaptureLocation((prev) => (prev.trim().length > 0 ? prev : parsed.locationHint!));
      setManualLocationToggle(true);
    }
  }, [captureText, jobs, entityMemory]);

  const captureSuggestion = useMemo(() => {
    const trimmed = captureText.trim();
    if (trimmed.length === 0) return null;
    return suggestEstimate(trimmed, history, clusters);
  }, [captureText, history, clusters]);

  const captureLocationSuggestion = useMemo(() => {
    const trimmed = captureText.trim();
    if (trimmed.length === 0) return null;
    return suggestLocation(trimmed, history, clusters);
  }, [captureText, history, clusters]);

  const captureJobSuggestion = useMemo(() => {
    const trimmed = captureText.trim();
    if (trimmed.length === 0) return null;
    return suggestJob(trimmed, history, clusters);
  }, [captureText, history, clusters]);

  const captureLocationMemorySuggestion = useMemo(() => {
    const trimmed = captureText.trim();
    if (trimmed.length === 0) return null;
    return suggestLocationMemory(trimmed, history, clusters);
  }, [captureText, history, clusters]);

  const captureContext = useMemo(() => {
    const trimmed = captureText.trim();
    return decideCaptureContext({
      surface: 'jobs',
      currentJobId: jobId,
      taskText: trimmed,
      jobDecision: captureJobSuggestion,
      locationDecision: captureLocationMemorySuggestion,
      gravityDecision,
    });
  }, [captureText, jobId, captureJobSuggestion, captureLocationMemorySuggestion, gravityDecision]);

  useEffect(() => {
    const { data: listener } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      if (!s) setLoading(false);
    });
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (session) load();
    return () => {
      loadSequenceRef.current += 1;
    };
  }, [session, jobId]);

  async function load() {
    const requestId = ++loadSequenceRef.current;
    setLoading(true);
    setError(null);
    const userId = session.user.id;

    // Independent job context reads run together. The old waterfall made a
    // Job feel sluggish because each Supabase round-trip waited for the last.
    const [
      jobResult,
      jobsResult,
      tasksResult,
      meetingsResult,
      historyResult,
      eventsResult,
      aliasesResult,
    ] = await Promise.all([
      supabase.from('jobs').select('*').eq('id', jobId).eq('user_id', userId).maybeSingle(),
      supabase.from('jobs').select('*').eq('user_id', userId).neq('id', jobId).order('created_at', { ascending: false }),
      supabase.from('tasks').select('*').eq('job_id', jobId).eq('user_id', userId).order('order_index', { ascending: true }),
      supabase.from('meetings').select('*').eq('job_id', jobId).eq('user_id', userId).order('start_time', { ascending: false }).limit(30),
      supabase.from('tasks').select('text, actual_mins, location_text, lat, lng, job_id, created_at, completed_at').eq('user_id', userId).eq('status', 'done').not('actual_mins', 'is', null).order('completed_at', { ascending: false }).limit(500),
      supabase.from('surface_events').select('id, user_id, surface, active, created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(200),
      supabase.from('entity_aliases').select('id, user_id, alias, entity_type, entity_id, source, active, created_at, updated_at').eq('user_id', userId),
    ]);

    if (requestId !== loadSequenceRef.current) return;

    const { data: jobRow, error: jobErr } = jobResult;
    if (jobErr || !jobRow) {
      console.error(jobErr);
      setError("This job couldn't load — tap to retry");
      setLoading(false);
      return;
    }
    if (jobsResult.error || tasksResult.error) {
      console.error(jobsResult.error || tasksResult.error);
      setError("This job couldn't load — tap to retry");
      setLoading(false);
      return;
    }

    const taskList = (tasksResult.data || []) as Task[];
    setJob(jobRow as Job);
    setJobs([jobRow as Job, ...((jobsResult.data as Job[]) || [])]);
    setTasks(taskList);
    setJobMeetings((meetingsResult.data as Meeting[]) || []);

    // Subtasks are the only dependent read: their task IDs come from the
    // scoped Job task result. Clear stale state when the Job has no tasks.
    if (taskList.length > 0) {
      const ids = taskList.map((task) => task.id);
      const { data: subRows, error: subtaskError } = await supabase
        .from('subtasks')
        .select('*')
        .eq('user_id', userId)
        .in('task_id', ids)
        .order('order_index', { ascending: true });
      if (requestId !== loadSequenceRef.current) return;
      if (subtaskError) {
        console.error(subtaskError);
        setError("Some job task details couldn't load — tap to retry");
        setLoading(false);
        return;
      }
      const grouped: Record<string, Subtask[]> = {};
      (subRows || []).forEach((subtask: Subtask) => {
        if (!grouped[subtask.task_id]) grouped[subtask.task_id] = [];
        grouped[subtask.task_id].push(subtask);
      });
      setSubtasksByTask(grouped);
    } else {
      setSubtasksByTask({});
    }

    // Keep the same user-wide runtime history used by Today and the Jobs register.
    setHistory(
      (historyResult.data || []).map((row: any) => ({
        text: row.text,
        actual_mins: row.actual_mins,
        location_text: row.location_text,
        lat: row.lat,
        lng: row.lng,
        job_id: row.job_id,
        created_at: row.created_at,
        completed_at: row.completed_at,
      }))
    );
    if (eventsResult.data) setSurfaceEvents(eventsResult.data as SurfaceEvent[]);
    if (aliasesResult.data) {
      setEntityAliases(
        (aliasesResult.data as any[])
          .filter((row) => row.active !== false)
          .map((row) => ({
            alias: row.alias,
            entityType: row.entity_type,
            entityId: row.entity_id,
            active: row.active !== false,
          }))
      );
    }

    setLoading(false);
  }

  async function saveJob(name: string, client: string, locationText: string, lat: number | null, lng: number | null, scheduledDate: string | null) {
    setSaving(true);
    const { error: err } = await supabase
      .from('jobs')
      .update({ name, client: client || null, location_text: locationText || null, lat, lng, scheduled_date: scheduledDate })
      .eq('id', jobId)
      .eq('user_id', session.user.id);
    setSaving(false);
    if (err) {
      console.error(err);
      return;
    }
    setJob((prev) => (prev ? { ...prev, name, client, location_text: locationText, lat, lng, scheduled_date: scheduledDate } : prev));
    setEditOpen(false);
  }

  async function deleteJob() {
    const userId = session.user.id;
    const { error: detachError } = await supabase
      .from('tasks')
      .update({ job_id: null })
      .eq('job_id', jobId)
      .eq('user_id', userId);
    if (detachError) {
      console.error('[job] task detach failed', detachError);
      setError("The job couldn't be removed because its tasks could not be detached");
      return;
    }
    const { error: deleteError } = await supabase
      .from('jobs')
      .delete()
      .eq('id', jobId)
      .eq('user_id', userId);
    if (deleteError) {
      console.error('[job] delete failed', deleteError);
      setError("The job couldn't be removed — tap to retry");
      return;
    }
    router.replace('/jobs');
  }

  function openCapture() {
    setCaptureJobId(jobId);
    setCaptureError('');
    setThought(null);
    setLocationResolution(null);
    setIntendedTime('');
    confirmedInputRef.current = null;
    setConfirmedJobId(null);
    setConfirmedLocation(null);
    setDeclinedResolution(false);
    setCaptureText('');
    setCaptureTime('');
    if (job?.location_text) {
      setCaptureLocation(job.location_text);
      if (job.lat != null && job.lng != null) {
        setCaptureLocationCoords({ lat: job.lat, lng: job.lng });
      }
      setManualLocationToggle(true);
    } else {
      setCaptureLocation('');
      setCaptureLocationCoords(null);
      setManualLocationToggle(false);
    }
    setCaptureOpen(true);
  }

  async function surfaceOnToday(id: string) {
    const today = localDateStr(new Date());
    const { error } = await supabase
      .from('tasks')
      .update({ surface_date: today, due_today: true })
      .eq('id', id);
    if (error) {
      console.error(error);
      alert('Could not update the task: ' + error.message);
      return;
    }
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, surface_date: today, due_today: true } : t))
    );
  }

  async function updateTask(id: string, text: string, mins: number, surfaceDate: string | null, locationText: string | null, lat: number | null, lng: number | null): Promise<boolean> {
    const { error } = await supabase
      .from('tasks')
      .update({ text, estimate_mins: mins, surface_date: surfaceDate, location_text: locationText, lat, lng })
      .eq('id', id);
    if (error) {
      console.error('[job-task] save failed', { taskId: id, message: error.message });
      return false;
    }
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, text, estimate_mins: mins, surface_date: surfaceDate, location_text: locationText, lat, lng } : t))
    );
    return true;
  }

  async function saveTaskInfo(id: string, info: string) {
    const { error } = await supabase.from('tasks').update({ info }).eq('id', id);
    if (error) {
      console.error(error);
      alert('Could not save the information: ' + error.message);
      return;
    }
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, info } : t)));
  }

  async function toggleDueToday(id: string, current: boolean) {
    const { error } = await supabase.from('tasks').update({ due_today: !current }).eq('id', id);
    if (error) {
      console.error(error);
      alert('Could not update the task: ' + error.message);
      return;
    }
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, due_today: !current } : t)));
  }

  async function startTask(id: string) {
    const alreadyActive = tasks.find((t) => t.status === 'active');
    if (alreadyActive) return;
    const startedAt = new Date().toISOString();
    const { error } = await supabase.from('tasks').update({ status: 'active', started_at: startedAt, near_notified: false, over_notified: false, last_overdue_ping_at: null }).eq('id', id);
    if (error) {
      console.error(error);
      alert('Could not start the task: ' + error.message);
      return;
    }
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, status: 'active', started_at: startedAt } : t)));
  }

  async function stopTask(id: string) {
    const task = tasks.find((t) => t.id === id);
    if (!task || !task.started_at) return;
    const sessionMins = (Date.now() - new Date(task.started_at).getTime()) / 60000;
    const newLogged = task.logged_mins + sessionMins;
    const { error } = await supabase.from('tasks').update({ status: 'pending', started_at: null, logged_mins: newLogged }).eq('id', id);
    if (error) {
      console.error(error);
      alert('Could not stop the task: ' + error.message);
      return;
    }
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, status: 'pending', started_at: null, logged_mins: newLogged } : t)));
  }

  async function completeTask(id: string): Promise<boolean> {
    const task = tasks.find((t) => t.id === id);
    if (!task) return false;
    let finalLogged = task.logged_mins;
    if (task && task.status === 'active' && task.started_at) {
      finalLogged += (Date.now() - new Date(task.started_at).getTime()) / 60000;
    }
    const measured = Math.round(finalLogged);
    const loop = task && isStarterTask(task)
      ? { actualForDb: 0, trainMins: null as number | null, source: 'none' as const }
      : closeCompletionLoop({
      userId: session?.user?.id,
      taskId: task?.id ?? null,
      taskText: task?.text || '',
      estimateMins: task?.estimate_mins || 0,
      measuredMins: measured,
      history,
      clusters,
      startedAt: task?.started_at ?? null,
      activeMinutes: measured > 0 ? measured : null,
      hints: {
        estimateMins: task?.estimate_mins,
        loggedMins: measured,
        jobId: task?.job_id ?? jobId,
        dueToday: task?.due_today,
        intendedTime: task?.intended_time,
        createdAt: task?.created_at,
        surfaceDate: task?.surface_date,
        subtaskCount: task ? (subtasksByTask[task.id]?.length ?? 0) : 0,
      },
    });
    const actualForDb = loop.actualForDb;
    const { error } = await supabase
      .from('tasks')
      .update({
        status: 'done',
        started_at: null,
        logged_mins: finalLogged,
        actual_mins: actualForDb > 0 ? actualForDb : null,
        completed_at: new Date().toISOString(),
      })
      .eq('id', id);
    if (error) {
      console.error(error);
      alert('Could not complete the task: ' + error.message);
      return false;
    }
    setTasks((prev) =>
      prev.map((t) =>
        t.id === id
          ? {
              ...t,
              status: 'done' as const,
              started_at: null,
              logged_mins: finalLogged,
            }
          : t
      )
    );
    if (loop.trainMins != null) {
      setHistory((prev) => [
        historyRowFromCompletion(
          task,
          loop.trainMins!,
          measured,
          { subtask_count: subtasksByTask[task.id]?.length ?? 0 }
        ),
        ...prev,
      ]);
    }
    return true;
  }

  async function deleteTask(id: string) {
    const { error } = await supabase.from('tasks').delete().eq('id', id);
    if (error) {
      console.error(error);
      alert('Could not delete the task: ' + error.message);
      return;
    }
    setTasks((prev) => prev.filter((t) => t.id !== id));
    setOpenTaskId(null);
  }

  async function addSubtask(taskId: string) {
    const text = (subDraftText[taskId] || '').trim();
    if (text.length === 0) return;
    const mins = parseMins(subDraftTime[taskId] || '') || 0;
    const userId = session.user.id;
    const existing = subtasksByTask[taskId] || [];
    const { data, error } = await supabase
      .from('subtasks')
      .insert({ user_id: userId, task_id: taskId, text, mins, order_index: existing.length })
      .select()
      .single();
    if (error) {
      console.error(error);
      alert('Could not add the subtask: ' + error.message);
      return;
    }
    if (data) {
      setSubtasksByTask((prev) => ({ ...prev, [taskId]: [...(prev[taskId] || []), data] }));
    }
    setSubDraftText((prev) => ({ ...prev, [taskId]: '' }));
    setSubDraftTime((prev) => ({ ...prev, [taskId]: '' }));
  }

  async function toggleSubtaskDone(subtaskId: string, taskId: string, current: boolean) {
    const { error } = await supabase.from('subtasks').update({ done: !current }).eq('id', subtaskId);
    if (error) {
      console.error(error);
      alert('Could not update the subtask: ' + error.message);
      return;
    }
    setSubtasksByTask((prev) => ({
      ...prev,
      [taskId]: (prev[taskId] || []).map((s) => (s.id === subtaskId ? { ...s, done: !current } : s)),
    }));
  }

  async function deleteSubtask(subtaskId: string, taskId: string) {
    const { error } = await supabase.from('subtasks').delete().eq('id', subtaskId);
    if (error) {
      console.error(error);
      alert('Could not delete the subtask: ' + error.message);
      return;
    }
    setSubtasksByTask((prev) => ({
      ...prev,
      [taskId]: (prev[taskId] || []).filter((s) => s.id !== subtaskId),
    }));
  }

  async function moveTaskToJob(id: string, targetJobId: string | null) {
    if (targetJobId === jobId) return;
    const { error } = await supabase.from('tasks').update({ job_id: targetJobId }).eq('id', id);
    if (error) {
      console.error(error);
      alert('Could not move the task: ' + error.message);
      return;
    }
    setTasks((prev) => prev.filter((t) => t.id !== id));
    setOpenTaskId(null);
  }

  function confirmResolution(c: JobLocationCandidate) {
    confirmedInputRef.current = captureText.trim();

    setConfirmedJobId(c.jobId);
    setConfirmedLocation({
      text: c.matchedField === 'location' && c.locationText ? c.locationText : c.jobName,
      lat: c.lat,
      lng: c.lng,
    });
    setDeclinedResolution(false);
    if (thought) {
      const alias = deriveAliasTerm(thought, c);
      persistEntityAlias(alias, c.jobId).catch(() => {});
    }
  }

  function declineResolution() {
    confirmedInputRef.current = captureText.trim();

    setConfirmedJobId(null);
    setConfirmedLocation(null);
    setDeclinedResolution(true);
  }

  async function persistEntityAlias(alias: string, targetJobId: string) {
    if (!session) return;
    const normalized = alias.trim().toLowerCase();
    if (normalized.length === 0) return;
    const upsert = await supabase
      .from('entity_aliases')
      .upsert(
        {
          user_id: session.user.id,
          alias: normalized,
          entity_type: 'job',
          entity_id: targetJobId,
          source: 'user_confirmed',
          active: true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,alias,entity_type,entity_id' }
      )
      .select('*')
      .single();
    if (upsert.error) {
      console.error('Could not persist entity relationship:', upsert.error.message);
      return;
    }
    setEntityAliases((prev) => {
      const next = prev.filter((a) => !(a.alias === normalized && a.entityId === targetJobId));
      return [...next, { alias: normalized, entityType: 'job', entityId: targetJobId, active: true }];
    });
  }

  async function addTask(overrides?: CaptureCommitOverrides): Promise<string | null> {
    const originalInput = (overrides?.originalInput ?? captureText).trim();
    if (originalInput.length === 0) {
      setCaptureError('Give the task a name');
      return null;
    }
    const parsed = thought;
    const text =
      overrides?.text?.trim() ||
      (parsed && parsed.hadFacets && parsed.intent && parsed.intent.length > 0
        ? parsed.intent
        : originalInput);
    const mins = overrides?.estimateMins ?? parseMins(captureTime || '0m');
    if (mins === null) {
      setCaptureError("Couldn't read that time — try 15m or 1.5h");
      return null;
    }
    setCaptureError('');
    const maxOrder = tasks.reduce((m, t) => Math.max(m, t.order_index), 0);
    const surfaceDate =
      overrides?.surfaceDate !== undefined
        ? overrides.surfaceDate
        : showReminderField && captureSurfaceDate.length > 0
          ? captureSurfaceDate
          : (parsed?.date ?? null);
    const intended = overrides?.intendedTime !== undefined ? overrides.intendedTime : parsed?.time ? parsed.time.label : intendedTime || null;
    const dockJobId = overrides?.jobId ?? confirmedJobId ?? captureJobId ?? jobId;
    const locationText =
      overrides?.locationText !== undefined
        ? (overrides.locationText ?? job?.location_text ?? null)
        : (confirmedLocation && confirmedLocation.text.length > 0
            ? confirmedLocation.text
            : (captureLocation.trim().length > 0
                ? captureLocation.trim()
                : (parsed?.locationHint && parsed.locationHint.length > 0
                    ? parsed.locationHint
                    : (job?.location_text ?? null))));
    const lat =
      confirmedLocation?.lat != null
        ? confirmedLocation.lat
        : (captureLocationCoords?.lat ?? job?.lat ?? null);
    const lng =
      confirmedLocation?.lng != null
        ? confirmedLocation.lng
        : (captureLocationCoords?.lng ?? job?.lng ?? null);
    const id = overrides?.idempotencyTaskId;

    const { data: created, error: err } = await supabase
      .from('tasks')
      .insert({
        ...(id ? { id } : {}),
        user_id: session.user.id,
        text,
        estimate_mins: mins,
        source: 'planned',
        order_index: maxOrder + 1,
        job_id: dockJobId,
        surface_date: overrides?.timeRole === 'conditional' ? null : surfaceDate,
        due_date: overrides?.timeRole === 'conditional' ? null : (overrides?.dueDate ?? null),
        intended_time: overrides?.timeRole === 'conditional' ? null : intended,
        location_text: locationText,
        lat,
        lng,
        original_input: originalInput,
        time_role: overrides?.timeRole ?? null,
        trigger_condition: overrides?.triggerCondition ?? null,
      })
      .select()
      .single();

    let data = created as Task | null;
    if (err) {
      if (id && err.code === '23505') {
        const { data: existing, error: lookupError } = await supabase
          .from('tasks')
          .select()
          .eq('id', id)
          .eq('user_id', session.user.id)
          .maybeSingle();
        if (lookupError || !existing) {
          console.error('Could not confirm the idempotent capture task:', lookupError || err);
          setCaptureError('Could not confirm the save. Your capture is still here; retry when ready.');
          return null;
        }
        data = existing as Task;
      } else {
        console.error(err);
        setCaptureError("Couldn't add the task");
        return null;
      }
    }
    if (!data) return null;
    if (data.job_id === jobId) {
      setTasks((prev) => prev.some((task) => task.id === data!.id) ? prev : [...prev, data as Task]);
    }

    // Capture C3 keeps the sheet/draft mounted while the shared executor runs.
    // CaptureSheet owns the final clear/close boundary after all proposals succeed.
    if (!overrides?.preserveCaptureState) {
      setCaptureOpen(false);
      setCaptureText('');
      setCaptureTime('');
      setCaptureLocation('');
      setCaptureLocationCoords(null);
      setManualLocationToggle(false);
      setShowReminderField(false);
      setCaptureSurfaceDate('');
      setCaptureJobId(null);
      setCaptureError('');
      setThought(null);
      setLocationResolution(null);
      setIntendedTime('');
      confirmedInputRef.current = null;
      setConfirmedJobId(null);
      setConfirmedLocation(null);
      setDeclinedResolution(false);
    }
    return data.id;
  }
  function completedSubtaskMins(taskId: string): number {
    return (subtasksByTask[taskId] || []).filter((s) => s.done).reduce((sum, s) => sum + s.mins, 0);
  }

  function remainingForTask(t: Task): number {
    let logged = t.logged_mins;
    if (t.status === 'active' && t.started_at) {
      logged += (Date.now() - new Date(t.started_at).getTime()) / 60000;
    }
    return Math.max(t.estimate_mins - logged - completedSubtaskMins(t.id), 0);
  }

  const todayStr = localDateStr(new Date());
  const progress = jobProgress(tasks, history, clusters);
  const nextTask = jobNextTask(tasks, todayStr);
  const todayCount = onTodayCount(tasks, todayStr);
  const nextNeedsToday = nextTask != null && isScheduledForLater(nextTask, todayStr);
  const done = isJobDone(tasks);
  const groups = useMemo(() => groupJobTasks(tasks, todayStr), [tasks, todayStr]);
  const doneTasks = useMemo(() => doneTasksOf(tasks), [tasks]);
  const openTask = tasks.find((t) => t.id === openTaskId) || null;
  const anyActive = tasks.some((x) => x.status === 'active' && x.estimate_mins > 0);

  let openTaskRemaining = 0;
  let openTaskLiveLogged = 0;
  if (openTask) {
    openTaskRemaining = remainingForTask(openTask);
    openTaskLiveLogged = openTask.logged_mins;
    if (openTask.status === 'active' && openTask.started_at) {
      openTaskLiveLogged += (Date.now() - new Date(openTask.started_at).getTime()) / 60000;
    }
  }

  const captureLocationFieldVisible =
    suggestsLocation(captureText) || captureLocation.length > 0 || manualLocationToggle;

  const orderedTaskIds = tasks.filter((x) => x.status !== 'done').map((x) => x.id);
  useDesktopWorkspaceKeys({
    enabled: isDesktop,
    openId: openTaskId,
    setOpenId: setOpenTaskId,
    orderedIds: orderedTaskIds,
  });

  useEffect(() => {
    if (!isDesktop) return;
    return registerDesktopPrimaryAction('Add task', () => openCapture());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDesktop, jobId]);

  if (session && (entLoading || !canJobs)) {
    return (
      <div className="app-shell job-detail-surface">
        <div className="app-header job-detail-header ins-detail-instrument ins-detail-instrument--job">
          <UpLink href="/jobs" label="Jobs" />
          <h1 className="app-title">Job</h1>
        </div>
        <InstrumentLoadingState label="Loading job" variant="detail" />
      </div>
    );
  }

  return (
    <div className={`app-shell job-detail-surface${isDesktop && openTask ? ' has-desk-detail' : ''}${isDesktop ? ' desk-job-detail' : ''}`}>
      <div className="app-header job-detail-header ins-detail-instrument ins-detail-instrument--job">
        <div className="app-header-left" style={{ minWidth: 0, flex: 1 }}>
          <UpLink href="/jobs" label="Jobs" />
          {job && !isDesktop ? (
            <JobSwitcher current={job} jobs={jobs.length ? jobs : [job]} />
          ) : (
            <h1 className="app-title">{job ? job.name : 'Job'}</h1>
          )}
        </div>
        <div className="app-header-right" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {session?.user?.id && (
            <JobTripPill userId={session.user.id} />
          )}
          {isDesktop && job && (
            <PillReveal label="Meetings" count={jobMeetings.length} align="end">
              <div className="job-meetings-popover">
                {jobMeetings.length === 0 ? (
                  <p className="job-meetings-popover-empty">No meetings linked to this job yet.</p>
                ) : (
                  jobMeetings.map((m) => {
                    const past =
                      m.start_time != null && new Date(m.start_time).getTime() < Date.now();
                    return (
                      <Link
                        key={m.id}
                        href={`/meetings/${m.id}`}
                        className="task-conn-node task-conn-node-meeting"
                        style={{ textDecoration: 'none' }}
                      >
                        <span className="task-conn-kind">{past ? 'Past' : 'Meeting'}</span>
                        <span className="task-conn-title">{m.text}</span>
                        <span className="task-conn-meta mono">
                          {fmtMeetingWindow(m.start_time, m.duration_mins)}
                        </span>
                      </Link>
                    );
                  })
                )}
              </div>
            </PillReveal>
          )}
        </div>
      </div>

      {error && (
        <button className="recalc-error ins-detail-state ins-detail-state--error" onClick={load} disabled={loading}>
          {error}
        </button>
      )}

      {loading ? (
        <InstrumentLoadingState label="Loading job" variant="detail" />
      ) : job ? (
        <>
          <section className="job-head ins-detail-identity-panel" aria-label="Job overview">
            <div className="job-head__identity">
              <div className="job-head-left">
                <span className="job-head__eyebrow">{done ? 'WORK COMPLETE' : tasks.length === 0 ? 'READY TO START' : 'ACTIVE WORKSPACE'}</span>
                {job.client && <span className="job-head-context">{job.client}</span>}
                {job.location_text && (
                  <span className="job-head-location">
                    <MapPinIcon size={12} />
                    <span className="activity-meta-loc-text">{job.location_text}</span>
                  </span>
                )}
              </div>
              <button type="button" className="job-head-edit" onClick={() => setEditOpen(true)} aria-expanded={editOpen}>
                Edit job <ChevronIcon size={14} />
              </button>
            </div>
            <div className="job-head__metrics" aria-label="Job progress">
              <div><strong>{progress.total}</strong><span>TASKS</span></div>
              <div><strong>{progress.done}</strong><span>COMPLETE</span></div>
              <div><strong>{tasks.filter((task) => task.status !== 'done').length}</strong><span>OPEN</span></div>
              <div className="job-head__metric--focus">
                <strong>{done ? 'Closed' : tasks.length ? fmtMins(progress.remainingMins) : '—'}</strong>
                <span>{done ? 'STATUS' : tasks.length ? 'REMAINING' : 'ESTIMATE'}</span>
              </div>
            </div>
            {tasks.length > 0 && (
              <div className="job-head__progress" role="progressbar" aria-label="Job task completion" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
                <span style={{ width: (progress.total > 0 ? (progress.done / progress.total) * 100 : 0) + '%' }} />
              </div>
            )}
          </section>

          {!done && tasks.length > 0 && (
            <div style={{ padding: '0 var(--space-page, 16px) var(--space-3)', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="settings-help" style={{ margin: 0, display: 'flex', flexWrap: 'wrap', gap: '6px 12px' }}>
                {todayCount > 0 && (
                  <span>{todayCount === 1 ? '1 on Today' : `${todayCount} on Today`}</span>
                )}
                {nextTask && !nextNeedsToday && (
                  <span>Next: {nextTask.text.length > 40 ? nextTask.text.slice(0, 39) + '…' : nextTask.text}</span>
                )}
              </div>
              {nextNeedsToday && nextTask && (
                <button type="button" className="btn-text" style={{ padding: 0, alignSelf: 'flex-start' }} onClick={() => surfaceOnToday(nextTask.id)}>
                  Put “{nextTask.text.length > 28 ? nextTask.text.slice(0, 27) + '…' : nextTask.text}” on today
                </button>
              )}
            </div>
          )}
{!isDesktop && (
            <div className="job-mobile-tabs" role="tablist" aria-label="Job sections">
              <button
                type="button"
                role="tab"
                className={mobileTab === 'tasks' ? 'job-mobile-tab is-active' : 'job-mobile-tab'}
                aria-selected={mobileTab === 'tasks'}
                onClick={() => setMobileTab('tasks')}
              >
                Tasks
                {tasks.filter((x) => x.status !== 'done').length > 0 && (
                  <span className="tab-count">{tasks.filter((x) => x.status !== 'done').length}</span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                className={mobileTab === 'evidence' ? 'job-mobile-tab is-active' : 'job-mobile-tab'}
                aria-selected={mobileTab === 'evidence'}
                onClick={() => setMobileTab('evidence')}
              >
                Evidence
              </button>
              <button
                type="button"
                role="tab"
                className={mobileTab === 'more' ? 'job-mobile-tab is-active' : 'job-mobile-tab'}
                aria-selected={mobileTab === 'more'}
                onClick={() => setMobileTab('more')}
              >
                More
                {jobMeetings.length > 0 && (
                  <span className="tab-count">{jobMeetings.length}</span>
                )}
              </button>
            </div>
          )}

          <div className="job-workspace-layout">
          {(isDesktop || mobileTab === 'tasks') && (tasks.length === 0 ? (
            <div className="empty-state ins-detail-empty">
              <div className="empty-state-title">Nothing here yet.</div>
              <div className="empty-state-sub">Add a task to start the job — it will show up on Today when it is due.</div>
              <button className="btn btn-steel" onClick={openCapture}>Add a task</button>
            </div>
          ) : (
            <div className="task-list ins-detail-section ins-detail-section--tasks">
              <div className="ins-detail-section__header">
                <h2 className="ins-detail-section__title">Tasks</h2>
                <span className="ins-detail-section__meta">{tasks.filter((task) => task.status !== 'done').length} open</span>
                <button type="button" className="btn btn-steel" onClick={openCapture}>Add task</button>
              </div>
              {groups.map((group) => (
                <div key={group.label}>
                  <div className="job-group-label">{group.label}</div>
                  {group.tasks.map((t) => (
                    <TaskCard
                      key={t.id}
                      task={t}
                      remainingForThis={remainingForTask(t)}
                      liveLogged={
                        t.status === 'active' && t.started_at
                          ? t.logged_mins + (Date.now() - new Date(t.started_at).getTime()) / 60000
                          : t.logged_mins
                      }
                      overCap={false}
                      anyActive={anyActive}
                      subs={subtasksByTask[t.id] || []}
                      learnedHint={null}
                      jobLabel={null}
                      expanded={isDesktop ? openTaskId === t.id : expandedId === t.id}
                      onToggleExpand={() => {
                      if (isDesktop) {
                        setExpandedId(null);
                        setOpenTaskId((cur) => (cur === t.id ? null : t.id));
                      } else {
                        setExpandedId((cur) => (cur === t.id ? null : t.id));
                      }
                    }}
                      onOpenDetails={() => { setExpandedId(null); setOpenTaskId(t.id); }}
                      onComplete={completeTask}
                      onStart={startTask}
                      onStop={stopTask}
                      onToggleSubtaskDone={toggleSubtaskDone}
                      onSaveInfo={saveTaskInfo}
                    />
                  ))}
                </div>
              ))}
              {doneTasks.length > 0 && (
                <div>
                  <button type="button" className="job-group-label" style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', width: '100%', textAlign: 'left' }} onClick={() => setDoneOpen((v) => !v)}>
                    Done · {doneTasks.length}
                  </button>
                  {doneOpen && doneTasks.map((t) => (
                    <div key={t.id} className="job-row completed" style={{ opacity: 0.7 }}>
                      <div className="job-row-top">
                        <span className="job-row-name">{t.text}</span>
                        <span className="job-row-done-mark" aria-label="Complete"><CheckIcon done /></span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}

          {editOpen && (
            <JobEditSheet
              job={job}
              saving={saving}
              context={{
                openTasks: tasks.filter((x) => x.status !== 'done').length,
                doneTasks: tasks.filter((x) => x.status === 'done').length,
                meetings: jobMeetings.length,
                nextMeetingLabel: (() => {
                  const upcoming = jobMeetings
                    .filter((m) => m.start_time && new Date(m.start_time).getTime() >= Date.now())
                    .sort(
                      (a, b) =>
                        new Date(a.start_time!).getTime() - new Date(b.start_time!).getTime()
                    );
                  const m = upcoming[0];
                  if (!m?.start_time) return null;
                  const d = new Date(m.start_time);
                  return d.toLocaleDateString(undefined, {
                    weekday: 'short',
                    month: 'short',
                    day: 'numeric',
                  });
                })(),
                userId: session?.user?.id ?? null,
              }}
              onClose={() => setEditOpen(false)}
              onSave={saveJob}
              onDelete={deleteJob}
            />
          )}


          {(isDesktop || mobileTab === 'evidence') && (
            <div
              className="job-library"
              style={{
                marginTop: isDesktop ? 8 : 4,
                paddingTop: isDesktop ? 8 : 4,
                borderTop: isDesktop ? '1px solid var(--line)' : 'none',
              }}
            >
              {session?.user?.id && (
                <>
                  <JobObservationsPanel
                    jobId={jobId}
                    userId={session.user.id}
                    defaultCollapsed={false}
                  />
                  <JobFilesPanel
                    jobId={jobId}
                    userId={session.user.id}
                    variant="job"
                    defaultCollapsed={false}
                  />
                </>
              )}
            </div>
          )}

          {(isDesktop || mobileTab === 'more') && (
            <div className="job-more ins-detail-section" style={{ marginTop: 4 }}>
              {session?.user?.id && (
                <section className="job-site-days-section ins-detail-section" style={{ marginBottom: 16 }}>
                  <JobSiteDays jobId={jobId} userId={session.user.id} />
                </section>
              )}
              {jobMeetings.length > 0 ? (
                <section className="job-meetings-section ins-detail-section" style={{ marginBottom: 12 }}>
                  <div className="job-group-label">Meetings · {jobMeetings.length}</div>
                  <div className="task-list" style={{ gap: 6 }}>
                    {jobMeetings.map((m) => {
                      const past =
                        m.start_time != null && new Date(m.start_time).getTime() < Date.now();
                      return (
                        <Link
                          key={m.id}
                          href={`/meetings/${m.id}`}
                          className="task-conn-node task-conn-node-meeting"
                          style={{ textDecoration: 'none' }}
                        >
                          <span className="task-conn-kind">{past ? 'Past' : 'Meeting'}</span>
                          <span className="task-conn-title">{m.text}</span>
                          <span className="task-conn-meta mono">
                            {fmtMeetingWindow(m.start_time, m.duration_mins)}
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                </section>
              ) : (
                !isDesktop && (
                  <p style={{ fontSize: 13, color: 'var(--ink-faint)', padding: '8px 0' }}>
                    No meetings linked to this job yet.
                  </p>
                )
              )}
              {!isDesktop && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ width: '100%', marginBottom: 12 }}
                  onClick={() => setEditOpen(true)}
                >
                  Edit job details
                </button>
              )}
            </div>
          )}

          </div>

          {openTask && (
            <TaskDetailSheet
              presentation={isDesktop ? 'pane' : 'sheet'}
              task={openTask}
              subs={subtasksByTask[openTask.id] || []}
              remainingForThis={openTaskRemaining}
              liveLogged={openTaskLiveLogged}
              anyActive={anyActive}
              context="job"
              jobs={jobs}
              estimateSuggestion={suggestEstimate(openTask.text, history, clusters)}
              onClose={() => setOpenTaskId(null)}
              onSave={updateTask}
              onComplete={completeTask}
              onStart={startTask}
              onStop={stopTask}
              onToggleDue={toggleDueToday}
              onAddSubtask={addSubtask}
              onToggleSubtaskDone={toggleSubtaskDone}
              onDeleteSubtask={deleteSubtask}
              onDelete={deleteTask}
              onSaveInfo={saveTaskInfo}
              onMoveToJob={moveTaskToJob}
              subDraftText={subDraftText[openTask.id] || ''}
              subDraftTime={subDraftTime[openTask.id] || ''}
              setSubDraftText={(v) => setSubDraftText((prev) => ({ ...prev, [openTask.id]: v }))}
              setSubDraftTime={(v) => setSubDraftTime((prev) => ({ ...prev, [openTask.id]: v }))}
            />
          )}

          {captureOpen && (
            <CaptureSheet
              taskText={captureText}
              setTaskText={setCaptureText}
              taskTime={captureTime}
              setTaskTime={setCaptureTime}
              captureSuggestion={captureSuggestion}
              captureLocationSuggestion={captureLocationSuggestion}
              captureLocationMemorySuggestion={captureLocationMemorySuggestion}
              captureJobSuggestion={captureJobSuggestion}
              captureContext={captureContext}
              locationFieldVisible={captureLocationFieldVisible}
              addTaskWithOverrides={async (overrides) => await addTask(overrides)}
              supportsCaptureUpdates={false}
              graphTasks={tasks.map((task) => ({ id: task.id, text: task.text, status: task.status, jobId: task.job_id, surfaceDate: task.surface_date, dueDate: task.due_date ?? null }))}
              graphCurrentJobId={jobId}
              captureLocation={captureLocation}
              setCaptureLocation={setCaptureLocation}
              captureLocationCoords={captureLocationCoords}
              setCaptureLocationCoords={setCaptureLocationCoords}
              manualLocationToggle={manualLocationToggle}
              setManualLocationToggle={setManualLocationToggle}
              showReminderField={showReminderField}
              setShowReminderField={setShowReminderField}
              captureSurfaceDate={captureSurfaceDate}
              setCaptureSurfaceDate={setCaptureSurfaceDate}
              jobs={jobs}
              captureJobId={captureJobId}
              setCaptureJobId={setCaptureJobId}
              thought={thought}
              intendedTime={intendedTime}
              locationResolution={locationResolution}
              declinedResolution={declinedResolution}
              onConfirmResolution={confirmResolution}
              onDeclineResolution={declineResolution}
              error={captureError}
              onClose={() => setCaptureOpen(false)}
              userId={session?.user?.id ?? null}
            />
          )}
        </>
      ) : null}
    </div>
  );
}
