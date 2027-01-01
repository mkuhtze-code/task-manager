'use client';

import SharedEmptyState from '@/components/SharedEmptyState';
import InfoTip from '@/components/InfoTip';
import PageHeader from '@/components/PageHeader';

/**
 * Calendar — the time lens.
 *
 * It reads the same commitments Today sees (Dokkit meetings and synced Outlook
 * events) and shows them as a day timeline, a week timetable or a month grid.
 * The counted-once policy is still the day lens: overlapping blocks merge, a
 * cancelled block drops out, and an Outlook mirror row never counts twice.
 *
 * Provider events are read-only. A Dokkit meeting opens its canonical record.
 */

import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { PopNumber, useSelectionHop, useToastPresence } from '@/lib/ui/motion';
import './calendar.css';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { flushSyncQueue, localUpsertTask } from '@/lib/offline';
import { normalizeDependencyCondition } from '@/lib/taskReadiness';
import { authedPatch, authedSend } from '@/lib/authedFetch';
import { fmtMins, parseMins, timeStringToMinutes } from '@/lib/timeFormat';
import {
  buildNextTaskCommitments,
  buildNextWorkProjection,
  fetchNextTaskRules,
  type NextTaskRule,
} from '@/lib/nextTaskRules';
import type { Task } from '@/lib/taskTypes';
import {
  buildDayLens,
  type CalendarLensEvent,
  type CalendarLensItem,
  type CalendarLensJob,
  type CalendarLensMeeting,
  type CalendarLensTask,
} from '@/lib/calendar/lens';
import {
  buildCalendarFit,
  partialNote,
  CALENDAR_LAYERS,
  type CalendarLayer,
} from '@/lib/calendar/layers';
import {
  addDays,
  clockLabel,
  dateKey,
  gridDays,
  parseDateKey,
  shiftView,
  startOfWeek,
  viewLabel,
  type CalendarView,
} from '@/lib/calendar/grid';
import { DayTimeline, MonthGrid, WeekGrid, sortCalendarList } from '@/components/calendar/CalendarViews';
import CalendarDetail from '@/components/calendar/CalendarDetail';
import CalendarEntrySheet from '@/components/calendar/CalendarEntrySheet';
import { DayDial } from '@/components/today/DayDial';
import type { DayDialData } from '@/lib/today/dayDial';
import { useEventTravel } from '@/lib/today/useEventTravel';
import QuickActions from '@/components/QuickActions';
import TeamActionSheet, { teamActionLabel, type TeamActionKind } from '@/components/teams/TeamActionSheet';
import { useTeamsNav } from '@/components/teams/TeamNavProvider';
import LayerBar from '@/components/calendar/LayerBar';
import ClashStrip from '@/components/calendar/ClashStrip';
import {
  beginSwipeLock,
  finishCalendarSwipe,
  updateSwipeLock,
  type SwipeLock,
} from '@/lib/gestures/swipe';
import { CaptureSheet } from '@/components/CaptureSheet';
import type { CaptureCommitOverrides } from '@/lib/capture/commit';
import { registerDesktopPrimaryAction } from '@/lib/captureOpen';
import { signalHelpActivity } from '@/lib/help/activity';
import { emitWalkthroughAction } from '@/lib/help/walkthrough';
import { usePhoneLandscape } from '@/hooks/usePhoneLandscape';
import {
  WHEEL_STEP_COOLDOWN_MS,
  WHEEL_STEP_THRESHOLD,
  wheelStepAnchorKey,
  wheelStepDelta,
} from '@/lib/calendar/wheel';

const DEFAULT_WORK_START = '08:00';
const DEFAULT_WORK_END = '16:00';
const VIEWS: Array<{ value: CalendarView; label: string }> = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
];

function teamKindForItem(item: CalendarLensItem): TeamActionKind | null {
  if (item.origin === 'calendar' || item.readOnly || item.layer === 'external') return null;
  if (item.layer === 'tasks') return 'task';
  if (item.layer === 'jobs') return 'job';
  return 'meeting';
}

function openLabelForItem(item: CalendarLensItem): string {
  if (item.layer === 'tasks') return 'Open task';
  if (item.layer === 'jobs') return 'Open job';
  return 'Open meeting';
}

function dayLabel(date: Date): string {
  return date.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  });
}

function shortLabel(date: Date): string {
  return date.toLocaleDateString('en-GB', { weekday: 'short' });
}

function timeLabel(item: CalendarLensItem): string {
  if (item.kind === 'band') return 'Date band';
  if (item.kind === 'marker') {
    return item.allDay ? 'No time set' : `${clockLabel(item.startAt)} · marker`;
  }
  if (item.allDay) return 'All day';
  return `${clockLabel(item.startAt)}–${clockLabel(item.endAt)}`;
}

function contextLabel(item: CalendarLensItem): string {
  if (item.layer === 'tasks') {
    return [
      'Task marker',
      item.nextWork?.isNext ? 'Next' : null,
      item.nextWork?.windowLabel || null,
      item.estimateMins ? `est. ${fmtMins(item.estimateMins)}` : null,
      item.location,
    ]
      .filter(Boolean)
      .join(' · ');
  }
  if (item.layer === 'jobs') {
    return ['Job date band', item.description, item.location].filter(Boolean).join(' · ');
  }
  const parts = [
    item.readOnly ? 'Outlook' : 'Dokkit meeting',
    item.readOnly ? 'read-only' : null,
    item.status === 'tentative' ? 'Tentative' : null,
    item.location,
  ].filter(Boolean);
  return parts.join(' · ');
}

function byStart(a: CalendarLensItem, b: CalendarLensItem): number {
  const startDiff = a.startAt.getTime() - b.startAt.getTime();
  if (startDiff !== 0) return startDiff;
  if (a.kind === 'marker' && b.kind === 'marker') {
    const rankA = a.nextWork?.rank ?? Number.MAX_SAFE_INTEGER;
    const rankB = b.nextWork?.rank ?? Number.MAX_SAFE_INTEGER;
    if (rankA !== rankB) return rankA - rankB;
  }
  return a.title.localeCompare(b.title);
}

function calendarTaskAsTask(task: CalendarLensTask): Task {
  const status: Task['status'] =
    task.status === 'active' || task.status === 'done' ? task.status : 'pending';
  return {
    id: task.id,
    text: task.text,
    status,
    source: 'planned',
    estimate_mins: Math.max(0, task.estimate_mins ?? 0),
    logged_mins: Math.max(0, task.logged_mins ?? 0),
    started_at: null,
    due_today: Boolean(task.due_today),
    order_index: task.order_index ?? 0,
    created_at: '',
    due_date: task.due_date ?? null,
    surface_date: task.surface_date,
    intended_time: task.intended_time,
    location_text: task.location_text ?? null,
    lat: null,
    lng: null,
    requires_visit: task.requires_visit ?? null,
    drive_mins_to_next: Math.max(0, task.drive_mins_to_next ?? 0),
    route_polyline: null,
    info: '',
    job_id: task.job_id ?? null,
    original_input: null,
    time_role: (task.time_role ?? null) as Task['time_role'],
  };
}

type MoveNotice = {
  status: 'saving' | 'saved' | 'undoing' | 'undone' | 'error';
  title: string;
  from: Date;
  to: Date;
  meetingId: string;
  /** Version of the saved row, used to undo the move safely. */
  updatedAt?: string;
  message?: string;
};

