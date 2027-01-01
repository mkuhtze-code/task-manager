'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabaseClient';
import type { TravelPresenceStop } from '@/lib/travelPresence';
import { deriveDayTravelProjection } from '@/lib/today/dayTravelProjection';
import { deriveTravelDayCommitments } from '@/lib/today/travelDayCommitments';
import { calendarDateOffset, convertTripDayClocksToTimeZone, localDateStrInTimeZone } from '@/lib/travelContext';
import {
  resolveTodayTravelWindow,
  todayTravelRegimeLabel,
  type TodayTravelDay,
} from '@/lib/today/travelRegime';
import ContextLine from '@/components/ContextLine';
import MeetingEditSheet, { type MeetingRevision } from '@/components/meetings/MeetingEditSheet';
import { TodayLiveShell } from '@/components/today/TodayLiveShell';
import TodayLandscapePane from '@/components/today/TodayLandscapePane';
import { DayDial } from '@/components/today/DayDial';
import { usePhoneLandscape } from '@/hooks/usePhoneLandscape';
import type { DroppedEmail } from '@/lib/capture/parseDroppedEmail';
import { deriveActiveCommitments, deriveTodayCapacity, isTaskDemandForDay, sumRemainingTaskDemand } from '@/lib/today/dayCapacity';
import { dayOnlyMeetingsForDay } from '@/lib/today/dayOnlyCommitments';
import {
  deriveDayDialSegments,
  fittingGapTasks,
  formatDialTimeLabel,
  unbookedDialTasks,
  type DayDialData,
  type DayDialDriveBlock,
  type DayDialFixedItem,
  type DayDialSegment,
  type DayDialTaskItem,
  type DayDialTimedCommitment,
} from '@/lib/today/dayDial';
import { deriveTodayRoute } from '@/lib/today/dayRoute';
import { useTodayRouteController } from '@/lib/today/useTodayRouteController';
import { deriveTodayTaskRowModels } from '@/lib/today/taskRowModels';
import type { SequentialFitEodPolicy } from '@/lib/today/sequentialFit';
import { createTodayTaskActions } from '@/lib/today/taskActions';
import { celebrateSuccess } from '@/lib/ui/motion';
import { taskPeriodPatch } from '@/lib/today/dayPeriodPlacement';
import {
  TASK_MOVE_UNDONE_EVENT,
  buildOrderInversePatches,
  commitTaskMove,
  formatTaskMoveDate,
  formatTaskMoveDateTime,
  offerSavedTaskMoveUndo,
  type TaskMoveUndoneDetail,
} from '@/lib/today/taskMoveUndo';
import { deriveTodayDayPresentation } from '@/lib/today/dayPresentation';
import { buildTodaySurfaceContextSnapshot } from '@/lib/cpu/context/todayAdapter';
import {
  matchSubtaskRefs,
  type TaskListOps,
  type ListTaskCandidate,
} from '@/lib/speech/taskListBridge';
import { buildListTaskInsert } from '@/lib/today/listTaskRow';
import { TodayHeaderBridge } from '@/components/today/TodayHeaderState';
import type { EmailMeetingSeed, EmailJobSeed } from '@/components/EmailDropReviewSheet';
import type { NewMeetingPayload } from '@/components/MeetingSheets';
import { shouldAskCompletionDuration } from '@/components/today/completionDurationRule';
import SurfaceDatePicker from '@/components/SurfaceDatePicker';
import { OnboardingScreen } from '@/components/AuthScreen';
import type { PostStopPromptState } from '@/components/PostStopPrompt';
import { useDragReorder } from '@/hooks/useDragReorder';
import { useRecordSurfaceEvent } from '@/hooks/useRecordSurfaceEvent';
import { registerCaptureOpen } from '@/lib/captureOpen';
import { signalHelpActivity } from '@/lib/help/activity';
import { queueWalkthroughOffer } from '@/lib/help/walkthrough';
import { useSurfaceMode } from '@/hooks/useSurfaceMode';
import { useDesktopWorkspaceKeys } from '@/hooks/useDesktopWorkspaceKeys';
import { readOpenTaskId, setTaskPaneInUrl } from '@/lib/today/taskPaneUrl';
import type { OnboardingAnswers } from '@/lib/onboardingTypes';
import { sanitizeOnboardingAnswers } from '@/lib/onboardingAnswers';
import {
  buildOnboardingCompletionPayload,
  clearFirstRun,
  clearPendingOnboarding,
  flushPendingOnboarding,
  hasPendingFirstRun,
  markFirstRun,
  postOnboardingCompletion,
  readPendingOnboarding,
  savePendingOnboarding,
} from '@/lib/onboardingSync';
import { clearStarterPack, isStarterTask } from '@/lib/starterPack';
import {
  firstSessionLine,
  orderedNavSurfaces,
  dayOrderHint,
  todayEmptyCopy,
} from '@/lib/surfaceCopy';
import { persistNavOrder } from '@/components/DesktopProductNav';
import { useTransitionImpactReview } from '@/hooks/useTransitionImpactReview';

import {
  defaultUserProfile,
  profileFromAnswers,
  profileFromSettings,
  type UserProfile,
} from '@/lib/userProfile';
import { isReliableActualMins, resolveActualForLearning, trainableActualMins, durationSourceFrom } from '@/lib/thinking/durationQuality';
import { buildCompletionPatch } from '@/lib/today/completionPatch';
import { suggestEstimate, type HistoricalTask } from '@/lib/taskIntelligence';
import { logCapturePrediction } from '@/lib/thinking/evidence/predictionLog';
import { hydratePredictionBuffer, persistPlacementOutcome } from '@/lib/thinking/evidence';
import { closeCompletionLoop } from '@/lib/thinking/evidence/closeCompletionLoop';
import { decidePersonalGravity, LOOKBACK_DAYS } from '@/lib/thinking/decisions/personalGravity';
import { parseThought, type ThoughtParts } from '@/lib/unifiedInput/parse';
import { extractEncounterConditionText } from '@/lib/speech/semantic/conditions';
import { normalizeOptionalDate } from '@/lib/capture/normalizeOptionalDate';
import { oneShotGate } from '@/lib/unifiedInput/oneShot';
import { resolveJobAndLocation, deriveAliasTerm, type JobLocationResolution, type JobLocationCandidate, type EntityAliasMemory, type EntityRelationshipMemory } from '@/lib/unifiedInput/resolve';
import type { SurfaceEvent, Surface } from '@/lib/thinking/types';
import { determineBase, nearestNeighborOrder, weaveGeoOrder, type Coords } from '@/lib/todayRoute';
import { sortTasks } from '@/lib/taskSort';
import { authedFetch, authedGet, authedPatch, authedSend, apiUrl } from '@/lib/authedFetch';
import { taskWaitStatusByTaskId, type WaitingOnResult } from '@/lib/intelligence/waitingOn';
import { projectOpenWaitsForDay } from '@/lib/surfaces/agreement';
import { buildTodayNextTask, waitBlockedTaskReasons } from '@/lib/today/todayNextTask';
import {
  INITIALIZED_FOR_KEY,
  DEFAULT_WORK_DAYS,
  isPushedTaskWaiting,
  type Meeting,
  type SortMode,
  type Subtask,
  type Task,
} from '@/lib/taskTypes';
import { getTaskReadiness, normalizeDependencyCondition, taskReadinessMap } from '@/lib/taskReadiness';
import type { Job } from '@/lib/jobTypes';
import {
  fmtClock,
  fmtMins,
  isScheduledForLater,
  localDateStr,
  parseMins,
  timeStringToMinutes,
} from '@/lib/timeFormat';
import {
  buildDayCommitments,
  computeAvailability,
  remainingTaskCapacityMins,
} from '@/lib/calendar/planning';
import {
  nextWorkSurfaceDate,
  summarizeReshape,
  shouldShowCloseDayOnToday,
  tasksForRealityCheck,
  historyObservationForUpdate,
  validateRealityUpdates,
  totalEstimateAfterPartial,
  saveDayClose,
  consumeMorningPlanMessage,
  noteOpenRealityWindow,
  type RealityUpdate,
} from '@/lib/realityCapture';
import { planOverflowCarry } from '@/lib/dayFit';
import { durationRulesFromActions, type DurationRule } from '@/lib/patterns/generatePatterns';
import { loadPatternActions } from '@/lib/patterns/patternActions';
import {
  buildNextTaskCommitments,
  buildNextWorkProjection,
  fetchNextTaskRules,
  recordNextTaskPreference,
  type NextOrderActionResult,
  type NextTaskRule,
} from '@/lib/nextTaskRules';
import { buildLiveDayPlan } from '@/lib/thinking/v3/liveDay';
import { buildMultiDayAllocation, type MultiDayAllocationDayInput } from '@/lib/thinking/v3/multiDay';
import { estimateContextFrom, useTodayIntelligence } from '@/lib/today/useTodayIntelligence';
import { isRouteStop, personalVisitEvidenceFromHistory } from '@/lib/today/visitIntent';
import { TASK_COLUMNS, PASSIVE_TODAY_KEY } from '@/lib/today/constants';
import {
  remainingForTask as remainingForTaskPure,
  effectiveRemainingForTask as effectiveRemainingForTaskPure,
} from '@/lib/today/taskRemaining';
import { useNow } from '@/hooks/useNow';
import { useTodayAuth } from '@/hooks/useTodayAuth';
import { useScreenTiming, type ScreenRefreshState } from '@/lib/speed/useScreenTiming';
import { readTodayDayCache, writeTodayDayCache } from '@/lib/speed/todayDayCache';
import { loadWorkingMemoryLocal, saveActiveRequestLocal, saveWorkingMemoryLocal, pushEngineStateRemote } from '@/lib/engine/persist';
import {
  cacheOpenTasks,
  loadCachedOpenTasks,
  localPatchTask,
  localRemoveTask,
  localUpsertTask,
  registerTaskSyncHandler,
  startSyncOnReconnect,
  flushSyncQueue,
} from '@/lib/offline';
import { useSurfaceReturnState } from '@/hooks/useSurfaceReturnState';
import { clearCaptureDraft, loadCaptureDraft, saveCaptureDraft } from '@/lib/offline/captureDraft';
import DailyMobilityPanel from '@/components/today/DailyMobilityPanel';
import type { DayObjectCommitment } from '@/lib/today/dayObject';
import type { EventTravelSummary } from '@/lib/mobility/eventTravel';
import { useEventTravel } from '@/lib/today/useEventTravel';

const CaptureSheet = dynamic(
  () => import('@/components/CaptureSheet').then((m) => ({ default: m.CaptureSheet })),
  { ssr: false }
);
const TaskDetailSheet = dynamic(
  () => import('@/components/TaskDetailSheet').then((m) => ({ default: m.TaskDetailSheet })),
  { ssr: false }
);
const EmailDropReviewSheet = dynamic(
  () => import('@/components/EmailDropReviewSheet').then((m) => ({ default: m.EmailDropReviewSheet })),
  { ssr: false }
);
const NewMeetingSheet = dynamic(
  () => import('@/components/MeetingSheets').then((m) => ({ default: m.NewMeetingSheet })),
  { ssr: false }
);
const NewJobSheet = dynamic(
  () => import('@/components/JobSheets').then((m) => ({ default: m.NewJobSheet })),
  { ssr: false }
);
const RealityCheckSheet = dynamic(
  () => import('@/components/RealityCheckSheet').then((m) => ({ default: m.RealityCheckSheet })),
  { ssr: false }
);
const CompletionDurationPrompt = dynamic(
  () => import('@/components/today/CompletionDurationPrompt').then((m) => ({ default: m.CompletionDurationPrompt })),
  { ssr: false }
);
const MapView = dynamic(() => import('@/components/MapView'), { ssr: false });
const SelectedDayView = dynamic(() => import('@/components/today/SelectedDayView'), { ssr: false });

/** Authenticated Today surface — mounted only after authReady && session. */

/** Phase 5 context for V3 duration conditioning (job / place / hour). */
function localMeetingStartIso(date: string | null, time: string | null): string | null {
  if (!date || !time) return null;
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const timeMatch = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!dateMatch || !timeMatch) return null;
  const value = new Date(
    Number(dateMatch[1]), Number(dateMatch[2]) - 1, Number(dateMatch[3]),
    Number(timeMatch[1]), Number(timeMatch[2]), 0, 0,
  );
  return Number.isFinite(value.getTime()) ? value.toISOString() : null;
}

