'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useSurfaceMode } from '@/hooks/useSurfaceMode';
import { useEntitlements } from '@/hooks/useEntitlements';
import { useProRedirect } from '@/hooks/useProRedirect';
import ProPlanGate from '@/components/ProPlanGate';
import { useDesktopWorkspaceKeys } from '@/hooks/useDesktopWorkspaceKeys';
import { handleRovingListKeys } from '@/lib/desktop/listKeyboard';
import { registerDesktopPrimaryAction } from '@/lib/captureOpen';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';
import { flushSyncQueue, localUpsertTask } from '@/lib/offline';
import { normalizeDependencyCondition } from '@/lib/taskReadiness';
import { loadJobWorkspace } from '@/lib/jobs/loadJobWorkspace';
import type { Meeting } from '@/lib/meetingTypes';
import { fmtMeetingWindow } from '@/lib/meetingUtils';
import type { Job } from '@/lib/jobTypes';
import type { Subtask, Task } from '@/lib/taskTypes';
import { fmtMins, localDateStr, parseMins, isScheduledForLater } from '@/lib/timeFormat';
import { doneTasksOf, groupJobTasks, isJobDone, jobProgress, jobNextTask } from '@/lib/jobUtils';
import { TaskDetailSheet } from '@/components/TaskDetailSheet';
import { CompletionDurationPrompt, shouldAskCompletionDuration } from '@/components/today/CompletionDurationPrompt';
import { useTransitionImpactReview } from '@/hooks/useTransitionImpactReview';
import { CaptureSheet } from '@/components/CaptureSheet';
import type { CaptureCommitOverrides } from '@/lib/capture/commit';
import { JobEditSheet } from '@/components/JobSheets';
import UpLink from '@/components/instrument/nav/UpLink';
import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { ChevronIcon, MapPinIcon } from '@/components/icons';
import JobFilesPanel from '@/components/JobFilesPanel';
import JobObservationsPanel from '@/components/JobObservationsPanel';
import JobSwitcher from '@/components/JobSwitcher';
import { DesktopWorkspaceSlot } from '@/components/DesktopWorkspace';
import VirtualList from '@/components/VirtualList';
import JobWorkPlan from '@/components/jobs/JobWorkPlan';
import JobFocusBridge from '@/components/jobs/JobFocusBridge';
import JobTripPill from '@/components/JobTripPill';
import JobSiteDays from '@/components/JobSiteDays';
import JobDrivePanel from '@/components/jobs/JobDrivePanel';
import JobSupportNotice from '@/components/jobs/JobSupportNotice';
import { TeamItemAction } from '@/components/teams/TeamActionSheet';
import { celebrateSuccess, useSelectionHop } from '@/lib/ui/motion';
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
import { buildCompletionPatch } from '@/lib/today/completionPatch';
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
  const transitionReview = useTransitionImpactReview();
  const { entitlements, loading: entLoading } = useEntitlements(session?.user?.id);
  const canJobs = entitlements.canUseJobs;
  useProRedirect(!entLoading && Boolean(session), canJobs, 'jobs');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadWarnings, setLoadWarnings] = useState<string[]>([]);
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
  const [mobileTab, setMobileTab] = useState<'tasks' | 'evidence' | 'drive' | 'more'>('tasks');
  const [desktopInspectorTab, setDesktopInspectorTab] = useState<'evidence' | 'connections' | 'drive'>('evidence');
  const selectionHop = useSelectionHop(`${mobileTab}:${desktopInspectorTab}`);
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const [pendingCompletionDuration, setPendingCompletionDuration] = useState<{ taskId: string; text: string; estimateMins: number } | null>(null);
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

  // Deep links such as /jobs/{id}?tab=drive open the matching section directly,
  // including when the user moves back or forward through history.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const applyTab = () => {
      const tab = new URLSearchParams(window.location.search).get('tab');
      if (tab === 'tasks' || tab === 'evidence' || tab === 'drive' || tab === 'more') setMobileTab(tab);
      if (tab === 'evidence' || tab === 'connections' || tab === 'drive') setDesktopInspectorTab(tab);
    };
    applyTab();
    window.addEventListener('popstate', applyTab);
    return () => window.removeEventListener('popstate', applyTab);
  }, [jobId]);

  async function load() {
    const requestId = ++loadSequenceRef.current;
    setLoading(true);
    setError(null);
    setLoadWarnings([]);

    const result = await loadJobWorkspace(jobId, session.user.id);
    if (requestId !== loadSequenceRef.current) return;

    if (!result.ok) {
      setJob(null);
      setJobs([]);
      setTasks([]);
      setJobMeetings([]);
      setSubtasksByTask({});
      setHistory([]);
      setSurfaceEvents([]);
      setEntityAliases([]);
      setError(result.error);
      setLoading(false);
      return;
    }

    setJob(result.job);
    setJobs(result.jobs);
    setTasks(result.tasks);
    setJobMeetings(result.meetings);
    setSubtasksByTask(result.subtasksByTask);
    setHistory(result.history);
    setSurfaceEvents(result.surfaceEvents);
    setEntityAliases(result.entityAliases);
    setLoadWarnings(result.warnings);
    setLoading(false);
  }

  async function saveJob(name: string, client: string, locationText: string, lat: number | null, lng: number | null, scheduledDate: string | null): Promise<boolean> {
    const persist = async () => {
      setSaving(true);
      const { error: err } = await supabase
        .from('jobs')
        .update({ name, client: client || null, location_text: locationText || null, lat, lng, scheduled_date: scheduledDate })
        .eq('id', jobId)
        .eq('user_id', session.user.id);
      setSaving(false);
      if (err) {
        console.error(err);
        return false;
      }
      setJob((prev) => (prev ? { ...prev, name, client, location_text: locationText, lat, lng, scheduled_date: scheduledDate } : prev));
      setEditOpen(false);
      return true;
    };
    if (job && scheduledDate !== (job.scheduled_date ?? null)) {
      return transitionReview.reviewBeforeCommit(undefined, { jobId, scheduledDate }, persist, '/api/transitions/job-date-preview');
    }
    return persist();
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
      alert('Could not put this task on Today. Check your connection and try again.');
      return;
    }
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, surface_date: today, due_today: true } : t))
    );
  }

  async function updateTask(id: string, text: string, mins: number, surfaceDate: string | null, locationText: string | null, lat: number | null, lng: number | null, _requiresVisit?: boolean | null, intendedTime?: string | null): Promise<boolean> {
    const persist = async () => {
      const { error } = await supabase
        .from('tasks')
        .update({ text, estimate_mins: mins, surface_date: surfaceDate, location_text: locationText, lat, lng, ...(intendedTime !== undefined ? { intended_time: intendedTime } : {}) })
        .eq('id', id);
      if (error) {
        console.error('[job-task] save failed', { taskId: id, message: error.message });
        return false;
      }
      setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, text, estimate_mins: mins, surface_date: surfaceDate, location_text: locationText, lat, lng, ...(intendedTime !== undefined ? { intended_time: intendedTime } : {}) } : t)));
      return true;
    };
    const existing = tasks.find((task) => task.id === id);
    const startMinute = existing?.intended_time
      ? Number(existing.intended_time.slice(0, 2)) * 60 + Number(existing.intended_time.slice(3, 5))
      : null;
    if (existing?.intended_time && existing.surface_date && surfaceDate && surfaceDate !== existing.surface_date) {
      return transitionReview.reviewBeforeCommit(undefined, {
        targetId: id, targetDate: surfaceDate.slice(0, 10), startMinute: startMinute!,
        durationMins: Math.max(0, mins - (existing.logged_mins || 0)), place: locationText, title: text,
      }, persist, '/api/transitions/preview-transfer', { sourceDate: existing.surface_date.slice(0, 10) });
    }
    if (existing?.intended_time && existing.surface_date && surfaceDate === existing.surface_date) {
      return transitionReview.reviewBeforeCommit(existing.surface_date, {
        operation: 'update', targetId: id, startMinute: startMinute!,
        durationMins: Math.max(0, mins - (existing.logged_mins || 0)), place: locationText,
      }, persist);
    }
    return persist();
  }

  /**
   * Complete a task, asking once for its time when no timer ran.
   * Same rule and wording as Today.
   */
  function requestComplete(id: string): boolean | Promise<boolean> {
    const task = tasks.find((t) => t.id === id);
    if (!task) return completeTask(id);
    let logged = task.logged_mins || 0;
    if (task.status === 'active' && task.started_at) {
      logged += (Date.now() - new Date(task.started_at).getTime()) / 60000;
    }
    if (!shouldAskCompletionDuration({ estimateMins: task.estimate_mins, loggedMins: logged, source: task.source })) {
      return completeTask(id);
    }
    setPendingCompletionDuration({ taskId: task.id, text: task.text, estimateMins: task.estimate_mins });
    return true;
  }

  function chooseCompletionDuration(mins: number | null) {
    const pending = pendingCompletionDuration;
    if (!pending) return;
    setPendingCompletionDuration(null);
    void completeTask(pending.taskId, mins);
  }

  async function saveTaskInfo(id: string, info: string) {
    const { error } = await supabase.from('tasks').update({ info }).eq('id', id);
    if (error) {
      console.error(error);
      alert('Could not save the task notes. Check your connection and try again.');
      return;
    }
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, info } : t)));
  }

  async function toggleDueToday(id: string, current: boolean) {
    const { error } = await supabase.from('tasks').update({ due_today: !current }).eq('id', id);
    if (error) {
      console.error(error);
      alert('Could not update this task for Today. Check your connection and try again.');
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
      alert('Could not start the timer. Check your connection and try again.');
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
      alert('Could not stop the timer. Check your connection and try again.');
      return;
    }
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, status: 'pending', started_at: null, logged_mins: newLogged } : t)));
  }

  async function completeTask(id: string, recordedMins?: number | null): Promise<boolean> {
    const task = tasks.find((t) => t.id === id);
    if (!task) return false;
    let finalLogged = task.logged_mins;
    if (task && task.status === 'active' && task.started_at) {
      finalLogged += (Date.now() - new Date(task.started_at).getTime()) / 60000;
    }
    // A reported duration is a real measurement. Without one, no measurement
    // exists and the learner gets nothing from this completion.
    const reported =
      typeof recordedMins === 'number' && Number.isFinite(recordedMins) && recordedMins > 0
        ? Math.round(recordedMins)
        : null;
    const measured = reported ?? Math.round(finalLogged);
    const loop = task && isStarterTask(task)
      ? { actualForDb: 0, trainMins: null as number | null, source: 'none' as const, actualSource: null }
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
    const completionPatch = buildCompletionPatch(loop, finalLogged);
    const { error } = await supabase
      .from('tasks')
      .update(completionPatch)
      .eq('id', id);
    if (error) {
      console.error(error);
      alert('Could not mark the task done. Check your connection and try again.');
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
    celebrateSuccess();
    if (loop.trainMins != null) {
      setHistory((prev) => [
        historyRowFromCompletion(
          task,
          loop.trainMins!,
          measured,
          {
            subtask_count: subtasksByTask[task.id]?.length ?? 0,
            actual_source: loop.actualSource,
          }
        ),
        ...prev,
      ]);
    }
    return true;
  }

  useEffect(() => {
    const onTeamPushed = (event: Event) => {
      const taskId = (event as CustomEvent<{ taskId?: string }>).detail?.taskId;
      if (!taskId) return;
      setTasks((prev) => prev.filter((task) => task.id !== taskId));
      setOpenTaskId((current) => (current === taskId ? null : current));
    };
    window.addEventListener('dokkit:team-task-pushed', onTeamPushed);
    return () => window.removeEventListener('dokkit:team-task-pushed', onTeamPushed);
  }, []);

  async function deleteTask(id: string) {
    const { error } = await supabase.from('tasks').delete().eq('id', id);
    if (error) {
      console.error(error);
      alert('Could not delete the task. Check your connection and try again.');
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
      alert('Could not add the subtask. Check your connection and try again.');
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
      alert('Could not update the subtask. Check your connection and try again.');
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
      alert('Could not delete the subtask. Check your connection and try again.');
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
      alert('Could not move the task to another job. Check your connection and try again.');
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
    const dependencyFields = normalizeDependencyCondition({
      depends_on_task_id: overrides?.dependsOnTaskId ?? null,
      time_role: overrides?.timeRole ?? null,
      trigger_condition: overrides?.triggerCondition ?? null,
    });

    // Local first: save the row and its sync operation on this device, show it
    // at once, then replay the same stable-id upsert behind the screen.
    const taskId = id ?? (
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `capture-${Date.now()}-${Math.random().toString(36).slice(2)}`
    );
    const row = {
      id: taskId,
      text,
      estimate_mins: mins,
      source: 'planned',
      order_index: maxOrder + 1,
      job_id: dockJobId,
      surface_date: dependencyFields.time_role === 'conditional' ? null : surfaceDate,
      due_date: dependencyFields.time_role === 'conditional' ? null : (overrides?.dueDate ?? null),
      intended_time: dependencyFields.time_role === 'conditional' ? null : intended,
      location_text: locationText,
      lat,
      lng,
      original_input: originalInput,
      time_role: dependencyFields.time_role ?? null,
      trigger_condition: dependencyFields.trigger_condition ?? null,
      depends_on_task_id: dependencyFields.depends_on_task_id ?? null,
    };
    const data: Task = {
      ...(row as unknown as Task),
      id: taskId,
      status: 'pending',
      logged_mins: 0,
      started_at: null,
      due_today: false,
      created_at: new Date().toISOString(),
      requires_visit: null,
      drive_mins_to_next: 0,
      route_polyline: null,
      info: '',
    };
    try {
      localUpsertTask(session.user.id, data, id, row);
      void flushSyncQueue(session.user.id);
    } catch (storageError) {
      console.error('[Job] could not save captured task locally', storageError);
      setCaptureError('Could not save this task on this device. Check device storage and try again.');
      return null;
    }
    if (data.job_id === jobId) {
      setTasks((prev) => prev.some((task) => task.id === data.id) ? prev : [...prev, data]);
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
  const nextTaskOnToday = nextTask != null && !isScheduledForLater(nextTask, todayStr);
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
      {isDesktop && job ? (
        <>
          <DesktopWorkspaceSlot region="navigator">
            <div className="desk-job-navigator">
              <div className="desk-job-navigator__heading">
                <span className="desk-job-navigator__eyebrow">JOBS</span>
                <strong>Workspace</strong>
              </div>
              <nav className="desk-job-navigator__register" aria-label="Jobs" onKeyDown={handleRovingListKeys}>
                <VirtualList
                  items={jobs}
                  getKey={(item) => item.id}
                  estimateSize={52}
                  renderItem={(item) => (
                    <Link key={item.id} href={'/jobs/' + item.id} className={'desk-job-navigator__job' + (item.id === jobId ? ' is-active' : '')} aria-current={item.id === jobId ? 'page' : undefined}>
                      <span className="desk-job-navigator__job-name">{item.name}</span>
                      {item.client ? <span className="desk-job-navigator__job-meta">{item.client}</span> : null}
                    </Link>
                  )}
                />
              </nav>
              <div className="desk-job-navigator__divider" />
              <nav className="desk-job-navigator__sections" aria-label="Current job sections">
                <a href="#job-tasks">Tasks</a>
                <button type="button" onClick={() => setDesktopInspectorTab('evidence')}>Evidence &amp; files</button>
                <button type="button" onClick={() => setDesktopInspectorTab('connections')}>Connections</button>
                <button type="button" onClick={() => setDesktopInspectorTab('drive')}>Google Drive</button>
              </nav>
            </div>
          </DesktopWorkspaceSlot>
          <DesktopWorkspaceSlot region="inspector">
            <div className="desk-job-inspector" id="job-related">
              <div className="desk-job-inspector__heading">
                <span className="desk-job-inspector__eyebrow">JOB CONTEXT</span>
                <strong>{job.name}</strong>
              </div>
              <div className="desk-job-inspector__tabs" data-hop={selectionHop ? 'true' : undefined} role="tablist" aria-label="Job context panels">
                <button type="button" role="tab" aria-selected={desktopInspectorTab === 'evidence'} className={desktopInspectorTab === 'evidence' ? 'is-active' : ''} onClick={() => setDesktopInspectorTab('evidence')}>Evidence</button>
                <button type="button" role="tab" aria-selected={desktopInspectorTab === 'connections'} className={desktopInspectorTab === 'connections' ? 'is-active' : ''} onClick={() => setDesktopInspectorTab('connections')}>Connections</button>
                <button type="button" role="tab" aria-selected={desktopInspectorTab === 'drive'} className={desktopInspectorTab === 'drive' ? 'is-active' : ''} onClick={() => setDesktopInspectorTab('drive')}>Drive</button>
              </div>
              {desktopInspectorTab === 'evidence' ? (
                <div className="desk-job-inspector__body" role="tabpanel" aria-label="Job evidence">
                  {session?.user?.id ? (
                    <>
                      <JobObservationsPanel jobId={jobId} userId={session.user.id} defaultCollapsed={false} />
                      <JobFilesPanel jobId={jobId} userId={session.user.id} variant="job" defaultCollapsed={false} />
                    </>
                  ) : <p className="desk-job-inspector__empty">Sign in to view Job evidence.</p>}
                </div>
              ) : null}
              {desktopInspectorTab === 'connections' ? (
                <div className="desk-job-inspector__body" role="tabpanel" aria-label="Job connections">
                  <section className="desk-job-inspector__section">
                    <h2>Site days</h2>
                    {session?.user?.id ? <JobSiteDays jobId={jobId} userId={session.user.id} /> : null}
                  </section>
                  <section className="desk-job-inspector__section">
                    <h2>Meetings <span>{jobMeetings.length}</span></h2>
                    {jobMeetings.length ? (
                      <div className="desk-job-inspector__meetings">
                        {jobMeetings.map((meeting) => (
                          <Link key={meeting.id} href={'/meetings/' + meeting.id} className="desk-job-inspector__meeting">
                            <strong>{meeting.text}</strong>
                            <span>{fmtMeetingWindow(meeting.start_time, meeting.duration_mins)}</span>
                          </Link>
                        ))}
                      </div>
                    ) : <p className="desk-job-inspector__empty">No linked meetings</p>}
                  </section>
                </div>
              ) : null}
              {desktopInspectorTab === 'drive' ? (
                <div className="desk-job-inspector__body" role="tabpanel" aria-label="Google Drive" id="job-drive">
                  <JobDrivePanel jobId={jobId} />
                </div>
              ) : null}
            </div>
          </DesktopWorkspaceSlot>
        </>
      ) : null}
      <div className="app-header job-detail-header ins-detail-instrument ins-detail-instrument--job">
        <div className="app-header-left">
          <UpLink href="/jobs" label="Jobs" />
          {job && !isDesktop ? (
            <JobSwitcher current={job} jobs={jobs.length ? jobs : [job]} />
          ) : (
            <h1 className="app-title motion-text-reveal">{job ? job.name : 'Job'}</h1>
          )}
        </div>
        <div className="app-header-right" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {session?.user?.id && (
            <JobTripPill userId={session.user.id} />
          )}
          {job ? (
            <button
              type="button"
              className="meeting-pill meeting-pill--quiet job-header-drive"
              onClick={() => { setDesktopInspectorTab('drive'); setMobileTab('drive'); }}
            >
              Drive
            </button>
          ) : null}

        </div>
      </div>

      {error && (
        <button className="recalc-error ins-detail-state ins-detail-state--error" onClick={load} disabled={loading}>
          {error}
        </button>
      )}

      {loadWarnings.length > 0 && !loading && (
        <JobSupportNotice warnings={loadWarnings} onRetry={load} />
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
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <TeamItemAction
                  item={{ kind: 'job', id: jobId, title: job.name }}
                  label="Give job to a teammate"
                  className="meeting-pill meeting-pill--quiet"
                />
                <button type="button" className="job-head-edit" onClick={() => setEditOpen(true)} aria-expanded={editOpen}>
                  Edit job <ChevronIcon size={14} />
                </button>
              </div>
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
                <span key={progress.done} style={{ width: (progress.total > 0 ? (progress.done / progress.total) * 100 : 0) + '%' }} />
              </div>
            )}
          </section>

          {!done && (
            <JobFocusBridge
              taskText={nextTask?.text ?? null}
              context={nextTask?.location_text ?? null}
              remainingLabel={nextTask ? fmtMins(remainingForTask(nextTask)) : null}
              isOnToday={nextTaskOnToday}
              onPutOnToday={() => nextTask && void surfaceOnToday(nextTask.id)}
              onAddTask={openCapture}
            />
          )}

          {!isDesktop && (
            <div className="job-mobile-tabs" data-hop={selectionHop ? 'true' : undefined} role="tablist" aria-label="Job sections">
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
                id="job-tab-drive"
                aria-controls="job-drive"
                className={mobileTab === 'drive' ? 'job-mobile-tab is-active' : 'job-mobile-tab'}
                aria-selected={mobileTab === 'drive'}
                onClick={() => setMobileTab('drive')}
              >
                Drive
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

          <div className="job-workspace-layout" id="job-tasks">
          {(isDesktop || mobileTab === 'tasks') && (
          <JobWorkPlan
            isDesktop={isDesktop}
            tasks={tasks}
            groups={groups}
            doneTasks={doneTasks}
            subtasksByTask={subtasksByTask}
            anyActive={anyActive}
            openTaskId={openTaskId}
            expandedId={expandedId}
            doneOpen={doneOpen}
            onToggleDone={() => setDoneOpen((value) => !value)}
            onAddTask={openCapture}
            onSetExpandedId={setExpandedId}
            onSetOpenTaskId={setOpenTaskId}
            remainingForTask={remainingForTask}
            onComplete={requestComplete}
            onStart={startTask}
            onStop={stopTask}
            onToggleSubtaskDone={toggleSubtaskDone}
            onSaveInfo={saveTaskInfo}
          />
          )}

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


          {!isDesktop && mobileTab === 'evidence' && (
            <div
              className="job-library" id="job-evidence"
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

          {!isDesktop && mobileTab === 'drive' && (
            <div className="job-drive-section ins-detail-section" id="job-drive" role="tabpanel" aria-labelledby="job-tab-drive" style={{ marginTop: 4 }}>
              {job ? <JobDrivePanel jobId={jobId} /> : null}
            </div>
          )}

          {(!isDesktop && mobileTab === 'more') && (
            <div className="job-more ins-detail-section" id="job-related" style={{ marginTop: 4 }}>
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

          {transitionReview.dialog}
          {pendingCompletionDuration && (
            <CompletionDurationPrompt
              taskText={pendingCompletionDuration.text}
              estimateMins={pendingCompletionDuration.estimateMins}
              onChoose={chooseCompletionDuration}
            />
          )}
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
              onComplete={requestComplete}
              onStart={startTask}
              onStop={stopTask}
              onToggleDue={toggleDueToday}
              onAddSubtask={addSubtask}
              onToggleSubtaskDone={toggleSubtaskDone}
              onDeleteSubtask={deleteSubtask}
              onSubtaskUpdated={(taskId, subtask) =>
                setSubtasksByTask((prev) => ({
                  ...prev,
                  [taskId]: (prev[taskId] || []).map((item) =>
                    item.id === subtask.id ? { ...item, ...subtask } : item
                  ),
                }))
              }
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
