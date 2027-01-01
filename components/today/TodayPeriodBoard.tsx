'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import type { TodayFigureMarksProps, TodayTaskRowModel } from '@/components/today/TodayFigureMarks';
import { DAY_SEGMENTS, type DayObjectCommitment } from '@/lib/today/dayObject';
import { commitmentDurationMins, commitmentMinute, deriveDayObjectSegments, inferredDayPartMinute, isDayAnchorWorkRow, taskMinute } from '@/lib/today/dayObject';
import { fmtClock, fmtMins, fmtShortHourRange, localDateStr } from '@/lib/timeFormat';
import type { LiveDayPlan } from '@/lib/thinking/v3/liveDay';
import type { NextOrderActionResult, NextWorkProjection } from '@/lib/nextTaskRules';
import { isWaitingForTrigger, isPushedTaskWaiting, type Task } from '@/lib/taskTypes';
import { deriveTodayCommitmentTransitions } from '@/lib/today/todayCommitmentTransitions';
import { commitmentKindLabel } from '@/lib/commitments/project';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import { useVisibleInterval } from '@/hooks/useVisibleInterval';
import SheetDismiss from '@/components/instrument/nav/SheetDismiss';
import InfoTip from '@/components/InfoTip';
import QuickActions from '@/components/QuickActions';
import DesktopContextMenu from '@/components/DesktopContextMenu';
import VirtualList from '@/components/VirtualList';
import TeamActionSheet from '@/components/teams/TeamActionSheet';
import { useTeamsNav } from '@/components/teams/TeamNavProvider';
import { LONG_PRESS_MS, resolveSwipe } from '@/lib/gestures/swipe';
import { formatEventTravelLabel, type EventTravelSummary } from '@/lib/mobility/eventTravel';
import { buildGoogleMapsDirectionsUrl } from '@/lib/travel/driveLegs';
import { MagneticButton, PopNumber, RollingLabel, StateSwap, TimerStateIcon, useMotionDismiss, useMotionOriginStyle, useVelocityTilt } from '@/lib/ui/motion';

type Props = {
  taskLoadError: string | null;
  overloaded?: boolean;
  outsideWorkHours?: boolean;
  isDesktop: boolean;
  landscape?: boolean;
  rowProps: TodayFigureMarksProps & {
    driveFromBaseMins: number;
    baseDriveKnown: boolean;
    verifiedRouteLegIds: string[];
    onComplete: (id: string) => void;
    onStart: (id: string) => void;
    onStop: (id: string) => void;
    onOpenDetails: (id: string) => void;
    geoAware: boolean;
    originLabel: string;
    returnLabel: string | null;
    locatedInOrder: Task[];
    onToggleSubtaskDone: (...args: any[]) => void;
    onSaveInfo: (...args: any[]) => void;
    onAcceptPushed?: (taskId: string) => void | Promise<void>;
    onDeclinePushed?: (taskId: string) => void | Promise<void>;
  };
  focusTaskId?: string | null;
  commitments?: DayObjectCommitment[];
  eventTravel?: Record<string, EventTravelSummary>;
  eventTravelTimeZone?: string | null;
  liveDayPlan?: LiveDayPlan;
  nextWork?: NextWorkProjection | null;
  taskWaits?: Record<string, import('@/lib/intelligence/waitingOn').TaskWaitStatus>;
  onNotThisOne?: (taskId: string) => Promise<NextOrderActionResult>;
  onMoveTaskRank?: (taskId: string, direction: 'earlier' | 'later') => Promise<NextOrderActionResult>;
  onMoveTaskPeriod?: (taskId: string, period: PeriodId) => Promise<boolean>;
  onEditCommitment?: (meetingId: string) => void;
  onCapture?: (origin: { x: number; y: number }) => void;
  captureOpen?: boolean;
  isLoading?: boolean;
  onCarry: (id: string) => void;
  onDismissMetadata: (id: string, field: 'time' | 'location' | 'job') => void;
};

type PeriodId = 'morning' | 'midday' | 'afternoon' | 'evening';
type Period = {
  id: PeriodId;
  label: string;
  range: readonly [number, number];
  rows: TodayTaskRowModel[];
  commitments: DayObjectCommitment[];
  loadMins: number;
};
type PeriodEntry =
  | { kind: 'commitment'; id: string; minute: number; item: DayObjectCommitment }
  | { kind: 'task'; id: string; minute: number; row: TodayTaskRowModel };

const PERIODS: { id: PeriodId; label: string; range: readonly [number, number] }[] = DAY_SEGMENTS
  .filter((segment) => segment.id !== 'overnight')
  .map((segment) => ({ id: segment.id as PeriodId, label: segment.label, range: segment.range }));
const rangeLabel = (range: readonly [number, number]) => fmtShortHourRange(range[0], range[1]);

const itemCount = (period: Period) => period.rows.length + period.commitments.length;
const periodLoadPct = (period: Period) => Math.max(0, Math.min(100, Math.round((period.loadMins / Math.max(1, period.range[1] - period.range[0])) * 100)));
const periodLoadLabel = (period: Period) => {
  const count = itemCount(period);
  if (!count) return 'Open';
  if (period.loadMins <= 60) return 'Light';
  if (period.loadMins <= 180) return 'Steady';
  return 'Busy';
};
const clockLabel = (value: string, timeLabel?: string) => {
  if (timeLabel === 'Flexible' || timeLabel === 'All day' || timeLabel === 'Time unresolved' || timeLabel === 'No fixed time' || timeLabel === 'No time') return timeLabel;
  if (timeLabel && /^([01]\d|2[0-3]):[0-5]\d$/.test(timeLabel)) return fmtClock(timeLabel);
  const date = new Date(value);
  return fmtClock(`${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`);
};