function scheduleAfterPaint(task: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const idleWindow = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (typeof idleWindow.requestIdleCallback === 'function') {
    const id = idleWindow.requestIdleCallback(() => task(), { timeout: 1500 });
    return () => idleWindow.cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(task, 350);
  return () => window.clearTimeout(id);
}

function makeLocalTaskId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

export function TodayPage() {
  const router = useRouter();
  const transitionReview = useTransitionImpactReview();
  const { session, setSignInError } = useTodayAuth();
  // Minute-level clock only. The old 5-second tick rerendered the whole day.
  // useNow refreshes on focus and on becoming visible, so the clock catches up.
  const now = useNow(60_000);

  // Keep Today in sync when the global player stops a task.
  // If real minutes were banked, offer one-tap Done (frictionless learning).
  useEffect(() => {
    function onActivity(e: Event) {
      const detail = (e as CustomEvent).detail || {};
      if (detail.type === 'stopped' && detail.taskId) {
        const taskId = String(detail.taskId);
        const logged =
          typeof detail.logged_mins === 'number' ? detail.logged_mins : null;
        const detailText =
          typeof detail.text === 'string' ? detail.text : null;

        setTasks((prev) => {
          const row = prev.find((t) => t.id === taskId);
          const mins = logged != null ? logged : row?.logged_mins ?? 0;
          const text = detailText ?? row?.text ?? '';
          // Queue prompt outside updater — schedule after this tick.
          if (isReliableActualMins(mins) && text) {
            queueMicrotask(() => {
              setPostStopPrompt({ taskId, text, loggedMins: mins });
            });
          }
          return prev.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  status: 'pending' as const,
                  started_at: null,
                  logged_mins: logged != null ? logged : t.logged_mins,
                }
              : t
          );
        });
        // The global active-task controller can stop work outside TodayTaskRows.
        // Keep the shared capacity projection in sync with that accepted mutation.
        setDayModelRevision((revision) => revision + 1);
      }
      if (detail.type === 'completed' && detail.taskId) {
        setPostStopPrompt((prev) =>
          prev && prev.taskId === detail.taskId ? null : prev
        );
      }
    }
    window.addEventListener('dokkit:task-activity', onActivity);
    return () => window.removeEventListener('dokkit:task-activity', onActivity);
  }, []);


  const [tasks, setTasks] = useState<Task[]>([]);
  const [cacheState, setCacheState] = useState<'pending' | 'cached' | 'empty'>('pending');
  const [todayDataReady, setTodayDataReady] = useState(false);
  const [refresh, setRefresh] = useState<ScreenRefreshState>({ settled: false, ok: false, version: 0 });
  // Explicit invalidation for the shared Stage 2 day-model projection. Task state
  // remains authoritative; this closes memoized projections after accepted actions.
  const [dayModelRevision, setDayModelRevision] = useState(0);
  function refreshDayModel() {
    setDayModelRevision((revision) => revision + 1);
  }
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;

  const todayUserId = session?.user?.id ?? null;

  useScreenTiming({ screen: 'today', userId: todayUserId, cacheState, refresh });

  // Undo can run from any screen while AppChrome keeps the toast alive. When
  // Today is still mounted, apply the restored patches immediately.
  useEffect(() => {
    function onMoveUndone(event: Event) {
      const patches = (event as CustomEvent<TaskMoveUndoneDetail>).detail?.patches;
      if (!Array.isArray(patches) || patches.length === 0) return;
      const byId = new Map(patches.map((item) => [item.taskId, item.patch]));
      const next = tasksRef.current.map((task) => {
        const patch = byId.get(task.id);
        return patch ? { ...task, ...patch } : task;
      });
      tasksRef.current = next;
      setTasks(next);
      setDayModelRevision((revision) => revision + 1);
    }
    window.addEventListener(TASK_MOVE_UNDONE_EVENT, onMoveUndone);
    return () => window.removeEventListener(TASK_MOVE_UNDONE_EVENT, onMoveUndone);
  }, []);

  const [focusTaskId, setFocusTaskId] = useState<string | null>(null);
  const [focusCommitmentId, setFocusCommitmentId] = useState<string | null>(null);
  const [selectedGap, setSelectedGap] = useState<DayDialSegment | null>(null);

  // The push email opens Today with ?task=<id>. Read it after mount so server
  // and client markup match, then scroll the pushed row into view once loaded.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = params.get('task');
    if (id) {
      setFocusTaskId(id);
      // Notification taps ask for the task sheet as well as the scroll.
      if (params.get('open') === '1') setOpenTaskId(id);
    }
    if (params.get('capture') === '1') {
      setCaptureOrigin(null);
      // A tutorial step can open Capture with an example draft. Never replaces
      // words the person already typed.
      const draft = params.get('draft');
      if (draft) setTaskText((current) => (current.trim() ? current : draft));
      setCaptureOpen(true);
    }
    // Opening Today is a real action the Help tutorials can detect safely.
    signalHelpActivity('today');
  }, []);

  useEffect(() => {
    if (!focusTaskId || !tasks.some((task) => task.id === focusTaskId)) return;
    const frame = requestAnimationFrame(() => {
      const node = document.querySelector<HTMLElement>(
        `[data-task-id="${CSS.escape(focusTaskId)}"]`
      );
      node?.scrollIntoView({ block: 'center' });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusTaskId, tasks]);

  useEffect(() => {
    if (!focusCommitmentId) return;
    const frame = requestAnimationFrame(() => {
      const node = document.querySelector<HTMLElement>(
        `[data-commitment-id="${CSS.escape(focusCommitmentId)}"]`
      );
      node?.scrollIntoView({ block: 'center' });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusCommitmentId]);

  // A task pushed from Today leaves the owner's plate at once. The server
  // moved the row to the receiver; drop the local copy and the cache without
  // queueing a delete, because the task still exists for the receiver.
  useEffect(() => {
    const onTeamPushed = (event: Event) => {
      const taskId = (event as CustomEvent<{ taskId?: string }>).detail?.taskId;
      if (!taskId) return;
      const current = tasksRef.current;
      const remaining = current.filter((task) => task.id !== taskId);
      if (remaining.length === current.length) return;
      tasksRef.current = remaining;
      setTasks(remaining);
      setOpenTaskId((id) => (id === taskId ? null : id));
      setExpandedId((id) => (id === taskId ? null : id));
      const userId = session?.user?.id;
      if (userId) cacheOpenTasks(userId, remaining);
      refreshDayModel();
    };
    window.addEventListener('dokkit:team-task-pushed', onTeamPushed);
    return () => window.removeEventListener('dokkit:team-task-pushed', onTeamPushed);
    // refreshDayModel only bumps the day-model revision.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user?.id]);

  const [subtasksByTask, setSubtasksByTask] = useState<Record<string, Subtask[]>>({});
  const [subDraftText, setSubDraftText] = useState<Record<string, string>>({});
  const [subDraftTime, setSubDraftTime] = useState<Record<string, string>>({});
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(() => localDateStr(new Date()));

  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [editingCommitment, setEditingCommitment] = useState<Meeting | null>(null);
  const [commitmentSaving, setCommitmentSaving] = useState(false);
  const [travelStopsToday, setTravelStopsToday] = useState<Array<TravelPresenceStop & {
    fixed_time?: string | null;
    time_type?: string | null;
    location_text?: string | null;
    activity_type?: string | null;
  }>>([]);
  const [travelTodayContext, setTravelTodayContext] = useState<{
    tripId: string;
    tripName: string;
    intent: 'work' | 'personal' | null;
    timeZone: string;
    localDate: string;
    day: TodayTravelDay;
    flightScheduled: boolean;
  } | null>(null);
  const [calendarEvents, setCalendarEvents] = useState<
    Array<{
      id: string;
      title: string;
      start_at: string;
      end_at: string;
      all_day: boolean;
      location: string | null;
    }>
  >([]);
  const todayEventTravelDate = localDateStr(now);
  const eventTravelRefreshKey = useMemo(
    () => [
      ...meetings.map((m) => `${m.id}:${m.start_time ?? ''}:${m.location_text ?? ''}:${m.lat ?? ''}:${m.lng ?? ''}`),
      ...calendarEvents.map((e) => `${e.id}:${e.start_at}:${e.end_at}:${e.location ?? ''}`),
    ].join('|'),
    [meetings, calendarEvents]
  );
  const { data: eventTravelData } = useEventTravel({
    date: todayEventTravelDate,
    // Travel blocks are extra context; wait for the visible day first so the
    // first read is not duplicated or competing with the critical reads.
    enabled: Boolean(session?.user?.id) && todayDataReady,
    refreshKey: eventTravelRefreshKey,
  });
  const eventTravelByKey = useMemo(() => {
    const map: Record<string, EventTravelSummary> = {};
    for (const item of eventTravelData?.events ?? []) map[item.id] = item;
    return map;
  }, [eventTravelData]);
  const eventTravelCommitments = useMemo<DayObjectCommitment[]>(() => {
    const list: DayObjectCommitment[] = [];
    const minuteOf = (iso: string) => {
      const date = new Date(iso);
      return date.getHours() * 60 + date.getMinutes();
    };
    for (const summary of eventTravelData?.events ?? []) {
      for (const block of [summary.outbound, summary.returnTrip]) {
        if (!block) continue;
        const scheduled = block.scheduled && Boolean(block.startAt);
        const startAt = scheduled ? block.startAt! : summary.startAt;
        const startMinute = scheduled ? minuteOf(block.startAt!) : minuteOf(summary.startAt);
        const endMinute = scheduled ? minuteOf(block.endAt) : startMinute;
        list.push({
          id: block.id,
          title: block.title,
          start_at: startAt,
          end_at: block.endAt,
          all_day: false,
          kind: 'travel',
          status: 'scheduled',
          detail: block.detail,
          commitmentType: 'drive',
          scheduled: block.scheduled,
          calendarDate: todayEventTravelDate,
          localStartMinute: startMinute,
          localEndMinute: endMinute,
          timeLabel: block.scheduled ? undefined : 'No time',
        });
      }
    }
    return list;
  }, [eventTravelData, todayEventTravelDate]);
  const eventTravelIntervals = useMemo(() => eventTravelCommitments
    .filter((item) => item.scheduled === true)
    .map((item) => ({ start: new Date(item.start_at), end: new Date(item.end_at) }))
    .filter((item) =>
      Number.isFinite(item.start.getTime()) && Number.isFinite(item.end.getTime()) && item.end.getTime() > item.start.getTime()),
    [eventTravelCommitments]);
  const [futurePlanningDays, setFuturePlanningDays] = useState<MultiDayAllocationDayInput[]>([]);
  const [workStart, setWorkStart] = useState('08:00');
  const [workEnd, setWorkEnd] = useState('16:00');
  const [workEndConfigured, setWorkEndConfigured] = useState(false);
  const [workDays, setWorkDays] = useState<number[]>(DEFAULT_WORK_DAYS);
  const [sortMode, setSortMode] = useState<SortMode>('capacity_first');
  const [nextTaskRules, setNextTaskRules] = useState<NextTaskRule[]>([]);
  const [todayFitEodPolicy, setTodayFitEodPolicy] = useState<SequentialFitEodPolicy>('allow_start_carry');

  // Paint the task rows and the rest of today's day context already saved on
  // this device before the fresh reads land. This uses the existing offline
  // task cache and a small device-only day snapshot, so Today returns at once.
  useLayoutEffect(() => {
    if (cacheState !== 'pending' || !todayUserId) return;
    const cached = loadCachedOpenTasks(todayUserId);
    const dayCache = readTodayDayCache(todayUserId);
    if (dayCache) {
      if (dayCache.meetings.length > 0) setMeetings(dayCache.meetings);
      if (dayCache.calendarEvents.length > 0) setCalendarEvents(dayCache.calendarEvents);
      if (dayCache.jobs.length > 0) setJobs(dayCache.jobs);
      if (Object.keys(dayCache.subtasksByTask).length > 0) {
        setSubtasksByTask(dayCache.subtasksByTask);
      }
      const saved = dayCache.settings;
      if (saved) {
        setWorkStart(saved.workStart || '08:00');
        setWorkEnd(saved.workEnd || '16:00');
        setWorkEndConfigured(Boolean(saved.workEndConfigured));
        if (Array.isArray(saved.workDays) && saved.workDays.length > 0) {
          setWorkDays(saved.workDays);
        }
        if (saved.sortMode) setSortMode(saved.sortMode as SortMode);
        setTodayFitEodPolicy(
          saved.todayFitEodPolicy === 'strict_finish' ? 'strict_finish' : 'allow_start_carry'
        );
        setHomeLocation(saved.homeLocation || '');
        setHomeCoords(saved.homeCoords ?? null);
        setWorkLocation(saved.workLocation || '');
        setWorkCoords(saved.workCoords ?? null);
      }
    }
    if (cached.updatedAt) {
      tasksRef.current = cached.tasks;
      setTasks(cached.tasks);
      setCacheState('cached');
    } else if (dayCache) {
      setCacheState('cached');
    } else {
      setCacheState('empty');
    }
  }, [cacheState, todayUserId]);

  useEffect(() => {
    const onFitPolicyChanged = (event: Event) => {
      const policy = (event as CustomEvent<unknown>).detail;
      if (policy === 'allow_start_carry' || policy === 'strict_finish') {
        setTodayFitEodPolicy(policy);
      }
    };
    window.addEventListener('dokkit:today-fit-policy-changed', onFitPolicyChanged);
    return () => window.removeEventListener('dokkit:today-fit-policy-changed', onFitPolicyChanged);
  }, []);

  useEffect(() => {
    // Apply either the Preferences event payload or a fresh database snapshot
    // through the same state path, so capacity/fit use one current work window.
    const applyWorkHours = (value: {
      work_start?: unknown;
      work_end?: unknown;
      work_days?: unknown;
      workStart?: unknown;
      workEnd?: unknown;
      workDays?: unknown;
    }) => {
      const nextStart = value.workStart ?? value.work_start;
      const nextEnd = value.workEnd ?? value.work_end;
      const nextDays = value.workDays ?? value.work_days;
      if (typeof nextStart !== 'string') return;
      if (!Array.isArray(nextDays) || !nextDays.every((day) => Number.isInteger(day))) return;
      const configuredEnd = typeof nextEnd === 'string' && nextEnd.trim().length > 0 ? nextEnd : null;

      setWorkStart(nextStart);
      setWorkEnd(configuredEnd ?? '16:00');
      setWorkEndConfigured(Boolean(configuredEnd));
      setWorkDays(nextDays as number[]);
      setDayModelRevision((revision) => revision + 1);
    };

    const onWorkHoursChanged = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      if (!detail || typeof detail !== 'object') return;
      applyWorkHours(detail as Parameters<typeof applyWorkHours>[0]);
    };

    // Preferences may unmount Today, meaning its custom event has no listener.
    // Re-read Supabase when Today returns to the foreground instead of trusting
    // a stale in-memory snapshot.
    const refreshWorkHours = async () => {
      const userId = session?.user?.id;
      if (!userId || document.visibilityState === 'hidden') return;
      const { data, error } = await supabase
        .from('user_settings')
        .select('work_start, work_end, work_days')
        .eq('user_id', userId)
        .maybeSingle();
      if (error) {
        console.error('Could not refresh saved work hours:', error.message);
        return;
      }
      if (data) applyWorkHours(data);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void refreshWorkHours();
    };
    window.addEventListener('dokkit:work-hours-changed', onWorkHoursChanged);
    window.addEventListener('focus', refreshWorkHours);
    window.addEventListener('pageshow', refreshWorkHours);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('dokkit:work-hours-changed', onWorkHoursChanged);
      window.removeEventListener('focus', refreshWorkHours);
      window.removeEventListener('pageshow', refreshWorkHours);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [session?.user?.id]);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [droppedEmail, setDroppedEmail] = useState<DroppedEmail | null>(null);
  const [emailMeetingSeed, setEmailMeetingSeed] = useState<EmailMeetingSeed | null>(null);
  const [emailJobSeed, setEmailJobSeed] = useState<EmailJobSeed | null>(null);
  const [emailSaveBusy, setEmailSaveBusy] = useState(false);
  const [captureOrigin, setCaptureOrigin] = useState<{ x: number; y: number } | null>(null);

  // Desktop sidebar Dock it opens without a board-origin transition.
  useEffect(() => registerCaptureOpen(() => { setCaptureOrigin(null); setCaptureOpen(true); }), []);
  const recordEvent = useRecordSurfaceEvent();
  const { isDesktop } = useSurfaceMode();


  // Must run every render (before any early return) — React #310 otherwise.
  // Keyboard navigation must only walk tasks that belong on Today —
  // future surface_date (scheduled-for-later) tasks stay out of the cycle.
  const setTaskPaneFromKeys = useCallback((id: string | null) => {
    if (id) {
      setSelectedGap(null);
      setFocusCommitmentId(null);
      setExpandedId(null);
      setOpenTaskId(id);
      setFocusTaskId(id);
    } else {
      setOpenTaskId(null);
    }
  }, []);
  useDesktopWorkspaceKeys({
    enabled: isDesktop,
    openId: openTaskId,
    setOpenId: setTaskPaneFromKeys,
    orderedIds: tasks
      .filter(
        (x) =>
          x.status !== 'done' &&
          !isScheduledForLater(x, localDateStr(now))
      )
      .map((x) => x.id),
  });

  // Desktop task detail pane is URL-backed (?task=<id>&open=1) so refresh keeps
  // it open and the browser Back button closes it. Switching tasks while the
  // pane is open replaces the current entry; closing returns focus to the row.
  const taskPaneHistoryRef = useRef<string | null>(null);
  const previousOpenTaskIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isDesktop) return;
    function applyTaskPaneFromLocation() {
      const id = readOpenTaskId(window.location.search);
      taskPaneHistoryRef.current = id;
      setOpenTaskId(id);
    }
    window.addEventListener('popstate', applyTaskPaneFromLocation);
    return () => window.removeEventListener('popstate', applyTaskPaneFromLocation);
  }, [isDesktop]);

  useEffect(() => {
    if (!isDesktop) return;
    const urlTaskId = readOpenTaskId(window.location.search);
    if (openTaskId) {
      if (taskPaneHistoryRef.current === openTaskId) return;
      if (urlTaskId === openTaskId) {
        taskPaneHistoryRef.current = openTaskId;
        return;
      }
      const nextUrl = setTaskPaneInUrl(window.location.href, openTaskId);
      const previous = taskPaneHistoryRef.current;
      if (previous && previous === urlTaskId) {
        window.history.replaceState({ ...(window.history.state || {}), dokkitTaskPane: true }, '', nextUrl);
      } else {
        window.history.pushState({ ...(window.history.state || {}), dokkitTaskPane: true }, '', nextUrl);
      }
      taskPaneHistoryRef.current = openTaskId;
      return;
    }
    const previousId = taskPaneHistoryRef.current || previousOpenTaskIdRef.current;
    taskPaneHistoryRef.current = null;
    if (!previousId) {
      // Initial mount before the URL-backed pane has resolved. Leave the URL alone.
      return;
    }
    const paneState = Boolean((window.history.state as { dokkitTaskPane?: boolean } | null)?.dokkitTaskPane);
    if (paneState && urlTaskId) {
      window.history.back();
    } else if (urlTaskId) {
      window.history.replaceState(window.history.state, '', setTaskPaneInUrl(window.location.href, null));
    }
    const focusRow = () => {
      const row = document.querySelector<HTMLElement>(
        `[data-task-id="${CSS.escape(previousId)}"] .today-period-board__task-row, [data-task-id="${CSS.escape(previousId)}"] .today-period-board__all-day-work-item`
      );
      if (!row) return;
      const active = document.activeElement as HTMLElement | null;
      // Claim focus when it dropped to the body or is still sitting on another
      // task row (for example after switching tasks with the arrow keys). If
      // the person moved focus to a different control, leave it where it is.
      if (!active || active === document.body || active.closest('[data-task-id]')) {
        row.focus({ preventScroll: false });
      }
    };
    const frame = window.requestAnimationFrame(focusRow);
    // A late dialog cleanup can drop focus back to the body a moment later.
    // Check twice more so the row keeps focus without stealing it from a click.
    const retry1 = window.setTimeout(focusRow, 160);
    const retry2 = window.setTimeout(focusRow, 480);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(retry1);
      window.clearTimeout(retry2);
    };
  }, [isDesktop, openTaskId]);

  useEffect(() => {
    previousOpenTaskIdRef.current = openTaskId;
  }, [openTaskId]);
  const [postStopPrompt, setPostStopPrompt] = useState<PostStopPromptState | null>(null);
  const [postStopBusy, setPostStopBusy] = useState(false);
  const [realityCheckOpen, setRealityCheckOpen] = useState(false);
  const [realityCheckBusy, setRealityCheckBusy] = useState(false);
  const [realityCheckMessage, setRealityCheckMessage] = useState<string | null>(null);
  // Completion prompt: one question, one tap, so an untimed Done still leaves
  // the learner a measured duration instead of nothing.
  const [pendingCompletionDuration, setPendingCompletionDuration] = useState<{ taskId: string; text: string; estimateMins: number } | null>(null);


  // ── Home & Work base pins, and the route state geo_aware sort mode
  // depends on. driveFromBaseMins/basePolyline are never persisted —
  // there's no per-day table for Today the way Travel has trip_days, so
  // these are recomputed fresh each time recalcRoute() runs and held only
  // in memory, same tradeoff flagged when this was designed.
  const [homeLocation, setHomeLocation] = useState('');
  const [homeCoords, setHomeCoords] = useState<Coords | null>(null);
  const [workLocation, setWorkLocation] = useState('');
  const [workCoords, setWorkCoords] = useState<Coords | null>(null);
  // Route state and asynchronous recalculation are owned by useTodayRouteController.
  const [mapOpen, setMapOpen] = useState(false);

  // Gates the first-run welcome/setup screen. Starts false so returning
  // users never see a flash of it before settings load.
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [onboardSaving, setOnboardSaving] = useState(false);
  const [onboardError, setOnboardError] = useState('');
  const [onboardingSyncPending, setOnboardingSyncPending] = useState(false);
  const [firstRunVisible, setFirstRunVisible] = useState(false);
  const [firstRunDismissed, setFirstRunDismissed] = useState(false);
  const onboardingCompletedRef = useRef(false);
  const [userProfile, setUserProfile] = useState<UserProfile>(() => defaultUserProfile());

  const [taskText, setTaskText] = useState('');
  const draftRestored = useRef(false);
  // Capture draft: local text that survives a reload. A refused storage write
  // never blocks typing; the words stay in the composer either way.
  useEffect(() => {
    const uid = session?.user?.id;
    if (!uid || draftRestored.current) return;
    draftRestored.current = true;
    const kept = loadCaptureDraft(uid).trim();
    if (kept) setTaskText((current) => (current.trim() ? current : kept));
  }, [session?.user?.id]);
  useEffect(() => {
    const uid = session?.user?.id;
    if (!uid || !taskText.trim()) return;
    const timer = setTimeout(() => {
      saveCaptureDraft(uid, taskText);
    }, 400);
    return () => clearTimeout(timer);
  }, [taskText, session?.user?.id]);
  const [taskTime, setTaskTime] = useState('');
  const [showReminderField, setShowReminderField] = useState(false);
  const [captureSurfaceDate, setCaptureSurfaceDate] = useState('');
  const [captureLocation, setCaptureLocation] = useState('');
  const [captureLocationCoords, setCaptureLocationCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [manualLocationToggle, setManualLocationToggle] = useState(false);
  // The optional Job a captured Task should be filed under, chosen from the
  // capture sheet's quiet "Add to a job" disclosure. Null = not in any Job.
  const [captureJobId, setCaptureJobId] = useState<string | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [error, setError] = useState('');
  // Unified Thought Input V1.2: the user's persistent entity-confirmation
  // memory (alias → entity) and which job ids the existing lifecycle already
  // considers finished. Together these let the resolver auto-apply a
  // previously confirmed relationship instead of re-asking. loadedEntityAliasRows
  // is the raw string map used to refresh state after a new confirmation is
  // persisted (State Reflector — DB is the source of truth).
  const [entityAliases, setEntityAliases] = useState<EntityAliasMemory[]>([]);
  const [doneJobIds, setDoneJobIds] = useState<Set<string>>(new Set());
  const loadedEntityAliasRows = useRef<Record<string, { type: string; entityId: string }>>({});
  // Unified Thought Input V1: the live interpretation of the capture text and
  // the job/location resolution. `thought` holds the parsed action/date/time/
  // location hint; `locationResolution` is the discrete proposed/choose/none
  // outcome over the user's existing jobs. Confirmation state lets the user
  // accept or reject a single plausible candidate (never silently invented).
  const [thought, setThought] = useState<ThoughtParts | null>(null);
  const [locationResolution, setLocationResolution] = useState<JobLocationResolution | null>(null);
  const [intendedTime, setIntendedTime] = useState('');
  const [confirmedJobId, setConfirmedJobId] = useState<string | null>(null);
  const [confirmedLocation, setConfirmedLocation] = useState<{ text: string; lat: number | null; lng: number | null } | null>(null);
  const [declinedResolution, setDeclinedResolution] = useState(false);

  // V1.2: the resolver's view of the user's confirmed relationships, plus
  // which jobs the existing lifecycle still considers active. A relationship
  // to a finished job is treated as expired by the resolver (it never forces
  // a completed job). Active matches `isJobDone` exactly: a job is finished
  // only when it has done tasks and no open tasks remain.
  const activeEntityIds = useMemo(() => {
    const hasOpenTask = new Set(
      tasks.map((t) => t.job_id).filter((id): id is string => id != null)
    );
    const active = new Set<string>();
    for (const j of jobs) {
      if (!(doneJobIds.has(j.id) && !hasOpenTask.has(j.id))) active.add(j.id);
    }
    return active;
  }, [tasks, jobs, doneJobIds]);

  const entityMemory = useMemo<EntityRelationshipMemory>(
    () => ({
      aliases: entityAliases.filter((a) => a.active),
      activeEntityIds,
    }),
    [entityAliases, activeEntityIds]
  );

  // Live interpretation — debounced so mid-word typing never flashes a match chip.
  useEffect(() => {
    const raw = taskText.trim();
    if (raw.length === 0) {
      setThought(null);
      setLocationResolution(null);
      setIntendedTime('');
      setConfirmedJobId(null);
      setConfirmedLocation(null);
      setDeclinedResolution(false);
      return;
    }

    const handle = window.setTimeout(() => {
      const parsed = parseThought(raw);
      // “Not today” is a negation when the action is explicitly encounter-dependent.
      // Do not show a Today/date/time facet before the user docks the capture.
      const interpreted = extractEncounterConditionText(raw)
        ? { ...parsed, date: null, time: null }
        : parsed;
      setThought(interpreted);
      const resolution = resolveJobAndLocation(interpreted, jobs, entityMemory);
      setLocationResolution(resolution);
      setIntendedTime(interpreted.time ? interpreted.time.label : '');
      setConfirmedJobId(null);
      setConfirmedLocation(null);
      setDeclinedResolution(false);

      // known → silent attach (no chip in CaptureSheet).
      if (resolution.state === 'known') {
        const c = resolution.candidate;
        setConfirmedJobId(c.jobId);
        setConfirmedLocation({
          text:
            c.matchedField === 'location' && c.locationText
              ? c.locationText
              : c.jobName,
          lat: c.lat,
          lng: c.lng,
        });
      }

      if (
        resolution.state === 'none' &&
        parsed.locationHint &&
        parsed.locationHint.length > 0
      ) {
        setCaptureLocation((prev) =>
          prev.trim().length > 0 ? prev : parsed.locationHint!
        );
        setManualLocationToggle(true);
      }
    }, 380);

    return () => window.clearTimeout(handle);
  }, [taskText, jobs, entityMemory]);

  // Surfaced in the task list when the tasks query itself fails, so a
  // load failure is never mistaken for "Nothing on your plate yet."
  const [taskLoadError, setTaskLoadError] = useState('');
  const [waitingOn, setWaitingOn] = useState<WaitingOnResult | null>(null);
  const [taskDataReady, setTaskDataReady] = useState(false);
  const hasRedirected = useRef(false);
  // Guards Today's data load so it runs once per authenticated user.
  // getSession() and onAuthStateChange's INITIAL_SESSION can both deliver
  // the same session, and background TOKEN_REFRESHED events deliver fresh
  // session objects for the same user — none of that should reload data.
  const loadedUserIdRef = useRef<string | null>(null);
  const todayLoadSeqRef = useRef(0);
  // todayDataReady flips true once loadEverything has put the useful UI data
  // (tasks, settings, meetings) in place. The geo_aware auto-route deliberately
  // waits for this: GPS acquisition plus a Directions round-trip must not
  // compete with startup reads or delay first paint of the task list.

  useSurfaceReturnState(
    session?.user?.id ? `dokkit.surface-return.${session.user.id}.today.v1` : null,
    { openTaskId, expandedId },
    (saved) => {
      if (!saved || typeof saved !== 'object') return;
      const availableTaskIds = new Set(tasks.map((task) => task.id));
      setOpenTaskId(
        typeof saved.openTaskId === 'string' && availableTaskIds.has(saved.openTaskId)
          ? saved.openTaskId
          : null,
      );
      setExpandedId(
        typeof saved.expandedId === 'string' && availableTaskIds.has(saved.expandedId)
          ? saved.expandedId
          : null,
      );
    },
    todayDataReady,
  );
  // ── Personal Gravity (Scope 3G) ────────────────────────────────
  // Surface events drive the gravity decision — which surface the
  // user naturally gravitates toward. The decision is computed once
  // when the session loads, and a strong preference for a non-Today
  // surface triggers a quiet redirect on initial page load.
  const [surfaceEvents, setSurfaceEvents] = useState<SurfaceEvent[]>([]);
  const gravityDecision = useMemo(
    () => decidePersonalGravity(surfaceEvents),
    [surfaceEvents]
  );

  const { rowElsRef, handleDragHandlePointerDown, handleDragHandlePointerMove, handleDragHandlePointerUp, dragRowStyle } =
    useDragReorder(setTasks, session?.user?.id, {
      getTask: (taskId) => tasksRef.current.find((task) => task.id === taskId),
      onReorderCommitted: ({ taskId, previousOrder, newOrderIds }) => {
        const userId = session?.user?.id;
        if (!userId) return;
        const task = tasksRef.current.find((item) => item.id === taskId);
        if (!task) return;
        const newIndex = newOrderIds.indexOf(taskId);
        offerSavedTaskMoveUndo({
          userId,
          title: task.text,
          destination: `position ${newIndex + 1}`,
          patches: buildOrderInversePatches(previousOrder, newOrderIds),
        });
      },
    });

  // ── The "brain": completed-task history feeds fuzzy clustering, which
  // powers both the capture-time suggestion chip and the capacity math's
  // effective (learned) estimates below. Location suggestions ride the
  // same clusters now — see suggestLocation in taskIntelligence.ts.
  const [history, setHistory] = useState<HistoricalTask[]>([]);
  // Standing duration rules confirmed on Patterns. They only shape the
  // suggestion offered at capture — never existing tasks.
  const [durationRules, setDurationRules] = useState<DurationRule[]>([]);
  useEffect(() => {
    const uid = session?.user?.id;
    if (!uid) return;
    let cancelled = false;
    const cancelIdle = scheduleAfterPaint(() => {
      loadPatternActions(supabase, uid).then((rows) => {
        if (!cancelled) setDurationRules(durationRulesFromActions(rows));
      });
    });
    return () => {
      cancelled = true;
      cancelIdle();
    };
  }, [session?.user?.id]);
  // Bumped once the closed prediction ledger has loaded, so calibration can
  // rerun against real history instead of the empty in-memory buffer.
  const [predictionEpoch, setPredictionEpoch] = useState(0);
  const hydratedUserIdRef = useRef<string | null>(null);

  const {
    runtime,
    clusters,
    learnedEffectiveEstimates,
    learnedSuggestions,
    captureSuggestion,
    captureDurationExplain,
    captureLocationSuggestion,
    captureJobSuggestion,
    captureLocationMemorySuggestion,
    captureContext,
    locationFieldVisible,
  } = useTodayIntelligence({
    tasks,
    history,
    userProfile,
    now,
    // Today builds its day from local wall-clock arithmetic, so the browser
    // zone is its true reasoning zone. V3 recency and staleness need it.
    timeZone:
      typeof Intl !== 'undefined'
        ? Intl.DateTimeFormat().resolvedOptions().timeZone ?? null
        : null,
    taskText,
    captureJobId,
    gravityDecision,
    captureLocation,
    manualLocationToggle,
    predictionEpoch,
    durationRules,
  });

  // Calm morning signals — never auto-open Reality Check.
  useEffect(() => {
    const today = localDateStr(new Date());
    const msg = consumeMorningPlanMessage(today);
    if (msg) setRealityCheckMessage(msg);
  }, []);

  // Live waits for Today. The same shared result as the Waiting screen and MCP;
  // a wait closed by real evidence is not shown as waiting here.
  const refreshWaitingOn = useCallback(async () => {
    if (!session?.user?.id) {
      setWaitingOn(null);
      return;
    }
    try {
      const result = await authedGet<{ waitingOn?: WaitingOnResult }>('/api/waits');
      setWaitingOn(result.ok && result.data.waitingOn ? result.data.waitingOn : null);
    } catch {
      setWaitingOn(null);
    }
  }, [session?.user?.id]);
  useEffect(() => {
    const cancelIdle = scheduleAfterPaint(() => {
      void refreshWaitingOn();
    });
    return cancelIdle;
  }, [refreshWaitingOn]);


  // ── Load surface events for Personal Gravity ────────────────────
  // Fetches recent navigation events so the gravity decision can
  // be computed. Also records a passive "landed on Today" event —
  // this is the default surface, so landing here is passive exposure,
  // not active preference. The gravity engine weights this lightly.
  useEffect(() => {
    if (!session) return;
    const userId = session.user.id;
    const cancelIdle = scheduleAfterPaint(() => {
      // Gravity's decision window is LOOKBACK_DAYS and its smallest
      // threshold is 8 events across 3 distinct days — a bounded recent
      // slice covers that without dragging the full event history down on
      // every Today mount.
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - LOOKBACK_DAYS);

      supabase
        .from('surface_events')
        .select('id, user_id, surface, active, created_at')
        .eq('user_id', userId)
        .gte('created_at', cutoff.toISOString())
        .order('created_at', { ascending: false })
        .limit(50)
        .then(({ data }) => {
          if (data) setSurfaceEvents(data as SurfaceEvent[]);
        });

      // Record passive landing on Today (default surface) once per browser
      // session — flag is set synchronously so concurrent mounts can't
      // double-write.
      let shouldRecord = true;
      try {
        shouldRecord = sessionStorage.getItem(PASSIVE_TODAY_KEY) !== '1';
        if (shouldRecord) sessionStorage.setItem(PASSIVE_TODAY_KEY, '1');
      } catch {}
      if (shouldRecord) recordEvent('today', false);
    });
    return cancelIdle;
  }, [session]);

  // Retry a setup saved on this phone when the connection comes back.
  useEffect(() => {
    if (!session) return;
    const userId = session.user.id;
    const retryPending = () => {
      if (!readPendingOnboarding(userId)) return;
      void flushPendingOnboarding({ userId, token: session.access_token, endpoint: apiUrl('/api/account/complete-onboarding') }).then((result) => {
        if (result.status === 'synced') {
          onboardingCompletedRef.current = true;
          setOnboardingSyncPending(false);
          void loadEverything();
        } else if (result.status === 'rejected') {
          clearPendingOnboarding(userId);
          setOnboardingSyncPending(false);
        }
      });
    };
    window.addEventListener('online', retryPending);
    if (typeof navigator !== 'undefined' && navigator.onLine) retryPending();
    return () => window.removeEventListener('online', retryPending);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  // ── Personal Gravity redirect ───────────────────────────────────
  // If the engine has strong evidence that the user prefers a
  // different surface, redirect on initial page load. The redirect
  // only fires once per mount — if the user explicitly navigates
  // back to Today, they stay on Today.
  useEffect(() => {
    if (hasRedirected.current) return;
    if (!session) return;
    if (gravityDecision.preferredSurface && gravityDecision.preferredSurface !== 'today' && gravityDecision.authority === 'strong') {
      hasRedirected.current = true;
      const target = gravityDecision.preferredSurface === 'jobs' ? '/jobs' : '/travel';
      router.replace(target);
    }
  }, [session, gravityDecision]);

  useEffect(() => {
    if (!session) {
      setFuturePlanningDays([]);
      loadedUserIdRef.current = null;
      setTodayDataReady(false);
      setTaskDataReady(false);
      return;
    }
    const userId = session.user.id;
    registerTaskSyncHandler();
    const stopSync = startSyncOnReconnect(userId);
    if (loadedUserIdRef.current === userId) return stopSync;
    loadedUserIdRef.current = userId;
    loadEverything();
    return stopSync;
  }, [session]);

  // ── Closed prediction loops ─────────────────────────────────────
  // Calibration used to read only the in-memory buffer, which a reload
  // emptied. Read the newest closed rows back once per user so the soft
  // floor and blend keep learning across sessions.
  useEffect(() => {
    if (!session) {
      hydratedUserIdRef.current = null;
      setPredictionEpoch(0);
      return;
    }
    const userId = session.user.id;
    if (hydratedUserIdRef.current === userId) return;
    hydratedUserIdRef.current = userId;
    let cancelled = false;
    const cancelIdle = scheduleAfterPaint(() => {
      void hydratePredictionBuffer({ userId })
        .then((count) => {
          if (!cancelled && count > 0) setPredictionEpoch((n) => n + 1);
        })
        .catch(() => {});
    });
    return () => {
      cancelled = true;
      cancelIdle();
    };
  }, [session]);

  // A calendar sync that finishes after first paint must refresh Today so
  // new external commitments block capacity in this open session.
  useEffect(() => {
    if (!session) return;
    const onCalendarSynced = () => {
      void loadEverything();
    };
    window.addEventListener('dokkit:calendar-synced', onCalendarSynced);
    return () => window.removeEventListener('dokkit:calendar-synced', onCalendarSynced);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  async function loadEverything() {
    const userId = session.user.id;
    const loadSeq = ++todayLoadSeqRef.current;
    setTaskDataReady(false);

    /*
     * Account initialization is no longer a blocking prerequisite for
     * Today's data — a failure here must never leave an authenticated
     * user staring at "Nothing on your plate yet." It runs once per user
     * per browser: first sign-in awaits it so a brand-new account's
     * settings row exists before the reads below; every later load skips
     * it entirely. A non-403 failure is logged and Today loads anyway;
     * only an explicit "account not active" (403) signs the user out.
     */
    let needsInit = true;
    try {
      needsInit = window.localStorage.getItem(INITIALIZED_FOR_KEY) !== userId;
    } catch {}
    if (needsInit) {
      try {
        const initResponse = await fetch(apiUrl('/api/account/initialize'), {
          method: 'POST',
          headers: { Authorization: `Bearer ${session.access_token}` },
        });

        if (!initResponse.ok) {
          const payload = await initResponse.json().catch(() => null);
          const accessError = payload?.error || 'Could not verify account access.';
          if (initResponse.status === 403) {
            setSignInError(accessError);
            await supabase.auth.signOut();
            return;
          }
          console.error('Account initialization failed:', accessError);
        } else {
          try {
            window.localStorage.setItem(INITIALIZED_FOR_KEY, userId);
          } catch {}
        }
      } catch (err) {
        console.error('Account initialization request failed:', err);
      }
    }

    /*
     * Critical reads for the first screen start together: tasks, settings,
     * meetings, calendar events and jobs. Everything else waits until the day
     * is on screen so it cannot hold up Today or compete for a slow phone link.
     */
    // Wrap each builder in Promise.resolve so its request starts now. Supabase
    // builders are lazy and only send a request when awaited or chained;
    // awaiting tasks first must not hold the other critical reads back.
    const settingsPromise = Promise.resolve(supabase
      .from('user_settings')
      .select(
        'work_start, work_end, work_days, timezone, sort_mode, today_fit_eod_policy, onboarded, home_location_text, home_lat, home_lng, work_location_text, work_lat, work_lng, role, work_type, carry_style, day_shape, onboarding_answers, soft_cost_scale, same_day_protection, jobs_emphasis, travel_emphasis, meetings_emphasis'
      )
      .eq('user_id', userId)
      .maybeSingle());

    const taskPromise = Promise.resolve(supabase
      .from('tasks')
      .select(TASK_COLUMNS)
      .neq('status', 'done')
      .order('order_index', { ascending: true }));

    // Only today's meetings feed capacity math (plus untimed ones, which
    // Today always counts) — no reason to pull the table's full history.
    // Legacy source='outlook' rows are superseded by calendar_events and
    // excluded from both the capacity math and the Today commitments strip.
    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const nextDay = new Date(dayStart);
    nextDay.setDate(nextDay.getDate() + 1);
    const horizonEnd = new Date(nextDay);
    horizonEnd.setDate(horizonEnd.getDate() + 14);
    // One meetings read covers untimed rows, today, and the 14-day horizon.
    // The rows are split below exactly as the two old reads did.
    const meetingsPromise = Promise.resolve(supabase
      .from('meetings')
      .select('id, text, kind, status, duration_mins, start_time, planned_date, source, job_id, location_text, lat, lng, notes, details, updated_at')
      .or(
        `start_time.is.null,and(start_time.gte.${dayStart.toISOString()},start_time.lt.${horizonEnd.toISOString()})`
      ));

    // External commitments (synced calendar events) feed today's capacity and
    // the 14-day horizon. One read replaces the two overlapping reads; rows
    // are split below with the same filters. Cancelled events stay excluded.
    const eventsPromise = Promise.resolve(supabase
      .from('calendar_events')
      .select('id, title, start_at, end_at, all_day, location, status')
      .neq('status', 'cancelled')
      .or(`start_at.lt.${horizonEnd.toISOString()},and(end_at.gt.${dayStart.toISOString()})`));

    // Jobs for task rows, the capture sheet's "Add to a job" disclosure and
    // the unified thought resolver.
    const jobsPromise = Promise.resolve(supabase
      .from('jobs')
      .select('id, name, client, location_text, lat, lng, created_at')
      .order('created_at', { ascending: false }));

    /*
     * Tasks are the critical data for Today.
     *
     * As soon as the task request resolves, put the tasks into state and
     * start their subtasks read. The other critical reads are already running.
     */
    const { data: taskRows, error: taskError } = await taskPromise;
    if (loadSeq !== todayLoadSeqRef.current) return;
    if (taskError) {
      console.error('Could not load tasks:', taskError.message);
      const cached = loadCachedOpenTasks(userId);
      if (cached.updatedAt) {
        setTasks(cached.tasks);
        setTaskLoadError('');
      } else {
        setTaskLoadError(taskError.message);
      }
    } else {
      const remoteTasks = taskRows || [];
      cacheOpenTasks(userId, remoteTasks);
      // Re-read the reconciled snapshot so a refresh cannot erase pending
      // local mutations that have not reached Supabase yet.
      setTasks(loadCachedOpenTasks(userId).tasks);
      setTaskLoadError('');
    }
    setTaskDataReady(true);

    // Subtasks depend on the task list, so this follow-up starts at once
    // instead of waiting for the rest of the day reads.
    const hasRemoteTasks = Boolean(taskRows && taskRows.length > 0);
    const subtasksPromise = hasRemoteTasks
      ? supabase
          .from('subtasks')
          .select('*')
          .in('task_id', (taskRows || []).map((t: Task) => t.id))
          .order('order_index', { ascending: true })
      : Promise.resolve({ data: [] as Subtask[], error: null });

    // Linked tasks: a conditional act shows Ready when the task it waits on
    // is already done. Read-only lookup; readiness is derived, never stored.
    const linkedTaskIds = [
      ...new Set(
        loadCachedOpenTasks(userId).tasks
          .map((task) => task.depends_on_task_id)
          .filter((id): id is string => !!id),
      ),
    ];
    if (linkedTaskIds.length > 0) {
      void supabase
        .from('tasks')
        .select('id,status')
        .in('id', linkedTaskIds)
        .then(({ data: linkedRows }) => {
          if (!linkedRows) return;
          const doneParentIds = new Set(
            linkedRows.filter((row) => row.status === 'done').map((row) => row.id),
          );
          setTasks((current) => current.map((task) => {
            const ready = !!task.depends_on_task_id && doneParentIds.has(task.depends_on_task_id);
            return task.depends_on_ready === ready ? task : { ...task, depends_on_ready: ready };
          }));
        });
    }

    const [
      { data: settings },
      { data: allMeetingRows, error: meetingsError },
      { data: allEventRows, error: eventsError },
      { data: jobRows },
    ] = await Promise.all([
      settingsPromise,
      meetingsPromise,
      eventsPromise,
      jobsPromise,
    ]);
    if (loadSeq !== todayLoadSeqRef.current) return;

    const meetingRows = ((allMeetingRows ?? []) as any[]).filter((row) => {
      if (row.start_time == null) return true;
      const start = new Date(row.start_time).getTime();
      return start >= dayStart.getTime() && start < nextDay.getTime();
    });
    const futureMeetingRows = ((allMeetingRows ?? []) as any[]).filter((row) => {
      if (row.start_time == null || row.source === 'outlook') return false;
      const start = new Date(row.start_time).getTime();
      return start >= nextDay.getTime() && start < horizonEnd.getTime();
    });
    const eventRows = ((allEventRows ?? []) as any[]).filter((row) => {
      const start = row.start_at == null ? null : new Date(row.start_at).getTime();
      const end = row.end_at == null ? null : new Date(row.end_at).getTime();
      return (start != null && start < nextDay.getTime()) || (end != null && end > dayStart.getTime());
    });
    const futureEventRows = ((allEventRows ?? []) as any[]).filter((row) => {
      const start = row.start_at == null ? null : new Date(row.start_at).getTime();
      const end = row.end_at == null ? null : new Date(row.end_at).getTime();
      return start != null && start < horizonEnd.getTime() && end != null && end > nextDay.getTime();
    });

    const detectedTimezone =
      typeof Intl !== 'undefined'
        ? Intl.DateTimeFormat().resolvedOptions().timeZone
        : null;

    let pendingOnboardingForSnapshot = false;
    let snapshotSettings: {
      workStart: string;
      workEnd: string;
      workEndConfigured: boolean;
      workDays: number[];
      sortMode: string;
      todayFitEodPolicy: 'allow_start_carry' | 'strict_finish';
      homeLocation: string;
      homeCoords: { lat: number; lng: number } | null;
      workLocation: string;
      workCoords: { lat: number; lng: number } | null;
    } | null = null;

    if (settings) {
      setWorkStart(settings.work_start || '08:00');
      setWorkEnd(settings.work_end || '16:00');
      setWorkEndConfigured(typeof settings.work_end === 'string' && settings.work_end.trim().length > 0);
      setWorkDays(
        settings.work_days && settings.work_days.length > 0
          ? settings.work_days
          : DEFAULT_WORK_DAYS
      );
      setSortMode((settings.sort_mode as SortMode) || 'capacity_first');
      setTodayFitEodPolicy(
        settings.today_fit_eod_policy === 'strict_finish' ? 'strict_finish' : 'allow_start_carry'
      );
      setHomeLocation(settings.home_location_text || '');

      if (settings.home_lat != null && settings.home_lng != null) {
        setHomeCoords({
          lat: settings.home_lat,
          lng: settings.home_lng,
        });
      }

      setWorkLocation(settings.work_location_text || '');

      if (settings.work_lat != null && settings.work_lng != null) {
        setWorkCoords({
          lat: settings.work_lat,
          lng: settings.work_lng,
        });
      }

      if (!settings.timezone && detectedTimezone) {
        supabase
          .from('user_settings')
          .update({ timezone: detectedTimezone })
          .eq('user_id', userId);
      }

      // Seed the thinking engine from onboarding priors (or column overrides).
      let activeProfile = profileFromSettings(settings);
      let showSetup = settings.onboarded === false && !onboardingCompletedRef.current;

      // A setup completed on a weak connection is kept on this phone until the
      // server confirms it. Retry now and never strand the person in setup.
      const pending = readPendingOnboarding(userId);
      pendingOnboardingForSnapshot = Boolean(pending);
      if (settings.onboarded === true) {
        clearPendingOnboarding(userId);
        setOnboardingSyncPending(false);
      } else if (pending) {
        const flushed = await flushPendingOnboarding({
          userId,
          token: session.access_token,
          endpoint: apiUrl('/api/account/complete-onboarding'),
        });
        if (flushed.status === 'rejected') {
          clearPendingOnboarding(userId);
          setOnboardingSyncPending(false);
          showSetup = true;
        } else {
          showSetup = false;
          setOnboardingSyncPending(flushed.status === 'pending');
          if (flushed.status === 'synced') onboardingCompletedRef.current = true;
        }
        activeProfile = profileFromAnswers(pending.onboarding_answers);
        setWorkStart(pending.work_start || '08:00');
        setWorkEnd(pending.work_end || '16:00');
        setWorkEndConfigured(typeof pending.work_end === 'string' && pending.work_end.trim().length > 0);
        setWorkDays(
          pending.work_days && pending.work_days.length > 0
            ? pending.work_days
            : DEFAULT_WORK_DAYS
        );
        setHomeLocation(pending.home_location_text || '');
        setWorkLocation(pending.work_location_text || '');
        setSortMode(activeProfile.suggestedSortMode);
        markFirstRun(userId);
      }

      setUserProfile(activeProfile);
      setSortMode((current) =>
        pending && activeProfile ? activeProfile.suggestedSortMode : current
      );
      persistNavOrder(orderedNavSurfaces(activeProfile));
      setFirstRunVisible(hasPendingFirstRun(userId) || Boolean(pending));

      // onboarded defaults false on the column; only explicit false shows
      // the welcome screen — anything truthy skips it.
      // Always sync both ways so a successful completeOnboarding is not
      // undone by a stale in-memory flag, and a failed write cannot leave
      // the UI stuck on Today while the DB still says not onboarded.
      setShowOnboarding(showSetup);

      if (!pending) {
        snapshotSettings = {
          workStart: settings.work_start || '08:00',
          workEnd: settings.work_end || '16:00',
          workEndConfigured: typeof settings.work_end === 'string' && settings.work_end.trim().length > 0,
          workDays: settings.work_days && settings.work_days.length > 0 ? settings.work_days : DEFAULT_WORK_DAYS,
          sortMode: (settings.sort_mode as SortMode) || 'capacity_first',
          todayFitEodPolicy: settings.today_fit_eod_policy === 'strict_finish' ? 'strict_finish' : 'allow_start_carry',
          homeLocation: settings.home_location_text || '',
          homeCoords: settings.home_lat != null && settings.home_lng != null
            ? { lat: settings.home_lat, lng: settings.home_lng }
            : null,
          workLocation: settings.work_location_text || '',
          workCoords: settings.work_lat != null && settings.work_lng != null
            ? { lat: settings.work_lat, lng: settings.work_lng }
            : null,
        };
      }
    }
    if (loadSeq !== todayLoadSeqRef.current) return;

    const mappedCalendarEvents = (eventRows || []).map((r: any) => ({
      id: r.id,
      title: r.title,
      start_at: r.start_at,
      end_at: r.end_at,
      all_day: r.all_day,
      location: r.location,
    }));
    const jobsList = (jobRows as Job[]) || [];

    setMeetings(meetingRows || []);
    setCalendarEvents(mappedCalendarEvents);
    setJobs(jobsList);

    /*
     * Subtasks depend on the current task IDs, so this is the one
     * additional request that must wait for the task list.
     */
    let groupedSubtasks: Record<string, Subtask[]> | null = null;
    if (hasRemoteTasks) {
      const { data: subRows } = await subtasksPromise;
      const grouped: Record<string, Subtask[]> = {};
      (subRows || []).forEach((s: Subtask) => {
        if (!grouped[s.task_id]) grouped[s.task_id] = [];
        grouped[s.task_id].push(s);
      });
      groupedSubtasks = grouped;
      setSubtasksByTask(grouped);
    }

    // Save the day context for the next warm open. Only fully onboarded
    // accounts with loaded settings are cached, so setup is never skipped.
    if (settings && settings.onboarded !== false && !pendingOnboardingForSnapshot && snapshotSettings) {
      writeTodayDayCache(userId, {
        meetings: meetingRows || [],
        calendarEvents: mappedCalendarEvents,
        jobs: jobsList,
        subtasksByTask: groupedSubtasks ?? {},
        settings: snapshotSettings,
      });
    }

    // The day is on screen and usable. Subsequent reads and learning work
    // run behind it and never gate the first screen.
    setTodayDataReady(true);
    setRefresh((current) => ({ settled: true, ok: !taskError, version: current.version + 1 }));

    void (async () => {
      // Secondary reads start after the visible day, so they do not compete
      // with its small critical wave on a phone connection.
      const aliasesPromise = supabase
        .from('entity_aliases')
        .select('id, user_id, alias, entity_type, entity_id, source, active, created_at, updated_at');

      const doneJobsPromise = supabase
        .from('tasks')
        .select('job_id')
        .eq('status', 'done')
        .not('job_id', 'is', null);

      // Completed-task history for the learning layer.
      const historyPromise = supabase
        .from('tasks')
        .select('text, actual_mins, actual_source, location_text, lat, lng, job_id, created_at, completed_at, estimate_mins, logged_mins, due_today, surface_date, source, intended_time')
        .eq('status', 'done')
        .neq('source', 'starter')
        .not('actual_mins', 'is', null)
        .order('completed_at', { ascending: false })
        .limit(250);

      const nextRulesPromise = fetchNextTaskRules(supabase, userId);

      const tomorrowDate = localDateStr(nextDay);
      const horizonEndDate = localDateStr(horizonEnd);
      const futureTripDaysPromise = supabase
        .from('trip_days')
        .select('id, trip_id, date')
        .gte('date', tomorrowDate)
        .lt('date', horizonEndDate);
      const futureTripsPromise = supabase
        .from('trips')
        .select('id, name, start_date, end_date, intent')
        .lte('start_date', horizonEndDate)
        .gte('end_date', tomorrowDate);

      void aliasesPromise.then(({ data: aliasRows }) => {
        if (loadSeq !== todayLoadSeqRef.current) return;
        // V1.2: fold the confirmed relationships into resolver memory. Loaded
        // rows stay visible — only `active` ones are consulted by the resolver.
        const aliases = (aliasRows || []).map((r: any) => ({
          alias: r.alias,
          entityType: r.entity_type,
          entityId: r.entity_id,
          active: r.active !== false,
        }));
        setEntityAliases(
          aliases.filter((a) => a.entityType === 'job') as EntityAliasMemory[]
        );
        // Remember the raw DB rows (including inactive ones) so the State
        // Reflector can distinguish "new relationship" from "re-confirmation".
        loadedEntityAliasRows.current = {};
        (aliasRows || []).forEach((r: any) => {
          loadedEntityAliasRows.current[`${r.entity_type}:${r.entity_id}:${r.alias}`] = {
            type: r.entity_type,
            entityId: r.entity_id,
          };
        });
      });

      void doneJobsPromise.then(({ data: doneJobRows }) => {
        if (loadSeq !== todayLoadSeqRef.current) return;
        // Jobs that have at least one task and every task done. A job here is
        // finished; its confirmed relationships must not force it anymore.
        setDoneJobIds(new Set((doneJobRows || []).map((r: any) => r.job_id)));
      });

      void nextRulesPromise.then((nextRules) => {
        if (loadSeq !== todayLoadSeqRef.current) return;
        setNextTaskRules(nextRules ?? []);
      });

      void historyPromise.then(({ data: historyRows }) => {
        if (loadSeq !== todayLoadSeqRef.current) return;
        /*
         * History loads behind the day. Keep the existing 500-record cap and
         * learning data structure intact.
         */
        setHistory(
          (historyRows || []).map((r: any) => ({
            text: r.text,
            // Inferred minutes stay on the task, never in the learner.
            actual_mins: trainableActualMins(r.actual_mins, r.actual_source) ?? 0,
            actual_source: durationSourceFrom(r.actual_source),
            location_text: r.location_text,
            requires_visit: r.requires_visit ?? null,
            lat: r.lat,
            lng: r.lng,
            job_id: r.job_id,
            created_at: r.created_at,
            completed_at: r.completed_at,
            estimate_mins: r.estimate_mins,
            logged_mins: r.logged_mins,
            due_today: r.due_today,
            surface_date: r.surface_date,
            source: r.source,
            intended_time: r.intended_time,
          }))
        );
      });

      const [futureTripDaysResult, futureTripsResult] = await Promise.all([
        futureTripDaysPromise,
        futureTripsPromise,
      ]);
      if (loadSeq !== todayLoadSeqRef.current) return;
      const futureTripDayRows = futureTripDaysResult.data;
      const futureTripRows = futureTripsResult.data;
      const futureTripDaysError = futureTripDaysResult.error;
      const futureTripsError = futureTripsResult.error;

      const futureTripDays = (futureTripDayRows || []) as Array<{ id: string; trip_id: string; date: string }>;
      const futureTrips = (futureTripRows || []) as Array<{ id: string; name: string | null; intent: string | null; start_date: string; end_date: string }>;
      const futureActivitiesResult = futureTripDays.length
        ? await supabase.from('activities')
            .select('id,text,activity_type,fixed_time,time_type,location_text,trip_day_id,status,stop_kind,presence,estimate_mins,job_id')
            .eq('user_id', userId)
            .in('trip_day_id', futureTripDays.map((day) => day.id))
        : { data: [], error: null };
      if (loadSeq !== todayLoadSeqRef.current) return;
      if (futureActivitiesResult.error) {
        console.warn('Could not load future Travel commitments for allocation:', futureActivitiesResult.error.message);
      }
      const futureActivities = (futureActivitiesResult.data || []) as Array<TravelPresenceStop & { trip_day_id: string }>;
      const futurePlanningUnavailable = Boolean(meetingsError || eventsError || futureTripDaysError || futureTripsError || futureActivitiesResult.error);
      const planningTaskRows = (taskError ? loadCachedOpenTasks(userId).tasks : (taskRows || [])) as Task[];
      const planningWorkStart = settings?.work_start || '08:00';
      const planningWorkEnd = settings?.work_end || '16:00';
      const planningWorkDays = settings?.work_days?.length ? settings.work_days as number[] : DEFAULT_WORK_DAYS;
      const planningStartMins = timeStringToMinutes(planningWorkStart);
      const planningEndMins = timeStringToMinutes(planningWorkEnd);
      const planningTodayDate = localDateStr(new Date());
      const futureDays: MultiDayAllocationDayInput[] = [];

      for (let offset = 1; offset < 14; offset++) {
        const horizonDayStart = new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate() + offset);
        const dayDate = localDateStr(horizonDayStart);
        const dayEnd = new Date(horizonDayStart);
        dayEnd.setDate(dayEnd.getDate() + 1);
        const dayMeetings = (futureMeetingRows || []).filter((meeting: any) =>
          meeting.start_time && localDateStr(new Date(meeting.start_time)) === dayDate
        );
        const dayEvents = (futureEventRows || []).filter((event: any) =>
          new Date(event.end_at).getTime() > horizonDayStart.getTime() &&
          new Date(event.start_at).getTime() < dayEnd.getTime()
        );
        const baseCommitments = buildDayCommitments({ calendarEvents: dayEvents, meetings: dayMeetings });
        const isWorkDay = planningWorkDays.includes(horizonDayStart.getDay()) && planningEndMins > planningStartMins;
        const planStart = new Date(horizonDayStart.getFullYear(), horizonDayStart.getMonth(), horizonDayStart.getDate(), Math.floor(planningStartMins / 60), planningStartMins % 60);
        const fixedTaskCommitments = planningTaskRows
          .filter((task) => {
            if (!task.intended_time || !/^\d{1,2}:\d{2}$/.test(task.intended_time) || task.estimate_mins <= 0) return false;
            const surfaceDate = task.surface_date?.slice(0, 10);
            const dueDate = task.due_date?.slice(0, 10);
            const fixedDate = surfaceDate
              ? surfaceDate >= planningTodayDate ? surfaceDate : planningTodayDate
              : dueDate && dueDate >= planningTodayDate ? dueDate : planningTodayDate;
            return fixedDate === dayDate;
          })
          .map((task) => {
            const [hour, minute] = task.intended_time!.split(':').map(Number);
            const start = new Date(horizonDayStart.getFullYear(), horizonDayStart.getMonth(), horizonDayStart.getDate(), hour, minute);
            return { start, end: new Date(start.getTime() + Math.max(0, task.estimate_mins - task.logged_mins) * 60000) };
          });
        const availability = computeAvailability({
          now: planStart,
          workStartMins: planningStartMins,
          workEndMins: planningEndMins,
          isWorkDay,
          commitments: [...baseCommitments, ...fixedTaskCommitments],
        });
        const dayTripDays = futureTripDays.filter((tripDay) => tripDay.date === dayDate);
        const dayActivities = futureActivities.filter((activity) =>
          dayTripDays.some((tripDay) => tripDay.id === activity.trip_day_id)
        );
        const travelPlanning: Array<{ start: Date; end: Date }> = [];
        for (const tripDay of dayTripDays) {
          const trip = futureTrips.find((item) => item.id === tripDay.trip_id);
          if (!trip) continue;
          const projection = deriveTravelDayCommitments(
            dayActivities.filter((activity) => activity.trip_day_id === tripDay.id),
            dayDate,
            trip.id
          );
          travelPlanning.push(...projection.planning);
        }
        const travelProjection = deriveDayTravelProjection({
          stops: dayActivities,
          minutesLeftInWorkWindow: isWorkDay ? Math.max(0, planningEndMins - planningStartMins) : 0,
          fullWorkWindowMins: Math.max(0, planningEndMins - planningStartMins),
          availableTaskMins: availability.availableMinutes,
        });
        const reservedMins = Math.max(0, availability.availableMinutes - travelProjection.taskCapacity);
        futureDays.push({
          date: dayDate,
          commitments: [...baseCommitments, ...travelPlanning],
          reservedMins,
          ...(futurePlanningUnavailable ? { unavailableReason: 'Future calendar and Travel commitments could not be verified.' } : {}),
        });
      }
      setFuturePlanningDays(futureDays);
    })();
  }

  function toggleWorkDay(day: number) {
    setWorkDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b)
    );
  }

  function handleHomeSelected(result: { formattedAddress: string; lat: number; lng: number }) {
    setHomeLocation(result.formattedAddress);
    setHomeCoords({ lat: result.lat, lng: result.lng });
  }

  function handleWorkSelected(result: { formattedAddress: string; lat: number; lng: number }) {
    setWorkLocation(result.formattedAddress);
    setWorkCoords({ lat: result.lat, lng: result.lng });
  }

  async function completeOnboarding(
    rawAnswers: OnboardingAnswers,
    after: 'capture' | 'help' | 'today' = 'today'
  ) {
    if (!session) return;
    const answers = sanitizeOnboardingAnswers(rawAnswers);
    if (!answers) {
      setOnboardError('Please choose your role again.');
      return;
    }
    setOnboardSaving(true);
    setOnboardError('');

    const userId = session.user.id;
    const profile = profileFromAnswers(answers);
    const payload = buildOnboardingCompletionPayload(answers, profile, {
      work_start: workStart,
      work_end: workEnd,
      work_days: workDays,
      home_location_text: homeLocation || null,
      home_lat: homeCoords?.lat ?? null,
      home_lng: homeCoords?.lng ?? null,
      work_location_text: workLocation || null,
      work_lat: workCoords?.lat ?? null,
      work_lng: workCoords?.lng ?? null,
    });

    // Save locally first so a dropped connection never loses the answers.
    savePendingOnboarding(userId, payload);
    const result = await postOnboardingCompletion({
      token: session.access_token,
      payload,
      endpoint: apiUrl('/api/account/complete-onboarding'),
    });

    if (result.status === 'rejected') {
      setOnboardSaving(false);
      setOnboardError(result.message);
      return;
    }

    if (result.status === 'synced') {
      clearPendingOnboarding(userId);
      onboardingCompletedRef.current = true;
    }

    setOnboardSaving(false);
    setOnboardingSyncPending(result.status === 'pending');

    // Apply immediately so the first Today session is already adapted.
    setUserProfile(profile);
    setSortMode(profile.suggestedSortMode);
    persistNavOrder(orderedNavSurfaces(profile));
    markFirstRun(userId);
    setFirstRunVisible(true);
    setFirstRunDismissed(false);

    // Leave the questionnaire before any reload.
    setWorkEndConfigured(workEnd.trim().length > 0);
    setShowOnboarding(false);
    // Offer the guided walkthrough once, after the welcome finishes.
    queueWalkthroughOffer();

    // The welcome ends on one real capture or the Help tutorials. Save first so
    // the trade answer is in settings before the next screen reads it.
    if (after === 'capture') setCaptureOpen(true);
    if (after === 'help') router.push('/help');

    try {
      await loadEverything();
    } catch {
      // ignore
    }
  }

  async function removeStarterExamples() {
    if (!session) return;
    await clearStarterPack(supabase, session.user.id).catch(() => {});
    setTasks((prev) => prev.filter((task) => !isStarterTask(task)));
    clearFirstRun(session.user.id);
    setFirstRunVisible(false);
    setFirstRunDismissed(true);
  }

  function dismissFirstRunNote() {
    if (session) clearFirstRun(session.user.id);
    setFirstRunVisible(false);
    setFirstRunDismissed(true);
  }


  // Merges the per-task legs the route API persisted straight into local
  // task state — replacing the previous full task refetch after every
  // recalculation. Only the two route fields of ids still present in
  // state are touched, so a task created, edited or completed while
  // routing was in flight is never clobbered by a stale snapshot; it
  // simply keeps its current values until whatever triggered that
  // mutation runs its own recalc.
  function applyRouteLegs(legs: unknown) {
    if (!Array.isArray(legs)) return;
    const legById = new Map<string, { drive_mins_to_next: number; route_polyline: string | null }>();
    for (const leg of legs) {
      const l = leg as { id?: unknown; drive_mins_to_next?: unknown; route_polyline?: unknown };
      if (l && typeof l.id === 'string') {
        legById.set(l.id, {
          drive_mins_to_next: typeof l.drive_mins_to_next === 'number' ? l.drive_mins_to_next : 0,
          route_polyline: typeof l.route_polyline === 'string' ? l.route_polyline : null,
        });
      }
    }
    if (legById.size === 0) return;
    setTasks((prev) => prev.map((t) => (legById.has(t.id) ? { ...t, ...legById.get(t.id)! } : t)));
  }

  // Unified Thought Input V1 confirmation handlers. The user confirms a
  // single proposed candidate ("Do you mean 14 Belgium Road?"), picks one
  // from several, or declines — which leaves the relationship unresolved
  // (never invented). Setting the facet here is explicit, so the task is
  // written with the user's confirmed intent rather than an auto-guess.
  // V1.2: confirming also persists the relationship (alias → entity), so the
  // next time the user types that term it resolves without re-asking.
  function confirmResolution(c: JobLocationCandidate) {
    setConfirmedJobId(c.jobId);
    setConfirmedLocation({
      text: c.matchedField === 'location' && c.locationText ? c.locationText : c.jobName,
      lat: c.lat,
      lng: c.lng,
    });
    setDeclinedResolution(false);
    if (thought) {
      // Best-effort persistence: the task flow must never depend on the
      // memory write succeeding. On failure the relationship is simply not
      // learned this time (safe, explicit, and no silent pretending).
      const alias = deriveAliasTerm(thought, c);
      persistEntityAlias(alias, c.jobId).catch(() => {});
    }
  }

  function declineResolution() {
    setConfirmedJobId(null);
    setConfirmedLocation(null);
    setDeclinedResolution(true);
  }

  const {
    gpsCoords,
    driveFromBaseMins,
    baseDriveKnown,
    verifiedRouteLegIds,
    basePolyline,
    returnLabel,
    recalculatingRoute,
    routeError,
    recalcRoute,
  } = useTodayRouteController({
    sortMode,
    session,
    todayDataReady,
    now,
    workStart,
    workEnd,
    workDays,
    homeCoords,
    workCoords,
    userProfile,
    history,
    tasksRef,
    effectiveRemainingForTask,
    applyRouteLegs,
  });

  // V1.2: writes the user-confirmed relationship (alias → entity) to the
  // entity_aliases table. Idempotent upsert keyed on (user_id, alias,
  // entity_type, entity_id), so re-confirming the same pairing just revives
  // it; a user can still hold the same alias for several entities (genuine
  // ambiguity). On success the in-memory memory is refreshed immediately so
  // the current thought resolves as 'known' without a reload.
  async function persistEntityAlias(alias: string, jobId: string) {
    if (!session) return;
    const normalized = alias.trim().toLowerCase();
    if (normalized.length === 0) return;
    const key = `job:${jobId}:${normalized}`;
    const upsert = await supabase
      .from('entity_aliases')
      .upsert(
        {
          user_id: session.user.id,
          alias: normalized,
          entity_type: 'job',
          entity_id: jobId,
          source: 'user_confirmed',
          active: true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,alias,entity_type,entity_id' }
      )
      .select('*')
      .single();
    if (upsert.error) {
      if (!loadedEntityAliasRows.current[key]) {
        console.error('Could not persist the confirmed entity relationship:', upsert.error.message);
      }
      return;
    }
    setEntityAliases((prev) => {
      const next = prev.filter((a) => !(a.alias === normalized && a.entityId === jobId));
      return [...next, { alias: normalized, entityType: 'job', entityId: jobId, active: true }];
    });
  }

  async function addTask(engineOverrides?: {
    text?: string;
    info?: string;
    timeRole?: 'act' | 'event' | 'deadline' | 'arrival' | 'conditional' | 'unknown';
    triggerCondition?: string | null;
    dependsOnTaskId?: string | null;
    parsedThought?: ThoughtParts;
    intendedTime?: string | null;
    locationText?: string | null;
    requiresVisit?: boolean | null;
    jobId?: string | null;
    surfaceDate?: string | null;
    dueDate?: string | null;
    preserveCaptureState?: boolean;
    idempotencyTaskId?: string;
    estimateMins?: number;
    originalInput?: string;
    explanation?: string;
    updateTaskId?: string;
    engineRequest?: import('@/lib/engine').EngineRequest;
    evidence?: import('@/lib/engine').LearningEvidence[];
    workingMemory?: import('@/lib/engine').WorkingMemorySnapshot;
  }): Promise<string | null> {
    const originalInput = (engineOverrides?.originalInput ?? taskText).trim();
    if (originalInput.length === 0) return null;
    // Engine-structured docks already resolved place/job; skip job-confirm gate.
    if (!engineOverrides) {
      const gate = oneShotGate({
        rawText: originalInput,
        thought,
        locationResolution,
        declinedResolution,
        confirmedJobId,
      });
      if (!gate.ready) {
        setError(gate.blockReason || 'Confirm or skip the place first');
        return null;
      }
    }
    const parsed = engineOverrides?.parsedThought ?? thought;
    // The action is the parsed intent when the thought carried consumable
    // facets; otherwise it is the raw text, unchanged. Engine overrides win.
    const text =
      engineOverrides?.text?.trim() ||
      (parsed && parsed.hadFacets && parsed.intent && parsed.intent.length > 0
        ? parsed.intent
        : originalInput);
    // One-shot: empty time is allowed (untimed work). Soft parse only when typed.
    const mins =
      engineOverrides?.estimateMins != null && engineOverrides.estimateMins > 0
        ? engineOverrides.estimateMins
        : taskTime.trim().length === 0
          ? 0
          : parseMins(taskTime);
    if (mins === null) {
      setError('Could not read that time, try 15m or 1.5h');
      return null;
    }
    setError('');
    const userId = session.user.id;
    const maxOrder = tasks.reduce((m, t) => Math.max(m, t.order_index), 0);
    // A manual reminder date (explicit) wins over the parsed one; otherwise
    // the parsed date applies. Time is the parsed 'HH:MM', if any.
    const requestedSurfaceDate =
      engineOverrides?.surfaceDate !== undefined
        ? engineOverrides.surfaceDate
        : showReminderField && captureSurfaceDate.length > 0
          ? captureSurfaceDate
          : (parsed?.date ?? null);
    // PostgreSQL date columns reject empty strings. Normalize every capture
    // path at the persistence boundary, including batch overrides and retries.
    const surfaceDate = engineOverrides?.timeRole === 'conditional' ? null : normalizeOptionalDate(requestedSurfaceDate);
    const dueDate = engineOverrides?.timeRole === 'conditional' ? null : normalizeOptionalDate(engineOverrides?.dueDate);
    const intendedTime = engineOverrides?.timeRole === 'conditional' ? null : engineOverrides?.intendedTime !== undefined ? engineOverrides.intendedTime : (parsed?.time ? parsed.time.label : null);
    // A confirmed resolution wins over a manual pick; both are explicit and
    // never co-occur for the same facet in practice.
    const jobId =
      engineOverrides?.jobId !== undefined
        ? engineOverrides.jobId
        : (confirmedJobId ?? captureJobId);
        // Unresolved road-phrase hints still belong on the task as free-text
    // location — even when no job matched and the user did not open the
    // location field. Never discard a place the user named.
    const locationText =
      engineOverrides?.locationText !== undefined
        ? engineOverrides.locationText
        : confirmedLocation && confirmedLocation.text.length > 0
          ? confirmedLocation.text
          : (captureLocation.trim().length > 0
              ? captureLocation.trim()
              : (parsed?.locationHint && parsed.locationHint.length > 0 ? parsed.locationHint : null));
    const lat = confirmedLocation?.lat != null ? confirmedLocation.lat : (captureLocationCoords?.lat ?? null);
    const lng = confirmedLocation?.lng != null ? confirmedLocation.lng : (captureLocationCoords?.lng ?? null);

    // Multi-turn refine: update the bound task instead of inserting another.
    // Never replace the title with the refinement utterance ("Actually I need it…").
    if (engineOverrides?.updateTaskId) {
      const patch: Record<string, unknown> = {
        location_text: locationText,
        job_id: jobId,
        surface_date: surfaceDate,
      };
      if (engineOverrides.timeRole === 'conditional') {
        patch.due_date = null;
        patch.due_today = false;
        patch.intended_time = null;
        patch.time_role = 'conditional';
        patch.trigger_condition = engineOverrides.triggerCondition ?? null;
      } else if (engineOverrides.triggerCondition !== undefined) {
        patch.trigger_condition = engineOverrides.triggerCondition;
      }
      // A clock-time correction updates the existing task's distinct time
      // field. If this utterance only changes the date, omit intended_time so
      // the previous clock time is preserved rather than accidentally cleared.
      if (parsed?.time?.label) {
        patch.intended_time = parsed.time.label;
      }
      const refineLine = originalInput.trim();
      const looksLikeRefineUtterance =
        /^(?:actually|sorry|no[, ]|i\s+need\s+it|make\s+that)\b/i.test(refineLine) ||
        (engineOverrides.text?.trim() === refineLine);
      const existingTaskText = tasks.find((task) => task.id === engineOverrides.updateTaskId)?.text ?? '';
      const hasLegacyTemporalLocationSuffix =
        /\s+at\s+(?:today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|this afternoon|next week)$/i.test(existingTaskText);
      const correctedTitleRemovesTemporalSuffix =
        !!engineOverrides.text &&
        hasLegacyTemporalLocationSuffix &&
        !/\s+at\s+(?:today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|this afternoon|next week)$/i.test(engineOverrides.text);
      // A temporal correction must normally preserve the title. Exception:
      // clean up a known legacy parser defect that saved "at Monday" as part
      // of the title. This is a repair, not a title change requested by the user.
      if (engineOverrides.text && (!looksLikeRefineUtterance || correctedTitleRemovesTemporalSuffix)) {
        patch.text = engineOverrides.text;
      }
      if (mins > 0) patch.estimate_mins = mins;
      // Local first: update the cached row and queue the server patch, then
      // show it at once. The sync worker replays the same patch behind it.
      const existingUpdateTask = tasks.find((task) => task.id === engineOverrides.updateTaskId);
      let updated: Task | null = null;
      try {
        const patched = localPatchTask(userId, engineOverrides.updateTaskId, patch as Partial<Task>);
        updated = patched ?? (existingUpdateTask
          ? localUpsertTask(userId, { ...existingUpdateTask, ...patch } as Task)
          : null);
        if (updated) void flushSyncQueue(userId);
      } catch (storageError) {
        console.error('Could not save the task update locally:', storageError);
        alert('Could not save this change on this device. Check device storage and try again.');
        return null;
      }
      if (!updated) {
        console.error('[capture] task update matched no local task', {
          taskId: engineOverrides.updateTaskId,
          userId,
        });
        alert("I couldn't confirm that task update. The task may have changed or the saved reference may be out of date. Your existing task has not been replaced.");
        return null;
      }
      setTasks((prev) =>
        prev.map((t) => (t.id === engineOverrides.updateTaskId ? { ...t, ...updated } : t))
      );
      if (engineOverrides.engineRequest) {
        const {
          bindRequestToTask,
          bindTaskToWorkingMemory,
          saveActiveRequestLocal,
          saveWorkingMemoryLocal,
          pushEngineStateRemote,
          loadWorkingMemoryLocal,
        } = await import('@/lib/engine');
        const bound = bindRequestToTask(engineOverrides.engineRequest, engineOverrides.updateTaskId);
        const memory = bindTaskToWorkingMemory(
          engineOverrides.workingMemory ?? loadWorkingMemoryLocal(userId),
          {
            taskId: engineOverrides.updateTaskId,
            taskText: String(updated?.text ?? engineOverrides.text ?? text),
            locationText: (updated?.location_text ?? locationText) as string | null,
            jobId: (updated?.job_id ?? jobId) as string | null,
            requestId: bound.id,
          }
        );
        saveActiveRequestLocal(bound, userId);
        saveWorkingMemoryLocal(memory, userId);
        void pushEngineStateRemote(
        supabase as never,
        userId,
        memory,
        bound,
        engineOverrides.evidence ?? []
      ).then(({ stateSaved, evidenceSaved }) => {
        if (!stateSaved) {
          console.warn('Dokkit engine context remote sync failed; account-scoped local cache remains active.');
        }
        if (!evidenceSaved) {
          console.warn('Dokkit learning evidence remote sync failed; local evidence cache remains active.');
        }
      });
      }
      setTaskText('');
      clearCaptureDraft(session?.user?.id);
      setTaskTime('');
      setShowReminderField(false);
      setCaptureSurfaceDate('');
      setCaptureLocation('');
      setCaptureLocationCoords(null);
      setManualLocationToggle(false);
      setCaptureJobId(null);
      setConfirmedJobId(null);
      setConfirmedLocation(null);
      setDeclinedResolution(false);
      setCaptureOpen(false);
      return engineOverrides.updateTaskId;
    }

    const newTaskId = engineOverrides?.idempotencyTaskId ?? makeLocalTaskId();
    const dependencyCondition = normalizeDependencyCondition({
      depends_on_task_id: engineOverrides?.dependsOnTaskId ?? null,
      time_role: engineOverrides?.timeRole ?? null,
      trigger_condition: engineOverrides?.triggerCondition ?? null,
    });
    let data: Task;
    const newTask: Task = {
      id: newTaskId,
      text,
      status: 'pending',
      source: 'came_up',
      estimate_mins: mins,
      logged_mins: 0,
      started_at: null,
      due_today: false,
      order_index: maxOrder + 1,
      created_at: new Date().toISOString(),
      surface_date: surfaceDate,
      due_date: dueDate,
      intended_time: intendedTime,
      location_text: locationText,
      lat,
      lng,
      requires_visit: engineOverrides?.requiresVisit ?? null,
      drive_mins_to_next: 0,
      route_polyline: null,
      info: engineOverrides?.info ?? '',
      job_id: jobId,
      original_input: originalInput,
      time_role: dependencyCondition.time_role ?? null,
      trigger_condition: dependencyCondition.trigger_condition ?? null,
      depends_on_task_id: dependencyCondition.depends_on_task_id ?? null,
    };

    // Local first: persist the row and its sync operation on this device, then
    // show it at once. The stable id makes the background upsert idempotent.
    data = newTask;
    try {
      localUpsertTask(userId, data, engineOverrides?.idempotencyTaskId);
    } catch (storageError) {
      console.error('Could not save captured task locally:', storageError);
      setError('Could not save this task on this device. Check device storage and try again.');
      return null;
    }
    void flushSyncQueue(userId);

    // Bind engine request → task id so the next utterance can refine this row.
    if (engineOverrides?.engineRequest && data?.id) {
      const {
        bindRequestToTask,
        bindTaskToWorkingMemory,
        saveActiveRequestLocal,
        saveWorkingMemoryLocal,
        pushEngineStateRemote,
        loadWorkingMemoryLocal,
      } = await import('@/lib/engine');
      const bound = bindRequestToTask(engineOverrides.engineRequest, data.id);
      const boundMemory = bindTaskToWorkingMemory(
        engineOverrides.workingMemory ?? loadWorkingMemoryLocal(userId),
        {
          taskId: data.id,
          taskText: String(data.text ?? engineOverrides.text ?? text),
          locationText: (data.location_text ?? locationText) as string | null,
          jobId: (data.job_id ?? jobId) as string | null,
          requestId: bound.id,
        }
      );
      // The task is now persisted and can be referenced through working memory,
      // but its completed create request must not remain active for the next line.
      const memory = { ...boundMemory, activeRequestId: null };
      saveActiveRequestLocal(null, userId);
      saveWorkingMemoryLocal(memory, userId);
      void pushEngineStateRemote(
        supabase as never,
        userId,
        memory,
        null,
        engineOverrides.evidence ?? []
      ).then(({ stateSaved, evidenceSaved }) => {
        if (!stateSaved) {
          console.warn('Dokkit engine context remote sync failed; account-scoped local cache remains active.');
        }
        if (!evidenceSaved) {
          console.warn('Dokkit learning evidence remote sync failed; local evidence cache remains active.');
        }
      });
    }

    setTasks((prev) => [...prev.filter((task) => task.id !== data.id), data]);
    refreshDayModel();
    // Each accepted batch item refreshes Today, but must not close the review
    // or clear its state before sibling proposals have recorded their outcomes.
    if (!engineOverrides?.preserveCaptureState) {
      setTaskText('');
      clearCaptureDraft(session?.user?.id);
      setTaskTime('');
      setShowReminderField(false);
      setCaptureSurfaceDate('');
      setCaptureLocation('');
      setCaptureLocationCoords(null);
      setManualLocationToggle(false);
      setCaptureJobId(null);
      setConfirmedJobId(null);
      setConfirmedLocation(null);
      setDeclinedResolution(false);
      setIntendedTime('');
      setThought(null);
      setLocationResolution(null);
      setCaptureOpen(false);
    }

    // If today is full, carry flexible work (often moves forward) to make room.
    // Anchors (due today / usually same-day) are never auto-moved.
    // Commitments + availability-aware remaining window so fit/overflow
    // respect meetings and calendar blocks, not just clock-to-work-end.
    const captureCommitments = buildDayCommitments({
      calendarEvents,
      meetings,
    });
    const workEndMinsCap = timeStringToMinutes(workEnd);
    const workStartMinsCap = timeStringToMinutes(workStart);
    const flatMeetingMins = meetings
      .filter((m) => m.source !== 'outlook' && !m.start_time)
      .reduce((sum, m) => sum + (m.duration_mins || 0), 0);
    const windowLeft = remainingTaskCapacityMins({
      now,
      workStartMins: workStartMinsCap,
      workEndMins: workEndMinsCap,
      isWorkDay,
      commitments: captureCommitments,
      flatBlockedMins: flatMeetingMins,
    });
    const overflowPlan = planOverflowCarry({
      runtime,
      openTasks: [...tasks.filter((x) => x.id !== data.id), data],
      history,
      clusters,
      remainingWindowMins: windowLeft,
      incomingCostMins: 0,
      protectId: data.id,
      workDays,
      commitments: captureCommitments,
      now,
      workEndMins: workEndMinsCap,
    });
    if (overflowPlan.carryIds.length > 0) {
      const carryDate = nextWorkSurfaceDate(new Date(), workDays);
      const acceptedCarryIds: string[] = [];
      const failedCarryIds: string[] = [];
      for (const id of overflowPlan.carryIds) {
        const carryPatch: Partial<Task> = {
          status: 'pending',
          started_at: null,
          surface_date: carryDate,
          intended_time: null,
          due_today: false,
        };
        if (queueTaskPatch(id, carryPatch)) {
          acceptedCarryIds.push(id);
          continue;
        }
        const { error: carryErr } = await supabase
          .from('tasks')
          .update(carryPatch)
          .eq('id', id);
        if (carryErr) {
          console.error('Could not carry overflow task:', { taskId: id, error: carryErr.message });
          failedCarryIds.push(id);
        } else {
          acceptedCarryIds.push(id);
        }
      }
      if (acceptedCarryIds.length > 0) {
        setTasks((prev) =>
          prev.map((t) =>
            acceptedCarryIds.includes(t.id)
              ? {
                  ...t,
                  status: 'pending' as const,
                  started_at: null,
                  surface_date: carryDate,
                  intended_time: null,
                  due_today: false,
                }
              : t
          )
        );
        refreshDayModel();
      }
      if (failedCarryIds.length > 0) {
        setRealityCheckMessage(
          'Some tasks could not be moved to a later day. They remain here so you can retry.'
        );
      } else if (overflowPlan.message) {
        setRealityCheckMessage(overflowPlan.message);
      }
    }

    if (data.lat != null && sortMode === 'geo_aware') recalcRoute();

    // Log the engine's prediction at capture time so it can be compared
    // against the actual outcome when the task completes. This is the
    // first half of the evidence feedback loop.
    const suggestion = suggestEstimate(
      text,
      history,
      clusters,
      estimateContextFrom(
        {
          jobId: confirmedJobId ?? captureJobId,
          locationText: confirmedLocation?.text ?? null,
        },
        now
      )
    );
    logCapturePrediction({
      userId,
      taskId: data.id,
      taskText: text,
      clusterLabel: suggestion?.matchedLabel ?? null,
      clusterCount: suggestion?.sampleCount ?? 0,
      estimatedMins: mins,
      suggestedMins: suggestion?.suggestedMins ?? null,
      confidence: suggestion?.confidence ?? 'low',
    }).catch(() => {}); // fire-and-forget; evidence logging is best-effort
    return data.id;
  }

  async function applyRealityUpdates(updates: RealityUpdate[]) {
    if (!session) return;
    const validationError = validateRealityUpdates(updates);
    if (validationError) {
      alert(validationError);
      return;
    }
    setRealityCheckBusy(true);
    const carryDate = nextWorkSurfaceDate(new Date(), workDays);
    const summary = summarizeReshape(updates);
    // Keep learning observations pending until the corresponding task write succeeds.
    // React state updates are asynchronous; use this explicit batch for the close operation.
    const pendingObservations: typeof history = [];
    try {
      for (const u of updates) {
        const task = tasks.find((t) => t.id === u.taskId);
        if (!task) continue;

        // Reality → history (Done only for duration). Partial/Carry/Skip never train duration (FP-0).
        const observation = historyObservationForUpdate(task, u);

        if (u.outcome === 'done') {
          let finalLogged = task.logged_mins;
          if (task.status === 'active' && task.started_at) {
            finalLogged += (Date.now() - new Date(task.started_at).getTime()) / 60000;
          }
          const measured =
            u.actualMins != null ? u.actualMins : Math.round(finalLogged);
          const loop = closeCompletionLoop({
            userId: session?.user?.id,
            taskId: task.id,
            taskText: task.text,
            estimateMins: task.estimate_mins,
            measuredMins: measured,
            history,
            clusters,
            outcomeKind: 'done',
            realityOutcome: 'done',
            startedAt: task.started_at ?? null,
            activeMinutes: measured > 0 ? measured : null,
            hints: {
              estimateMins: task.estimate_mins,
              loggedMins: measured,
              jobId: task.job_id,
              dueToday: task.due_today,
              intendedTime: task.intended_time,
              createdAt: task.created_at,
              surfaceDate: task.surface_date,
              subtaskCount: subtasksByTask[task.id]?.length ?? 0,
            },
          });
          const completionPatch = buildCompletionPatch(loop, finalLogged);
          if (!queueTaskPatch(u.taskId, completionPatch)) {
            const { error } = await supabase
              .from('tasks')
              .update(completionPatch)
              .eq('id', u.taskId);
            if (error) {
              console.error(error);
              alert('Could not update a task. Check your connection and try again.');
              return;
            }
          }
          setTasks((prev) => prev.filter((t) => t.id !== u.taskId));
          refreshDayModel();
        } else if (u.outcome === 'partial') {
          let spent = task.logged_mins;
          if (task.status === 'active' && task.started_at) {
            spent += (Date.now() - new Date(task.started_at).getTime()) / 60000;
          }
          spent = Math.max(0, Math.round(u.actualMins != null ? u.actualMins : spent));
          // Partial work needs an explicit remaining estimate from the user.
          // Never derive it as a fraction of the original estimate.
          const remaining = u.remainingMins!;
          const totalEstimate = totalEstimateAfterPartial(spent, remaining);

          const partialPatch: Partial<Task> = {
            status: 'pending',
            started_at: null,
            logged_mins: spent,
            estimate_mins: totalEstimate,
            surface_date: carryDate,
            due_today: false,
          };
          if (!queueTaskPatch(u.taskId, partialPatch)) {
            const { error } = await supabase
              .from('tasks')
              .update(partialPatch)
              .eq('id', u.taskId);
            if (error) {
              console.error(error);
              alert('Could not update a task. Check your connection and try again.');
              return;
            }
          }
          setTasks((prev) =>
            prev.map((t) =>
              t.id === u.taskId
                ? {
                    ...t,
                    status: 'pending' as const,
                    started_at: null,
                    logged_mins: spent,
                    estimate_mins: totalEstimate,
                    surface_date: carryDate,
                    due_today: false,
                  }
                : t
            )
          );
          // The plan write succeeded, so the outcome can be recorded. It is
          // outcome-only evidence: no measured minutes, so no duration training.
          const partialOutcome = await persistPlacementOutcome({
            userId: session.user.id,
            taskId: task.id,
            taskText: task.text,
            estimateMins: task.estimate_mins,
            outcomeKind: 'partial',
            source: 'reality_check',
          });
          if (!partialOutcome.persisted) {
            console.warn('[TodayPage] Partial outcome was not recorded:', partialOutcome.reason);
          }
          refreshDayModel();
          // Preserve spent minutes on the task for the next work session.
          // Partial outcomes are not clean completion evidence and must not train duration.
        } else if (u.outcome === 'carried' || u.outcome === 'skipped') {
          const carryPatch: Partial<Task> = {
            status: 'pending',
            started_at: null,
            surface_date: carryDate,
            intended_time: null,
            due_today: false,
          };
          if (!queueTaskPatch(u.taskId, carryPatch)) {
            const { error } = await supabase
              .from('tasks')
              .update(carryPatch)
              .eq('id', u.taskId);
            if (error) {
              console.error(error);
              alert('Could not update a task. Check your connection and try again.');
              return;
            }
          }
          setTasks((prev) =>
            prev.map((t) =>
              t.id === u.taskId
                ? {
                    ...t,
                    status: 'pending' as const,
                    started_at: null,
                    surface_date: carryDate,
                    intended_time: null,
                    due_today: false,
                  }
                : t
            )
          );
          // Carry and skip are real outcomes. Record them so the loop is not
          // inferred later from timestamps alone.
          const placementOutcome = await persistPlacementOutcome({
            userId: session.user.id,
            taskId: task.id,
            taskText: task.text,
            estimateMins: task.estimate_mins,
            outcomeKind: u.outcome === 'carried' ? 'carry' : 'skip',
            source: 'reality_check',
          });
          if (!placementOutcome.persisted) {
            console.warn('[TodayPage] Placement outcome was not recorded:', placementOutcome.reason);
          }
          refreshDayModel();
        }

        // Only record evidence after this task's mutation was accepted. If a later
        // write fails, finally still publishes evidence for earlier accepted writes.
        if (observation) pendingObservations.push(observation);
      }
      setRealityCheckOpen(false);
      setRealityCheckMessage(summary.message);
      saveDayClose({
      date: localDateStr(new Date()),
      doneCount: summary.doneCount,
      carriedCount: summary.carriedCount,
      skippedCount: summary.skippedCount,
      message: summary.message,
    });
    } finally {
      if (pendingObservations.length) {
        setHistory((prev) => [...pendingObservations, ...prev]);
      }
      setRealityCheckBusy(false);
    }
  }

  /** Apply a task mutation locally first, then let the durable queue sync it. */
  function queueTaskPatch(id: string, patch: Partial<Task>): boolean {
    const userId = session?.user?.id;
    if (!userId) return false;
    const existing = tasks.find((task) => task.id === id);
    try {
      const next = localPatchTask(userId, id, patch);
      if (!next && existing) {
        localUpsertTask(userId, { ...existing, ...patch } as Task);
      } else if (!next) {
        return false;
      }
      void flushSyncQueue(userId);
      return true;
    } catch (error) {
      // Let the action attempt its direct online path if local durability fails.
      // Never publish an optimistic state change when the queue was not saved.
      console.error('Could not queue task update locally:', error);
      return false;
    }
  }

  function queueTaskDelete(id: string): boolean {
    const userId = session?.user?.id;
    if (!userId) return false;
    try {
      localRemoveTask(userId, id);
      void flushSyncQueue(userId);
      return true;
    } catch (error) {
      console.error('Could not queue task deletion locally:', error);
      return false;
    }
  }

  const {
    updateTask,
    setRouteIntent,
    saveTaskInfo,
    moveTaskToJob,
    toggleDueToday,
    startTask,
    stopTask,
    completeTask,
    confirmPostStopDone,
    dismissPostStopPrompt,
    deleteTask,
    addSubtask,
    toggleSubtaskDone,
    deleteSubtask,
  } = createTodayTaskActions({
    supabase,
    session,
    tasks,
    tasksRef,
    setTasks,
    onDayModelChanged: refreshDayModel,
    sortMode,
    recalcRoute,
    queueTaskPatch,
    queueTaskDelete,
    history,
    setHistory,
    clusters,
    subtasksByTask,
    postStopPrompt,
    setPostStopPrompt,
    setPostStopBusy,
    subDraftText,
    setSubDraftText,
    subDraftTime,
    setSubDraftTime,
    setSubtasksByTask,
  });

  /**
   * Complete a task, asking once for its time when no timer ran.
   *
   * An untimed completion used to reach the learner with zero measured
   * minutes: no history row, no closed prediction, so nothing was learned.
   * The answer becomes that measurement. Skip keeps the old behaviour.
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

  // Desktop shortcut actions (D complete, S start/stop) target the focused
  // task, or the next open task on Today when nothing is focused.
  useEffect(() => {
    function onTaskAction(event: Event) {
      const action = (event as CustomEvent<{ action?: string }>).detail?.action;
      const today = localDateStr(new Date());
      const candidates = tasksRef.current.filter(
        (task) => task.status !== 'done' && !isScheduledForLater(task, today)
      );
      const target = openTaskId
        ? tasksRef.current.find((task) => task.id === openTaskId && task.status !== 'done')
        : candidates[0];
      if (!target) return;
      if (action === 'complete') {
        void requestComplete(target.id);
      } else if (action === 'toggle-start') {
        if (target.status === 'active') void stopTask(target.id);
        else if (target.estimate_mins > 0) void startTask(target.id);
      }
    }
    window.addEventListener('dokkit:task-action', onTaskAction);
    return () => window.removeEventListener('dokkit:task-action', onTaskAction);
    // Task action functions are recreated on each render; listening against the
    // latest task list keeps the shortcut in step with what is on screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openTaskId, tasks]);

  function chooseCompletionDuration(mins: number | null) {
    const pending = pendingCompletionDuration;
    if (!pending) return;
    setPendingCompletionDuration(null);
    void completeTask(pending.taskId, mins);
  }

  /**
   * Accept a pushed task right in Today. One call acknowledges the task and
   * moves the same offer row to accepted, so Teams shows the new state too.
   */
  async function acceptPushedTask(taskId: string): Promise<void> {
    const userId = session?.user?.id;
    if (!userId) return;
    try {
      const res = await authedSend<{ acknowledgedAt?: string; error?: string }>(
        '/api/teams/offers/acknowledge',
        'POST',
        { taskId }
      );
      if (!res.ok) {
        alert(res.data.error || 'Could not accept this task.');
        return;
      }
      const acknowledgedAt = res.data.acknowledgedAt || new Date().toISOString();
      const next = tasksRef.current.map((task) =>
        task.id === taskId
          ? { ...task, team_offer_acknowledged_at: acknowledgedAt }
          : task
      );
      tasksRef.current = next;
      setTasks(next);
      cacheOpenTasks(userId, next);
      refreshDayModel();
    } catch {
      alert('Could not accept this task. Check your connection and try again.');
    }
  }

  /**
   * Decline a pushed task from Today. The shared offer moves to declined,
   * a moved original task returns to the sender, and the row leaves Today.
   */
  async function declinePushedTask(taskId: string): Promise<void> {
    const userId = session?.user?.id;
    if (!userId) return;
    try {
      const res = await authedSend<{ offer?: { status?: string }; error?: string }>(
        '/api/teams/offers/decline',
        'POST',
        { taskId }
      );
      if (!res.ok) {
        alert(res.data.error || 'Could not decline this task.');
        return;
      }
      const next = tasksRef.current.filter((task) => task.id !== taskId);
      tasksRef.current = next;
      setTasks(next);
      setOpenTaskId((id) => (id === taskId ? null : id));
      setExpandedId((id) => (id === taskId ? null : id));
      cacheOpenTasks(userId, next);
      refreshDayModel();
    } catch {
      alert('Could not decline this task. Check your connection and try again.');
    }
  }

  /**
   * Delete from the task detail. A pushed task that is still waiting for
   * accept is declined so the sender is told and their task is not deleted.
   */
  async function deleteTodayTask(id: string): Promise<void> {
    const task = tasksRef.current.find((item) => item.id === id);
    if (task && isPushedTaskWaiting(task)) {
      await declinePushedTask(id);
      return;
    }
    await deleteTask(id);
  }

  /** List-as-task ops for speech capture (tasks + subtasks, not collections). */
  const listOps: TaskListOps | null = session?.user?.id
    ? {
        listTasks: (): ListTaskCandidate[] =>
          tasks.map((t) => ({
            id: t.id,
            text: t.text,
            info: t.info,
            jobId: t.job_id,
            jobName: jobs.find((j) => j.id === t.job_id)?.name ?? null,
          })),
        createListTask: async (title: string, itemTexts: string[], opts) => {
          const userId = session.user.id;
          const maxOrder = tasks.reduce((m, t) => Math.max(m, t.order_index), 0);
          // A real Dokkit list is a task marked as a list and placed on Today.
          const todayKey = localDateStr(new Date());
          const { data, error } = await supabase
            .from('tasks')
            .insert(buildListTaskInsert({
              userId,
              title,
              orderIndex: maxOrder + 1,
              today: todayKey,
              jobId: opts?.jobId ?? null,
              locationText: opts?.locationText ?? null,
              originalInput: opts?.originalInput ?? null,
              idempotencyTaskId: opts?.idempotencyTaskId,
            }))
            .select()
            .single();
          let createdTask = (data as Task | null) ?? null;
          let insertError = error;
          let reusedExisting = false;
          if (insertError?.code === '23505' && opts?.idempotencyTaskId) {
            const { data: existing, error: lookupError } = await supabase
              .from('tasks')
              .select()
              .eq('id', opts.idempotencyTaskId)
              .eq('user_id', userId)
              .maybeSingle();
            if (!lookupError && existing) {
              createdTask = existing as Task;
              insertError = null;
              reusedExisting = true;
            }
          }
          if (insertError || !createdTask) {
            console.error(insertError);
            return null;
          }
          const savedTask = createdTask;
          setTasks((prev) => (prev.some((item) => item.id === savedTask.id) ? prev : [...prev, savedTask]));
          refreshDayModel();
          if (itemTexts.length > 0) {
            let itemsToInsert = itemTexts;
            if (reusedExisting) {
              const { data: existingSubs } = await supabase
                .from('subtasks')
                .select('id')
                .eq('task_id', savedTask.id);
              if (Array.isArray(existingSubs) && existingSubs.length > 0) itemsToInsert = [];
            }
            if (itemsToInsert.length > 0) {
              const rows = itemsToInsert.map((text, i) => ({
                user_id: userId,
                task_id: savedTask.id,
                text,
                mins: 0,
                order_index: i,
              }));
              const { data: subData, error: subErr } = await supabase
                .from('subtasks')
                .insert(rows)
                .select();
              if (subErr) {
                console.error(subErr);
              } else if (subData) {
                setSubtasksByTask((prev) => ({ ...prev, [savedTask.id]: subData }));
              }
            }
          }
          return { taskId: savedTask.id, title: savedTask.text };
        },
        appendSubtasks: async (taskId: string, itemTexts: string[]) => {
          const userId = session.user.id;
          const existing = subtasksByTask[taskId] || [];
          const rows = itemTexts.map((text, i) => ({
            user_id: userId,
            task_id: taskId,
            text,
            mins: 0,
            order_index: existing.length + i,
          }));
          const { data, error } = await supabase.from('subtasks').insert(rows).select();
          if (error) {
            console.error(error);
            return 0;
          }
          if (data) {
            setSubtasksByTask((prev) => ({
              ...prev,
              [taskId]: [...(prev[taskId] || []), ...data],
            }));
          }
          return data?.length ?? 0;
        },
        completeSubtasks: async (taskId: string, refs: string[]) => {
          const subs = subtasksByTask[taskId] || [];
          const ids = matchSubtaskRefs(subs, refs);
          if (ids.length === 0) return 0;
          const { error } = await supabase.from('subtasks').update({ done: true }).in('id', ids);
          if (error) {
            console.error(error);
            return 0;
          }
          setSubtasksByTask((prev) => ({
            ...prev,
            [taskId]: (prev[taskId] || []).map((s) =>
              ids.includes(s.id) ? { ...s, done: true } : s
            ),
          }));
          return ids.length;
        },
        removeSubtasks: async (taskId: string, refs: string[]) => {
          const subs = subtasksByTask[taskId] || [];
          const ids = matchSubtaskRefs(subs, refs);
          if (ids.length === 0) return 0;
          const { error } = await supabase.from('subtasks').delete().in('id', ids);
          if (error) {
            console.error(error);
            return 0;
          }
          setSubtasksByTask((prev) => ({
            ...prev,
            [taskId]: (prev[taskId] || []).filter((s) => !ids.includes(s.id)),
          }));
          return ids.length;
        },
        openTask: (taskId: string) => {
          setCaptureOpen(false);
          setExpandedId(null);
          setOpenTaskId(taskId);
        },
        getSubtaskTexts: async (taskId: string) => {
          return (subtasksByTask[taskId] || []).map((s) => s.text);
        },
      }
    : null;

  // Parent (app/page.tsx) only mounts Today when session is established.

  // Travel presence for capacity (authenticated user only; RLS + user_id filter).
  useEffect(() => {
    if (!session?.user?.id) {
      setTravelStopsToday([]);
      setTravelTodayContext(null);
      return;
    }
    const uid = session.user.id;
    let cancelled = false;
    void (async () => {
      // Workspace and Trip calendars can be on different dates at the same instant.
      // Search a narrow date envelope, then decide activity using each Trip's
      // persisted IANA timezone (never the device/workspace clock).
      const workspaceDate = localDateStr(new Date());
      const { data: tripCandidates } = await supabase
        .from('trips')
        .select('id, name, intent, time_zone, start_date, end_date')
        .eq('user_id', uid)
        .lte('start_date', calendarDateOffset(workspaceDate, 2))
        .gte('end_date', calendarDateOffset(workspaceDate, -2))
        .order('start_date', { ascending: false })
        .limit(10);
      if (cancelled) return;
      const trip = (tripCandidates ?? []).map((candidate) => {
        const timeZone = candidate.time_zone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
        return { candidate, timeZone, localDate: localDateStrInTimeZone(new Date(), timeZone) };
      }).find(({ candidate, localDate }) =>
        localDate >= candidate.start_date && localDate <= candidate.end_date
      );
      if (!trip) {
        setTravelStopsToday([]);
        setTravelTodayContext(null);
        return;
      }
      const { candidate, timeZone, localDate } = trip;
      const { data: dayRow } = await supabase
        .from('trip_days')
        .select('id, day_start, day_end, arrival_time, departure_time')
        .eq('trip_id', candidate.id)
        .eq('date', localDate)
        .maybeSingle();
      if (cancelled) return;
      if (!dayRow) {
        setTravelStopsToday([]);
        setTravelTodayContext(null);
        return;
      }
      const { data: acts } = await supabase
        .from('activities')
        .select('id, text, status, stop_kind, presence, estimate_mins, job_id, activity_type, fixed_time, time_type, location_text')
        .eq('trip_day_id', dayRow.id)
        .eq('user_id', uid);
      if (cancelled) return;
      setTravelStopsToday(acts || []);
      setTravelTodayContext({
        tripId: candidate.id,
        tripName: candidate.name || 'Trip',
        intent: candidate.intent === 'work' || candidate.intent === 'personal' ? candidate.intent : null,
        timeZone,
        localDate,
        day: {
          day_start: dayRow.day_start,
          day_end: dayRow.day_end,
          arrival_time: dayRow.arrival_time,
          departure_time: dayRow.departure_time,
        },
        flightScheduled: (acts || []).some((activity) => activity.activity_type === 'flight'),
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [session?.user?.id]);


  // Soft Reality Check eligibility note — must run before any early return (hooks rules).
  // Never opens the sheet; only records that tomorrow may offer a calm card.
  useEffect(() => {
    if (!session) return;
    if (tasks.length === 0) return;
    const now = new Date();
    const nowMins = now.getHours() * 60 + now.getMinutes();
    const endMins = timeStringToMinutes(workEnd);
    const startMins = timeStringToMinutes(workStart);
    const day = now.getDay();
    const onWorkDay = workDays.includes(day);
    const minsLeft = onWorkDay ? Math.max(endMins - nowMins, 0) : 0;
    const inWindow =
      tasksForRealityCheck(tasks).length > 0 &&
      (onWorkDay ? minsLeft <= 30 : true);
    if (!inWindow) return;
    noteOpenRealityWindow(localDateStr(now), tasksForRealityCheck(tasks).length);
  }, [session, tasks, workEnd, workStart, workDays]);

  // Capture draft commits and other unrelated Today state changes should not
  // rerun the calendar/capacity projection. Its inputs are stable while the
  // user types; recompute only when planning inputs or the clock snapshot change.
  const travelDayMatchesToday = travelTodayContext?.localDate === localDateStr(now);
  const deviceTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const todayTravelDayClock = travelDayMatchesToday && travelTodayContext
    ? convertTripDayClocksToTimeZone(
        travelTodayContext.day,
        travelTodayContext.localDate,
        travelTodayContext.timeZone,
        deviceTimeZone,
        localDateStr(now),
      )
    : null;
  const todayTravelWindow = resolveTodayTravelWindow({
    tripIntent: todayTravelDayClock ? travelTodayContext?.intent ?? null : null,
    day: todayTravelDayClock,
    flightScheduled: !!todayTravelDayClock && !!travelTodayContext?.flightScheduled,
    workStart,
    workEnd,
  });

  const todayCapacity = useMemo(
    () =>
      deriveTodayCapacity({
        tasks,
        meetings,
        calendarEvents,
        now,
        workDays,
        workStart: todayTravelWindow.startClock,
        workEnd: todayTravelWindow.endClock,
        extraCommitments: eventTravelIntervals,
        clampToWorkStart: todayTravelWindow.flightShaped,
      }),
    [tasks, meetings, calendarEvents, now, workDays, dayModelRevision, eventTravelIntervals, todayTravelWindow.startClock, todayTravelWindow.endClock, todayTravelWindow.flightShaped]
  );

  const {
    todayStr,
    visibleTasks,
    todayMeetings,
    todayDow,
    isWorkDay,
    nowMinutesOfDay,
    workStartMinutes,
    workEndMinutes,
    minutesLeftToday,
    dayCommitments,
    availability,
    untimedManualMins,
    taskCapacity: baseTaskCapacity,
  } = todayCapacity;

  const travelComposition = deriveDayTravelProjection({
    // Never subtract a different Trip-local calendar day from this workspace day.
    stops: travelDayMatchesToday ? travelStopsToday : [],
    minutesLeftInWorkWindow: minutesLeftToday,
    fullWorkWindowMins: Math.max(workEndMinutes - workStartMinutes, 1),
    availableTaskMins: baseTaskCapacity,
  });
  const taskCapacity = travelComposition.taskCapacity;
  const travelBlockedMins = travelComposition.blockedMins;
  const travelDayCommitments = travelTodayContext
    ? (() => {
        const projection = deriveTravelDayCommitments(travelStopsToday, travelTodayContext.localDate, travelTodayContext.tripId, { timeZone: travelTodayContext.timeZone });
        return {
          ...projection,
          display: projection.display.map((item) => {
            const stop = travelStopsToday.find((candidate) => item.id === 'travel-' + candidate.id);
            const jobName = stop?.job_id ? jobs.find((job) => job.id === stop.job_id)?.name : null;
            return { ...item, detail: item.detail || jobName || null };
          }),
        };
      })()
    : { display: [], planning: [] };
  const travelRegimeLabel = todayTravelRegimeLabel({
    tripName: travelTodayContext?.tripName ?? null,
    tripIntent: travelTodayContext?.intent ?? null,
    impactMode: travelComposition.mode,
  });

  const multiDayAllocation = useMemo(() => buildMultiDayAllocation({
    startDate: todayStr,
    now,
    horizonDays: 14,
    workDays,
    workStart: todayTravelWindow.startClock,
    workEnd: todayTravelWindow.endClock,
    tasks: tasks.filter((task) => task.status !== 'done'),
    history,
    runtime,
    days: [
      {
        date: todayStr,
        commitments: [...dayCommitments, ...travelDayCommitments.planning],
        reservedMins: Math.max(0, untimedManualMins) + Math.max(0, travelBlockedMins),
      },
      ...futurePlanningDays,
    ],
  }), [
    todayStr, now, workDays, todayTravelWindow.startClock, todayTravelWindow.endClock,
    tasks, history, runtime, dayCommitments, travelDayCommitments.planning,
    untimedManualMins, travelBlockedMins, futurePlanningDays,
  ]);

  const futureDueIds = new Set(visibleTasks.filter((task) =>
    !task.surface_date && !!task.due_date && task.due_date.slice(0, 10) > todayStr
  ).map((task) => task.id));
  const readinessById = taskReadinessMap(tasks);
  const readinessFor = (task: Task) => getTaskReadiness(task, { tasksById: readinessById });
  const todayAllocationDay = multiDayAllocation.days.find((day) => day.date === todayStr);
  const todayAssignedIds = new Set<string>([
    ...(todayAllocationDay?.taskIds ?? []),
    ...Object.values(multiDayAllocation.assignments)
      .filter((assignment) => assignment.date === todayStr)
      .map((assignment) => assignment.taskId),
  ]);
  const earliestEligibleDate = (task: Task) => {
    const surfaceDate = task.surface_date?.slice(0, 10);
    const dueDate = task.due_date?.slice(0, 10);
    return surfaceDate || (dueDate && dueDate >= todayStr ? dueDate : todayStr);
  };
  for (const id of multiDayAllocation.unallocatedIds) {
    const task = tasks.find((item) => item.id === id);
    if (task && earliestEligibleDate(task) <= todayStr) todayAssignedIds.add(id);
  }
  for (const task of tasks) {
    if (readinessFor(task).blocked && earliestEligibleDate(task) <= todayStr) {
      todayAssignedIds.add(task.id);
    }
  }
  for (const id of futureDueIds) todayAssignedIds.add(id);
  const captureContextSnapshot = useMemo(() => buildTodaySurfaceContextSnapshot({
    userId: session?.user?.id ?? null,
    date: todayStr,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || null,
    ready: todayDataReady,
    tasks,
    jobs,
    meetings,
    calendarEvents,
    travel: travelTodayContext ? {
      tripId: travelTodayContext.tripId,
      tripName: travelTodayContext.tripName,
      timeZone: travelTodayContext.timeZone,
      dayDate: travelTodayContext.localDate,
      stops: travelStopsToday,
    } : null,
  }), [
    session?.user?.id,
    todayStr,
    travelTodayContext,
    todayDataReady,
    tasks,
    jobs,
    meetings,
    calendarEvents,
    travelStopsToday,
  ]);

  function remainingForTask(t: Task): number {
    return remainingForTaskPure(t, subtasksByTask, now.getTime());
  }

  function effectiveRemainingForTask(t: Task): number {
    return effectiveRemainingForTaskPure(t, subtasksByTask, history, clusters, runtime, now.getTime());
  }

  const dayVisibleTasks = visibleTasks.filter((task) => todayAssignedIds.has(task.id));

  // Close-out is a first-class stage whenever today's visible work remains unresolved.
  // The More-panel entry stays available as a secondary route.
  const hasOpenRealityWork = tasksForRealityCheck(dayVisibleTasks.filter((task) => !futureDueIds.has(task.id))).length > 0;
  const showRealityCheck = hasOpenRealityWork && selectedDate === todayStr;
  const showCloseDayOnToday = selectedDate === todayStr && shouldShowCloseDayOnToday({
    isWorkDay,
    hasWorkEnd: workEndConfigured,
    hasClosableWork: hasOpenRealityWork,
    nowMinutesOfDay,
    workEndMinutes,
  });

  const geoAware = sortMode === 'geo_aware';
  const visitOpts = {
    bases: { home: homeCoords, work: workCoords },
    profile: {
      workType: userProfile.workType,
      travelEmphasis: userProfile.travelEmphasis,
    },
    personal: personalVisitEvidenceFromHistory(history, {
      home: homeCoords,
      work: workCoords,
    }),
  };

  const currentBase = geoAware ? determineBase(now, workStart, workEnd, workDays, homeCoords, workCoords) : { coords: null, label: null };
  // One record, one state: a task marked done never carries an open wait.
  const effectiveWaitingOn = useMemo(() => projectOpenWaitsForDay(waitingOn, tasks), [waitingOn, tasks]);
  const waitBlockedReasons = waitBlockedTaskReasons(effectiveWaitingOn);
  const waitBlockedTaskIds = new Set(Object.keys(waitBlockedReasons));
  const schedulableVisibleTasks = dayVisibleTasks.filter((task) => readinessFor(task).ready && !futureDueIds.has(task.id) && !waitBlockedTaskIds.has(task.id));
  const futureDueVisibleTasks = dayVisibleTasks.filter((task) => futureDueIds.has(task.id)).sort((a, b) =>
    (a.due_date || '').localeCompare(b.due_date || '') || a.order_index - b.order_index
  );
  const conditionalVisibleTasks = dayVisibleTasks
    .filter((task) => readinessFor(task).blocked)
    .sort((a, b) => a.order_index - b.order_index);
  const waitBlockedVisibleTasks = dayVisibleTasks
    .filter((task) => readinessFor(task).ready && waitBlockedTaskIds.has(task.id) && !futureDueIds.has(task.id))
    .sort((a, b) => a.order_index - b.order_index);

  const nextWorkCommitments = [
    ...buildNextTaskCommitments([
      ...todayMeetings.map((meeting) => ({
        title: meeting.text,
        start_time: meeting.start_time,
        duration_mins: meeting.duration_mins,
      })),
      ...calendarEvents.map((event) => ({
        title: event.title,
        start_at: event.start_at,
        end_at: event.end_at,
        all_day: event.all_day,
      })),
    ]),
    ...travelDayCommitments.planning.map((item) => ({ start: item.start, end: item.end })),
    ...eventTravelIntervals,
  ];
  const rankedNextWork = buildNextWorkProjection({
    tasks: schedulableVisibleTasks.filter((task) => task.status !== 'done' && !waitBlockedTaskIds.has(task.id)),
    commitments: nextWorkCommitments,
    rules: nextTaskRules,
    now,
    workStartMins: workStartMinutes,
    workEndMins: workEndMinutes,
    blockedTaskIds: Array.from(waitBlockedTaskIds),
    includeFixedOutsideWorkHours: true,
  });
  // One next-task answer for Today, the day read and MCP. The list may still
  // follow the owner's chosen sort mode; NEXT itself comes from the shared rule.
  const sharedNext = buildTodayNextTask({
    tasks,
    commitments: nextWorkCommitments,
    rules: nextTaskRules,
    now,
    workStartMins: workStartMinutes,
    workEndMins: workEndMinutes,
    workDays,
    jobNameById: Object.fromEntries(jobs.map((job) => [job.id, job.name ?? null])),
    waitingOn: effectiveWaitingOn,
  });

  let ordered: Task[];
  try {
    if (geoAware && currentBase.coords) {
      const locatedForOrder = schedulableVisibleTasks
        .filter((t) => isRouteStop(t, visitOpts))
        .map((t) => ({ id: t.id, lat: t.lat as number, lng: t.lng as number }));
      const structuralOrder = [...schedulableVisibleTasks].sort((a, b) => a.order_index - b.order_index);
      const geoIds = nearestNeighborOrder(currentBase.coords, locatedForOrder);
      ordered = [
        ...(weaveGeoOrder(structuralOrder as any, geoIds) as Task[]),
        ...conditionalVisibleTasks,
        ...waitBlockedVisibleTasks,
        ...futureDueVisibleTasks,
      ];
    } else if (geoAware) {
      // geo_aware selected but no base configured — falls back to manual
      // order rather than pretending a route exists.
      ordered = [...sortTasks(schedulableVisibleTasks, 'manual'), ...conditionalVisibleTasks, ...waitBlockedVisibleTasks, ...futureDueVisibleTasks];
    } else if (sortMode === 'capacity_first') {
      const visibleById = new Map(schedulableVisibleTasks.map((task) => [task.id, task]));
      const rankedTasks = rankedNextWork.orderedIds
        .map((id) => visibleById.get(id))
        .filter((task): task is Task => Boolean(task));
      const rankedIds = new Set(rankedTasks.map((task) => task.id));
      ordered = [
        ...rankedTasks,
        ...schedulableVisibleTasks.filter((task) => !rankedIds.has(task.id)),
        ...conditionalVisibleTasks,
        ...waitBlockedVisibleTasks,
        ...futureDueVisibleTasks,
      ];
    } else {
      ordered = [
        ...sortTasks(
          schedulableVisibleTasks,
          sortMode,
          effectiveRemainingForTask,
          taskCapacity,
          null
        ),
        ...conditionalVisibleTasks,
        ...waitBlockedVisibleTasks,
        ...futureDueVisibleTasks,
      ];
    }
  } catch (err) {
    console.error('[TodayPage] order/fit failed', err);
    ordered = [...sortTasks(schedulableVisibleTasks, 'manual'), ...conditionalVisibleTasks, ...waitBlockedVisibleTasks, ...futureDueVisibleTasks];
  }
  // Guard: weaveGeoOrder must never leave holes (visit-intent vs lat/lng mismatch).
  ordered = ordered.filter((t): t is Task => t != null && typeof t.id === 'string');
  const orderedIds = ordered.map((t) => t.id);

  const nextWork = {
    ...rankedNextWork,
    nextTaskId: sharedNext.hasSuggestion ? sharedNext.taskId : null,
  };

  const upsertNextTaskRule = (rule: NextTaskRule) => {
    setNextTaskRules((current) => [
      rule,
      ...current.filter(
        (item) =>
          item.id !== rule.id &&
          !(item.before_task_id === rule.before_task_id && item.after_task_id === rule.after_task_id)
      ),
    ]);
  };
  const recordOrderPair = async (
    beforeTaskId: string,
    afterTaskId: string
  ): Promise<NextOrderActionResult> => {
    if (!session?.user?.id) return { saved: false, message: 'Sign in to save this order.' };
    const before = tasks.find((task) => task.id === beforeTaskId);
    const after = tasks.find((task) => task.id === afterTaskId);
    if (!before || !after) return { saved: false, message: 'That task is no longer open.' };
    const result = await recordNextTaskPreference(supabase, {
      beforeTaskId,
      afterTaskId,
      beforeLabel: before.text,
      afterLabel: after.text,
    });
    if (result.status === 'saved' && result.rule) {
      upsertNextTaskRule(result.rule);
      return {
        saved: true,
        message: `Saved. "${before.text}" now comes before "${after.text}".`,
      };
    }
    if (result.status === 'conflict') {
      return {
        saved: false,
        message:
          result.message ||
          `Kept the earlier order rule between "${before.text}" and "${after.text}".`,
      };
    }
    return {
      saved: false,
      message: result.message || 'Could not save that order. The list kept its order.',
    };
  };
  const handleNotThisOne = async (taskId: string): Promise<NextOrderActionResult> => {
    const nextId = nextWork.nextAfterTaskIdById[taskId];
    if (!nextId) return { saved: false, message: 'No other open task to put before this one.' };
    return recordOrderPair(nextId, taskId);
  };
  const handleMoveTaskRank = async (
    taskId: string,
    direction: 'earlier' | 'later'
  ): Promise<NextOrderActionResult> => {
    const ids = nextWork.orderedIds;
    const index = ids.indexOf(taskId);
    if (index < 0) return { saved: false, message: 'That task is not in today’s order.' };
    const targetId = ids[direction === 'earlier' ? index - 1 : index + 1];
    if (!targetId) {
      return {
        saved: false,
        message: direction === 'earlier' ? 'That task is already first.' : 'That task is already last.',
      };
    }
    return direction === 'earlier'
      ? recordOrderPair(taskId, targetId)
      : recordOrderPair(targetId, taskId);
  };

  const {
    routeDriveMins,
    locatedInOrder,
    locatedIndexById,
    originLabel,
    mapBase,
    mapActivities,
    hasRoute,
  } = deriveTodayRoute({
    visibleTasks: schedulableVisibleTasks,
    orderedTasks: ordered.filter((task) => readinessFor(task).ready && !futureDueIds.has(task.id)),
    geoAware,
    driveFromBaseMins,
    gpsCoords,
    currentBase,
    basePolyline,
    isRouteStop: (task) => isRouteStop(task, visitOpts),
    commitmentStops: [
      ...todayMeetings
        .filter((meeting) =>
          meeting.source !== 'outlook' &&
          !['cancelled', 'completed', 'no_show'].includes(meeting.status ?? '')
        )
        .map((meeting) => ({
          id: `meeting-${meeting.id}`,
          text: meeting.text,
          location_text: meeting.location_text ?? null,
          lat: meeting.lat ?? null,
          lng: meeting.lng ?? null,
          start_at: meeting.start_time,
          all_day: false,
        })),
      ...calendarEvents.map((event) => ({
        id: `event-${event.id}`,
        text: event.title,
        location_text: event.location,
        lat: null,
        lng: null,
        start_at: event.start_at,
        all_day: event.all_day,
      })),
    ],
  });

  const remainingTaskMins = sumRemainingTaskDemand(ordered, effectiveRemainingForTask, todayStr);
  // Total demand remains the overload/status authority; the visible time bar
  // uses the placed timed subset from liveDayPlan below.
  const remainingWorkMins =
    availability.blockedMinutes +
    untimedManualMins +
    remainingTaskMins +
    routeDriveMins +
    travelBlockedMins;

  // Today is the integrator: manual meetings and calendar commitments are
  // represented together so the day shows the same time object the Meetings
  // surface owns, rather than silently treating meetings as capacity only.
  const dayOnlyCommitments = dayOnlyMeetingsForDay(todayMeetings, todayStr)
    .map((meeting) => {
      const noon = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0).toISOString();
      return {
        id: `meeting-${meeting.id}`,
        recordId: meeting.id,
        title: meeting.text.trim() || 'Commitment',
        start_at: noon,
        end_at: noon,
        all_day: false,
        href: `/meetings/${meeting.id}`,
        kind: 'meeting' as const,
        status: meeting.status ?? 'scheduled',
        detail: meeting.location_text ?? null,
        jobLabel: meeting.job_id ? jobs.find((job) => job.id === meeting.job_id)?.name ?? null : null,
        commitmentType: meeting.kind ?? 'meeting',
        scheduled: false,
        timeLabel: 'No fixed time',
      };
    });
  const activeCommitments = [
    ...eventTravelCommitments,
    ...deriveActiveCommitments({ calendarEvents, todayMeetings, jobs, now }),
    ...dayOnlyCommitments,
    ...travelDayCommitments.display,
  ].sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());

  const overloaded = isWorkDay && minutesLeftToday > 0 && remainingWorkMins > minutesLeftToday;

  let cumulative = 0;

  const selectedDateValue = new Date(`${selectedDate}T12:00:00`);
  const selectedDateView = selectedDate !== todayStr;
  const selectedDateLabel = selectedDate < todayStr ? 'Past day' : 'Upcoming day';
  const weekdayLabel = selectedDateValue.toLocaleDateString(undefined, { weekday: 'long' });
  const dateOnlyLabel = selectedDateValue.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

  const rawLiveDayPlan = buildLiveDayPlan({
    now,
    openTasks: ordered.filter((x) => x.status !== 'done' && !futureDueIds.has(x.id)),
    orderedIds: ordered.filter((x) => x.status !== 'done' && !futureDueIds.has(x.id)).map((x) => x.id),
    history,
    runtime: runtime,
    remainingWindowMins: Math.max(taskCapacity, 0),
    commitments: [...dayCommitments, ...travelDayCommitments.planning],
    workEndMins: workEndMinutes,
    remainingWorkMins,
  });
  const fixedTodayIds = new Set(Object.values(multiDayAllocation.assignments)
    .filter((assignment) => assignment.date === todayStr && assignment.fixed)
    .map((assignment) => assignment.taskId));
  const fixedTodayPlans = rawLiveDayPlan.tasks
    .filter((taskPlan) => fixedTodayIds.has(taskPlan.id))
    .map((taskPlan) => ({
      ...taskPlan,
      fit: 'protect' as const,
      fitLabel: 'Protected' as const,
      reason: 'Kept at its explicitly recorded time or all-day anchor.',
      geometryReason: null,
      movable: false,
      protected: true,
      inWindow: true,
      projectedStartMs: null,
      projectedEndMs: null,
    }));
  const fixedTodayById = Object.fromEntries(fixedTodayPlans.map((taskPlan) => [taskPlan.id, taskPlan]));
  const fixedTodayMins = fixedTodayPlans.reduce((total, taskPlan) => total + taskPlan.estimatedRemainingMins, 0);
  const horizonDayPlan = todayAllocationDay?.plan;
  const liveDayPlan = horizonDayPlan
    ? {
        ...horizonDayPlan,
        tasks: [...horizonDayPlan.tasks, ...fixedTodayPlans],
        byId: { ...horizonDayPlan.byId, ...fixedTodayById },
        nextTaskId: horizonDayPlan.nextTaskId ?? fixedTodayPlans[0]?.id ?? null,
      }
    : rawLiveDayPlan;

  // Typed and inferred durations both support provisional placement. Only
  // work actually packed into free windows contributes to the planned load;
  // inferred values remain visibly approximate and are never persisted as times.
  const fixedTaskPlannedMins = horizonDayPlan ? fixedTodayMins : 0;
  const plannedRemainingWorkMins =
    availability.blockedMinutes +
    untimedManualMins +
    liveDayPlan.plannedTaskMins +
    fixedTaskPlannedMins +
    routeDriveMins +
    travelBlockedMins;
  const trackSpan = Math.max(workEndMinutes - workStartMinutes, 1);
  const nowPercent = Math.min(Math.max((nowMinutesOfDay - workStartMinutes) / trackSpan, 0), 1);
  const projectedFinishMinutes = nowMinutesOfDay + plannedRemainingWorkMins;
  const projectedPercent = (projectedFinishMinutes - workStartMinutes) / trackSpan;
  const planWidthPercent = Math.max(Math.min(projectedPercent, 1) - nowPercent, 0);

  const { isPhoneLandscape } = usePhoneLandscape();

  // All hooks above this line run on every render. Early exits stay below them
  // so signing in or opening onboarding never changes the hook order.
  if (!session) return null;

  if (showOnboarding) {
    return (
      <OnboardingScreen
        onboardSaving={onboardSaving}
        onboardError={onboardError}
        onComplete={completeOnboarding}
      />
    );
  }

  const openTask = openTaskId ? tasks.find((t) => t.id === openTaskId) || null : null;

  let openTaskRemaining = 0;
  let openTaskLiveLogged = 0;
  if (openTask) {
    openTaskRemaining = remainingForTask(openTask);
    openTaskLiveLogged = openTask.logged_mins;
    if (openTask.status === 'active' && openTask.started_at) {
      openTaskLiveLogged += (Date.now() - new Date(openTask.started_at).getTime()) / 60000;
    }
  }

  const openVisible = dayVisibleTasks.filter((x) => x.status !== 'done' && !futureDueIds.has(x.id));
  const timedOpen = openVisible.filter((x) => readinessFor(x).ready && x.estimate_mins > 0).length;
  const jobIdsWithOpen = new Set(
    openVisible.map((x) => x.job_id).filter(Boolean) as string[]
  );
  const nextCommitment = (() => {
    const nowMs = Date.now();
    const upcoming = activeCommitments
      .filter((c) => !c.all_day && (c as { timeLabel?: string }).timeLabel !== 'No fixed time' && new Date(c.end_at).getTime() > nowMs)
      .sort(
        (a, b) =>
          new Date(a.start_at).getTime() - new Date(b.start_at).getTime()
      );
    const c = upcoming[0];
    if (!c) return null;
    const start = new Date(c.start_at);
    const when = `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`;
    return { title: c.title, when };
  })();
  const travelSummary =
    geoAware && hasRoute && routeDriveMins > 0
      ? `~${fmtMins(routeDriveMins)} driving`
      : geoAware && hasRoute
        ? 'Route set'
        : null;
  const sortModeLabel =
    sortMode === 'capacity_first'
      ? 'Ordered by fit'
      : sortMode === 'geo_aware'
        ? 'Route-aware'
        : null;
  const openTaskSubs = openTask
    ? subtasksByTask[openTask.id] || []
    : [];
  const deskContext = isDesktop
    ? openTask
      ? {
          mode: 'task' as const,
          openCount: openVisible.length,
          timedCount: timedOpen,
          taskRemainingMins: openTaskRemaining,
          taskEstimateMins: openTask.estimate_mins,
          taskJobName:
            jobs.find((j) => j.id === openTask.job_id)?.name ?? null,
          taskPlace: openTask.location_text || null,
          taskActive: openTask.status === 'active',
          taskSubsDone: openTaskSubs.filter((s) => s.done).length,
          taskSubsTotal: openTaskSubs.length,
        }
      : {
          mode: 'day' as const,
          openCount: openVisible.length,
          timedCount: timedOpen,
          nextCommitment,
          jobsWithOpen: jobIdsWithOpen.size,
          meetingsToday: todayMeetings.length,
          travelSummary,
          // No engine-facing sort labels in the header.
          sortModeLabel: null,
        }
    : null;

  const usableMins = Math.max(minutesLeftToday, 0);
  const fixedMins = availability.blockedMinutes + untimedManualMins;
  const {
    fitsNow,
    dayRead,
    commitmentMarkers,
    patternInsight,
    dayDepth,
  } = deriveTodayDayPresentation({
    ordered: ordered.filter((task) => !futureDueIds.has(task.id)),
    history,
    clusters,
    now,
    isWorkDay,
    overloaded,
    remainingTaskMins,
    plannedTaskMins: remainingTaskMins,
    liveDayFitsIds: liveDayPlan.fitsIds,
    openVisible,
    usableMins,
    remainingWorkMins,
    fixedMins,
    minutesLeftToday,
    routeDriveMins,
    travelMins: routeDriveMins + travelBlockedMins,
    activeCommitments,
    workStartMinutes,
    workEndMinutes,
  });

  // Day dial data comes from the same real lists and totals as Today. Nothing
  // here changes capacity, ordering or the fit planner.
  const countedDialTasks = ordered.filter(
    (task) => readinessFor(task).ready && isTaskDemandForDay(task, todayStr)
  );
  const countedDialTaskIds = new Set(countedDialTasks.map((task) => task.id));
  const dialTaskTimes = new Map<string, { startMs: number | null; endMs: number | null }>();
  const dialTimingForTask = (task: Task, minutes: number) => {
    const plan = liveDayPlan.byId[task.id];
    const priorDay = Boolean(task.surface_date && task.surface_date.slice(0, 10) < todayStr);
    // A task the person placed at a clock time is drawn at that time, not at
    // the planner's projected start. The ring, the day plan and Calendar agree.
    let startMs: number | null = null;
    let endMs: number | null = null;
    if (!priorDay && task.intended_time) {
      const startMins = timeStringToMinutes(task.intended_time);
      if (Number.isFinite(startMins)) {
        const startDate = new Date(
          now.getFullYear(), now.getMonth(), now.getDate(),
          Math.floor(startMins / 60), startMins % 60, 0, 0
        );
        startMs = startDate.getTime();
      }
    }
    if (startMs == null) {
      startMs = typeof plan?.projectedStartMs === 'number' && Number.isFinite(plan.projectedStartMs)
        ? plan.projectedStartMs
        : null;
      endMs = typeof plan?.projectedEndMs === 'number' && Number.isFinite(plan.projectedEndMs)
        ? plan.projectedEndMs
        : null;
    }
    if (startMs != null && (endMs == null || endMs <= startMs)) {
      endMs = startMs + Math.max(0, minutes) * 60000;
    }
    return { startMs, endMs };
  };
  const dialTaskItems: DayDialTaskItem[] = countedDialTasks
    .map((task) => {
      const minutes = effectiveRemainingForTask(task);
      const plan = liveDayPlan.byId[task.id];
      const timing = dialTimingForTask(task, minutes);
      if (minutes > 0) dialTaskTimes.set(task.id, timing);
      return {
        id: task.id,
        title: task.text.trim() || 'Unnamed task',
        minutes,
        inferred: plan ? !plan.durationKnown : undefined,
        startMs: timing.startMs,
        endMs: timing.endMs,
        timeRole: task.time_role ?? null,
        intendedTime: task.intended_time ?? null,
      };
    })
    .filter((task) => task.minutes > 0);
  const dialWaiting = dayVisibleTasks
    .filter((task) => readinessFor(task).blocked)
    .map((task) => {
      const readiness = readinessFor(task);
      return {
        id: task.id,
        title: task.text.trim() || 'Unnamed task',
        blockedBy: readiness.blockingTaskTitle ?? (task.depends_on_task_id
          ? tasks.find((candidate) => candidate.id === task.depends_on_task_id)?.text.trim() || null
          : null),
        trigger: task.trigger_condition?.trim() || null,
      };
    });
  const dialRoomCandidates: DayDialTaskItem[] = dayVisibleTasks
    .filter((task) => readinessFor(task).ready && !waitBlockedTaskIds.has(task.id) && !countedDialTaskIds.has(task.id))
    .map((task) => {
      const minutes = effectiveRemainingForTask(task);
      const plan = liveDayPlan.byId[task.id];
      return {
        id: task.id,
        title: task.text.trim() || 'Unnamed task',
        minutes,
        inferred: plan ? !plan.durationKnown : undefined,
      };
    })
    .filter((task) => task.minutes > 0);

  const timedDialCommitments: Array<DayDialTimedCommitment & { kind: string; recordId?: string; editable: boolean }> =
    activeCommitments
      .map((item) => {
        const startMs = new Date(item.start_at).getTime();
        const endMs = new Date(item.end_at).getTime();
        const kind = item.kind ?? 'calendar';
        const record = kind === 'meeting' && item.recordId
          ? meetings.find((meeting) => meeting.id === item.recordId)
          : undefined;
        return {
          id: item.id,
          recordId: item.recordId,
          title: item.title.trim() || 'Commitment',
          startMs,
          endMs,
          kind,
          href: item.href ?? undefined,
          editable: Boolean(kind === 'meeting' && item.recordId && record?.updated_at),
        };
      })
      .filter((item) => Number.isFinite(item.startMs) && Number.isFinite(item.endMs) && item.endMs > item.startMs)
      .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

  const dialDriveBlocks: DayDialDriveBlock[] = [];
  if (geoAware && locatedInOrder.length > 0) {
    const firstStop = locatedInOrder[0];
    const firstTiming = firstStop ? dialTaskTimes.get(firstStop.id) : null;
    if (firstStop && firstTiming?.startMs != null && driveFromBaseMins > 0) {
      dialDriveBlocks.push({
        id: `drive-base-${firstStop.id}`,
        title: 'Drive from base',
        startMs: firstTiming.startMs - driveFromBaseMins * 60000,
        endMs: firstTiming.startMs,
      });
    }
    locatedInOrder.forEach((task, index) => {
      const nextTask = locatedInOrder[index + 1];
      if (!nextTask) return;
      const mins = Math.max(0, Number(task.drive_mins_to_next ?? 0));
      const timing = dialTaskTimes.get(task.id);
      if (!timing?.endMs || mins <= 0) return;
      dialDriveBlocks.push({
        id: `drive-${task.id}-${nextTask.id}`,
        title: `Drive to ${(nextTask.text.trim() || 'next stop').slice(0, 28)}`,
        startMs: timing.endMs,
        endMs: timing.endMs + mins * 60000,
      });
    });
  }

  const dialFixedItems: DayDialFixedItem[] = [
    ...timedDialCommitments
      .filter((item) => item.kind !== 'travel')
      .map((item) => ({
        id: item.id,
        recordId: item.recordId,
        title: item.title,
        timeLabel: formatDialTimeLabel(item.startMs, item.endMs),
        editable: item.editable,
      })),
    ...todayMeetings
      .filter((meeting) => meeting.source !== 'outlook' && !meeting.start_time && meeting.duration_mins > 0)
      .map((meeting) => ({
        id: `manual-${meeting.id}`,
        recordId: meeting.id,
        title: meeting.text.trim() || 'Commitment',
        timeLabel: 'No fixed time',
        editable: Boolean(meeting.updated_at),
      })),
  ];
  const timedFixedOnly = timedDialCommitments.filter((item) => item.kind !== 'travel');
  const fixedOverlaps = timedFixedOnly.some(
    (item, index) => index > 0 && timedFixedOnly[index - 1].endMs > item.startMs
  );

  const dialData: DayDialData = {
    nowMs: now.getTime(),
    workStart: todayTravelWindow.startClock,
    workEnd: todayTravelWindow.endClock,
    isWorkDay,
    committedMins: remainingWorkMins,
    workdayLeftMins: Math.max(minutesLeftToday, 0),
    taskMins: dayDepth.plannedTaskMins,
    fixedMins: dayDepth.fixedMins,
    travelMins: dayDepth.travelMins,
    tasks: dialTaskItems,
    fixedItems: dialFixedItems,
    fixedCommitments: timedDialCommitments.map(({ id, title, startMs, endMs, kind, recordId, href, editable }) => ({
      id, title, startMs, endMs, kind, recordId, href, editable,
    })),
    driveBlocks: dialDriveBlocks,
    roomCandidates: dialRoomCandidates,
    waiting: dialWaiting,
    fixedNote: fixedOverlaps ? 'Overlapping fixed time counts once.' : null,
    travelLabel: dayDepth.travelMins > 0 ? (travelRegimeLabel || 'Travel') : null,
    hasRoute,
  };
  const dialSegments = deriveDayDialSegments(dialData);
  const selectedGapCandidates = selectedGap
    ? fittingGapTasks(dialData, selectedGap, dialSegments)
    : [];
  const selectedGapShortest = selectedGap
    ? [...unbookedDialTasks(dialData, dialSegments)].sort((a, b) => a.minutes - b.minutes)[0] ?? null
    : null;

  function selectTask(taskId: string) {
    setSelectedGap(null);
    setFocusCommitmentId(null);
    setExpandedId(null);
    setOpenTaskId(taskId);
    setFocusTaskId(taskId);
  }

  function selectGapFromRing(gap: DayDialSegment) {
    setOpenTaskId(null);
    setFocusCommitmentId(null);
    setFocusTaskId(null);
    setSelectedGap(gap);
  }

  function openRingSegment(segment: DayDialSegment) {
    if (segment.kind === 'free') return;
    if (segment.taskId) {
      selectTask(segment.taskId);
      return;
    }
    setSelectedGap(null);
    setOpenTaskId(null);
    const commitmentId = segment.commitmentId;
    if (!commitmentId) {
      if (segment.href) router.push(segment.href);
      return;
    }
    setFocusCommitmentId(commitmentId);
    const item = activeCommitments.find((commitment) => commitment.id === commitmentId);
    if (item?.kind === 'meeting' && item.recordId) {
      const record = meetings.find((meeting) => meeting.id === item.recordId);
      if (record?.updated_at) {
        setEditingCommitment(record);
        return;
      }
    }
    const href = item?.href ?? segment.href;
    if (href) router.push(href);
  }

  async function pullTaskIntoGap(taskId: string, startMs: number): Promise<boolean> {
    const userId = session?.user?.id;
    const task = tasksRef.current.find((item) => item.id === taskId);
    if (!userId || !task) return false;
    const start = new Date(startMs);
    const clock = `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`;
    const nextPatch: Partial<Task> = {
      text: task.text,
      estimate_mins: task.estimate_mins,
      surface_date: todayStr,
      location_text: task.location_text,
      lat: task.lat ?? null,
      lng: task.lng ?? null,
      ...(task.requires_visit !== undefined ? { requires_visit: task.requires_visit ?? null } : {}),
      intended_time: clock,
    };
    const saved = await commitTaskMove({
      userId,
      title: task.text,
      destination: formatTaskMoveDateTime(todayStr, clock, todayStr),
      before: task,
      nextPatch,
      write: () => updateTask(
        task.id,
        task.text,
        task.estimate_mins,
        todayStr,
        task.location_text,
        task.lat ?? null,
        task.lng ?? null,
        task.requires_visit ?? undefined,
        clock
      ),
    });
    if (!saved) return false;
    setSelectedGap(null);
    setFocusCommitmentId(null);
    setFocusTaskId(taskId);
    setOpenTaskId(null);
    refreshDayModel();
    return true;
  }

  const taskRowModels = deriveTodayTaskRowModels({
    ordered,
    visibleTasks: dayVisibleTasks.filter((task) => !futureDueIds.has(task.id)),
    subtasksByTask,
    learnedSuggestions,
    taskCapacity,
    eodPolicy: todayFitEodPolicy,
    remainingForTask,
    effectiveRemainingForTask,
    liveDayPlan,
    nextWork,
    locatedIndexById,
    isRouteStop: (task) => isRouteStop(task, visitOpts),
    jobs,
    isDesktop,
    openTaskId,
    expandedId,
  });
  const landscapeNextRow = nextWork?.nextTaskId
    ? taskRowModels.find((row) => row.task.id === nextWork.nextTaskId) ?? null
    : null;

  return (
    <div
      className={`app-shell today-desk-page${!isDesktop ? " today-redesign-page" : ""}${isDesktop && openTask ? " has-desk-detail" : ""}${isPhoneLandscape ? " is-phone-landscape" : ""}`}
      data-surface-root="today"
      data-screen-cache={cacheState}
    >
      <TodayHeaderBridge
        overloaded={overloaded}
        weekdayLabel={weekdayLabel}
        dateOnlyLabel={dateOnlyLabel}
        isWorkDay={isWorkDay}
        minutesLeftToday={minutesLeftToday}
        remainingWorkMins={remainingWorkMins}
        nowPercent={nowPercent}
        planWidthPercent={planWidthPercent}
        workStart={workStart}
        workEnd={workEnd}
        geoAware={geoAware}
        recalculatingRoute={recalculatingRoute}
        currentBaseLabel={currentBase.label}
        onRecalcRoute={recalcRoute}
        routeError={routeError}
        hasRoute={hasRoute}
        routeDriveMins={routeDriveMins}
        onViewMap={() => setMapOpen(true)}
        datePickerControl={<SurfaceDatePicker className="surface-date-picker-pill today-date-picker-control" label="Choose Today date" selectedDate={selectedDate} onChange={(date) => setSelectedDate(date ?? todayStr)} />}
        selectedDateView={selectedDateView}
        selectedDateLabel={selectedDateView ? selectedDateLabel : undefined}
        userId={session.user.id}
        commitments={activeCommitments}
        onRealityCheck={() => setRealityCheckOpen(true)}
        showRealityCheck={showRealityCheck}
        showCloseDayOnToday={showCloseDayOnToday}
        realityCheckMessage={realityCheckMessage}
        isDesktop={isDesktop}
        compactDayObject
        onDockIt={() => { setCaptureOrigin(null); setCaptureOpen(true); }}
        orderHint={dayOrderHint({
          sortMode,
          personalEvidenceCount: history.filter(
            (h) => typeof h.actual_mins === 'number' && h.actual_mins > 0
          ).length,
        })}
        deskContext={deskContext}
        dayDepth={dayDepth}
        loading={!taskDataReady && tasks.length === 0 && !taskLoadError}
        dial={dialData}
        onOpenTask={selectTask}
        onOpenSegment={openRingSegment}
        onPullTaskIntoGap={pullTaskIntoGap}
        onEditCommitment={(meetingId) => {
          const record = meetings.find((item) => item.id === meetingId);
          if (record?.updated_at) setEditingCommitment(record);
          else alert('Refresh Today before editing this commitment.');
        }}
        patternInsight={patternInsight}
        moreContent={!selectedDateView ? <DailyMobilityPanel key={selectedDate} date={selectedDate} variant="dayTool" /> : null}
      />





      {selectedDateView ? (
        <SelectedDayView date={selectedDate} userId={session.user.id} />
      ) : (
      <>
      {(() => {
        const starterCount = tasks.filter(isStarterTask).length;
        const showFirstRun = !firstRunDismissed && (firstRunVisible || starterCount > 0);
        if (!showFirstRun && !onboardingSyncPending) return null;
        const empty = todayEmptyCopy(userProfile);
        return (
          <section
            className="today-first-run"
            aria-label={showFirstRun ? 'Getting started' : 'Setup sync'}
            data-testid="today-first-run"
          >
            {showFirstRun ? (
              <div className="today-first-run__body">
                <div className="today-first-run__copy">
                  <div className="today-first-run__head">
                    <p className="today-first-run__eyebrow">First day</p>
                    <button
                      type="button"
                      className="today-first-run__dismiss"
                      aria-label="Dismiss first day note"
                      onClick={dismissFirstRunNote}
                    >
                      ×
                    </button>
                  </div>
                  <strong>{firstSessionLine(userProfile) ?? empty.sub}</strong>
                  <p>
                    {starterCount > 0
                      ? `${starterCount} example ${starterCount === 1 ? 'task added' : 'tasks added'}.`
                      : empty.sub}
                  </p>
                </div>
                {starterCount > 0 ? (
                  <div className="today-first-run__actions">
                    <button type="button" className="btn btn-ghost" onClick={() => void removeStarterExamples()}>
                      Remove examples
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
            {onboardingSyncPending ? (
              <p className="today-first-run__sync" role="status">
                Saved on this phone. Setup will finish syncing when you are back online.
              </p>
            ) : null}
          </section>
        );
      })()}

      <div className="today-landscape-shell">
      <div className="today-landscape-main">
      <TodayLiveShell
        landscape={isPhoneLandscape}
        waitingOn={effectiveWaitingOn}
        taskWaits={taskWaitStatusByTaskId(effectiveWaitingOn)}
        commitments={activeCommitments}
        eventTravel={eventTravelByKey}
        eventTravelTimeZone={eventTravelData?.timeZone ?? null}
        onEditCommitment={(meetingId) => {
          const record = meetings.find((item) => item.id === meetingId);
          if (record?.updated_at) setEditingCommitment(record);
          else if (record) alert('Refresh Today before editing this commitment.');
        }}
        travelRegimeLabel={travelRegimeLabel}
        travelTripId={travelTodayContext?.tripId ?? null}
        travelTripName={travelTodayContext?.tripName ?? null}
        liveDayPlan={liveDayPlan}
        nextWork={nextWork}
        onNotThisOne={handleNotThisOne}
        onMoveTaskRank={handleMoveTaskRank}
        taskLoadError={taskLoadError}
        overloaded={overloaded}
        outsideWorkHours={!isWorkDay}
        isLoading={!taskDataReady && tasks.length === 0 && !taskLoadError}
        captureOpen={captureOpen}
        isDesktop={isDesktop}
        focusTaskId={focusTaskId}
        onEmailDrop={(email: DroppedEmail) => {
          // First classify the inbound evidence. The user chooses task, meeting
          // or an explicitly signalled work order before any domain write.
          setDroppedEmail(email);
        }}
        onMoveTaskPeriod={async (taskId, period) => {
          const userId = session?.user?.id;
          if (!userId) return false;
          const task = tasksRef.current.find((item) => item.id === taskId);
          if (!task || task.status === 'done') return false;
          const patch = taskPeriodPatch(task, period, localDateStr(new Date()));
          if (!patch) return false;
          const previous = task;
          const periodDestination = {
            morning: 'Morning',
            midday: 'Midday',
            afternoon: 'Afternoon',
            evening: 'Evening',
          }[period];
          tasksRef.current = tasksRef.current.map((item) => item.id === taskId ? { ...item, ...patch } : item);
          setTasks(tasksRef.current);
          const saved = await commitTaskMove({
            userId,
            title: task.text,
            destination: periodDestination,
            before: previous,
            nextPatch: patch,
            write: async () => {
              if (queueTaskPatch(taskId, patch)) return true;
              const { data, error } = await supabase
                .from('tasks')
                .update(patch)
                .eq('id', taskId)
                .eq('user_id', userId)
                .select('id')
                .maybeSingle();
              return !error && Boolean(data);
            },
          });
          if (!saved) {
            tasksRef.current = tasksRef.current.map((item) => item.id === taskId ? previous : item);
            setTasks(tasksRef.current);
            return false;
          }
          refreshDayModel();
          return true;
        }}
        onCarry={async (taskId) => {
          const userId = session?.user?.id;
          if (!userId) return;
          const carryTask = tasksRef.current.find((task) => task.id === taskId);
          if (!carryTask) return;
          const wasActive = carryTask.status === 'active' && Boolean(carryTask.started_at);
          if (wasActive) {
            const stopped = await stopTask(taskId);
            if (!stopped) return;
            // Carry is the user's explicit disposition; do not stack the usual post-stop prompt.
            setPostStopPrompt(null);
          }
          const carryDate = nextWorkSurfaceDate(new Date(), workDays);
          const carryPatch: Partial<Task> = {
            status: 'pending',
            started_at: null,
            surface_date: carryDate,
            intended_time: null,
            due_today: false,
          };
          const saved = await commitTaskMove({
            userId,
            title: carryTask.text,
            destination: formatTaskMoveDate(carryDate, todayStr),
            before: carryTask,
            nextPatch: carryPatch,
            forceRestoreFields: wasActive ? ['logged_mins'] : undefined,
            write: async () => {
              if (queueTaskPatch(taskId, carryPatch)) return true;
              const { error } = await supabase.from('tasks').update(carryPatch).eq('id', taskId);
              if (error) {
                console.error(error);
                alert('Could not carry this task: ' + error.message);
                return false;
              }
              return true;
            },
          });
          if (!saved) return;
          setTasks((prev) => prev.map((task) => task.id === taskId ? { ...task, ...carryPatch } : task));
          refreshDayModel();
        }}
        onDismissMetadata={async (taskId, field) => {
          if (!session?.user?.id) return;
          const metadataPatch: Partial<Task> = field === 'time'
            ? { intended_time: null, time_role: null }
            : field === 'location'
              ? { location_text: null, lat: null, lng: null, requires_visit: null, drive_mins_to_next: 0, route_polyline: null }
              : { job_id: null };
          if (!queueTaskPatch(taskId, metadataPatch)) {
            const { error } = await supabase.from('tasks').update(metadataPatch).eq('id', taskId);
            if (error) { console.error(error); alert('Could not dismiss this metadata: ' + error.message); return; }
          }
          setTasks((prev) => prev.map((task) => task.id === taskId ? { ...task, ...metadataPatch } : task));
          refreshDayModel();
        }}
        rowProps={{
          rows: taskRowModels,
          geoAware,
          driveFromBaseMins,
          baseDriveKnown,
          verifiedRouteLegIds,
          originLabel,
          returnLabel,
          locatedInOrder,
          orderedIds,
          sortMode,
          rowElsRef,
          dragRowStyle,
          handleDragHandlePointerDown,
          handleDragHandlePointerMove,
          handleDragHandlePointerUp,
          onToggleExpand: (taskId) => {
            if (isDesktop) {
              setExpandedId(null);
              setOpenTaskId((current) => (current === taskId ? null : taskId));
            } else {
              setExpandedId((current) => (current === taskId ? null : taskId));
            }
          },
          onOpenDetails: (taskId) => { selectTask(taskId); },
          onComplete: requestComplete,
          onStart: startTask,
          onStop: stopTask,
          onToggleSubtaskDone: toggleSubtaskDone,
          onSaveInfo: saveTaskInfo,
          onAcceptPushed: acceptPushedTask,
          onDeclinePushed: declinePushedTask,
        }}
      />
      </div>
      {isPhoneLandscape ? (
      <TodayLandscapePane
        hasSelection={Boolean(openTask || selectedGap)}
        taskSelected={Boolean(openTask)}
        gap={selectedGap ? {
          segment: selectedGap,
          candidates: selectedGapCandidates,
          shortest: selectedGapShortest,
        } : null}
        onPullTaskIntoGap={pullTaskIntoGap}
        taskCount={taskRowModels.length}
        next={landscapeNextRow ? {
          id: landscapeNextRow.task.id,
          title: landscapeNextRow.task.text,
          meta: [
            landscapeNextRow.nextEvidence?.windowLabel,
            landscapeNextRow.remainingForThis > 0 ? fmtMins(landscapeNextRow.remainingForThis) : null,
            landscapeNextRow.jobLabel,
          ].filter(Boolean).join(' · '),
        } : null}
        ring={isPhoneLandscape ? (
          <DayDial
            open
            variant="inline"
            data={dialData}
            weekdayLabel={weekdayLabel}
            dateOnlyLabel={dateOnlyLabel}
            onOpenTask={selectTask}
            onOpenSegment={openRingSegment}
            onPullTaskIntoGap={pullTaskIntoGap}
            onSelectGap={selectGapFromRing}
            selectedGapId={selectedGap?.id ?? null}
            onOpenMap={() => setMapOpen(true)}
            onClose={() => {}}
          />
        ) : undefined}
      />
      ) : null}
      </div>

      </>
      )}

      {droppedEmail ? (
        <EmailDropReviewSheet
          email={droppedEmail}
          jobs={jobs}
          onClose={() => setDroppedEmail(null)}
          onTask={(captureText) => {
            setDroppedEmail(null);
            setTaskText(captureText);
            setCaptureJobId(null);
            setCaptureOrigin(null);
            setCaptureOpen(true);
          }}
          onReplaceEmail={(email) => setDroppedEmail(email)}
          onMeeting={(seed) => {
            setDroppedEmail(null);
            setEmailMeetingSeed(seed);
          }}
          onJob={(seed) => {
            setDroppedEmail(null);
            setEmailJobSeed(seed);
          }}
        />
      ) : null}

      {emailMeetingSeed ? (
        <NewMeetingSheet
          saving={emailSaveBusy}
          jobs={jobs}
          initialText={emailMeetingSeed.text}
          initialNotes={emailMeetingSeed.notes}
          initialParticipants={emailMeetingSeed.participants}
          initialDate={emailMeetingSeed.date}
          initialTime={emailMeetingSeed.time}
          initialLocationText={emailMeetingSeed.locationText}
          initialJobId={emailMeetingSeed.jobId}
          onClose={() => { if (!emailSaveBusy) setEmailMeetingSeed(null); }}
          onCreate={async (payload: NewMeetingPayload) => {
            if (emailSaveBusy) return;
            setEmailSaveBusy(true);
            try {
              const result = await authedFetch('/api/meetings', payload);
              if (!result?.id) {
                alert(result?.error || 'Could not record this meeting.');
                return;
              }
              setMeetings((current) => [{
                id: result.id,
                text: payload.text,
                duration_mins: payload.durationMins,
                start_time: payload.startTime,
                source: 'manual',
                job_id: payload.jobId,
              }, ...current]);
              setEmailMeetingSeed(null);
              refreshDayModel();
            } finally {
              setEmailSaveBusy(false);
            }
          }}
        />
      ) : null}

      {emailJobSeed ? (
        <NewJobSheet
          saving={emailSaveBusy}
          initialName={emailJobSeed.name}
          initialLocationText={emailJobSeed.locationText}
          initialScheduledDate={emailJobSeed.scheduledDate}
          onClose={() => { if (!emailSaveBusy) setEmailJobSeed(null); }}
          onCreate={async (name, client, locationText, lat, lng, scheduledDate) => {
            if (emailSaveBusy) return;
            setEmailSaveBusy(true);
            try {
              const result = await authedFetch('/api/jobs', { name, client, locationText, lat, lng, scheduledDate });
              if (!result?.job?.id) {
                alert(result?.error || 'Could not create this job.');
                return;
              }
              const createdJob = result.job as Job;
              setJobs((current) => [createdJob, ...current]);
              setEmailJobSeed(null);
              // Re-run the same Capture pipeline on the original message so its
              // actionable work can be reviewed against the newly created job.
              setCaptureJobId(null);
              const emailText = emailJobSeed.rawText;
              setTaskText(emailText);
              setCaptureOrigin(null);
              setCaptureOpen(true);
              refreshDayModel();
            } finally {
              setEmailSaveBusy(false);
            }
          }}
        />
      ) : null}

      {pendingCompletionDuration && (
        <CompletionDurationPrompt
          taskText={pendingCompletionDuration.text}
          estimateMins={pendingCompletionDuration.estimateMins}
          onChoose={chooseCompletionDuration}
        />
      )}

      {realityCheckOpen && (
        <RealityCheckSheet
          tasks={tasksForRealityCheck(tasks)}
          busy={realityCheckBusy}
          onClose={() => { if (!realityCheckBusy) setRealityCheckOpen(false); }}
          onReshape={applyRealityUpdates}
        />
      )}

      {captureOpen && (
        <CaptureSheet
          taskText={taskText}
          setTaskText={setTaskText}
          entityMemory={entityMemory}
          taskTime={taskTime}
          setTaskTime={setTaskTime}
          captureSuggestion={captureSuggestion}
          captureLocationSuggestion={captureLocationSuggestion}
          captureLocationMemorySuggestion={captureLocationMemorySuggestion}
          captureJobSuggestion={captureJobSuggestion}
          captureContext={captureContext}
          locationFieldVisible={locationFieldVisible}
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
          confirmedJobId={confirmedJobId}
          durationExplain={captureDurationExplain}
          error={error}
          onClose={() => { setCaptureOpen(false); setCaptureOrigin(null); }}
          captureOrigin={captureOrigin}
          userId={session?.user?.id ?? null}
          listOps={listOps}
          graphTasks={tasks.map((t) => ({ id: t.id, text: t.text, status: t.status, jobId: t.job_id, surfaceDate: t.surface_date, dueDate: t.due_date ?? null }))}
          listTasks={tasks.map((t) => ({
            id: t.id,
            text: t.text,
            info: t.info,
            jobId: t.job_id,
            jobName: jobs.find((j) => j.id === t.job_id)?.name ?? null,
          }))}
          addTaskWithOverrides={async (o) => await addTask(o)}
          createMeeting={async (meeting) => {
            if (!session?.user?.id) throw new Error('Sign in to save a meeting.');
            const dayOnly = Boolean(meeting.date && !meeting.time);
            const startTime = dayOnly ? null : localMeetingStartIso(meeting.date, meeting.time);
            const plannedDate = dayOnly ? meeting.date : null;
            const persistMeeting = async () => {
              const result = await authedFetch('/api/meetings', {
                text: meeting.text,
                kind: meeting.kind,
                durationMins: meeting.estimateMins ?? 30,
                startTime,
                plannedDate,
                jobId: meeting.jobId,
                locationText: meeting.locationText,
                notes: meeting.info ?? null,
                details: meeting.about ? { brief: meeting.about } : {},
                participants: meeting.person ? [meeting.person] : [],
              });
              if (!result?.id) throw new Error(result?.error || 'Could not save this meeting.');
              const saved = result as Partial<Meeting> & { id: string };
              const row: Meeting = {
                id: saved.id,
                text: saved.text ?? meeting.text,
                kind: saved.kind ?? meeting.kind,
                status: saved.status ?? 'scheduled',
                duration_mins: saved.duration_mins ?? meeting.estimateMins ?? 30,
                start_time: saved.start_time ?? startTime,
                planned_date: saved.planned_date ?? plannedDate,
                trip_id: saved.trip_id ?? null,
                source: 'manual',
                job_id: saved.job_id ?? meeting.jobId,
                location_text: saved.location_text ?? meeting.locationText,
                lat: saved.lat ?? null,
                lng: saved.lng ?? null,
                notes: saved.notes ?? null,
                details: saved.details ?? (meeting.about ? { brief: meeting.about } : {}),
                updated_at: saved.updated_at ?? new Date().toISOString(),
              };
              setMeetings((current) => [row, ...current.filter((item) => item.id !== row.id)]);
              celebrateSuccess();
              refreshDayModel();
              return row.id;
            };
            if (!startTime) return persistMeeting();
            let savedId: string | null = null;
            const saved = await transitionReview.reviewBeforeCommit(undefined, {
              operation: 'create', proposalId: meeting.proposalId, kind: 'meeting',
              title: meeting.text, startAt: startTime,
              durationMins: meeting.estimateMins ?? 30, place: meeting.locationText,
            }, async () => {
              savedId = await persistMeeting();
              return savedId;
            });
            return saved ? savedId : null;
          }}
          updateMeeting={async (meeting) => {
            if (!session?.user?.id) throw new Error('Sign in to update a meeting.');
            const existing = todayMeetings.find((item) => item.id === meeting.meetingId);
            if (!existing?.updated_at) throw new Error('The saved meeting could not be loaded. Nothing was duplicated.');
            const dayOnly = Boolean(meeting.date && !meeting.time);
            const result = await authedPatch(`/api/meetings/${meeting.meetingId}`, {
              expectedUpdatedAt: existing.updated_at,
              text: meeting.text,
              kind: meeting.kind,
              durationMins: meeting.estimateMins ?? existing.duration_mins ?? 30,
              startTime: dayOnly ? null : localMeetingStartIso(meeting.date, meeting.time),
              plannedDate: dayOnly ? meeting.date : null,
              jobId: meeting.jobId,
              locationText: meeting.locationText,
              ...(meeting.about ? { details: { brief: meeting.about } } : {}),
            });
            const saved = result?.meeting as Meeting | undefined;
            if (!result?.verified || !saved?.id) throw new Error(result?.error || 'Could not update this meeting.');
            setMeetings((current) => current.map((item) => item.id === saved.id ? saved : item));
            celebrateSuccess();
            refreshDayModel();
            return saved.id;
          }}
          createTripStop={async (stop) => {
            if (!session?.user?.id) throw new Error('Sign in to save a trip stop.');
            const result = await authedFetch('/api/trip-stops', {
              requestId: stop.idempotencyTaskId ?? stop.proposalId,
              text: stop.text,
              origin: stop.origin,
              destination: stop.destination,
              date: stop.date ?? captureSurfaceDate ?? todayStr,
              jobId: stop.jobId,
              estimateMins: stop.estimateMins,
              note: stop.note,
              forMeetingId: stop.forMeetingId,
            });
            if (!result?.id) throw new Error(result?.error || 'Could not save this trip stop.');
            refreshDayModel();
            return String(result.id);
          }}
          createWait={async (wait) => {
            if (!session?.user?.id) throw new Error('Sign in to save a wait.');
            const result = await authedFetch('/api/waits', {
              title: wait.title,
              kind: wait.kind,
              waitingOn: wait.waitingOn,
              since: wait.sinceDate,
              followUpOn: wait.followUpOn,
              followUpDefault: wait.followUpDefault,
              sourceType: wait.sourceType,
              sourceId: wait.sourceId,
              note: wait.note,
            });
            const id = result?.record?.id ?? result?.id;
            if (!id) throw new Error(result?.error || 'Could not save this wait.');
            await refreshWaitingOn();
            refreshDayModel();
            return String(id);
          }}
          supportsCaptureUpdates={true}
          remainingMinsToday={Math.max(0, minutesLeftToday - remainingWorkMins)}
          dockMeetings={[
            ...todayMeetings.map((m) => ({
              id: m.id,
              text: m.text,
              startAt: m.start_time,
              durationMins: m.duration_mins,
              jobId: m.job_id ?? null,
              locationText: m.location_text ?? null,
              status: m.status ?? null,
            })),
            ...calendarEvents
              .filter((e) => {
                try {
                  return localDateStr(new Date(e.start_at)) === todayStr;
                } catch {
                  return false;
                }
              })
              .map((e) => ({
                id: e.id,
                text: e.title || 'Calendar',
                startAt: e.start_at,
              })),
          ]}
          travelMins={routeDriveMins > 0 ? routeDriveMins : null}
          contextSnapshot={captureContextSnapshot}
        />
      )}

      {editingCommitment ? (
        <MeetingEditSheet
          meeting={editingCommitment}
          jobs={jobs}
          saving={commitmentSaving}
          onClose={() => { if (!commitmentSaving) setEditingCommitment(null); }}
          onSave={async (revision: MeetingRevision) => {
            if (commitmentSaving || !editingCommitment.updated_at) return;
            const persist = async () => {
              setCommitmentSaving(true);
              try {
                const result = await authedPatch(`/api/meetings/${editingCommitment.id}`, {
                  ...revision, expectedUpdatedAt: editingCommitment.updated_at,
                });
                if (!result?.verified || !result?.meeting) {
                  alert(result?.error || 'The commitment could not be saved. Refresh and try again.');
                  return false;
                }
                setMeetings((current) => current.map((item) => item.id === editingCommitment.id ? result.meeting as Meeting : item));
                setEditingCommitment(null);
                refreshDayModel();
                return true;
              } catch (error) {
                console.error('Could not revise Today commitment:', error);
                alert('The commitment could not be saved. Its previous details were kept.');
                return false;
              } finally {
                setCommitmentSaving(false);
              }
            };
            if (revision.startTime && (revision.status === 'scheduled' || revision.status === 'tentative')) {
              if (editingCommitment.start_time) {
                await transitionReview.reviewBeforeCommit(undefined, {
                  targetId: editingCommitment.id, startAt: revision.startTime,
                  durationMins: revision.durationMins, place: revision.locationText, title: revision.text,
                }, persist, '/api/transitions/preview-transfer', { sourceAt: editingCommitment.start_time });
              } else {
                await transitionReview.reviewBeforeCommit(undefined, {
                  operation: 'create', proposalId: editingCommitment.id, kind: 'meeting',
                  title: revision.text || editingCommitment.text, startAt: revision.startTime,
                  durationMins: revision.durationMins, place: revision.locationText,
                }, persist);
              }
              return;
            }
            await persist();
          }}
        />
      ) : null}

      {transitionReview.dialog}
      {openTask && (
        <TaskDetailSheet
          presentation={isDesktop || isPhoneLandscape ? 'pane' : 'sheet'}
          paneTarget={isPhoneLandscape && typeof document !== 'undefined' ? document.getElementById('today-landscape-detail-slot') : null}
          showTravelPref={sortMode === 'geo_aware'}
          task={openTask}
          subs={subtasksByTask[openTask.id] || []}
          remainingForThis={openTaskRemaining}
          liveLogged={openTaskLiveLogged}
          anyActive={dayVisibleTasks.some((x) => !futureDueIds.has(x.id) && x.status === 'active' && x.estimate_mins > 0)}
          context="today"
          jobs={jobs}
          meetings={meetings}
          estimateSuggestion={suggestEstimate(
            openTask.text,
            history,
            clusters,
            estimateContextFrom(openTask, now)
          )}
          siblingTasks={
            openTask.job_id
              ? tasks
                  .filter((t) => t.job_id === openTask.job_id && t.status !== 'done')
                  .map((t) => ({ id: t.id, text: t.text, status: t.status }))
              : []
          }
          onOpenSibling={(id) => selectTask(id)}
          onClose={() => setOpenTaskId(null)}
          onSave={async (id, text, mins, surfaceDate, locationText, lat, lng, requiresVisit, intendedTime) => {
            const existing = tasksRef.current.find((task) => task.id === id);
            const sameFixedDay = existing?.intended_time && existing.surface_date && surfaceDate === existing.surface_date;
            const movedFixedDay = existing?.intended_time && existing.surface_date && surfaceDate && surfaceDate !== existing.surface_date;
            if (movedFixedDay) {
              return transitionReview.reviewBeforeCommit(undefined, {
                targetId: id, targetDate: surfaceDate, startMinute: timeStringToMinutes(existing.intended_time!),
                durationMins: Math.max(0, mins - (existing.logged_mins || 0)), place: locationText, title: text,
              }, async () => updateTask(id, text, mins, surfaceDate, locationText, lat, lng, requiresVisit, intendedTime),
              '/api/transitions/preview-transfer', { sourceDate: existing.surface_date!.slice(0, 10) });
            }
            if (sameFixedDay) {
              return transitionReview.reviewBeforeCommit(existing.surface_date!, {
                operation: 'update', targetId: id, startMinute: timeStringToMinutes(existing.intended_time!),
                durationMins: Math.max(0, mins - (existing.logged_mins || 0)), place: locationText,
              }, async () => updateTask(id, text, mins, surfaceDate, locationText, lat, lng, requiresVisit, intendedTime));
            }
            const userId = session?.user?.id;
            const nextIntendedTime = intendedTime === undefined ? existing?.intended_time ?? null : intendedTime;
            const scheduleChanged = Boolean(existing) && (
              existing!.surface_date !== surfaceDate || (existing!.intended_time ?? null) !== nextIntendedTime
            );
            if (!existing || !userId || !scheduleChanged) {
              return updateTask(id, text, mins, surfaceDate, locationText, lat, lng, requiresVisit, intendedTime);
            }
            const nextPatch: Partial<Task> = {
              text,
              estimate_mins: mins,
              surface_date: surfaceDate,
              location_text: locationText,
              lat,
              lng,
              ...(requiresVisit !== undefined ? { requires_visit: requiresVisit } : {}),
              ...(intendedTime !== undefined ? { intended_time: intendedTime } : {}),
            };
            return commitTaskMove({
              userId,
              title: text.trim() || existing.text,
              destination: formatTaskMoveDateTime(surfaceDate, nextIntendedTime, todayStr),
              before: existing,
              nextPatch,
              write: () => updateTask(id, text, mins, surfaceDate, locationText, lat, lng, requiresVisit, intendedTime),
            });
          }}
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
          onDelete={deleteTodayTask}
          onSaveInfo={saveTaskInfo}
          onMoveToJob={moveTaskToJob}
          subDraftText={subDraftText[openTask.id] || ''}
          subDraftTime={subDraftTime[openTask.id] || ''}
          setSubDraftText={(v) => setSubDraftText((prev) => ({ ...prev, [openTask.id]: v }))}
          setSubDraftTime={(v) => setSubDraftTime((prev) => ({ ...prev, [openTask.id]: v }))}
        />
      )}

      {mapOpen && (
        <MapView
          base={mapBase}
          activities={mapActivities}
          onClose={() => setMapOpen(false)}
          title="Today's order"
          subtitle={
            mapActivities.length === 0
              ? undefined
              : [
                  `${mapActivities.length} stop${mapActivities.length === 1 ? '' : 's'}`,
                  routeDriveMins > 0 ? `about ${fmtMins(routeDriveMins)} driving` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')
          }
        />
      )}


    </div>
  );
}