export default function CalendarPage() {
  const { isPhoneLandscape } = usePhoneLandscape();
  useEffect(() => {
    signalHelpActivity('calendar');
  }, []);
  const [session, setSession] = useState<{ user: { id: string } } | null>(null);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [events, setEvents] = useState<CalendarLensEvent[]>([]);
  const [meetings, setMeetings] = useState<CalendarLensMeeting[]>([]);
  const [tasks, setTasks] = useState<CalendarLensTask[]>([]);
  const [nextTaskRules, setNextTaskRules] = useState<NextTaskRule[]>([]);
  const [jobs, setJobs] = useState<CalendarLensJob[]>([]);
  const [hiddenLayers, setHiddenLayers] = useState<Set<CalendarLayer>>(() => new Set());
  const [soloLayer, setSoloLayer] = useState<CalendarLayer | null>(null);
  const [failedLayers, setFailedLayers] = useState<CalendarLayer[]>([]);
  const [workStart, setWorkStart] = useState(DEFAULT_WORK_START);
  const [workEnd, setWorkEnd] = useState(DEFAULT_WORK_END);
  const [focusedDayKey, setFocusedDayKey] = useState(() => dateKey(new Date()));
  const [entryOpen, setEntryOpen] = useState(false);
  const [entryDayKey, setEntryDayKey] = useState(() => dateKey(new Date()));
  const [ringOpen, setRingOpen] = useState(false);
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
  const localTasksRef = useRef<CalendarLensTask[]>([]);

  const todayKey = useMemo(() => dateKey(new Date()), []);
  const [view, setView] = useState<CalendarView>('day');
  const [viewMorphing, setViewMorphing] = useState(false);
  const firstViewRender = useRef(true);
  const [anchorKey, setAnchorKey] = useState(() => dateKey(new Date()));
  const selectionHop = useSelectionHop(`${view}:${anchorKey}`);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [quickItem, setQuickItem] = useState<CalendarLensItem | null>(null);
  const [teamItem, setTeamItem] = useState<CalendarLensItem | null>(null);
  const { managedTeams } = useTeamsNav();
  const canGiveTeamWork = managedTeams.length > 0;
  const [moveNotice, setMoveNotice] = useState<MoveNotice | null>(null);
  const movePresence = useToastPresence(Boolean(moveNotice));
  const lastMoveNoticeRef = useRef<MoveNotice | null>(null);
  if (moveNotice) lastMoveNoticeRef.current = moveNotice;
  const shownMoveNotice = moveNotice ?? lastMoveNoticeRef.current;
  const requestRef = useRef(0);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const movingRef = useRef(false);
  const swipeRef = useRef<SwipeLock | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const anchorKeyRef = useRef(anchorKey);
  const wheelAccumRef = useRef(0);
  const wheelLockRef = useRef(0);
  anchorKeyRef.current = anchorKey;
  useEffect(() => {
    if (firstViewRender.current) {
      firstViewRender.current = false;
      return;
    }
    setViewMorphing(true);
    const timer = window.setTimeout(() => setViewMorphing(false), 240);
    return () => window.clearTimeout(timer);
  }, [view]);

  // The calendar opens the normal capture sheet with the viewed day preset.
  useEffect(() => registerDesktopPrimaryAction('Capture', () => {
    setCaptureSurfaceDate(anchorKey);
    setShowReminderField(true);
    setCaptureError('');
    setCaptureOpen(true);
  }), [anchorKey]);

  function closeCapture() {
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
  }

  const openItem = useCallback((item: CalendarLensItem) => {
    const active = document.activeElement;
    returnFocusRef.current = active instanceof HTMLElement ? active : null;
    setSelectedKey(item.key);
  }, []);

  const closeDetail = useCallback(() => {
    setSelectedKey(null);
    const trigger = returnFocusRef.current;
    requestAnimationFrame(() => {
      if (trigger?.isConnected) trigger.focus();
    });
  }, []);

  const anchor = useMemo(() => parseDateKey(anchorKey), [anchorKey]);
  const days = useMemo(
    () => gridDays(view, anchor, parseDateKey(todayKey)),
    [view, anchor, todayKey]
  );

  useEffect(() => {
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession as { user: { id: string } } | null);
    });
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session as { user: { id: string } } | null);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  const load = useCallback(async () => {
    if (!session) return;
    const request = ++requestRef.current;
    setFetching(true);
    setError(null);

    const visible = gridDays(view, anchor);
    const from = addDays(visible[0].date, -7);
    const to = addDays(visible[visible.length - 1].date, 8);
    const rangeStart = new Date(
      from.getFullYear(),
      from.getMonth(),
      from.getDate()
    ).toISOString();
    const rangeEnd = new Date(to.getFullYear(), to.getMonth(), to.getDate()).toISOString();
    const rangeStartKey = dateKey(from);
    const rangeEndKey = dateKey(to);
    const userId = session.user.id;

    const [settingsResult, eventsResult, meetingsResult, tasksResult, jobsResult, nextRules] = await Promise.all([
      supabase
        .from('user_settings')
        .select('work_start, work_end, timezone')
        .eq('user_id', userId)
        .maybeSingle(),
      // The lens model owns the policy: cancelled blocks drop out, and legacy
      // Outlook mirrors stay out beside the provider event that owns them.
      supabase
        .from('calendar_events')
        .select('id, title, start_at, end_at, all_day, location, description, status, trip_id, source_url')
        .eq('user_id', userId)
        .lt('start_at', rangeEnd)
        .gt('end_at', rangeStart),
      supabase
        .from('meetings')
        .select('id, text, start_time, duration_mins, source, kind, job_id, location_text, notes, status, updated_at, trip_id')
        .eq('user_id', userId)
        .gte('start_time', rangeStart)
        .lt('start_time', rangeEnd),
      // Open tasks are markers on the day they first surface. A task with a
      // due date but no surface date still belongs to its due day.
      supabase
        .from('tasks')
        .select('id, text, surface_date, due_date, intended_time, estimate_mins, status, time_role, job_id, location_text, order_index, logged_mins, due_today, requires_visit, drive_mins_to_next')
        .eq('user_id', userId)
        .neq('status', 'done')
        .or(
          `and(surface_date.gte.${rangeStartKey},surface_date.lte.${rangeEndKey}),and(due_date.gte.${rangeStartKey},due_date.lte.${rangeEndKey})`
        ),
      supabase
        .from('jobs')
        .select('id, name, client, location_text, scheduled_date')
        .eq('user_id', userId)
        .gte('scheduled_date', rangeStartKey)
        .lte('scheduled_date', rangeEndKey),
      fetchNextTaskRules(supabase, userId),
    ]);

    if (request !== requestRef.current) return;

    // One failed layer must not blank the others. Name the layer instead, so
    // its count is unknown rather than a false zero.
    const failed: CalendarLayer[] = [];
    if (eventsResult.error) {
      console.error('[Calendar] external events unavailable', eventsResult.error);
      failed.push('external');
    }
    if (meetingsResult.error) {
      console.error('[Calendar] meetings unavailable', meetingsResult.error);
      failed.push('meetings');
    }
    if (tasksResult.error) {
      console.error('[Calendar] tasks unavailable', tasksResult.error);
      failed.push('tasks');
    }
    if (jobsResult.error) {
      console.error('[Calendar] jobs unavailable', jobsResult.error);
      failed.push('jobs');
    }

    const settings = settingsResult.data as { work_start?: string | null; work_end?: string | null; timezone?: string | null } | null;
    if (settings?.work_start) setWorkStart(settings.work_start);
    if (settings?.work_end) setWorkEnd(settings.work_end);
    setEvents(failed.includes('external') ? [] : ((eventsResult.data ?? []) as CalendarLensEvent[]));
    let loadedMeetings = failed.includes('meetings') ? [] : ((meetingsResult.data ?? []) as CalendarLensMeeting[]);
    if (loadedMeetings.length) {
      const ids = loadedMeetings.map((meeting) => meeting.id);
      const { data: peopleRows, error: peopleError } = await supabase
        .from('meeting_participants')
        .select('meeting_id, name')
        .eq('user_id', userId)
        .in('meeting_id', ids);
      if (!peopleError && Array.isArray(peopleRows)) {
        const byMeeting = new Map<string, string[]>();
        for (const row of peopleRows as Array<{ meeting_id?: string; name?: string }>) {
          if (!row.meeting_id || !row.name?.trim()) continue;
          const list = byMeeting.get(row.meeting_id) ?? [];
          list.push(row.name.trim());
          byMeeting.set(row.meeting_id, list);
        }
        loadedMeetings = loadedMeetings.map((meeting) => ({
          ...meeting,
          people: byMeeting.get(meeting.id) ?? meeting.people ?? [],
        }));
      }
    }
    setMeetings(loadedMeetings);
    const remoteTasks = failed.includes('tasks') ? [] : ((tasksResult.data ?? []) as CalendarLensTask[]);
    const remoteIds = new Set(remoteTasks.map((task) => task.id));
    const locallyCaptured = localTasksRef.current.filter((task) => !remoteIds.has(task.id));
    setTasks([...remoteTasks, ...locallyCaptured]);
    setNextTaskRules(nextRules ?? []);
    setJobs(failed.includes('jobs') ? [] : ((jobsResult.data ?? []) as CalendarLensJob[]));
    setFailedLayers(failed);
    setFetching(false);
    setLoadedOnce(true);
  }, [session, view, anchor]);

  useEffect(() => {
    if (session) load();
  }, [session?.user?.id, load]);

  useEffect(() => {
    const onTeamPushed = (event: Event) => {
      const taskId = (event as CustomEvent<{ taskId?: string }>).detail?.taskId;
      if (!taskId) return;
      localTasksRef.current = localTasksRef.current.filter((task) => task.id !== taskId);
      setTasks((current) => current.filter((task) => task.id !== taskId));
    };
    window.addEventListener('dokkit:team-task-pushed', onTeamPushed);
    return () => window.removeEventListener('dokkit:team-task-pushed', onTeamPushed);
  }, []);

  // One wheel step moves the full calendar a whole week, never one day.
  // Touch swipes change a day only on a clear horizontal swipe. A vertical
  // or diagonal drag scrolls the page and never changes the period.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (event: WheelEvent) => {
      const delta = wheelStepDelta(event.deltaX, event.deltaY);
      if (!delta) return;
      event.preventDefault();
      const now = Date.now();
      if (now < wheelLockRef.current) {
        wheelAccumRef.current = 0;
        return;
      }
      if (Math.sign(delta) !== Math.sign(wheelAccumRef.current)) {
        wheelAccumRef.current = 0;
      }
      wheelAccumRef.current += delta;
      if (Math.abs(wheelAccumRef.current) < WHEEL_STEP_THRESHOLD) return;
      const direction: 1 | -1 = wheelAccumRef.current > 0 ? 1 : -1;
      wheelAccumRef.current = 0;
      wheelLockRef.current = now + WHEEL_STEP_COOLDOWN_MS;
      setAnchorKey(wheelStepAnchorKey(anchorKeyRef.current, direction));
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [session, loadedOnce]);

  // A block belongs to the day it sits on, so changing the period closes a
  // detail panel that would otherwise describe a day no longer on screen.
  useEffect(() => {
    setSelectedKey(null);
    setFocusedDayKey(anchorKey);
    setRingOpen(false);
  }, [view, anchorKey]);

  useEffect(() => {
    if (!selectedKey) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeDetail();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedKey, closeDetail]);

  const workStartMins = timeStringToMinutes(workStart);
  const workEndMins = timeStringToMinutes(workEnd);

  const rows = useMemo(
    () =>
      days.map((day) => {
        const anchorNow = day.key === todayKey
          ? new Date()
          : new Date(
              day.date.getFullYear(),
              day.date.getMonth(),
              day.date.getDate(),
              Math.floor(workStartMins / 60),
              workStartMins % 60
            );
        const dayTasks = tasks
          .filter((task) => (task.surface_date ?? task.due_date ?? null) === day.key)
          .map(calendarTaskAsTask);
        const dayCommitments = buildNextTaskCommitments([
          ...events.map((event) => ({
            title: event.title,
            start_at: event.start_at,
            end_at: event.end_at,
            all_day: event.all_day,
          })),
          ...meetings.map((meeting) => ({
            title: meeting.text,
            start_time: meeting.start_time,
            duration_mins: meeting.duration_mins,
          })),
        ]).filter((commitment) => dateKey(commitment.start) === day.key);
        const ranking = buildNextWorkProjection({
          tasks: dayTasks,
          commitments: dayCommitments,
          rules: nextTaskRules,
          now: anchorNow,
          workStartMins,
          workEndMins,
        });
        const lens = buildDayLens({
          date: day.key,
          events,
          meetings,
          tasks,
          jobs,
          workStartMins,
          workEndMins,
          taskRankById: ranking.rankById,
          nextTaskId: ranking.nextTaskId,
          taskEvidenceById: ranking.evidenceById,
        });
        return {
          day,
          lens,
          items: [...lens.items, ...lens.outsideItems].sort(byStart),
          blockedMins: lens.blockedMins,
        };
      }),
    [days, events, meetings, tasks, jobs, workStartMins, workEndMins, nextTaskRules, todayKey]
  );

  const dayRow = rows.find((row) => row.day.key === anchorKey) ?? rows[0];
  const rail = useMemo(() => {
    const monday = startOfWeek(anchor);
    return Array.from({ length: 7 }, (_, index) => {
      const date = addDays(monday, index);
      const key = dateKey(date);
      const lens = buildDayLens({
        date: key,
        events,
        meetings,
        tasks,
        jobs,
        workStartMins,
        workEndMins,
      });
      return {
        key,
        date,
        blockedMins: lens.blockedMins,
        itemCount: lens.items.length + lens.outsideItems.length,
      };
    });
  }, [anchor, events, meetings, tasks, jobs, workStartMins, workEndMins]);

  const selectedItem =
    rows.flatMap((row) => row.items).find((item) => item.key === selectedKey) ?? null;
  const selectedNeedsTravel = Boolean(selectedItem && selectedItem.kind === 'block' && (selectedItem.layer === 'meetings' || selectedItem.layer === 'external'));
  const { data: detailTravelData } = useEventTravel({
    date: selectedNeedsTravel && selectedItem?.layer === 'external' ? dateKey(selectedItem.startAt) : null,
    meetingId: selectedNeedsTravel && selectedItem?.layer === 'meetings' ? selectedItem.recordId : null,
    enabled: selectedNeedsTravel,
  });
  const selectedTravel = selectedItem && selectedItem.kind === 'block'
    ? detailTravelData?.events.find((event) =>
        event.id === `${selectedItem.layer === 'external' ? 'calendar' : 'meeting'}:${selectedItem.recordId}`) ?? null
    : null;
  // A month borrows days from its neighbours to fill whole weeks. The period
  // read names this month, so the borrowed days do not inflate its total.
  const rangeRows = view === 'month' ? rows.filter((row) => row.day.inMonth) : rows;

  // The fit read takes every layer, every day in the period. The switches
  // below only decide what is drawn.
  const fit = useMemo(
    () =>
      buildCalendarFit(
        rangeRows.map((row) => ({
          date: row.day.key,
          blockedMins: row.blockedMins,
          items: row.items,
        })),
        failedLayers
      ),
    [rangeRows, failedLayers]
  );
  const visibleLayers = useMemo(
    () =>
      new Set<CalendarLayer>(
        soloLayer ? [soloLayer] : CALENDAR_LAYERS.filter((layer) => !hiddenLayers.has(layer))
      ),
    [soloLayer, hiddenLayers]
  );
  const partial = partialNote(fit);
  // A failed task or job read can leave a day looking empty. The rail must not
  // call such a day free; it was not read.
  const railNotRead = failedLayers.length > 0;
  const dayVisibleInside = dayRow
    ? dayRow.lens.items.filter((item) => visibleLayers.has(item.layer))
    : [];
  const dayVisibleOutside = dayRow
    ? dayRow.lens.outsideItems.filter((item) => visibleLayers.has(item.layer))
    : [];
  function toggleLayer(layer: CalendarLayer) {
    if (soloLayer) {
      setSoloLayer(layer);
      return;
    }
    setHiddenLayers((current) => {
      const next = new Set(current);
      if (next.has(layer)) next.delete(layer);
      else next.add(layer);
      return next;
    });
  }

  function showAllLayers() {
    setSoloLayer(null);
    setHiddenLayers(new Set());
  }

  function toggleSolo() {
    setSoloLayer(
      soloLayer ? null : (CALENDAR_LAYERS.find((layer) => !hiddenLayers.has(layer)) ?? 'tasks')
    );
  }

  function openDay(key: string) {
    setAnchorKey(key);
    setFocusedDayKey(key);
    setView('day');
    emitWalkthroughAction('calendar-day');
  }

  function openEntry(key?: string) {
    setEntryDayKey(key ?? (view === 'month' ? focusedDayKey : anchorKey));
    setEntryOpen(true);
  }

  function go(direction: -1 | 1) {
    setAnchorKey(dateKey(shiftView(view, anchor, direction)));
  }

  function goToday() {
    setAnchorKey(dateKey(new Date()));
  }

  function onCalendarTouchStart(event: React.TouchEvent<HTMLDivElement>) {
    if (event.touches.length !== 1) {
      swipeRef.current = null;
      return;
    }
    const touch = event.touches[0];
    swipeRef.current = beginSwipeLock(touch.clientX, touch.clientY);
  }

  function onCalendarTouchMove(event: React.TouchEvent<HTMLDivElement>) {
    const lock = swipeRef.current;
    if (!lock || event.touches.length !== 1) return;
    const touch = event.touches[0];
    swipeRef.current = updateSwipeLock(lock, touch.clientX, touch.clientY);
  }

  function onCalendarTouchEnd(event: React.TouchEvent<HTMLDivElement>) {
    const lock = swipeRef.current;
    swipeRef.current = null;
    if (!lock) return;
    const touch = event.changedTouches[0];
    const direction = finishCalendarSwipe(lock, touch.clientX, touch.clientY, {
      minDistance: 52,
    });
    if (direction === 'left') setAnchorKey(dateKey(addDays(anchor, 1)));
    else if (direction === 'right') setAnchorKey(dateKey(addDays(anchor, -1)));
  }

  async function linkEventTrip(tripId: string | null): Promise<boolean> {
    if (!selectedItem || !session?.user?.id) return false;
    if (selectedItem.layer === 'external') {
      const result = await authedPatch(`/api/calendar/events/${selectedItem.recordId}`, { tripId });
      if (!result?.verified || !result?.event) return false;
      setEvents((current) => current.map((event) =>
        event.id === selectedItem.recordId ? { ...event, trip_id: tripId } : event));
      return true;
    }
    if (selectedItem.layer === 'meetings') {
      const record = meetings.find((meeting) => meeting.id === selectedItem.recordId);
      if (!record?.updated_at) return false;
      const result = await authedPatch(`/api/meetings/${selectedItem.recordId}`, {
        expectedUpdatedAt: record.updated_at,
        tripId,
      });
      if (!result?.verified || !result?.meeting) return false;
      const saved = result.meeting as CalendarLensMeeting;
      setMeetings((current) => current.map((meeting) =>
        meeting.id === selectedItem.recordId ? { ...meeting, ...saved } : meeting));
      return true;
    }
    return false;
  }

  async function addTask(overrides?: CaptureCommitOverrides): Promise<string | null> {
    if (!session?.user?.id) {
      setCaptureError('Sign in to add a task.');
      return null;
    }
    const userId = session.user.id;
    const originalInput = (overrides?.originalInput ?? captureText).trim();
    if (!originalInput) {
      setCaptureError('Give the task a name');
      return null;
    }
    const text = overrides?.text?.trim() || originalInput;
    const mins = overrides?.estimateMins ?? parseMins(captureTime || '0m') ?? 0;
    const requestedSurfaceDate =
      overrides?.surfaceDate !== undefined
        ? overrides.surfaceDate
        : showReminderField && captureSurfaceDate.length > 0
          ? captureSurfaceDate
          : null;
    const cleanDate = (value: string | null | undefined) => {
      const trimmed = value?.trim();
      return trimmed ? trimmed : null;
    };
    const surfaceDate = overrides?.timeRole === 'conditional' ? null : cleanDate(requestedSurfaceDate);
    const dueDate = overrides?.timeRole === 'conditional' ? null : cleanDate(overrides?.dueDate);
    const intended = overrides?.timeRole === 'conditional' ? null : overrides?.intendedTime ?? null;
    const jobId = overrides?.jobId ?? captureJobId ?? null;
    const locationText = overrides?.locationText ?? (captureLocation.trim() || null);
    const id = overrides?.idempotencyTaskId ?? (
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `capture-${Date.now()}-${Math.random().toString(36).slice(2)}`
    );

    const dependencyFields = normalizeDependencyCondition({
      depends_on_task_id: overrides?.dependsOnTaskId ?? null,
      time_role: overrides?.timeRole ?? null,
      trigger_condition: overrides?.triggerCondition ?? null,
    });
    // Local first: save the row and its sync operation on this device, show it
    // at once, then replay the same stable-id upsert behind the screen.
    const nowIso = new Date().toISOString();
    const lensTask: CalendarLensTask = {
      id,
      text,
      surface_date: surfaceDate,
      due_date: dueDate,
      intended_time: intended,
      estimate_mins: Math.max(0, mins),
      status: 'pending',
      time_role: dependencyFields.time_role ?? null,
      job_id: jobId,
      location_text: locationText,
      order_index: 0,
      logged_mins: 0,
      due_today: false,
      requires_visit: null,
      drive_mins_to_next: 0,
    };
    try {
      localUpsertTask(
        userId,
        {
          ...lensTask,
          source: 'came_up',
          created_at: nowIso,
          started_at: null,
          lat: captureLocationCoords?.lat ?? null,
          lng: captureLocationCoords?.lng ?? null,
          route_polyline: null,
          info: '',
          original_input: originalInput,
          trigger_condition: dependencyFields.trigger_condition ?? null,
          depends_on_task_id: dependencyFields.depends_on_task_id ?? null,
        } as unknown as Task,
        overrides?.idempotencyTaskId,
        {
          id,
          text,
          estimate_mins: Math.max(0, mins),
          source: 'came_up',
          order_index: 0,
          surface_date: surfaceDate,
          due_date: dueDate,
          intended_time: intended,
          location_text: locationText,
          lat: captureLocationCoords?.lat ?? null,
          lng: captureLocationCoords?.lng ?? null,
          original_input: originalInput,
          time_role: dependencyFields.time_role ?? null,
          trigger_condition: dependencyFields.trigger_condition ?? null,
          depends_on_task_id: dependencyFields.depends_on_task_id ?? null,
        }
      );
      void flushSyncQueue(userId);
    } catch (storageError) {
      console.error('[Calendar] could not save captured task locally', storageError);
      setCaptureError('Could not save this task on this device. Check device storage and try again.');
      return null;
    }
    localTasksRef.current = [
      ...localTasksRef.current.filter((task) => task.id !== lensTask.id),
      lensTask,
    ];
    setTasks((current) => [
      ...current.filter((task) => task.id !== lensTask.id),
      lensTask,
    ]);
    if (!overrides?.preserveCaptureState) closeCapture();
    return lensTask.id;
  }

  /** Drag or keyboard move: save one meeting at a new time on its own day. */
  async function moveMeeting(item: CalendarLensItem, startMins: number) {
    if (movingRef.current) return;
    const meeting = meetings.find((row) => row.id === item.recordId);
    if (!meeting?.start_time || !meeting.updated_at) {
      setMoveNotice({
        status: 'error',
        title: item.title,
        from: item.startAt,
        to: item.startAt,
        meetingId: item.recordId,
        message: 'The meeting could not be moved. Reload the calendar and try again.',
      });
      return;
    }

    const from = new Date(meeting.start_time);
    const to = new Date(
      from.getFullYear(),
      from.getMonth(),
      from.getDate(),
      0,
      startMins
    );
    if (to.getTime() === from.getTime()) return;

    const before = meetings;
    movingRef.current = true;
    setMeetings((current) =>
      current.map((row) =>
        row.id === meeting.id ? { ...row, start_time: to.toISOString() } : row
      )
    );
    setMoveNotice({ status: 'saving', title: meeting.text, from, to, meetingId: meeting.id });

    try {
      const result = await authedPatch(`/api/meetings/${meeting.id}`, {
        startTime: to.toISOString(),
        expectedUpdatedAt: meeting.updated_at,
      });
      if (!result?.verified || !result?.meeting) {
        setMeetings(before);
        setMoveNotice({
          status: 'error',
          title: meeting.text,
          from,
          to,
          meetingId: meeting.id,
          message:
            result?.error ??
            `The move did not save. The meeting stayed at ${clockLabel(from)}.`,
        });
        return;
      }
      const saved = result.meeting as CalendarLensMeeting;
      setMeetings((current) =>
        current.map((row) => (row.id === meeting.id ? saved : row))
      );
      setMoveNotice({
        status: 'saved',
        title: saved.text || meeting.text,
        from,
        to,
        meetingId: meeting.id,
        updatedAt: saved.updated_at ?? meeting.updated_at,
      });
    } catch (saveError) {
      console.error('[Calendar] move failed', saveError);
      setMeetings(before);
      setMoveNotice({
        status: 'error',
        title: meeting.text,
        from,
        to,
        meetingId: meeting.id,
        message: `The move did not save. The meeting stayed at ${clockLabel(from)}.`,
      });
    } finally {
      movingRef.current = false;
    }
  }

  async function undoMove() {
    if (!moveNotice || moveNotice.status !== 'saved' || movingRef.current) return;
    if (!moveNotice.updatedAt) return;
    const notice = moveNotice;
    const before = meetings;
    movingRef.current = true;
    setMeetings((current) =>
      current.map((row) =>
        row.id === notice.meetingId
          ? { ...row, start_time: notice.from.toISOString() }
          : row
      )
    );
    setMoveNotice({ ...notice, status: 'undoing' });

    try {
      const result = await authedPatch(`/api/meetings/${notice.meetingId}`, {
        startTime: notice.from.toISOString(),
        expectedUpdatedAt: notice.updatedAt,
      });
      if (!result?.verified || !result?.meeting) {
        setMeetings(before);
        setMoveNotice({
          ...notice,
          message: result?.error ?? 'The undo did not save. The meeting kept its new time.',
        });
        return;
      }
      const saved = result.meeting as CalendarLensMeeting;
      setMeetings((current) =>
        current.map((row) => (row.id === notice.meetingId ? saved : row))
      );
      setMoveNotice({
        status: 'undone',
        title: notice.title,
        from: notice.from,
        to: notice.from,
        meetingId: notice.meetingId,
      });
    } catch (undoError) {
      console.error('[Calendar] undo failed', undoError);
      setMeetings(before);
      setMoveNotice({
        ...notice,
        message: 'The undo did not save. The meeting kept its new time.',
      });
    } finally {
      movingRef.current = false;
    }
  }

  async function updateMeeting(
    meetingId: string,
    body: Record<string, unknown>,
  ): Promise<{ ok: boolean; error?: string }> {
    const result = await authedPatch(`/api/meetings/${meetingId}`, body);
    if (!result?.verified || !result?.meeting) {
      return { ok: false, error: result?.error ?? 'Could not save the meeting. Try again.' };
    }
    const saved = result.meeting as CalendarLensMeeting;
    setMeetings((current) =>
      current.map((row) => (row.id === meetingId ? { ...row, ...saved } : row)),
    );
    return { ok: true };
  }

  async function deleteMeeting(meetingId: string): Promise<{ ok: boolean; error?: string }> {
    const result = await authedSend<{ ok?: boolean; error?: string }>(
      `/api/meetings/${meetingId}`,
      'DELETE',
    );
    if (!result.ok || !result.data?.ok) {
      return { ok: false, error: result.data?.error ?? 'Could not delete the meeting. Try again.' };
    }
    setMeetings((current) => current.filter((row) => row.id !== meetingId));
    if (selectedItem?.layer === 'meetings' && selectedItem.recordId === meetingId) {
      closeDetail();
    }
    return { ok: true };
  }

  function addCreatedMeeting(row: Record<string, unknown>) {
    const id = typeof row.id === 'string' ? row.id : null;
    if (!id) {
      void load();
      setEntryOpen(false);
      return;
    }
    const created: CalendarLensMeeting = {
      id,
      text: String(row.text ?? 'Meeting'),
      start_time: (row.start_time as string | null) ?? null,
      duration_mins: Number(row.duration_mins ?? 60),
      source: (row.source as string | null) ?? 'manual',
      kind: (row.kind as string | null) ?? 'meeting',
      job_id: (row.job_id as string | null) ?? null,
      location_text: (row.location_text as string | null) ?? null,
      notes: (row.notes as string | null) ?? null,
      status: (row.status as string | null) ?? 'scheduled',
      updated_at: (row.updated_at as string | null) ?? new Date().toISOString(),
      people: Array.isArray(row.people) ? (row.people as string[]) : [],
    };
    setMeetings((current) => [...current.filter((meeting) => meeting.id !== id), created]);
    setEntryOpen(false);
    void load();
  }

  function renderRow(item: CalendarLensItem) {
    // Blocks outside the workday carry the only tag that adds information.
    // A marker or a band already says its form in the glance and context.
    const rowTag =
      item.kind === 'marker' && item.nextWork?.isNext
        ? 'NEXT'
        : item.kind === 'block' && item.minutes === 0
          ? 'Not counted'
          : null;
    const body = (
      <>
        <span
          className="calendar-row__marker"
          aria-hidden="true"
          data-state={item.status}
          data-layer={item.layer}
          data-kind={item.kind}
        />
        <span className="ins-object-row__main">
          <span className="ins-object-row__top">
            <span className="ins-object-row__identity">{item.title}</span>
            <span className="ins-object-row__glance">
              {timeLabel(item)}
              {item.kind === 'block' ? ` · ${fmtMins(item.durationMins)}` : ''}
            </span>
          </span>
          <span
            className="ins-object-row__context"
            title={item.nextWork?.why.length ? item.nextWork.why.join(' · ') : undefined}
          >
            {contextLabel(item)}
          </span>
        </span>
        {rowTag ? <span className="calendar-row__tag">{rowTag}</span> : null}
      </>
    );

    // A Dokkit meeting opens the same detail sheet from the day list and from
    // its block in the timeline. Other Dokkit records keep their record link.
    const tag =
      item.origin === 'calendar' || item.layer === 'meetings' ? (
        <button
          key={item.key}
          type="button"
          className="ins-object-row calendar-row"
          data-experience-object="commitment"
          data-commitment-origin={item.origin}
          data-commitment-layer={item.layer}
          data-commitment-kind={item.kind}
          onClick={() => openItem(item)}
        >
          {body}
        </button>
      ) : (
        <Link
          key={item.key}
          href={item.href ?? '/meetings'}
          className="ins-object-row calendar-row"
          data-experience-object="commitment"
          data-commitment-origin={item.origin}
          data-commitment-layer={item.layer}
          data-commitment-kind={item.kind}
        >
          {body}
        </Link>
      );
    return tag;
  }

  if (session && !loadedOnce) {
    return (
      <div className="app-shell calendar-shell" data-loading="true">
        <InstrumentLoadingState label="Loading calendar" variant="panel" rows={6} />
      </div>
    );
  }

  const selectedLabel = dayLabel(anchor);
  const lens = dayRow?.lens;
  const selectedMeeting =
    selectedItem?.layer === 'meetings'
      ? meetings.find((meeting) => meeting.id === selectedItem.recordId) ?? null
      : null;
  const selectedJobName = selectedItem?.jobId
    ? jobs.find((job) => job.id === selectedItem.jobId)?.name ?? null
    : null;
  const dialData: DayDialData | null = dayRow && lens
    ? (() => {
        const day = dayRow.day.date;
        const nowForDial = dayRow.day.isToday
          ? new Date()
          : new Date(
              day.getFullYear(),
              day.getMonth(),
              day.getDate(),
              Math.floor(workStartMins / 60),
              workStartMins % 60,
            );
        const blocks = dayRow.items.filter((item) => item.kind === 'block');
        const markers = dayRow.items.filter((item) => item.kind === 'marker');
        const dialTasks = markers
          .filter((item) => !item.allDay)
          .map((item) => ({
            id: item.recordId,
            title: item.title,
            minutes: Math.max(1, Math.round(item.estimateMins ?? 15)),
            startMs: item.startAt.getTime(),
            endMs: item.startAt.getTime(),
            intendedTime: item.startAt.toTimeString().slice(0, 5),
          }));
        const timed = blocks.filter((item) => !item.allDay);
        return {
          nowMs: nowForDial.getTime(),
          workStart,
          workEnd,
          isWorkDay: lens.windowMins > 0,
          committedMins: lens.blockedMins,
          workdayLeftMins: lens.windowMins,
          taskMins: dialTasks.reduce((sum, task) => sum + task.minutes, 0),
          fixedMins: blocks.reduce((sum, item) => sum + item.minutes, 0),
          travelMins: 0,
          tasks: dialTasks,
          fixedItems: blocks.map((item) => ({
            id: item.key,
            recordId: item.recordId,
            title: item.title,
            timeLabel: item.allDay ? 'All day' : `${clockLabel(item.startAt)}–${clockLabel(item.endAt)}`,
            editable: item.layer === 'meetings' && Boolean(meetings.find((meeting) => meeting.id === item.recordId)?.updated_at),
            allDay: item.allDay,
          })),
          fixedCommitments: timed.map((item) => ({
            id: item.key,
            title: item.title,
            startMs: item.startAt.getTime(),
            endMs: item.endAt.getTime(),
            kind: item.layer === 'meetings' ? 'meeting' : 'calendar',
            recordId: item.recordId,
            href: item.href ?? undefined,
            editable: item.layer === 'meetings' && Boolean(meetings.find((meeting) => meeting.id === item.recordId)?.updated_at),
          })),
          roomCandidates: markers.map((item) => ({
            id: item.recordId,
            title: item.title,
            minutes: Math.max(1, Math.round(item.estimateMins ?? 15)),
          })),
          fixedNote: fit.clashes.length ? 'Overlapping fixed time counts once.' : null,
          travelLabel: null,
          hasRoute: false,
        };
      })()
    : null;
  const ringPercent = lens && lens.windowMins > 0
    ? Math.min(100, Math.round((lens.blockedMins / lens.windowMins) * 100))
    : 0;

  return (
    <div className={`app-shell calendar-shell${isPhoneLandscape ? ' is-phone-landscape' : ''}${selectedItem ? ' has-calendar-detail' : ''}`} data-surface-root="calendar" data-calendar-view={view} data-hop={selectionHop ? 'true' : undefined}>
      <PageHeader
        surface="calendar"
        className="calendar-header"
        eyebrow="Time lens"
        eyebrowClassName="calendar-kicker"
        title="Calendar"
        titleClassName="calendar-title"
        supporting={<p className="calendar-context">{viewLabel(view, anchor)}</p>}
        context={<Link className="calendar-return" href="/">Today</Link>}
        actions={
          <button type="button" className="calendar-new" onClick={() => openEntry()}>
            New
          </button>
        }
      />

      <div className="calendar-toolbar">
        <div className="calendar-views" role="group" aria-label="Calendar view">
          {VIEWS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`calendar-views__button${view === option.value && viewMorphing ? ' is-morphing' : ''}`}
              aria-pressed={view === option.value}
              onClick={() => {
                setView(option.value);
                emitWalkthroughAction('calendar-view');
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
        <InfoTip label="How to move a meeting">
          Drag a Dokkit meeting up or down to move it. On a keyboard, hold Alt and press the up or down arrow. Outlook blocks stay read-only.
        </InfoTip>
        <div className="calendar-nav">
          <button
            type="button"
            className="calendar-nav__step"
            aria-label={`Previous ${view}`}
            onClick={() => go(-1)}
          >
            ‹
          </button>
          <button type="button" className="calendar-nav__today" onClick={goToday}>
            Go to today
          </button>
          <button
            type="button"
            className="calendar-nav__step"
            aria-label={`Next ${view}`}
            onClick={() => go(1)}
          >
            ›
          </button>
        </div>
      </div>

      <LayerBar
        counts={fit.counts}
        unavailable={failedLayers}
        hidden={hiddenLayers}
        soloLayer={soloLayer}
        onToggle={toggleLayer}
        onAll={showAllLayers}
        onSolo={toggleSolo}
      />

      <ClashStrip
        fit={fit}
        view={view}
        visible={visibleLayers}
        onOpen={(clash) => {
          if (view === 'day') {
            const target = clash.items.find((item) => visibleLayers.has(item.layer)) ?? clash.items[0];
            if (target) setSelectedKey(target.key);
            return;
          }
          openDay(clash.date);
        }}
        onRetry={() => void load()}
      />

      {movePresence.show && shownMoveNotice ? (
        <div className={`calendar-move motion-toast${movePresence.closing ? ' is-closing' : ''}`} data-status={shownMoveNotice.status} role="status" aria-live="polite">
          <p>
            {shownMoveNotice.status === 'saving' ? (
              <>
                Moving <strong>{shownMoveNotice.title}</strong> to{' '}
                <strong>{clockLabel(shownMoveNotice.to)}</strong>…
              </>
            ) : null}
            {shownMoveNotice.status === 'saved' ? (
              <>
                Saved. <strong>{shownMoveNotice.title}</strong> moved to{' '}
                <strong>{clockLabel(shownMoveNotice.to)}</strong>.{' '}
                {shownMoveNotice.message ? (
                  <span className="calendar-move__note">{shownMoveNotice.message}</span>
                ) : null}
              </>
            ) : null}
            {shownMoveNotice.status === 'undoing' ? (
              <>
                Moving <strong>{shownMoveNotice.title}</strong> back to{' '}
                <strong>{clockLabel(shownMoveNotice.from)}</strong>…
              </>
            ) : null}
            {shownMoveNotice.status === 'undone' ? (
              <>
                Move undone. <strong>{shownMoveNotice.title}</strong> is back at{' '}
                <strong>{clockLabel(shownMoveNotice.from)}</strong>.
              </>
            ) : null}
            {shownMoveNotice.status === 'error' ? shownMoveNotice.message : null}
          </p>
          {shownMoveNotice.status === 'saved' ? (
            <button type="button" className="calendar-move__button" onClick={() => void undoMove()}>
              Undo
            </button>
          ) : null}
          {shownMoveNotice.status === 'saved' ||
          shownMoveNotice.status === 'undone' ||
          shownMoveNotice.status === 'error' ? (
            <button
              type="button"
              className="calendar-move__button calendar-move__button--quiet"
              aria-label="Dismiss move status"
              onClick={() => setMoveNotice(null)}
            >
              Dismiss
            </button>
          ) : null}
        </div>
      ) : null}

      <nav className="calendar-day-rail" data-hop={selectionHop ? 'true' : undefined} aria-label="Days this week">
        <span className="calendar-day-rail__relay" aria-hidden="true" />
        {rail.map(({ key, date, blockedMins, itemCount }) => {
          const loadText = blockedMins
            ? fmtMins(blockedMins)
            : itemCount
              ? `${itemCount} ${itemCount === 1 ? 'item' : 'items'}`
              : railNotRead
                ? 'Not read'
                : 'Free';
          const spoken = blockedMins
            ? `${loadText} committed`
            : itemCount
              ? `no hours blocked, ${itemCount} ${itemCount === 1 ? 'commitment' : 'commitments'}`
              : railNotRead
                ? 'not read, a layer did not load'
                : 'free';
          return (
            <button
              key={key}
              type="button"
              aria-label={`${dayLabel(date)}, ${spoken}`}
              aria-current={key === anchorKey ? 'date' : undefined}
              onClick={() => openDay(key)}
            >
              <span className="calendar-day-weekday">{shortLabel(date)}</span>
              <span className="calendar-day-number">{date.getDate()}</span>
              <span className="calendar-day-load">{loadText}</span>
            </button>
          );
        })}
      </nav>

      {error ? (
        <button
          type="button"
          className="recalc-error ins-surface-state ins-surface-state--error ins-surface-state--retry"
          onClick={() => load()}
          aria-live="assertive"
          data-state-action="retry"
        >
          {error}
        </button>
      ) : null}

      {view !== 'day' ? (
        <div className="calendar-range-read">
          <p>
            <strong>{fmtMins(fit.blockedMins)}</strong> committed ·{' '}
            {partial ? (
              <>
                {fit.commitmentCount} {fit.commitmentCount === 1 ? 'commitment' : 'commitments'}{' '}
                in the layers that loaded · {partial}
              </>
            ) : (
              <>
                <strong>{fit.commitmentCount}</strong>{' '}
                {fit.commitmentCount === 1 ? 'commitment' : 'commitments'} ·{' '}
                <strong>{fit.clashes.length}</strong>{' '}
                {fit.clashes.length === 1 ? 'clash' : 'clashes'}
              </>
            )}
            {fetching ? <span className="calendar-updating" role="status"> · updating</span> : null}
          </p>
          <p className="calendar-policy">
            Counted once
            <InfoTip label="About the period count">
              Overlapping blocks merge. Hidden layers still count. Outlook rows that mirror a sync event stay out.
            </InfoTip>
          </p>
        </div>
      ) : null}


      <div
        ref={stageRef}
        className={`calendar-stage calendar-stage--${view}`}
        data-calendar-swipe="true"
        onTouchStart={onCalendarTouchStart}
        onTouchMove={onCalendarTouchMove}
        onTouchEnd={onCalendarTouchEnd}
        onTouchCancel={() => {
          swipeRef.current = null;
        }}
      >
        {view === 'day' && dayRow && lens ? (
          <>
            <DayTimeline
              row={dayRow}
              workStartMins={workStartMins}
              workEndMins={workEndMins}
              selectedKey={selectedKey}
              visible={visibleLayers}
              clashKeys={fit.clashKeys}
              onSelect={openItem}
              onMove={moveMeeting}
              onLongPress={(item) => {
                if (teamKindForItem(item)) setQuickItem(item);
              }}
              now={new Date()}
            />

            <section className="calendar-day ins-list-section" aria-label={`Commitments on ${selectedLabel}`}>
              <header className="calendar-day__head">
                <div className="calendar-day__heading">
                  <h2>{selectedLabel}</h2>
                  <PopNumber className="calendar-day-count" value={dayVisibleInside.length} />
                </div>
                {lens ? (
                  <button
                    type="button"
                    className="calendar-day-ring"
                    aria-label={`Open Day ring, ${fmtMins(lens.blockedMins)} committed of ${fmtMins(lens.windowMins)}, ${fmtMins(lens.availableMins)} left`}
                    onClick={() => setRingOpen(true)}
                  >
                    <svg viewBox="0 0 36 36" aria-hidden="true">
                      <circle className="calendar-day-ring__track" cx="18" cy="18" r="14" />
                      <circle
                        className="calendar-day-ring__fill"
                        cx="18"
                        cy="18"
                        r="14"
                        pathLength="100"
                        strokeDasharray={`${ringPercent} 100`}
                      />
                    </svg>
                    <span>{lens.availableMins > 0 ? `${fmtMins(lens.availableMins)} left` : 'Full'}</span>
                  </button>
                ) : null}
                <InfoTip label="About the day count">
                  Overlapping blocks merge. Hidden layers still count. Outlook rows that mirror a sync event stay out.
                </InfoTip>
                <button type="button" className="calendar-day__add" onClick={() => openEntry(anchorKey)}>
                  Add
                </button>
              </header>
              <p className="calendar-read">
                <strong>{fmtMins(lens.blockedMins)}</strong> committed ·{' '}
                <strong>{fmtMins(lens.availableMins)}</strong> left of the {fmtMins(lens.windowMins)} workday
              </p>
              <p className="calendar-fit">
                {partial ? (
                  <>Fit read is partial · {partial}</>
                ) : (
                  <>
                    <strong>{fit.commitmentCount}</strong>{' '}
                    {fit.commitmentCount === 1 ? 'commitment' : 'commitments'} ·{' '}
                    <strong>{fit.clashes.length}</strong>{' '}
                    {fit.clashes.length === 1 ? 'clash' : 'clashes'}
                  </>
                )}
              </p>
              <p className="calendar-origin">
                {lens.providerCount} from Outlook · {lens.meetingCount} Dokkit{' '}
                {lens.meetingCount === 1 ? 'meeting' : 'meetings'}
                {lens.excludedMirrorCount
                  ? ` · ${lens.excludedMirrorCount} Outlook ${lens.excludedMirrorCount === 1 ? 'mirror' : 'mirrors'} excluded`
                  : ''}
              </p>

              {dayVisibleInside.length ? (
                <div className="calendar-list ins-object-list">
                  {dayVisibleInside.map(renderRow)}
                </div>
              ) : (
                <SharedEmptyState
                  className="calendar-empty-state"
                  title="No commitments on this day."
                  description="Add a commitment or pick another day."
                  action={<button type="button" className="btn btn-steel" onClick={() => openEntry(anchorKey)}>Add to this day</button>}
                />
              )}
            </section>
          </>
        ) : null}

        {view === 'week' ? (
          <WeekGrid
            rows={rows}
            workStartMins={workStartMins}
            workEndMins={workEndMins}
            selectedKey={selectedKey}
            visible={visibleLayers}
            clashKeys={fit.clashKeys}
            onSelect={openItem}
            onMove={moveMeeting}
            onLongPress={(item) => {
              if (teamKindForItem(item)) setQuickItem(item);
            }}
            onOpenDay={(day) => openDay(day.key)}
            now={new Date()}
          />
        ) : null}

        {view === 'month' ? (
          <MonthGrid
            rows={rows}
            selectedKey={selectedKey}
            selectedDayKey={focusedDayKey}
            visible={visibleLayers}
            onSelect={openItem}
            onLongPress={(item) => {
              if (teamKindForItem(item)) setQuickItem(item);
            }}
            onSelectDay={(day) => setFocusedDayKey(day.key)}
            onOpenDay={(day) => openDay(day.key)}
            onAddDay={(key) => openEntry(key)}
          />
        ) : null}
      </div>

      {view === 'day' && dayVisibleOutside.length ? (
        <section className="calendar-day ins-list-section" aria-label="Outside the workday">
          <header>
            <h2>Outside the workday</h2>
            <PopNumber className="calendar-day-count" value={dayVisibleOutside.length} />
          </header>
          <p className="calendar-policy">
            Not counted
            <InfoTip label="About outside-workday items">
              Listed for the whole day, but not counted in capacity.
            </InfoTip>
          </p>
          <div className="calendar-list ins-object-list">{dayVisibleOutside.map(renderRow)}</div>
        </section>
      ) : null}

      {isPhoneLandscape && view === 'week' && !selectedItem ? (
        <aside className="calendar-week-side" aria-label="Week summary and day detail" data-testid="calendar-week-side">
          <p className="calendar-week-side__kicker">Day detail</p>
          <h2>{dayRow ? dayLabel(dayRow.day.date) : selectedLabel}</h2>
          <p className="calendar-week-side__summary">
            <strong>{fmtMins(dayRow?.lens.blockedMins ?? 0)}</strong> committed · {dayRow?.items.length ?? 0}{' '}
            {(dayRow?.items.length ?? 0) === 1 ? 'item' : 'items'}
            {(fit.clashes.length ?? 0) > 0 ? ` · ${fit.clashes.length} ${fit.clashes.length === 1 ? 'clash' : 'clashes'} this week` : ''}
          </p>
          <div className="calendar-week-side__days" role="group" aria-label="Select a day">
            {rail.map(({ date, key }) => (
              <button
                key={key}
                type="button"
                aria-pressed={key === anchorKey}
                onClick={() => setAnchorKey(key)}
                aria-label={`Select day ${dayLabel(date)}`}
              >
                <span>{shortLabel(date)}</span>
                <strong>{date.getDate()}</strong>
              </button>
            ))}
          </div>
          {dayRow && dayRow.items.some((item) => visibleLayers.has(item.layer)) ? (
            <div className="calendar-week-side__list">
              {dayRow.items
                .filter((item) => visibleLayers.has(item.layer))
                .sort(sortCalendarList)
                .map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className="calendar-week-side__item"
                    data-layer={item.layer}
                    onClick={() => openItem(item)}
                  >
                    <span>{item.kind === 'block' && !item.allDay ? clockLabel(item.startAt) : item.allDay ? 'All day' : item.kind === 'band' ? 'Job' : 'Task'}</span>
                    {item.title}
                  </button>
                ))}
            </div>
          ) : (
            <p className="calendar-week-side__hint">No commitments.</p>
          )}
        </aside>
      ) : null}

      {selectedItem ? (
        <CalendarDetail
          item={selectedItem}
          userId={session?.user?.id}
          meeting={selectedMeeting}
          jobName={selectedJobName}
          eventTravel={selectedTravel}
          eventTravelTimeZone={detailTravelData?.timeZone}
          sameDayStopCount={detailTravelData?.events.length ?? 0}
          onLinkTrip={linkEventTrip}
          onUpdateMeeting={updateMeeting}
          onDeleteMeeting={deleteMeeting}
          onClose={closeDetail}
        />
      ) : null}

      {ringOpen && dayRow && dialData ? (
        <DayDial
          open={ringOpen}
          onClose={() => setRingOpen(false)}
          data={dialData}
          weekdayLabel={dayRow.day.date.toLocaleDateString('en-GB', { weekday: 'long' })}
          dateOnlyLabel={dayRow.day.date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
          onOpenTask={(taskId) => {
            const item = dayRow.items.find((row) => row.recordId === taskId);
            if (item) {
              setRingOpen(false);
              openItem(item);
            }
          }}
          onOpenSegment={(segment) => {
            if (!segment.recordId) return;
            const item = dayRow.items.find((row) => row.recordId === segment.recordId);
            if (item) {
              setRingOpen(false);
              openItem(item);
            }
          }}
          onAddWork={() => {
            setRingOpen(false);
            openEntry(dayRow.day.key);
          }}
        />
      ) : null}

      <CalendarEntrySheet
        open={entryOpen}
        dayKey={entryDayKey}
        dayItems={rows.flatMap((row) => row.items.filter((item) => row.day.key === entryDayKey))}
        jobs={jobs.map((job) => ({ id: job.id, name: job.name }))}
        onClose={() => setEntryOpen(false)}
        onCreated={addCreatedMeeting}
        onChooseTask={(key) => {
          setEntryOpen(false);
          setCaptureSurfaceDate(key);
          setShowReminderField(true);
          setCaptureError('');
          setCaptureOpen(true);
        }}
      />

      {quickItem && typeof document !== 'undefined' ? (
        <QuickActions
          title={quickItem.title}
          eyebrow="CALENDAR QUICK ACTIONS"
          actions={[
            ...(quickItem.href
              ? [
                  {
                    label: openLabelForItem(quickItem),
                    href: quickItem.href,
                    primary: true,
                    testId: 'quick-action-open-calendar-item',
                  },
                ]
              : []),
            ...(canGiveTeamWork && teamKindForItem(quickItem)
              ? [
                  {
                    label: teamActionLabel(teamKindForItem(quickItem)!),
                    testId: 'quick-action-team',
                    onSelect: () => {
                      const current = quickItem;
                      setQuickItem(null);
                      setTeamItem(current);
                    },
                  },
                ]
              : []),
          ]}
          onClose={() => setQuickItem(null)}
        />
      ) : null}

      {teamItem && teamKindForItem(teamItem) && typeof document !== 'undefined' ? (
        <TeamActionSheet
          item={{
            kind: teamKindForItem(teamItem)!,
            id: teamItem.recordId,
            title: teamItem.title,
            estimateMins: teamItem.estimateMins,
          }}
          onClose={() => setTeamItem(null)}
        />
      ) : null}

      {captureOpen ? (
        <CaptureSheet
          taskText={captureText}
          setTaskText={setCaptureText}
          taskTime={captureTime}
          setTaskTime={setCaptureTime}
          captureSuggestion={null}
          captureLocationSuggestion={null}
          captureLocationMemorySuggestion={null}
          captureJobSuggestion={null}
          captureContext={null}
          locationFieldVisible={false}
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
          jobs={jobs.map((job) => ({
            id: job.id,
            name: job.name,
            client: job.client ?? null,
            location_text: job.location_text ?? null,
            lat: null,
            lng: null,
            created_at: '',
            scheduled_date: job.scheduled_date ?? null,
          }))}
          captureJobId={captureJobId}
          setCaptureJobId={setCaptureJobId}
          thought={null}
          intendedTime=""
          locationResolution={null}
          declinedResolution={false}
          onConfirmResolution={() => {}}
          onDeclineResolution={() => {}}
          error={captureError}
          onClose={closeCapture}
          userId={session?.user?.id ?? null}
          addTaskWithOverrides={async (overrides: CaptureCommitOverrides) => await addTask(overrides)}
          supportsCaptureUpdates={false}
          graphTasks={tasks.map((task) => ({
            id: task.id,
            text: task.text,
            status: task.status ?? 'pending',
            jobId: task.job_id ?? null,
            surfaceDate: task.surface_date,
            dueDate: task.due_date ?? null,
          }))}
          dockMeetings={meetings.map((meeting) => ({
            id: meeting.id,
            text: meeting.text,
            startAt: meeting.start_time,
          }))}
        />
      ) : null}
    </div>
  );
}