export function TodayPeriodBoard({ taskLoadError, overloaded = false, outsideWorkHours = false, isDesktop, landscape = false, rowProps, commitments = [], eventTravel = {}, eventTravelTimeZone = null, liveDayPlan, nextWork, taskWaits = {}, onNotThisOne, onMoveTaskRank, onMoveTaskPeriod, onEditCommitment, onCapture, captureOpen = false, isLoading = false, onCarry, onDismissMetadata, focusTaskId = null }: Props) {
  const viewedDate = localDateStr(new Date());
  const belongsOnViewedDay = (row: TodayTaskRowModel) => !row.task.surface_date || row.task.surface_date.slice(0, 10) <= viewedDate;
  const allDayWorkRows = useMemo(() => rowProps.rows.filter((row) => belongsOnViewedDay(row) && isDayAnchorWorkRow(row)), [rowProps.rows, viewedDate]);
  const dayRows = useMemo(() => rowProps.rows.filter((row) => belongsOnViewedDay(row) && !isDayAnchorWorkRow(row)), [rowProps.rows, viewedDate]);
  const segments = useMemo(() => deriveDayObjectSegments(dayRows, commitments, rowProps.driveFromBaseMins, liveDayPlan, viewedDate), [dayRows, commitments, rowProps.driveFromBaseMins, liveDayPlan, viewedDate]);
  const transitions = useMemo(() => deriveTodayCommitmentTransitions({
    rows: dayRows,
    commitments,
    locatedInOrder: rowProps.locatedInOrder,
    geoAware: rowProps.geoAware,
    driveFromBaseMins: rowProps.driveFromBaseMins,
    baseDriveKnown: rowProps.baseDriveKnown,
    verifiedRouteLegIds: rowProps.verifiedRouteLegIds,
    // Today has no single authoritative workday opening boundary. Do not
    // treat midnight or a guessed work start as available travel time.
    dayStartMins: null,
    viewedDate,
    liveDayPlan,
  }), [dayRows, commitments, rowProps.locatedInOrder, rowProps.geoAware, rowProps.driveFromBaseMins, rowProps.baseDriveKnown, rowProps.verifiedRouteLegIds, viewedDate, liveDayPlan]);
  const transitionByTarget = new Map(transitions.map((transition) => [transition.to.id, transition]));
  const arrivalLabel = (id: string, hasPlace: boolean) => {
    const transition = transitionByTarget.get(id);
    if (!transition || transition.status === 'clear') return null;
    if (transition.status === 'conflict') return 'Arrival conflict';
    if (transition.status === 'tight') return 'Tight arrival';
    if (transition.evidence.status === 'unknown') return hasPlace ? 'Route unverified' : null;
    return hasPlace ? 'Arrival window unknown' : null;
  };
  const byId = new Map(segments.map(segment => [segment.id, segment]));
  const periods: Period[] = PERIODS.map(period => {
    const source = byId.get(period.id);
    const overnight = period.id === 'morning' ? byId.get('overnight') : undefined;
    return {
      ...period,
      rows: [...(overnight?.rows ?? []), ...(source?.rows ?? [])],
      commitments: [...(overnight?.commitments ?? []), ...(source?.commitments ?? [])],
      loadMins: (overnight?.loadMins ?? 0) + (source?.loadMins ?? 0),
    };
  });
  const futureDueRows = byId.get('future_due')?.rows ?? [];
  const placementSegments = segments.filter(segment => segment.range[0] === segment.range[1] && segment.id !== 'future_due');
  const placementItemCount = placementSegments.reduce((n, segment) => n + segment.rows.length + segment.commitments.length, 0);
  const allDayCommitments = commitments.filter(item => item.all_day && localDateStr(new Date(item.start_at)) === viewedDate);
  const dayItemCount = periods.reduce((sum, period) => sum + itemCount(period), 0) + allDayCommitments.length + allDayWorkRows.length + placementItemCount + futureDueRows.length;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sheetOriginEl, setSheetOriginEl] = useState<HTMLElement | null>(null);
  const [contextMenu, setContextMenu] = useState<{ taskId: string; x: number; y: number } | null>(null);
  const [sheetStatus, setSheetStatus] = useState('');
  const [dragTaskId, setDragTaskId] = useState<string | null>(null);
  const [dragPeriodId, setDragPeriodId] = useState<PeriodId | null>(null);
  const [dropStatus, setDropStatus] = useState('');
  const [settledTaskId, setSettledTaskId] = useState<string | null>(null);
  const [failedTaskId, setFailedTaskId] = useState<string | null>(null);
  const [quickTaskId, setQuickTaskId] = useState<string | null>(null);
  const [teamTask, setTeamTask] = useState<Task | null>(null);
  const [acceptingTaskId, setAcceptingTaskId] = useState<string | null>(null);
  const [decliningTaskId, setDecliningTaskId] = useState<string | null>(null);
  const acceptPushedTask = async (taskId: string) => {
    if (acceptingTaskId) return;
    setAcceptingTaskId(taskId);
    try {
      await rowProps.onAcceptPushed?.(taskId);
    } finally {
      setAcceptingTaskId((current) => (current === taskId ? null : current));
    }
  };
  const declinePushedTask = async (taskId: string) => {
    if (decliningTaskId) return;
    setDecliningTaskId(taskId);
    try {
      await rowProps.onDeclinePushed?.(taskId);
    } finally {
      setDecliningTaskId((current) => (current === taskId ? null : current));
    }
  };
  const newFlag = (task: Task) =>
    isPushedTaskWaiting(task) ? <span className="today-period-board__new-flag">NEW</span> : null;
  const waitingFlag = (task: Task) =>
    isPushedTaskWaiting(task) ? <span className="today-period-board__waiting-flag">Waiting for accept</span> : null;
  const waitingForLabel = (task: Task) => {
    const waitStatus = taskWaits[task.id];
    if (waitStatus?.open) return `Waiting on ${waitStatus.open.waitingOn}`;
    if (!isWaitingForTrigger(task)) {
      return waitStatus?.closed ? `Wait: ${waitStatus.closed.reasonLine}` : null;
    }
    const blocker = task.depends_on_task_id
      ? rowProps.rows.find((candidate) => candidate.task.id === task.depends_on_task_id)?.task.text.trim()
      : null;
    if (blocker) return `Waiting for ${blocker}`;
    return task.trigger_condition?.trim() ? `Waiting for: ${task.trigger_condition.trim()}` : 'Waiting for a trigger';
  };
  const acceptPushedButton = (task: Task) =>
    isPushedTaskWaiting(task) ? (
      <button
        type="button"
        className="today-period-board__accept-button"
        data-testid="today-accept-pushed-task"
        aria-label={`Accept task: ${task.text}`}
        disabled={acceptingTaskId === task.id}
        onClick={() => void acceptPushedTask(task.id)}
      >
        {acceptingTaskId === task.id ? 'Accepting…' : 'Accept'}
      </button>
    ) : null;
  const { managedTeams } = useTeamsNav();
  const canGiveTeamWork = managedTeams.length > 0;
  const quickGestureRef = useRef<{
    taskId: string;
    pointerId: number;
    startX: number;
    startY: number;
    longPressed: boolean;
  } | null>(null);
  const quickHoldTimerRef = useRef<number | null>(null);
  const quickSuppressClickRef = useRef<string | null>(null);
  const clearQuickHold = () => {
    if (quickHoldTimerRef.current !== null) {
      window.clearTimeout(quickHoldTimerRef.current);
      quickHoldTimerRef.current = null;
    }
  };
  useEffect(() => clearQuickHold, []);
  const onTaskPointerDown = (event: React.PointerEvent<HTMLButtonElement>, taskId: string) => {
    if (event.button !== 0) return;
    clearQuickHold();
    quickGestureRef.current = {
      taskId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      longPressed: false,
    };
    quickHoldTimerRef.current = window.setTimeout(() => {
      const gesture = quickGestureRef.current;
      if (!gesture || gesture.taskId !== taskId) return;
      gesture.longPressed = true;
      quickSuppressClickRef.current = taskId;
      setQuickTaskId(taskId);
      quickHoldTimerRef.current = null;
    }, LONG_PRESS_MS);
  };
  const onTaskPointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const gesture = quickGestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId || gesture.longPressed) return;
    if (Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) > 10) {
      // Moving cancels the hold, but keeps the gesture so a horizontal swipe
      // can still open quick actions on pointer up.
      clearQuickHold();
    }
  };
  const onTaskPointerUp = (event: React.PointerEvent<HTMLButtonElement>) => {
    const gesture = quickGestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    clearQuickHold();
    quickGestureRef.current = null;
    if (gesture.longPressed) return;
    const direction = resolveSwipe(event.clientX - gesture.startX, event.clientY - gesture.startY, {
      minDistance: 56,
    });
    if (direction !== 'left' && direction !== 'right') return;
    quickSuppressClickRef.current = gesture.taskId;
    setQuickTaskId(gesture.taskId);
    window.setTimeout(() => {
      if (quickSuppressClickRef.current === gesture.taskId) quickSuppressClickRef.current = null;
    }, 400);
  };
  const onTaskPointerCancel = () => {
    clearQuickHold();
    quickGestureRef.current = null;
  };
  const taskGestureProps = (taskId: string) => ({
    onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => onTaskPointerDown(event, taskId),
    onPointerMove: onTaskPointerMove,
    onPointerUp: onTaskPointerUp,
    onPointerCancel: onTaskPointerCancel,
    onContextMenu: (event: React.MouseEvent) => {
      event.preventDefault();
      if (!isDesktop) return;
      setContextMenu({ taskId, x: event.clientX, y: event.clientY });
    },
  });
  // The ledger marks the period the clock is inside, so the rail shows where
  // now sits. Set after mount (not during render) to keep hydration stable.
  const [nowMinute, setNowMinute] = useState<number | null>(null);
  const readClock = useCallback(() => {
    const current = new Date();
    setNowMinute(current.getHours() * 60 + current.getMinutes());
  }, []);
  useEffect(() => { readClock(); }, [readClock]);
  useVisibleInterval(readClock, 60_000);
  const activePeriodId = nowMinute == null
    ? null
    : PERIODS.find((period) => nowMinute >= period.range[0] && nowMinute < period.range[1])?.id ?? null;
  const dropStartedRef = useRef(false);
  const startTaskDrag = (event: React.DragEvent<HTMLButtonElement>, taskId: string) => {
    if (!isDesktop || !onMoveTaskPeriod) { event.preventDefault(); return; }
    dropStartedRef.current = false;
    setFailedTaskId(null);
    setDragTaskId(taskId);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-dokkit-task', taskId);
    event.dataTransfer.setData('text/plain', taskId);
  };
  const clearTaskDrag = () => { setDragTaskId(null); setDragPeriodId(null); };
  const endTaskDrag = () => {
    if (dragTaskId && !dropStartedRef.current) {
      setFailedTaskId(dragTaskId);
      window.setTimeout(() => setFailedTaskId((current) => current === dragTaskId ? null : current), 520);
    }
    clearTaskDrag();
  };
  const acceptPeriodDrop = (event: React.DragEvent<HTMLElement>, periodId: PeriodId) => {
    const taskId = dragTaskId || event.dataTransfer.getData('application/x-dokkit-task');
    if (!isDesktop || !taskId || !rowProps.rows.some((row) => row.task.id === taskId) || !onMoveTaskPeriod) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDragPeriodId((current) => current === periodId ? current : periodId);
  };
  const commitPeriodDrop = async (event: React.DragEvent<HTMLElement>, periodId: PeriodId) => {
    const taskId = dragTaskId || event.dataTransfer.getData('application/x-dokkit-task');
    if (!isDesktop || !taskId || !rowProps.rows.some((row) => row.task.id === taskId) || !onMoveTaskPeriod) {
      clearTaskDrag();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    dropStartedRef.current = true;
    setDropStatus('Moving task to ' + PERIODS.find((period) => period.id === periodId)?.label + '…');
    let saved = false;
    try {
      saved = await onMoveTaskPeriod(taskId, periodId);
    } catch (error) {
      console.error('Could not move task to the selected period:', error);
    }
    if (saved) {
      setFailedTaskId(null);
      setSettledTaskId(taskId);
      window.setTimeout(() => setSettledTaskId((current) => current === taskId ? null : current), 650);
    }
    if (!saved) {
      setFailedTaskId(taskId);
      window.setTimeout(() => setFailedTaskId((current) => current === taskId ? null : current), 520);
    }
    setDropStatus(saved
      ? 'Task placed in ' + PERIODS.find((period) => period.id === periodId)?.label
      : 'Could not move that task. Its previous placement was kept.');
    clearTaskDrag();
  };
  const keyboardMoveTask = (event: React.KeyboardEvent<HTMLButtonElement>, taskId: string) => {
    if (!isDesktop || !onMoveTaskPeriod || !event.altKey || !['1', '2', '3', '4'].includes(event.key)) return;
    event.preventDefault();
    const period = PERIODS[Number(event.key) - 1];
    void onMoveTaskPeriod(taskId, period.id).then((saved) => setDropStatus(saved
      ? 'Task placed in ' + period.label
      : 'Could not move that task. Its previous placement was kept.'));
  };
  const actionLockRef = useRef(false);
  const captureLockRef = useRef(false);
  const sheetDismiss = useMotionDismiss(() => {
    setSelectedId(null);
    setSheetStatus('');
  }, 150);
  const closeSheet = sheetDismiss.close;
  const sheetClosing = sheetDismiss.closing;
  const sheetOriginStyle = useMotionOriginStyle(null, sheetOriginEl);
  const actionDialogRef = useDialogA11y<HTMLElement>(() => closeSheet());
  const setSheetRef = useCallback(
    (node: HTMLElement | null) => {
      actionDialogRef(node);
      setSheetOriginEl(node);
    },
    [actionDialogRef]
  );
  useEffect(() => { actionLockRef.current = false; }, [selectedId]);
  const tiltRef = useVelocityTilt<HTMLElement>();
  const selected = rowProps.rows.find(row => row.task.id === selectedId) ?? null;
  const contextRow = contextMenu ? rowProps.rows.find(row => row.task.id === contextMenu.taskId) ?? null : null;
  const quickTask = quickTaskId ? rowProps.rows.find(row => row.task.id === quickTaskId)?.task ?? null : null;
  const taskDuration = (row: TodayTaskRowModel) => {
    // Length, estimate and duration are one time fact: the entered estimate,
    // after logged time. The planner's blended duration is a capacity input,
    // not the task's duration. When no estimate is set, show nothing.
    const mins = row.remainingForThis;
    if (!Number.isFinite(mins) || mins <= 0) {
      if (isWaitingForTrigger(row.task)) return 'When possible';
      return row.task.estimate_mins > 0 ? fmtMins(0) : '';
    }
    return fmtMins(mins);
  };
  const TIME_PLACEHOLDER = /^(Estimate unknown|Length unknown|Travel unknown|Duration unknown)$/i;
  const cleanTimeLabel = (label: string | null | undefined) => {
    const value = (label ?? '').trim();
    if (!value || TIME_PLACEHOLDER.test(value) || /length unknown/i.test(value)) return '';
    return value;
  };
  const visibleEvidenceWindow = (evidence: { windowLabel?: string | null } | null | undefined) =>
    cleanTimeLabel(evidence?.windowLabel);
  const visibleEvidenceWhy = (evidence: { why?: string[] } | null | undefined) =>
    (evidence?.why ?? []).filter((item) => cleanTimeLabel(item) !== '' && !/^Stored estimate\b/i.test(item));
  const taskTimeLabel = (row: TodayTaskRowModel) => {
    const priorDayTime = Boolean(row.task.surface_date && row.task.surface_date.slice(0, 10) < viewedDate);
    if (!priorDayTime && row.task.intended_time && taskMinute(row.task.intended_time) != null) return fmtClock(row.task.intended_time);
    const projectedStart = liveDayPlan?.byId[row.task.id]?.projectedStartMs;
    return projectedStart != null && liveDayPlan?.byId[row.task.id]?.inWindow
      ? '≈ ' + fmtClock(new Date(projectedStart).toTimeString().slice(0, 5))
      : null;
  };
  const openTask = (id: string) => {
    if (quickSuppressClickRef.current === id) {
      quickSuppressClickRef.current = null;
      return;
    }
    sheetDismiss.cancel();
    actionLockRef.current = false;
    setSheetStatus('');
    // In landscape the selected task opens in the right-hand pane instead of
    // the bottom action sheet.
    if (landscape) {
      rowProps.onOpenDetails(id);
      return;
    }
    setSelectedId(id);
  };
  const quickRowActions = (task: Task) => {
    if (!isDesktop) return null;
    const done = task.status === 'done';
    const active = task.status === 'active';
    const row = rowProps.rows.find((item) => item.task.id === task.id);
    return (
      <div className="today-period-board__quick-actions" data-testid={`task-quick-actions-${task.id}`}>
        <button
          type="button"
          className="today-period-board__quick-check"
          data-action="complete"
          data-testid="task-quick-complete"
          aria-label={done ? `Task complete: ${task.text}` : `Complete task: ${task.text}`}
          title={done ? 'Completed' : 'Complete task'}
          disabled={done}
          onClick={(event) => {
            event.stopPropagation();
            if (!done) void rowProps.onComplete(task.id);
          }}
        >
          <span aria-hidden="true">✓</span>
        </button>
        {!done && (active || (task.estimate_mins > 0 && !row?.anyActive)) ? (
          <button
            type="button"
            className="today-period-board__quick-start"
            data-action={active ? 'stop' : 'start'}
            data-testid="task-quick-start"
            aria-label={active ? `Stop timer: ${task.text}` : `Start task: ${task.text}`}
            title={active ? 'Stop timer' : 'Start timer'}
            onClick={(event) => {
              event.stopPropagation();
              if (active) rowProps.onStop(task.id);
              else rowProps.onStart(task.id);
            }}
          >
                                        <TimerStateIcon active={active} size={15} />
          </button>
        ) : null}
        <button
          type="button"
          className="today-period-board__quick-more"
          data-action="more"
          data-testid="task-quick-more"
          aria-label={`More actions: ${task.text}`}
          title="More actions"
          onClick={(event) => {
            event.stopPropagation();
            openTask(task.id);
          }}
        >
          <span aria-hidden="true">⋯</span>
        </button>
      </div>
    );
  };
  const actions = selected ? selected.task : null;
  const actionDuplicateTitles = actions
    ? (liveDayPlan?.byId[actions.id]?.duplicateOfIds ?? [])
        .map((id) => rowProps.rows.find((row) => row.task.id === id)?.task.text)
        .filter((text): text is string => Boolean(text))
    : [];
  const actionsWaiting = isWaitingForTrigger(actions);
  const actionsIntendedTime = actions?.surface_date && actions.surface_date.slice(0, 10) < viewedDate
    ? null
    : actions?.intended_time ?? null;
  const actionSubtasks = selected?.subs ?? [];
  const actionSubtasksDone = actionSubtasks.filter((subtask) => subtask.done).length;
  const actionsPlan = actions ? liveDayPlan?.byId[actions.id] : null;
  const actionsProjectedDate = actionsPlan?.projectedStartMs != null ? new Date(actionsPlan.projectedStartMs) : null;
  const actionsSuggestedPeriod = actionsProjectedDate
    ? PERIODS.find(period => {
        const minute = actionsProjectedDate.getHours() * 60 + actionsProjectedDate.getMinutes();
        return minute >= period.range[0] && minute < period.range[1];
      })?.label ?? null
    : null;
  const actionsExplicitPeriod = actionsIntendedTime
    ? PERIODS.find(period => {
        const minute = taskMinute(actionsIntendedTime);
        return minute != null && minute >= period.range[0] && minute < period.range[1];
      })?.label ?? null
    : null;
  const actionEvidence = selected?.nextEvidence ?? null;
  const actionEvidenceParts = actionEvidence
    ? [visibleEvidenceWindow(actionEvidence), ...visibleEvidenceWhy(actionEvidence)].filter(Boolean)
    : [];
  const actionNextAfterId = actions ? nextWork?.nextAfterTaskIdById[actions.id] ?? null : null;
  const actionNextAfterTitle = actionNextAfterId
    ? rowProps.rows.find((row) => row.task.id === actionNextAfterId)?.task.text ?? null
    : null;
  const actionRankIndex = actions && nextWork ? nextWork.orderedIds.indexOf(actions.id) : -1;
  const actionOrderedCount = nextWork?.orderedIds.length ?? 0;
  const runOrderAction = async (action: () => Promise<NextOrderActionResult>) => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    setSheetStatus('');
    let result: NextOrderActionResult;
    try {
      result = await action();
    } catch {
      result = { saved: false, message: 'Could not save that order. The list kept its order.' };
    }
    actionLockRef.current = false;
    if (result.saved) {
      setDropStatus(result.message);
      closeSheet();
    } else {
      setSheetStatus(result.message);
    }
  };
  const moveSelectedTask = async (periodId: PeriodId) => {
    if (!actions || !onMoveTaskPeriod || actionLockRef.current) return;
    actionLockRef.current = true;
    let saved = false;
    try { saved = await onMoveTaskPeriod(actions.id, periodId); }
    catch (error) { console.error('Could not place task in the selected period:', error); }
    actionLockRef.current = false;
    setDropStatus(saved
      ? 'Task placed in ' + PERIODS.find(period => period.id === periodId)?.label
      : 'Could not move that task. Its previous placement was kept.');
    if (saved) closeSheet();
  };
  const runSheetAction = (action: () => void) => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    action();
    closeSheet();
  };
  useEffect(() => {
    if (!captureOpen) captureLockRef.current = false;
  }, [captureOpen]);

  const renderPeriodEntry = (entry: PeriodEntry) => {
                    if (entry.kind === 'commitment') {
                      const item = entry.item;
                      const arrival = arrivalLabel(item.id, item.kind === 'travel' || Boolean(item.detail));
                      // The kind sets the row label; the job and place set the detail line.
                      const kindLabel = item.kind === 'meeting' ? commitmentKindLabel(item.commitmentType) : null;
                      const travelRecordId = item.recordId ??
                        (item.kind === 'calendar' && item.id.startsWith('event-') ? item.id.slice('event-'.length) : undefined);
                      const travelSummary = (item.kind === 'meeting' || item.kind === 'calendar') && travelRecordId
                        ? eventTravel[`${item.kind}:${travelRecordId}`]
                        : undefined;
                      const eventTravelLine = travelSummary ? formatEventTravelLabel(travelSummary, eventTravelTimeZone ?? undefined) : null;
                      const eventMapsUrl = item.kind !== 'travel' && (item.kind === 'meeting' || item.kind === 'calendar') && item.detail?.trim()
                        ? buildGoogleMapsDirectionsUrl({ lat: null, lng: null, locationText: item.detail, label: item.title })
                        : null;
                      const travelBlock = item.kind === 'travel';
                      const durationLabel = travelBlock && item.scheduled === false ? '' : fmtMins(commitmentDurationMins(item));
                      const content = <><span>{clockLabel(item.start_at, item.timeLabel)}</span><strong>{item.title}{kindLabel ? <span className="today-period-board__commitment-kind">{kindLabel}</span> : null}</strong><small>{item.status === 'done' ? 'Done' : durationLabel}{item.jobLabel ? ` · ${item.jobLabel}` : ''}{item.detail ? ` · ${item.detail}` : ''}{eventTravelLine ? <span className="today-period-board__event-travel"> · {eventTravelLine}</span> : null}{arrival ? <span className="today-period-board__arrival" data-status={transitionByTarget.get(item.id)?.status}> · {arrival}</span> : null}</small></>;
                      return (
                        <div key={entry.id} className="today-period-board__commitment-entry" data-commitment-id={item.id}>
                          {item.href
                            ? <Link className="today-period-board__commitment" data-kind={item.kind ?? 'calendar'} href={item.href}>{content}</Link>
                            : <div className="today-period-board__commitment" data-kind={item.kind ?? 'calendar'}>{content}</div>}
                          {item.kind === 'meeting' && item.recordId && onEditCommitment ? <button type="button" className="today-period-board__commitment-edit" onClick={() => onEditCommitment(item.recordId!)}>Edit</button> : null}
                          {!isDesktop && !landscape && eventMapsUrl ? <Link className="today-period-board__commitment-map" href={eventMapsUrl} target="_blank" rel="noreferrer" aria-label={`Directions to ${item.title}`}>Maps ↗</Link> : null}
                        </div>
                      );
                    }
                    const row = entry.row;
                    const rowNext = row.nextEvidence ?? null;
                    const isNextTask = Boolean(rowNext?.isNext);
                    const nextWhyItems = isNextTask && rowNext ? visibleEvidenceWhy(rowNext) : [];
                    const nextWindowLabel = isNextTask && rowNext ? visibleEvidenceWindow(rowNext) : '';
                    // The lead line names the time window and the main reason this task is next.
                    // Estimate, carry, travel, order-rule and fit facts stay as quiet chips.
                    const nextLeadWhy = nextWhyItems.find((item) =>
                      item === 'Running now' ||
                      item === 'Overdue' ||
                      item === 'Due today' ||
                      item.startsWith('Fixed ') ||
                      item.startsWith('Fits ') ||
                      item === 'No free window today'
                    ) ?? nextWhyItems[0] ?? null;
                    const nextChipWhy = nextWhyItems.filter((item) => item !== nextLeadWhy);
                    const arrival = arrivalLabel(row.task.id, Boolean(row.task.location_text));
                    const metadata = [waitingForLabel(row.task), taskTimeLabel(row), row.jobLabel, taskDuration(row), row.task.location_text, arrival].filter(Boolean);
                    const nextMetadata = [waitingForLabel(row.task), row.jobLabel, taskDuration(row), row.task.location_text, arrival].filter(Boolean);
                    const duplicateOfIds = liveDayPlan?.byId[row.task.id]?.duplicateOfIds ?? [];
                    const duplicateTitles = duplicateOfIds
                      .map((id) => rowProps.rows.find((candidate) => candidate.task.id === id)?.task.text)
                      .filter((text): text is string => Boolean(text));
                    return (
                      <Fragment key={entry.id}>
                        <div
                          className={`today-period-board__task-line${focusTaskId === row.task.id ? ' is-focused' : ''}${isNextTask ? ' is-next' : ''}`}
                          data-task-id={row.task.id}
                          data-next-task={isNextTask ? 'true' : undefined}
                        >
                        <button
                          type="button"
                          draggable={isDesktop && !!onMoveTaskPeriod && row.task.status !== 'done'}
                          className={`today-period-board__task-row${dragTaskId === row.task.id ? ' is-dragging' : ''}${focusTaskId === row.task.id ? ' is-focused' : ''}${isPushedTaskWaiting(row.task) ? ' is-pushed' : ''}${isNextTask ? ' is-next' : ''}`}
                          data-status={row.task.status}
                          data-role={row.task.time_role ?? 'task'}
                          data-drop-settled={settledTaskId === row.task.id}
                          data-drop-failed={failedTaskId === row.task.id}
                          aria-label={`Open task actions: ${row.task.text}.${duplicateOfIds.length ? ' Possible duplicate.' : ''}${isPushedTaskWaiting(row.task) ? ' New task waiting for accept.' : ''} On desktop, drag to a period or press Alt+1 through Alt+4 to move it.`}
                          title={isDesktop ? 'Drag to a period · Alt+1 Morning · Alt+2 Midday · Alt+3 Afternoon · Alt+4 Evening' : undefined}
                          onDragStart={event => startTaskDrag(event, row.task.id)}
                          onDragEnd={endTaskDrag}
                          onKeyDown={event => keyboardMoveTask(event, row.task.id)}
                          {...taskGestureProps(row.task.id)}
                          onClick={() => openTask(row.task.id)}
                        >
                          <span className={`today-period-board__task-state is-${row.task.status}`} aria-hidden="true" />
                          <span className="today-period-board__task-copy">
                            <strong>{newFlag(row.task)}{isNextTask ? <span className="today-period-board__next-flag">NEXT</span> : null}{row.task.text}</strong>
                            {isNextTask ? (
                              <>
                                {nextWindowLabel || nextLeadWhy ? (
                                  <span className="today-period-board__next-lead">
                                    <StateSwap swapKey={`${nextWindowLabel ?? ''}|${nextLeadWhy ?? ''}`}>
                                      {nextWindowLabel ? <span className="today-period-board__next-window">{nextWindowLabel}</span> : null}
                                      {nextLeadWhy ? <span className="today-period-board__next-reason">{nextLeadWhy}</span> : null}
                                    </StateSwap>
                                  </span>
                                ) : null}
                                {nextChipWhy.length || duplicateOfIds.length ? (
                                  <span className="today-period-board__next-chips">
                                    {nextChipWhy.map((item) => (
                                      <span
                                        key={item}
                                        className={`today-period-board__next-chip${item === 'Carried work' ? ' is-carry' : ''}`}
                                      >
                                        {item}
                                      </span>
                                    ))}
                                    {duplicateOfIds.length ? (
                                      <span
                                        className="today-period-board__duplicate-flag"
                                        title={duplicateTitles.length ? `Possible duplicate of ${duplicateTitles.join(' and ')}` : 'Possible duplicate'}
                                      >
                                        Possible duplicate
                                      </span>
                                    ) : null}
                                  </span>
                                ) : null}
                                {nextMetadata.length || waitingFlag(row.task) || isPushedTaskWaiting(row.task) ? (
                                  <small className="today-period-board__next-meta">
                                    {waitingFlag(row.task)}
                                    {isPushedTaskWaiting(row.task) && nextMetadata.length ? ' · ' : ''}
                                    {nextMetadata.join(' · ')}
                                  </small>
                                ) : null}
                                {rowNext?.nextAfterLabel ? (
                                  <span className="today-period-board__next-after">
                                    <StateSwap swapKey={rowNext.nextAfterLabel}><span className="today-period-board__next-after-label">Next:</span> {rowNext.nextAfterLabel}</StateSwap>
                                  </span>
                                ) : null}
                              </>
                            ) : (
                              <small>
                                {waitingFlag(row.task)}
                                {isPushedTaskWaiting(row.task) && (metadata.length || duplicateOfIds.length || rowNext?.nextAfterLabel) ? ' · ' : ''}
                                {metadata.join(' · ')}
                                {rowNext?.nextAfterLabel ? <span className="today-period-board__next-after">{metadata.length ? ' · ' : ''}<span className="today-period-board__next-after-label">Next:</span> {rowNext.nextAfterLabel}</span> : null}
                                {duplicateOfIds.length ? (
                                  <span
                                    className="today-period-board__duplicate-flag"
                                    title={duplicateTitles.length ? `Possible duplicate of ${duplicateTitles.join(' and ')}` : 'Possible duplicate'}
                                  >
                                    {metadata.length || rowNext?.nextAfterLabel ? ' · ' : ''}Possible duplicate
                                  </span>
                                ) : null}
                              </small>
                            )}
                          </span>
                          <span className="today-period-board__task-chevron" aria-hidden="true">›</span>
                        </button>
                        {quickRowActions(row.task)}
                        {acceptPushedButton(row.task)}
                        </div>
                        {dragTaskId === row.task.id ? <div className="today-period-board__task-placeholder" aria-hidden="true"><span>Move into a period</span></div> : null}
                      </Fragment>
                    );
  };
  return (
    <section ref={tiltRef} className="today-period-board velocity-tilt" aria-label="Today" data-day-state={taskLoadError ? 'error' : isLoading ? 'loading' : dayItemCount === 0 ? 'empty' : 'planned'} data-capacity-state={overloaded ? 'over' : 'within'} data-work-state={outsideWorkHours ? 'outside' : 'inside'} data-day-count={dayItemCount}>
      {taskLoadError ? <div className="empty-state" role="alert"><div className="empty-state-title">Couldn't load your tasks.</div><div className="empty-state-sub">{taskLoadError}</div></div> : null}
      {allDayWorkRows.length ? (
        <section className="today-period-board__all-day-work" aria-label="All-day and long-block work" data-count={allDayWorkRows.length}>
          <header className="today-period-board__all-day-work-heading">
            <span>DAY ANCHOR</span>
            <strong>All-day and long blocks</strong>
          </header>
          <div className="today-period-board__all-day-work-list">
            {allDayWorkRows.map((row) => {
              const facets = [row.jobLabel, row.task.location_text]
                .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
                .filter((value, index, values) => values.findIndex((candidate) => candidate.toLocaleLowerCase() === value.toLocaleLowerCase()) === index)
                .filter((value) => !row.task.text.toLocaleLowerCase().includes(value.toLocaleLowerCase()));
              const nextAfter = row.nextEvidence?.nextAfterLabel;
              const meta = [waitingForLabel(row.task), ...facets, taskDuration(row), nextAfter ? `Next: ${nextAfter}` : null].filter(Boolean).join(' · ');
              const label = (row.task.estimate_mins ?? 0) >= 420 ? 'All-day' : 'Long-block';
              return (
              <Fragment key={row.task.id}>
              <div
                className={`today-period-board__task-line today-period-board__all-day-work-line${focusTaskId === row.task.id ? ' is-focused' : ''}`}
                data-task-id={row.task.id}
              >
              <button
                type="button"
                className={`today-period-board__all-day-work-item${focusTaskId === row.task.id ? ' is-focused' : ''}`}
                draggable={isDesktop && !!onMoveTaskPeriod && row.task.status !== "done"}
                data-dragging={dragTaskId === row.task.id}
                data-drop-settled={settledTaskId === row.task.id} data-drop-failed={failedTaskId === row.task.id}
                data-role="event"
                data-status={row.task.status}
                aria-label={`${label} work: ${row.task.text}. On desktop, drag to a period or press Alt+1 through Alt+4 to move it.`}
                onDragStart={(event) => startTaskDrag(event, row.task.id)}
                onDragEnd={endTaskDrag}
                onKeyDown={(event) => keyboardMoveTask(event, row.task.id)}
                {...taskGestureProps(row.task.id)}
                onClick={() => openTask(row.task.id)}
              >
                <span className="today-period-board__all-day-work-label">{(row.task.estimate_mins ?? 0) >= 420 ? "ALL DAY" : "LONG BLOCK"}</span>
                <span className="today-period-board__all-day-work-copy">
                  <strong>{newFlag(row.task)}{row.task.text}</strong>
                  <small>{waitingFlag(row.task)}{isPushedTaskWaiting(row.task) && meta ? ' · ' : ''}{meta}</small>
                </span>
                <span className="today-period-board__all-day-work-chevron" aria-hidden="true">›</span>
              </button>
              {quickRowActions(row.task)}
              {acceptPushedButton(row.task)}
              </div>
              {dragTaskId === row.task.id ? <div className="today-period-board__task-placeholder" aria-hidden="true"><span>Move into a period</span></div> : null}
              </Fragment>
              );
            })}
          </div>
        </section>
      ) : null}
      {allDayCommitments.length ? (
        <div className="today-period-board__all-day" aria-label="All-day commitments" data-count={allDayCommitments.length}>
          {allDayCommitments.map(item => (
            <div key={item.id} className="today-period-board__all-day-entry" data-commitment-id={item.id}>
              {item.href ? <Link className="today-period-board__all-day-item" href={item.href}>{item.title}</Link> : <span className="today-period-board__all-day-item">{item.title}</span>}
              {item.kind === 'meeting' && item.recordId && onEditCommitment ? <button type="button" className="today-period-board__commitment-edit" onClick={() => onEditCommitment(item.recordId!)}>Edit</button> : null}
            </div>
          ))}
        </div>
      ) : null}
      {!isLoading && !taskLoadError && dayItemCount === 0 ? (
        <div className="today-period-board__open-day" role="status">
          <strong><span className="today-period-board__open-day-dot" aria-hidden="true" />Open capacity</strong>
          <div className="today-period-board__day-strip" aria-hidden="true">
            <div className="today-period-board__day-strip-track">
              {periods.map(period => (
                <span
                  key={period.id}
                  className="today-period-board__day-strip-seg"
                  data-period={period.id}
                  style={{ flexGrow: period.range[1] - period.range[0] }}
                />
              ))}
            </div>
            {nowMinute != null && nowMinute >= periods[0].range[0] && nowMinute < periods[periods.length - 1].range[1] ? (
              <span
                className="today-period-board__day-strip-now"
                style={{ left: `${((nowMinute - periods[0].range[0]) / Math.max(1, periods[periods.length - 1].range[1] - periods[0].range[0])) * 100}%` }}
              />
            ) : null}
          </div>
        </div>
      ) : null}
      {isLoading && !taskLoadError ? (
        <div className="today-period-board__ledger-skeleton" aria-label="Loading your day" aria-busy="true">
          {PERIODS.map(period => <div key={period.id} className="today-period-board__period-skeleton"><span /><span /><span /></div>)}
        </div>
      ) : (
        <div className="today-period-board__ledger" aria-label="Your day, in time order">
          {periods.map(period => {
            const entries: PeriodEntry[] = [
              ...period.commitments.map(item => ({
                kind: 'commitment' as const,
                id: item.id,
                minute: commitmentMinute(item.start_at, item.localStartMinute) ?? period.range[0],
                item,
              })),
              ...period.rows.map(row => {
                const projectedStart = liveDayPlan?.byId[row.task.id]?.projectedStartMs;
                const projectedMinute = projectedStart == null
                  ? null
                  : new Date(projectedStart).getHours() * 60 + new Date(projectedStart).getMinutes();
                return {
                  kind: 'task' as const,
                  id: row.task.id,
                  minute: projectedMinute ?? (row.task.surface_date && row.task.surface_date.slice(0, 10) < viewedDate ? null : taskMinute(row.task.intended_time)) ?? inferredDayPartMinute(row) ?? period.range[0],
                  row,
                };
              }),
            ].sort((a, b) => a.minute - b.minute);
            const count = itemCount(period);
            return (
              <section
                key={period.id}
                className="today-period-board__period"
                data-period={period.id}
                data-empty={count === 0}
                data-density={count === 0 ? 'empty' : count <= 2 ? 'light' : count <= 5 ? 'steady' : 'full'}
                data-load={periodLoadLabel(period).toLowerCase()}
                data-count={count}
                data-active={activePeriodId === period.id}
                data-drop-active={dragPeriodId === period.id}
                onDragOver={isDesktop ? event => acceptPeriodDrop(event, period.id) : undefined}
                onDrop={isDesktop ? event => void commitPeriodDrop(event, period.id) : undefined}
                aria-label={period.label + ', ' + rangeLabel(period.range)}
              >
                <span
                  className="today-period-board__period-node"
                  aria-hidden="true"
                  style={{ '--period-load': `${periodLoadPct(period)}%` } as CSSProperties}
                />
                <header className="today-period-board__period-heading">
                  <div>
                    <h2>{period.label}</h2>
                    <p><span className="today-period-board__period-range">{rangeLabel(period.range)}</span><span className="today-period-board__period-separator" aria-hidden="true">·</span><span className="today-period-board__period-state">{periodLoadLabel(period)}</span></p>
                  </div>
                  {count ? <PopNumber className="today-period-board__period-count" value={count + (count === 1 ? ' item' : ' items')} /> : null}
                </header>
                {period.loadMins > 0 ? (
                  <div className="today-period-board__period-load" role="img" aria-label={fmtMins(period.loadMins) + ' committed in ' + period.label}>
                    <span style={{ width: periodLoadPct(period) + '%' }} />
                  </div>
                ) : null}
                {entries.length > 0 || dragPeriodId === period.id ? (
                  <div className="today-period-board__period-content card-stack">
                    {dragPeriodId === period.id ? <div className="today-period-board__drop-insertion" aria-hidden="true">DROP HERE</div> : null}
                    {/* Small periods use entries.map(entry => renderPeriodEntry(entry)); long ones window. */}
                    {entries.length >= 40 ? (
                      <VirtualList
                        items={entries}
                        getKey={(entry) => entry.id}
                        estimateSize={72}
                        renderItem={(entry) => renderPeriodEntry(entry)}
                      />
                    ) : entries.map((entry) => renderPeriodEntry(entry))}
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      )}
      {dropStatus ? <p className="today-period-board__drop-status" role="status" aria-live="polite">{dropStatus}</p> : null}
      {!isLoading && futureDueRows.length > 0 ? (
        <section className="today-future-reminders" aria-label="Due later reminders">
          <header className="today-future-reminders__heading">
            <strong>Due later <InfoTip label="About due later reminders">These reminders stay visible. Dokkit will consider them for placement when their due date arrives.</InfoTip></strong>
            <span>{futureDueRows.length} {futureDueRows.length === 1 ? 'reminder' : 'reminders'}</span>
          </header>
          <div className="today-future-reminders__items">
            {futureDueRows.map((row) => (
              <div
                key={row.task.id}
                className={`today-period-board__task-line${focusTaskId === row.task.id ? ' is-focused' : ''}`}
                data-task-id={row.task.id}
              >
              <button type="button" className={`today-period-board__task-row${focusTaskId === row.task.id ? ' is-focused' : ''}`} {...taskGestureProps(row.task.id)} onClick={() => openTask(row.task.id)}>
                <span className={`today-period-board__task-state is-${row.task.status}`} aria-hidden="true" />
                <span className="today-period-board__task-copy">
                  <strong>{newFlag(row.task)}{row.task.text}</strong>
                  <small>
                    {waitingFlag(row.task)}
                    {isPushedTaskWaiting(row.task) ? ' · ' : ''}
                    {[
                    row.task.due_date ? 'Due ' + new Date(`${row.task.due_date.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : null,
                    row.jobLabel,
                    row.task.location_text,
                  ].filter(Boolean).join(' · ')}
                  </small>
                </span>
                <span className="today-period-board__task-chevron" aria-hidden="true">›</span>
              </button>
              {quickRowActions(row.task)}
              {acceptPushedButton(row.task)}
              </div>
            ))}
          </div>
        </section>
      ) : null}
      {!isLoading && placementItemCount > 0 ? (
        <section className="today-placement-review" data-placement="exceptions" aria-label="Placement exceptions">
          <header className="today-placement-review__heading">
            <strong>Work Dokkit couldn’t place <InfoTip label="About placement exceptions">Dokkit has checked the available periods. Only work blocked by a real constraint, dependency or missing information stays here.</InfoTip></strong>
            <span>{placementItemCount} {placementItemCount === 1 ? 'item' : 'items'}</span>
          </header>
          <div className="today-placement-review__items">
            {placementSegments.flatMap(segment => segment.rows.map(row => ({ segment, row }))).map(({ segment, row }) => (
              <div key={row.task.id} className="today-placement-review__item" data-reason={segment.id}>
                <span className="today-placement-review__reason">{segment.label}</span>
                <div
                  className={`today-period-board__task-line${focusTaskId === row.task.id ? ' is-focused' : ''}`}
                  data-task-id={row.task.id}
                >
                <button
                  type="button"
                  draggable={isDesktop && !!onMoveTaskPeriod && row.task.status !== 'done'}
                  className={`today-period-board__task-row${focusTaskId === row.task.id ? ' is-focused' : ''}`}
                  data-dragging={dragTaskId === row.task.id}
                  data-drop-settled={settledTaskId === row.task.id}
                  data-drop-failed={failedTaskId === row.task.id}
                  data-status={row.task.status}
                  aria-label={`Open task placement: ${row.task.text}. On desktop, drag to a period or press Alt+1 through Alt+4 to move it.`}
                  title={isDesktop ? 'Drag to a period · Alt+1 Morning · Alt+2 Midday · Alt+3 Afternoon · Alt+4 Evening' : undefined}
                  onDragStart={event => startTaskDrag(event, row.task.id)}
                  onDragEnd={endTaskDrag}
                  onKeyDown={event => keyboardMoveTask(event, row.task.id)}
                  {...taskGestureProps(row.task.id)}
                  onClick={() => openTask(row.task.id)}
                >
                  <span className={`today-period-board__task-state is-${row.task.status}`} aria-hidden="true" />
                  <span className="today-period-board__task-copy"><strong>{newFlag(row.task)}{row.nextEvidence?.isNext ? <span className="today-period-board__next-flag">NEXT</span> : null}{row.task.text}</strong><small>{waitingFlag(row.task)}{isPushedTaskWaiting(row.task) ? ' · ' : ''}{[waitingForLabel(row.task), row.jobLabel, taskDuration(row), row.task.location_text, liveDayPlan?.byId[row.task.id]?.reason, row.nextEvidence?.nextAfterLabel ? `Next: ${row.nextEvidence.nextAfterLabel}` : null, row.nextEvidence?.isNext ? [visibleEvidenceWindow(row.nextEvidence), ...visibleEvidenceWhy(row.nextEvidence)].filter(Boolean).join(' · ') : null].filter(Boolean).join(' · ')}</small></span>
                  <span className="today-period-board__task-chevron" aria-hidden="true">›</span>
                </button>
                {quickRowActions(row.task)}
                {acceptPushedButton(row.task)}
                </div>
                {dragTaskId === row.task.id ? <div className="today-period-board__task-placeholder" aria-hidden="true"><span>Move into a period</span></div> : null}
              </div>
            ))}
            {placementSegments.flatMap(segment => segment.commitments.map(item => ({ segment, item }))).map(({ segment, item }) => (
                              <div key={item.id} className="today-placement-review__item" data-reason={segment.id}>
                <span className="today-placement-review__reason">{segment.label}</span>
                <div className="today-period-board__commitment-entry" data-commitment-id={item.id}>
                  {item.href
                    ? <Link className="today-period-board__commitment" href={item.href}><span>{item.timeLabel ?? 'No fixed time'}</span><strong>{item.title}</strong></Link>
                    : <div className="today-period-board__commitment"><span>{item.timeLabel ?? 'No fixed time'}</span><strong>{item.title}</strong></div>}
                  {item.kind === 'meeting' && item.recordId && onEditCommitment ? <button type="button" className="today-period-board__commitment-edit" onClick={() => onEditCommitment(item.recordId!)}>Edit</button> : null}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}
      {quickTask && typeof document !== 'undefined' ? (
        <QuickActions
          title={quickTask.text}
          eyebrow="TASK QUICK ACTIONS"
          actions={[
            ...(isPushedTaskWaiting(quickTask)
              ? [
                  {
                    label: 'Accept task',
                    primary: true,
                    testId: 'quick-action-accept',
                    onSelect: () => {
                      void acceptPushedTask(quickTask.id);
                    },
                  },
                  {
                    label: 'Decline task',
                    testId: 'quick-action-decline',
                    onSelect: () => {
                      void declinePushedTask(quickTask.id);
                    },
                  },
                ]
              : []),
            {
              label: 'Done',
              primary: true,
              disabled: quickTask.status === 'done',
              testId: 'quick-action-done',
              onSelect: () => rowProps.onComplete(quickTask.id),
            },
            {
              label: 'Tomorrow',
              disabled: quickTask.status === 'done',
              testId: 'quick-action-tomorrow',
              onSelect: () => onCarry(quickTask.id),
            },
            ...(canGiveTeamWork
              ? [
                  {
                    label: 'Send task to a teammate',
                    testId: 'quick-action-team',
                    onSelect: () => {
                      const task = quickTask;
                      setQuickTaskId(null);
                      setTeamTask(task);
                    },
                  },
                ]
              : []),
          ]}
          onClose={() => setQuickTaskId(null)}
        />
      ) : null}
            {contextMenu && contextRow ? (
        <DesktopContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          label={`Task actions for ${contextRow.task.text}`}
          onClose={() => setContextMenu(null)}
          items={[
            {
              label: contextRow.task.status === 'done' ? 'Task complete' : 'Complete task',
              disabled: contextRow.task.status === 'done',
              testId: 'context-task-complete',
              onSelect: () => { void rowProps.onComplete(contextRow.task.id); },
            },
            ...(contextRow.task.status === 'active'
              ? [{ label: 'Stop timer', testId: 'context-task-stop', onSelect: () => rowProps.onStop(contextRow.task.id) }]
              : contextRow.task.status !== 'done' && contextRow.task.estimate_mins > 0
                ? [{ label: 'Start timer', disabled: contextRow.anyActive, testId: 'context-task-start', onSelect: () => rowProps.onStart(contextRow.task.id) }]
                : []),
            { label: 'Edit task details', testId: 'context-task-details', onSelect: () => rowProps.onOpenDetails(contextRow.task.id) },
            ...(isPushedTaskWaiting(contextRow.task)
              ? [{ label: 'Decline task', testId: 'context-task-decline', onSelect: () => { void declinePushedTask(contextRow.task.id); } }]
              : []),
            ...(contextRow.task.status !== 'done'
              ? [{ label: 'Carry to tomorrow', testId: 'context-task-carry', onSelect: () => onCarry(contextRow.task.id) }]
              : []),
            ...(onMoveTaskPeriod && contextRow.task.status !== 'done' && !isWaitingForTrigger(contextRow.task)
              ? PERIODS.map((period) => ({
                  label: `Move to ${period.label}`,
                  separatorBefore: period.id === 'morning',
                  disabled: contextRow.task.status === 'done',
                  onSelect: () => { void onMoveTaskPeriod(contextRow.task.id, period.id); },
                }))
              : []),
          ]}
        />
      ) : null}
      {teamTask && typeof document !== 'undefined' ? (<TeamActionSheet
          item={{
            kind: 'task',
            id: teamTask.id,
            title: teamTask.text,
            estimateMins: teamTask.estimate_mins,
          }}
          onClose={() => setTeamTask(null)}
        />
      ) : null}
      {onCapture ? <div className="today-period-board__capture-float"><MagneticButton type="button" className="gooey-add" data-testid="today-capture-primary" data-walkthrough="capture" aria-label="Capture" onClick={(event) => { if (!captureLockRef.current) { captureLockRef.current = true; const rect = event.currentTarget.getBoundingClientRect(); onCapture({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }); } }} disabled={captureOpen} aria-busy={captureOpen} aria-expanded={captureOpen}><span aria-hidden="true" className="gooey-plus">+</span><strong><StateSwap swapKey={captureOpen}>{captureOpen ? 'Opening…' : <RollingLabel label="Capture" />}</StateSwap></strong></MagneticButton></div> : null}
      {actions && typeof document !== 'undefined' ? createPortal(
        <div className={`today-period-board__sheet-backdrop sheet-backdrop${sheetClosing ? ' is-closing' : ''}`} onClick={closeSheet}>
          <section role="dialog" aria-modal="true" aria-label={`Actions for ${actions.text}`} className={`today-period-board__sheet sheet-panel motion-origin ${sheetClosing ? 'motion-origin-out' : 'motion-origin-in'}${isDesktop ? ' today-period-board__sheet--compact' : ''}`} style={sheetOriginStyle} ref={setSheetRef} onClick={e => e.stopPropagation()} data-testid="today-task-action-sheet">
            <div className="today-period-board__sheet-handle" />
            <header className="today-task-sheet__header">
              <div className="today-task-sheet__identity">
                <span className="today-period-board__eyebrow">TASK / {actions.status === 'active' ? 'IN PROGRESS' : actions.status === 'done' ? 'COMPLETE' : isPushedTaskWaiting(actions) ? 'NEW · WAITING FOR ACCEPT' : 'READY'}</span>
                <h2>{actions.text}</h2>
                <p>{selected?.jobLabel && actions.job_id ? <Link href={`/jobs/${actions.job_id}`}>{selected.jobLabel}</Link> : selected?.jobLabel || 'Independent task'}{actions.location_text ? ` · ${actions.location_text}` : ''}</p>
              </div>
              <SheetDismiss onDismiss={closeSheet} label="Close task actions" autoFocus />
            </header>
            <section className="today-task-sheet__facets" aria-label="Task details">
              <div><span>DAY</span><strong>{actions.surface_date || actions.due_date ? new Date(`${actions.surface_date || actions.due_date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : 'Today'}</strong></div>
              <div><span>TIME</span><strong>{actionsIntendedTime ? fmtClock(actionsIntendedTime) : actionsProjectedDate ? 'Suggested ' + fmtClock(actionsProjectedDate.toTimeString().slice(0, 5)) : 'Unscheduled'}</strong></div>
              <div><span>PERIOD</span><strong>{actionsWaiting ? 'Waiting for trigger' : actionsExplicitPeriod || actionsSuggestedPeriod || 'Placement exception'}</strong></div>
              <div><span>JOB</span><strong>{selected?.jobLabel && actions.job_id ? <Link href={`/jobs/${actions.job_id}`}>{selected.jobLabel}</Link> : selected?.jobLabel || 'No job link'}</strong></div>
              <div><span>PLACE</span><strong>{actions.location_text || 'No place set'}</strong></div>
              {selected && taskDuration(selected) ? (
                <div><span>MINUTES</span><strong>{taskDuration(selected)}</strong></div>
              ) : null}
              {taskWaits[actions.id]?.open ? (
                <div data-testid="today-task-wait"><span>WAITING ON</span><strong>{taskWaits[actions.id].open!.waitingOn} · {taskWaits[actions.id].open!.title}</strong></div>
              ) : taskWaits[actions.id]?.closed ? (
                <div data-testid="today-task-wait"><span>WAIT ANSWER</span><strong>{taskWaits[actions.id].closed!.reasonLine}{taskWaits[actions.id].closed!.unblocked ? ` · ${taskWaits[actions.id].closed!.unblocked}` : ''}</strong></div>
              ) : null}
            </section>
            {actionEvidence && (actionEvidenceParts.length || actionNextAfterTitle) ? (
              <p className="today-period-board__next-evidence" data-testid="today-task-next-evidence">
                <strong>{actionEvidence.isNext ? 'NEXT' : 'WORK ORDER'}</strong>{actionEvidenceParts.length || actionNextAfterTitle ? ' ' : ''}
                {actionEvidenceParts.join(' · ')}
                {actionNextAfterTitle ? `${actionEvidenceParts.length ? ' · ' : ''}Next: ${actionNextAfterTitle}` : ''}
              </p>
            ) : null}
            {actionSubtasks.length > 0 ? (
              <section className="today-task-sheet__subtasks" aria-label="Sub-tasks">
                <div className="today-task-sheet__subtasks-head">
                  <span>SUB-TASKS</span>
                  <strong className="mono">
                    {actionSubtasksDone}/{actionSubtasks.length}
                  </strong>
                </div>
                <div className="today-task-sheet__subtask-list">
                  {actionSubtasks.map((subtask) => (
                    <button
                      key={subtask.id}
                      type="button"
                      className={
                        subtask.done
                          ? 'today-task-sheet__subtask is-done'
                          : 'today-task-sheet__subtask'
                      }
                      aria-pressed={subtask.done}
                      aria-label={
                        subtask.done
                          ? `Mark "${subtask.text}" incomplete`
                          : `Complete "${subtask.text}"`
                      }
                      onClick={() =>
                        rowProps.onToggleSubtaskDone(
                          subtask.id,
                          actions.id,
                          subtask.done
                        )
                      }
                    >
                      <span
                        className="today-task-sheet__subtask-check"
                        aria-hidden="true"
                      />
                      <span className="today-task-sheet__subtask-text">
                        {subtask.text}
                      </span>
                      {subtask.mins > 0 ? (
                        <span className="today-task-sheet__subtask-mins mono">
                          {fmtMins(subtask.mins)}
                        </span>
                      ) : null}
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
            {actionDuplicateTitles.length ? (
              <p className="today-period-board__duplicate-note" role="status">
                Possible duplicate of {actionDuplicateTitles.map((text) => `“${text}”`).join(' and ')}. Check both before you start.
              </p>
            ) : null}
            {actionsWaiting ? <p className="today-period-board__trigger">{waitingForLabel(actions) ?? (actions.trigger_condition ? `Waiting for: ${actions.trigger_condition}` : 'Waiting for a trigger')}{actions.trigger_condition && waitingForLabel(actions)?.startsWith('Waiting for ') && !waitingForLabel(actions)?.includes(actions.trigger_condition) ? ` · ${actions.trigger_condition}` : ''}</p> : null}
            <div className="today-task-sheet__actions">
              <div className="today-task-sheet__primary">
                {actions.status === 'active' ? <button className="is-primary" type="button" onClick={() => runSheetAction(() => rowProps.onStop(actions.id))}>Stop timer</button> : actions.status !== 'done' ? <button className="is-primary" type="button" onClick={() => runSheetAction(() => rowProps.onComplete(actions.id))}>Mark as done</button> : <div className="today-task-sheet__completed" role="status">Completed</div>}
              </div>
              {onMoveTaskPeriod && actions.status !== 'done' && !actionsWaiting ? (
                <div className="today-task-sheet__placement" aria-label="Place task in a period">
                  <span>PLACE IN THE DAY</span>
                  <div>{PERIODS.map(period => <button key={period.id} type="button" onClick={() => void moveSelectedTask(period.id)}>{period.label}</button>)}</div>
                </div>
              ) : null}
              {actions.status !== 'done' && !actionsWaiting && !isPushedTaskWaiting(actions) && (onNotThisOne || onMoveTaskRank) ? (
                <div className="today-task-sheet__placement today-task-sheet__order" aria-label="Work order">
                  <span>WORK ORDER</span>
                  <div>
                    {onNotThisOne ? (
                      <button
                        type="button"
                        data-testid="task-sheet-not-this-one"
                        disabled={!actionNextAfterId}
                        onClick={() => void runOrderAction(() => onNotThisOne(actions.id))}
                      >
                        Not this one
                      </button>
                    ) : null}
                    {onMoveTaskRank ? (
                      <>
                        <button
                          type="button"
                          data-testid="task-sheet-move-earlier"
                          disabled={actionRankIndex <= 0}
                          onClick={() => void runOrderAction(() => onMoveTaskRank(actions.id, 'earlier'))}
                        >
                          Move earlier
                        </button>
                        <button
                          type="button"
                          data-testid="task-sheet-move-later"
                          disabled={actionRankIndex < 0 || actionRankIndex >= actionOrderedCount - 1}
                          onClick={() => void runOrderAction(() => onMoveTaskRank(actions.id, 'later'))}
                        >
                          Move later
                        </button>
                      </>
                    ) : null}
                  </div>
                  {sheetStatus ? <p role="status" className="today-task-sheet__order-status">{sheetStatus}</p> : null}
                </div>
              ) : null}
              <div className="today-task-sheet__secondary">
                {isPushedTaskWaiting(actions) ? <button type="button" className="is-primary" data-testid="task-sheet-accept" disabled={acceptingTaskId === actions.id} onClick={() => runSheetAction(() => { void acceptPushedTask(actions.id); })}>{acceptingTaskId === actions.id ? 'Accepting…' : 'Accept task'}</button> : null}
                {isPushedTaskWaiting(actions) ? <button type="button" data-testid="task-sheet-decline-pushed" disabled={decliningTaskId === actions.id} onClick={() => runSheetAction(() => { void declinePushedTask(actions.id); })}>{decliningTaskId === actions.id ? 'Declining…' : 'Decline task'}</button> : null}
                {actions.status !== 'done' && actions.status !== 'active' && !actionsWaiting && actions.estimate_mins > 0 ? <button type="button" disabled={selected?.anyActive} onClick={() => runSheetAction(() => rowProps.onStart(actions.id))}>Start timer</button> : null}
                {!actionsWaiting && actions.status !== 'done' ? <button type="button" onClick={() => runSheetAction(() => onCarry(actions.id))}>Carry to another day</button> : null}
                <button type="button" onClick={() => runSheetAction(() => rowProps.onOpenDetails(actions.id))}>Edit task details</button>
                {canGiveTeamWork ? (
                  <button
                    type="button"
                    data-testid="task-sheet-team-action"
                    onClick={() => {
                      const task = actions;
                      closeSheet();
                      setTeamTask(task);
                    }}
                  >
                    Send task to a teammate
                  </button>
                ) : null}
              </div>
              {(actions.intended_time || actions.time_role || actions.location_text || actions.lat != null || actions.lng != null || actions.job_id) ? <div className="today-task-sheet__metadata-actions">
                {actions.intended_time || actions.time_role ? <button type="button" onClick={() => runSheetAction(() => onDismissMetadata(actions.id, 'time'))}>Clear time</button> : null}
                {actions.location_text || actions.lat != null || actions.lng != null ? <button type="button" onClick={() => runSheetAction(() => onDismissMetadata(actions.id, 'location'))}>Clear place</button> : null}
                {actions.job_id ? <button type="button" onClick={() => runSheetAction(() => onDismissMetadata(actions.id, 'job'))}>Clear job</button> : null}
              </div> : null}
            </div>
          </section>
        </div>,
        document.body
      ) : null}
    </section>
  );
}
