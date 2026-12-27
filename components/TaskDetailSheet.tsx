'use client';
import SheetDismiss from '@/components/instrument/nav/SheetDismiss';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HoldToConfirm, MagneticButton, ShimmerText, StateSwap, TimerStateIcon, celebrateSuccess, useErrorShake, useMotionOriginStyle } from '@/lib/ui/motion';
import { createPortal } from 'react-dom';
import type { Subtask, Task, TaskContext } from '@/lib/taskTypes';
import type { Job } from '@/lib/jobTypes';
import { fmtClock, fmtMins, fmtSurfaceDate, parseMins } from '@/lib/timeFormat';
import {
  explainEstimate,
  type EstimateSuggestion,
} from '@/lib/taskIntelligence';
import { supabase } from '@/lib/supabaseClient';
import LocationAutocomplete from '@/components/LocationAutocomplete';
import MicButton from '@/components/MicButton';
import { textForCaptureField } from '@/hooks/useCaptureSpeech';
import { processCaptureSpeech } from '@/lib/speech';
import {
  CheckIcon,
  CloseIcon,
} from '@/components/icons';
import { TaskInfo } from '@/components/TaskInfo';
import { TaskEmailEvidence } from '@/components/EmailEvidence';
import ContextLine from '@/components/ContextLine';
import {
  TaskConnections,
  type SiblingTask,
  type ConnectedMeeting,
} from '@/components/TaskConnections';
import { TaskJobField } from '@/components/TaskJobField';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import './task-detail.css';
import { TeamItemAction } from '@/components/teams/TeamActionSheet';
import { requestConfirm } from '@/lib/ui/confirm';

type SubtaskFilter = 'all' | 'open' | 'done';
type SubtaskSort = 'original' | 'alpha' | 'time_asc' | 'time_desc';

export function TaskDetailSheet(props: {
  task: Task;
  subs: Subtask[];
  remainingForThis: number;
  liveLogged: number;
  anyActive: boolean;
  context: TaskContext;
  jobs: Job[];
  onClose: () => void;
  onSave: (
    id: string,
    text: string,
    mins: number,
    surfaceDate: string | null,
    locationText: string | null,
    lat: number | null,
    lng: number | null,
    requiresVisit?: boolean | null,
    intendedTime?: string | null,
  ) => void | boolean | Promise<void | boolean>;
  onComplete: (id: string) => void | boolean | Promise<void | boolean>;
  onStart: (id: string) => void;
  onStop: (id: string) => void;
  onToggleDue: (id: string, current: boolean) => void;
  onAddSubtask: (id: string) => void;
  onToggleSubtaskDone: (
    subId: string,
    taskId: string,
    current: boolean
  ) => void;
  onDeleteSubtask: (subId: string, taskId: string) => void;
  /** Keeps the parent's live subtask list in sync after a rename or estimate edit. */
  onSubtaskUpdated?: (taskId: string, subtask: Subtask) => void;
  onDelete: (id: string) => void;
  onSaveInfo: (id: string, info: string) => void;
  onMoveToJob: (id: string, jobId: string | null) => void;
  subDraftText: string;
  subDraftTime: string;
  setSubDraftText: (v: string) => void;
  setSubDraftTime: (v: string) => void;
  presentation?: 'sheet' | 'pane';
  meetings?: ConnectedMeeting[];
  siblingTasks?: SiblingTask[];
  onOpenSibling?: (taskId: string) => void;
  /** Learned estimate basis — same path as capture/capacity. */
  estimateSuggestion?: EstimateSuggestion | null;
  /** Travel override — only when Today sort mode is geo_aware. */
  showTravelPref?: boolean;
  /** Landscape two-pane host: portal the pane presentation into this element. */
  paneTarget?: HTMLElement | null;
}) {
  const {
    task,
    subs,
    remainingForThis,
    liveLogged,
    anyActive,
    context,
    jobs,
    onClose,
    onSave,
    onComplete,
    onStart,
    onStop,
    onToggleDue,
    onAddSubtask,
    onToggleSubtaskDone,
    onDeleteSubtask,
    onSubtaskUpdated,
    onDelete,
    onSaveInfo,
    onMoveToJob,
    subDraftText,
    subDraftTime,
    setSubDraftText,
    setSubDraftTime,
    presentation = 'sheet',
    meetings = [],
    siblingTasks = [],
    onOpenSibling,
    estimateSuggestion = null,
    showTravelPref = false,
    paneTarget = null,
  } = props;

  const [text, setText] = useState(task.text);
  const [timeStr, setTimeStr] = useState(
    fmtMins(task.estimate_mins)
  );
  const [surfaceDate, setSurfaceDate] = useState(
    task.surface_date || ''
  );
  const [locationText, setLocationText] = useState(
    task.location_text || ''
  );
  const [intendedTime, setIntendedTime] = useState(
    task.intended_time || ''
  );
  const [locationCoords, setLocationCoords] = useState<{
    lat: number;
    lng: number;
  } | null>(
    task.lat != null && task.lng != null
      ? {
          lat: task.lat,
          lng: task.lng,
        }
      : null
  );
  /** null = auto; true = on route; false = place is context only */
  const [requiresVisit, setRequiresVisit] = useState<boolean | null>(
    task.requires_visit ?? null
  );

  const [showAddForm, setShowAddForm] = useState(false);
  const [error, setError] = useState('');
  const errorShake = useErrorShake(error);

  /*
   * Sub-task workspace state.
   *
   * These are intentionally local to the detail surface:
   * - filtering never changes stored order
   * - sorting never changes stored order
   * - editing is committed directly to the existing row
   */
  const [subtaskFilter, setSubtaskFilter] =
    useState<SubtaskFilter>('all');

  const [subtaskSort, setSubtaskSort] =
    useState<SubtaskSort>('original');

  const [editingSubtaskId, setEditingSubtaskId] =
    useState<string | null>(null);

  const [editingSubtaskText, setEditingSubtaskText] =
    useState('');

  const [editingSubtaskTime, setEditingSubtaskTime] =
    useState('');

  const [subtaskError, setSubtaskError] =
    useState('');

  const [savingSubtaskId, setSavingSubtaskId] =
    useState<string | null>(null);

  /*
   * Keep a local representation so an edit is reflected immediately
   * without waiting for the parent Today/Jobs surface to refresh.
   */
  const [localSubs, setLocalSubs] =
    useState<Subtask[]>(subs);

  const estimateExplain = explainEstimate(
    estimateSuggestion,
    parseMins(timeStr) ?? task.estimate_mins
  );

  useEffect(() => {
    setText(task.text);
    setTimeStr(fmtMins(task.estimate_mins));
    setSurfaceDate(task.surface_date || '');
    setIntendedTime(task.intended_time || '');
    setLocationText(task.location_text || '');
    setLocationCoords(
      task.lat != null && task.lng != null
        ? {
            lat: task.lat,
            lng: task.lng,
          }
        : null
    );
    setRequiresVisit(task.requires_visit ?? null);


    setShowAddForm(false);
    setError('');

    setEditingSubtaskId(null);
    setEditingSubtaskText('');
    setEditingSubtaskTime('');
    setSubtaskError('');
    setSavingSubtaskId(null);
    setSubtaskFilter('all');
    setSubtaskSort('original');
  }, [task.id]);

  useEffect(() => {
    setLocalSubs(subs);
  }, [subs]);

  const commitInFlightRef = useRef<{ key: string; promise: Promise<boolean> } | null>(null);
  const closeActionInFlightRef = useRef(false);

  function currentDraftKey() {
    return JSON.stringify([
      task.id,
      text,
      timeStr,
      surfaceDate,
      intendedTime,
      locationText,
      locationCoords?.lat ?? null,
      locationCoords?.lng ?? null,
      requiresVisit,
    ]);
  }
  const latestDraftKeyRef = useRef(currentDraftKey());
  latestDraftKeyRef.current = currentDraftKey();

  async function commit(visitOverride?: boolean | null): Promise<boolean> {
    const trimmed = text.trim();

    if (trimmed.length === 0) {
      setError('Name cannot be empty');
      return false;
    }

    const mins = parseMins(timeStr);

    if (mins === null || mins < 0) {
      setError(
        'Could not read that time, try 15m, 1.5h, or 0m'
      );
      return false;
    }

    const visit =
      visitOverride !== undefined ? visitOverride : requiresVisit;
    const nextSurfaceDate = surfaceDate.length > 0 ? surfaceDate : null;
    const nextIntendedTime = intendedTime.trim().length > 0 ? intendedTime.trim() : null;
    if (nextIntendedTime && !/^\d{2}:\d{2}$/.test(nextIntendedTime)) {
      setError('Time must use HH:MM.');
      return false;
    }
    const nextLocationText = locationText.trim().length > 0 ? locationText.trim() : null;
    const nextLat = locationCoords?.lat ?? null;
    const nextLng = locationCoords?.lng ?? null;
    const key = JSON.stringify([
      task.id,
      trimmed,
      mins,
      nextSurfaceDate,
      nextIntendedTime,
      nextLocationText,
      nextLat,
      nextLng,
      visit,
    ]);

    const pending = commitInFlightRef.current;
    if (pending) {
      if (pending.key === key) return pending.promise;
      setError('Your edits changed while a save was in progress. Save again to keep the latest changes.');
      return false;
    }

    setError('');
    const promise = (async () => {
      try {
        const result = await onSave(
          task.id,
          trimmed,
          mins,
          nextSurfaceDate,
          nextLocationText,
          nextLat,
          nextLng,
          visit,
          nextIntendedTime
        );
        if (result === false) {
          setError('Could not save your changes. Your edits are still here; try again.');
          return false;
        }
        return true;
      } catch {
        setError('Could not save your changes. Your edits are still here; try again.');
        return false;
      }
    })();
    commitInFlightRef.current = { key, promise };

    try {
      return await promise;
    } finally {
      if (commitInFlightRef.current?.promise === promise) {
        commitInFlightRef.current = null;
      }
    }
  }

  async function handleClose() {
    if (closeActionInFlightRef.current) return;
    closeActionInFlightRef.current = true;
    const submittedDraftKey = latestDraftKeyRef.current;
    try {
      if (!(await commit())) return;
      if (latestDraftKeyRef.current !== submittedDraftKey) {
        setError('Your edits changed while a save was in progress. Save again to keep the latest changes.');
        return;
      }
      await finishClose();
    } finally {
      closeActionInFlightRef.current = false;
    }
  }

  async function handleDone() {
    if (closeActionInFlightRef.current) return;
    closeActionInFlightRef.current = true;
    const submittedDraftKey = latestDraftKeyRef.current;
    try {
      if (!(await commit())) return;
      if (latestDraftKeyRef.current !== submittedDraftKey) {
        setError('Your edits changed while a save was in progress. Save again to keep the latest changes.');
        return;
      }
      const completionResult = await onComplete(task.id);
      if (completionResult === false) {
        setError('Could not complete this task. It is still here; try again.');
        return;
      }
      await finishClose();
    } finally {
      closeActionInFlightRef.current = false;
    }
  }

  const [sheetEl, setSheetEl] = useState<HTMLElement | null>(null);
  const [sheetClosing, setSheetClosing] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const isPane = presentation === 'pane';
  // Escape dismisses the desktop side pane at once (the workspace keyboard also
  // closes it). It must not run the save-and-review path: that path belongs to
  // the Close button, and closing a read-only pane should never ask for an
  // impact review. The modal sheet keeps Escape on the full save path.
  const dialogRef = useDialogA11y(isPane ? onClose : handleClose, {
    trapFocus: presentation === 'sheet',
    restoreFocus: !isPane,
  });
  const setSheetRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (typeof dialogRef === 'function') dialogRef(node);
      setSheetEl(node);
    },
    [dialogRef]
  );
  const sheetOriginStyle = useMotionOriginStyle(null, sheetEl, presentation === 'sheet');

  const startDisabled =
    anyActive && task.status !== 'active';

  useEffect(
    () => () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    },
    []
  );

  function finishClose() {
    const reduced =
      typeof window.matchMedia !== 'function' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (presentation !== 'sheet' || reduced) {
      onClose();
      return Promise.resolve();
    }
    setSheetClosing(true);
    return new Promise<void>((resolve) => {
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        setSheetClosing(false);
        onClose();
        resolve();
      }, 140);
    });
  }

  const taskCreatedLabel = (() => {
    const raw = task.created_at;
    if (!raw) return null;
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return null;
    const now = Date.now();
    const days = Math.floor((now - d.getTime()) / 86400000);
    if (days <= 0) return 'Added today';
    if (days === 1) return 'Added yesterday';
    if (days < 14) return `Added ${days} days ago`;
    return `Added ${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
  })();

  const fitNote = (() => {
    if (estimateExplain) return estimateExplain;
    if (task.estimate_mins <= 0) return 'Untimed — counts as presence, not capacity.';
    return null;
  })();


  const linkedJob = task.job_id
    ? jobs.find((j) => j.id === task.job_id) ?? null
    : null;

  const jobName = linkedJob?.name ?? null;

  // Reuse Today’s task → job/location identity grammar in detail views.
  const taskContextItems = [
    ...(jobName
      ? [{ label: jobName, href: task.job_id ? `/jobs/${task.job_id}` : undefined }]
      : []),
    ...(task.location_text ? [{ label: task.location_text }] : []),
  ];

  const progressPct =
    task.estimate_mins > 0
      ? Math.min(
          (1 -
            remainingForThis /
              Math.max(task.estimate_mins, 1)) *
            100,
          100
        )
      : 0;

  const completedSubtasks = localSubs.filter(
    (subtask) => subtask.done
  ).length;

  const visibleSubtasks = useMemo(() => {
    const filtered = localSubs.filter((subtask) => {
      if (subtaskFilter === 'open') {
        return !subtask.done;
      }

      if (subtaskFilter === 'done') {
        return subtask.done;
      }

      return true;
    });

    if (subtaskSort === 'original') {
      return filtered;
    }

    return [...filtered].sort((a, b) => {
      if (subtaskSort === 'alpha') {
        return a.text.localeCompare(
          b.text,
          undefined,
          {
            sensitivity: 'base',
          }
        );
      }

      if (subtaskSort === 'time_asc') {
        return a.mins - b.mins;
      }

      if (subtaskSort === 'time_desc') {
        return b.mins - a.mins;
      }

      return 0;
    });
  }, [
    localSubs,
    subtaskFilter,
    subtaskSort,
  ]);

  function beginEditSubtask(subtask: Subtask) {
    setEditingSubtaskId(subtask.id);
    setEditingSubtaskText(subtask.text);
    setEditingSubtaskTime(fmtMins(subtask.mins));
    setSubtaskError('');
  }

  function cancelEditSubtask() {
    setEditingSubtaskId(null);
    setEditingSubtaskText('');
    setEditingSubtaskTime('');
    setSubtaskError('');
  }

  async function saveSubtaskEdit(subtask: Subtask) {
    const nextText =
      editingSubtaskText.trim();

    if (nextText.length === 0) {
      setSubtaskError(
        'Sub-task name cannot be empty'
      );
      return;
    }

    const nextMins =
      parseMins(editingSubtaskTime);

    if (
      nextMins === null ||
      nextMins < 0
    ) {
      setSubtaskError(
        'Could not read that time, try 15m, 1.5h, or 0m'
      );
      return;
    }

    setSavingSubtaskId(subtask.id);
    setSubtaskError('');

    const { error: updateError } =
      await supabase
        .from('subtasks')
        .update({
          text: nextText,
          mins: nextMins,
        })
        .eq('id', subtask.id);

    if (updateError) {
      console.error(
        'Could not update sub-task:',
        updateError
      );

      setSubtaskError(
        'Could not save this sub-task'
      );
      setSavingSubtaskId(null);
      return;
    }

    const updatedSubtask = {
      ...subtask,
      text: nextText,
      mins: nextMins,
    };

    setLocalSubs((current) =>
      current.map((item) =>
        item.id === subtask.id
          ? {
              ...item,
              text: nextText,
              mins: nextMins,
            }
          : item
      )
    );
    onSubtaskUpdated?.(task.id, updatedSubtask);

    setSavingSubtaskId(null);
    cancelEditSubtask();
  }

  function handleSubtaskKeyDown(
    event: React.KeyboardEvent<HTMLInputElement>,
    subtask: Subtask
  ) {
    if (event.key === 'Enter') {
      event.preventDefault();
      void saveSubtaskEdit(subtask);
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      cancelEditSubtask();
    }
  }

  async function handleSubtaskDelete(
    subtaskId: string,
    taskId: string,
    confirmed = false
  ) {
    const target = localSubs.find((item) => item.id === subtaskId);
    if (!confirmed && !(await requestConfirm({ message: `Delete sub-task "${target?.text || 'this step'}"?`, title: 'Delete sub-task', confirmLabel: 'Delete sub-task', cancelLabel: 'Keep it' }))) return;
    if (editingSubtaskId === subtaskId) {
      cancelEditSubtask();
    }

    setLocalSubs((current) =>
      current.filter(
        (item) => item.id !== subtaskId
      )
    );

    onDeleteSubtask(
      subtaskId,
      taskId
    );
  }

  function handleSubtaskToggle(
    subtask: Subtask
  ) {
    const nextDone = !subtask.done;

    setLocalSubs((current) =>
      current.map((item) =>
        item.id === subtask.id
          ? {
              ...item,
              done: nextDone,
            }
          : item
      )
    );

    onToggleSubtaskDone(
      subtask.id,
      task.id,
      subtask.done
    );
  }

  const subtasksBlock = (
    <div
      className={
        isPane
          ? 'desk-detail-panel'
          : 'subtask-panel'
      }
    >
      <div
        className={
          isPane
            ? 'desk-detail-panel-head'
            : 'subtask-header'
        }
      >
        <div
          className={
            isPane
              ? 'desk-detail-panel-title'
              : 'settings-panel-title'
          }
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            minWidth: 0,
          }}
        >
          <span>Sub-tasks</span>

          {localSubs.length > 0 && (
            <span className="mono desk-detail-count">
              {completedSubtasks}/{localSubs.length}
            </span>
          )}
        </div>

        <button
          type="button"
          className="subtask-add-btn"
          onClick={() =>
            setShowAddForm((current) => !current)
          }
          aria-expanded={showAddForm}
          aria-label={
            showAddForm
              ? 'Close sub-task form'
              : 'Add sub-task'
          }
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 5,
            minHeight: 44,
            padding: '5px 11px',
            border:
              '1px solid var(--line)',
            borderRadius: 999,
            background: showAddForm
              ? 'var(--wash)'
              : 'var(--paper)',
            color: 'var(--ink)',
            fontSize: 12,
            fontWeight: 600,
            lineHeight: 1,
            letterSpacing: '0.01em',
            whiteSpace: 'nowrap',
            cursor: 'pointer',
          }}
        >
          <span
            aria-hidden="true"
            style={{
              fontSize: 16,
              fontWeight: 400,
              lineHeight: 0.8,
              marginTop: -1,
            }}
          >
            +
          </span>

          <span>
            {showAddForm
              ? 'Close'
              : 'Add'}
          </span>
        </button>
      </div>

      {showAddForm && (
        <div className="subtask-add-row">
          <input
            type="text"
            placeholder="Sub-task"
            aria-label="Sub-task name"
            value={subDraftText}
            onChange={(e) =>
              setSubDraftText(
                e.target.value
              )
            }
            autoFocus
            onKeyDown={(event) => {
              if (
                event.key === 'Enter' &&
                subDraftText.trim().length > 0
              ) {
                event.preventDefault();
                onAddSubtask(task.id);
                setShowAddForm(false);
              }

              if (event.key === 'Escape') {
                event.preventDefault();
                setShowAddForm(false);
              }
            }}
          />

          <MicButton
            size="small"
            onResult={(spoken) => {
              const result = processCaptureSpeech({ text: spoken });
              const next = textForCaptureField(result);
              setSubDraftText(
                subDraftText.trim().length > 0
                  ? `${subDraftText.trim()} ${next}`
                  : next
              );
            }}
          />

          <input
            type="text"
            placeholder="15m"
            style={{ width: 60 }}
            value={subDraftTime}
            onChange={(e) =>
              setSubDraftTime(
                e.target.value
              )
            }
            aria-label="Sub-task estimate"
          />

          <button
            type="button"
            className="btn btn-ghost"
            style={{
              padding: '4px 10px',
              minHeight: 44,
              fontSize: 12,
            }}
            onClick={() => {
              onAddSubtask(task.id);
              setShowAddForm(false);
            }}
          >
            Add
          </button>
        </div>
      )}

      {localSubs.length > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
            marginTop: 10,
            marginBottom: 8,
          }}
        >
          <div
            role="group"
            aria-label="Sub-task filter"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              padding: 3,
              border:
                '1px solid var(--line)',
              borderRadius: 999,
              background:
                'var(--paper)',
            }}
          >
            {(
              [
                ['all', 'All'],
                ['open', 'Open'],
                ['done', 'Done'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() =>
                  setSubtaskFilter(value)
                }
                aria-pressed={
                  subtaskFilter === value
                }
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  minWidth: 44,
                  minHeight: 44,
                  border: subtaskFilter === value ? '1px solid var(--steel)' : '1px solid transparent',
                  borderRadius: 999,
                  padding: '0 12px',
                  background:
                    subtaskFilter === value
                      ? 'var(--surface)'
                      : 'transparent',
                  color:
                    subtaskFilter === value
                      ? 'var(--ink)'
                      : 'var(--ink-muted)',
                  fontSize: 11,
                  fontWeight:
                    subtaskFilter === value
                      ? 700
                      : 550,
                  cursor: 'pointer',
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            value={subtaskSort}
            onChange={(event) =>
              setSubtaskSort(
                event.target.value as SubtaskSort
              )
            }
            aria-label="Order sub-tasks"
            style={{
              minHeight: 44,
              padding: '5px 9px',
              border:
                '1px solid var(--line)',
              borderRadius: 999,
              background:
                'var(--paper)',
              color:
                'var(--ink-muted)',
              fontSize: 11,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <option value="original">
              Order: Original
            </option>
            <option value="alpha">
              Order: A–Z
            </option>
            <option value="time_asc">
              Order: Shortest
            </option>
            <option value="time_desc">
              Order: Longest
            </option>
          </select>
        </div>
      )}

      {visibleSubtasks.map((s) => {
        const editing =
          editingSubtaskId === s.id;

        if (editing) {
          return (
            <div
              key={s.id}
              className="subtask-row"
              style={{
                alignItems: 'flex-start',
                padding:
                  '8px 0',
              }}
            >
              <button
                type="button"
                className={
                  s.done
                    ? 'subtask-check done'
                    : 'subtask-check'
                }
                onClick={() =>
                  handleSubtaskToggle(s)
                }
                aria-label={
                  s.done
                    ? `Mark "${s.text}" incomplete`
                    : `Complete "${s.text}"`
                }
              >
                <svg className="motion-tick" viewBox="0 0 20 20" aria-hidden="true"><path d="M4.4 10.6l3.8 3.8 7.4-8.2" /></svg>
              </button>

              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  display: 'flex',
                  flexDirection:
                    'column',
                  gap: 7,
                }}
              >
                <input
                  type="text"
                  value={
                    editingSubtaskText
                  }
                  onChange={(event) =>
                    setEditingSubtaskText(
                      event.target.value
                    )
                  }
                  autoFocus
                  aria-label="Sub-task name"
                  onKeyDown={(event) =>
                    handleSubtaskKeyDown(
                      event,
                      s
                    )
                  }
                  style={{
                    width: '100%',
                    boxSizing:
                      'border-box',
                    minHeight: 44,
                    padding:
                      '7px 9px',
                    border:
                      '1px solid var(--line)',
                    borderRadius:
                      'var(--radius-sm)',
                    background:
                      'var(--paper)',
                    color:
                      'var(--ink)',
                    fontSize:
                      'var(--text-sm)',
                  }}
                />

                <div
                  style={{
                    display: 'flex',
                    alignItems:
                      'center',
                    gap: 7,
                    flexWrap:
                      'wrap',
                  }}
                >
                  <input
                    type="text"
                    value={
                      editingSubtaskTime
                    }
                    onChange={(event) =>
                      setEditingSubtaskTime(
                        event.target.value
                      )
                    }
                    aria-label="Sub-task estimate"
                    placeholder="15m"
                    onKeyDown={(event) =>
                      handleSubtaskKeyDown(
                        event,
                        s
                      )
                    }
                    style={{
                      width: 76,
                      minHeight: 44,
                      boxSizing:
                        'border-box',
                      padding:
                        '5px 8px',
                      border:
                        '1px solid var(--line)',
                      borderRadius:
                        'var(--radius-sm)',
                      background:
                        'var(--paper)',
                      color:
                        'var(--ink)',
                      fontSize: 12,
                    }}
                  />

                  <button
                    type="button"
                    className="btn btn-steel"
                    disabled={
                      savingSubtaskId ===
                      s.id
                    }
                    style={{
                      minHeight: 44,
                      padding:
                        '5px 10px',
                      fontSize: 12,
                    }}
                    onClick={() =>
                      void saveSubtaskEdit(
                        s
                      )
                    }
                  >
                    {savingSubtaskId ===
                    s.id
                      ? <ShimmerText>Saving…</ShimmerText>
                      : 'Save'}
                  </button>

                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={
                      savingSubtaskId ===
                      s.id
                    }
                    style={{
                      minHeight: 44,
                      padding:
                        '5px 10px',
                      fontSize: 12,
                    }}
                    onClick={
                      cancelEditSubtask
                    }
                  >
                    Cancel
                  </button>
                </div>

                {subtaskError && (
                  <span
                    style={{
                      color:
                        'var(--hazard)',
                      fontSize: 11,
                    }}
                  >
                    {subtaskError}
                  </span>
                )}
              </div>
            </div>
          );
        }

        return (
          <div
            key={s.id}
            className="subtask-row"
            style={{
              minHeight: 44,
            }}
          >
            <button
              type="button"
              className={
                s.done
                  ? 'subtask-check done'
                  : 'subtask-check'
              }
              onClick={() =>
                handleSubtaskToggle(s)
              }
              aria-label={
                s.done
                  ? `Mark "${s.text}" incomplete`
                  : `Complete "${s.text}"`
              }
            >
              <svg className="motion-tick" viewBox="0 0 20 20" aria-hidden="true"><path d="M4.4 10.6l3.8 3.8 7.4-8.2" /></svg>
            </button>

            <button
              type="button"
              className="subtask-edit-btn"
              onClick={() =>
                beginEditSubtask(s)
              }
              aria-label={`Edit sub-task "${s.text}"`}
              style={{
                flex: 1,
                minWidth: 0,
                padding: '4px 8px',
                border: '1px solid var(--line-subtle)',
                borderRadius: 10,
                background: 'var(--paper)',
                color: s.done
                  ? 'var(--ink-muted)'
                  : 'var(--ink)',
                textDecoration:
                  s.done
                    ? 'line-through'
                    : 'none',
                textAlign: 'left',
                fontSize:
                  'var(--text-sm)',
                lineHeight: 1.35,
                cursor: 'text',
              }}
            >
              {s.text}
            </button>

            <button
              type="button"
              onClick={() =>
                beginEditSubtask(s)
              }
              aria-label={`Edit estimate for "${s.text}"`}
              className="tag mono"
              style={{
                cursor: 'pointer',
                background:
                  'var(--paper)',
              }}
            >
              {fmtMins(s.mins)}
            </button>

            <HoldToConfirm
              className="btn btn-danger subtask-delete-btn"
              title="Hold to delete"
              onClickFallback={() => handleSubtaskDelete(s.id, task.id)}
              onConfirm={() => handleSubtaskDelete(s.id, task.id, true)}
              aria-label={`Delete sub-task "${s.text}"`}
            >
              ×
            </HoldToConfirm>
          </div>
        );
      })}

      {localSubs.length > 0 &&
        visibleSubtasks.length === 0 && (
          <div
            style={{
              padding:
                '14px 4px',
              color:
                'var(--ink-muted)',
              fontSize: 12,
            }}
          >
            {subtaskFilter === 'done'
              ? 'No completed sub-tasks.'
              : 'All sub-tasks are complete.'}
          </div>
        )}

      {localSubs.length === 0 &&
        !showAddForm &&
        isPane && (
          <p className="desk-detail-muted">
            Break this into steps if it helps.
          </p>
        )}
    </div>
  );


  const travelBlock = showTravelPref ? (
    <div className="detail-field">
      <span className="settings-label">Travel</span>
      <div className="day-toggle-row" role="group" aria-label="Travel">
        <button
          type="button"
          className={requiresVisit === null ? 'day-toggle-btn pill active' : 'day-toggle-btn pill'}
          aria-pressed={requiresVisit === null}
          onClick={() => {
            setRequiresVisit(null);
            commit(null);
          }}
        >
          Auto
        </button>
        <button
          type="button"
          className={requiresVisit === true ? 'day-toggle-btn pill active' : 'day-toggle-btn pill'}
          aria-pressed={requiresVisit === true}
          onClick={() => {
            setRequiresVisit(true);
            commit(true);
          }}
        >
          On route
        </button>
        <button
          type="button"
          className={requiresVisit === false ? 'day-toggle-btn pill active' : 'day-toggle-btn pill'}
          aria-pressed={requiresVisit === false}
          onClick={() => {
            setRequiresVisit(false);
            commit(false);
          }}
        >
          Not travel
        </button>
      </div>
    </div>
  ) : null;

  if (isPane) {
    const pane = (
      <div
        className={`desk-pane-detail${paneTarget ? ' desk-pane-detail--landscape' : ''}`}
        ref={dialogRef}
        role="region"
        aria-label="Task detail"
      >
        <div className="desk-detail desk-detail-dashboard desk-detail-pm">
          <header className="desk-detail-toolbar">
            <div className="desk-detail-toolbar-left">
              <span className="desk-detail-kicker">Task</span>
              {task.due_today ? (
                <span className="desk-detail-badge due">Due today</span>
              ) : null}
              {taskContextItems.length > 0 ? (
                <ContextLine
                  className="task-detail-context-line"
                  items={taskContextItems}
                  label="Task context"
                />
              ) : null}
              {task.status === 'active' ? (
                <span className="desk-detail-badge live">In progress</span>
              ) : null}
            </div>
            <button
              type="button"
              className="gear-btn"
              onClick={handleClose}
              aria-label="Close"
            >
              <CloseIcon />
            </button>
          </header>

          <input
            type="text"
            className="desk-detail-title"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => commit()}
            placeholder="Task name"
            aria-label="Task name"
          />

          <div className="desk-detail-insight-strip" aria-label="Task signal">
            {taskCreatedLabel ? (
              <span className="desk-insight-pill">{taskCreatedLabel}</span>
            ) : null}
            {task.estimate_mins > 0 ? (
              <span className="desk-insight-pill mono">
                {fmtMins(remainingForThis)} left
                {task.status === 'active' ? ` · ${fmtMins(liveLogged)} on the clock` : ''}
              </span>
            ) : (
              <span className="desk-insight-pill">Untimed</span>
            )}
            {localSubs.length > 0 ? (
              <span className="desk-insight-pill mono">
                {completedSubtasks}/{localSubs.length} steps
              </span>
            ) : null}
          </div>

          {fitNote ? (
            <p className="desk-detail-fit-note">{fitNote}</p>
          ) : null}

          {task.estimate_mins > 0 ? (
            <div className="desk-detail-progress">
              <div className="task-progress-track">
                <div
                  className="task-progress-fill"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          ) : null}

          {error ? <p className={`desk-detail-error ins-detail-state ins-detail-state--error ${errorShake}`}>{error}</p> : null}

          <div className="desk-detail-action-pills" role="group" aria-label="Task actions">
            <button
              type="button"
              className={
                task.due_today
                  ? 'detail-pill detail-pill-due is-on'
                  : 'detail-pill detail-pill-due'
              }
              onClick={() => onToggleDue(task.id, !!task.due_today)}
            >
              Due today
            </button>
            {task.estimate_mins > 0 ? (
              <button
                type="button"
                className="detail-pill detail-pill-primary"
                disabled={task.status !== 'active' && startDisabled}
                onClick={() => (task.status === 'active' ? onStop(task.id) : onStart(task.id))}
              >
                <TimerStateIcon active={task.status === 'active'} />
                <StateSwap swapKey={task.status === 'active'}>{task.status === 'active' ? 'Stop' : 'Start'}</StateSwap>
                {task.status === 'active' ? <span className="mono">{fmtMins(liveLogged)}</span> : null}
              </button>
            ) : null}
            <button
              type="button"
              className="detail-pill detail-pill-done"
              onClick={handleDone}
            >
              <CheckIcon done />
              Done
            </button>
          </div>

          <TaskConnections
            task={task}
            job={linkedJob}
            meetings={meetings}
            siblingTasks={siblingTasks}
            onOpenSibling={onOpenSibling}
          />

          <div className="desk-detail-grid desk-detail-grid-primary">
            <section className="desk-detail-panel desk-detail-panel-primary">
              <h3 className="desk-detail-panel-title">Info</h3>
              <TaskEmailEvidence task={task} />
              <TaskInfo
                value={task.info || ''}
                onSave={(info) => onSaveInfo(task.id, info)}
                surface="edit"
              />
            </section>

            {subtasksBlock}
          </div>

          <div className="desk-detail-grid">
            <section className="desk-detail-panel">
              <h3 className="desk-detail-panel-title">Schedule</h3>
              {task.intended_time ? (
                <p className="task-detail-scheduled-time">Scheduled for {fmtClock(task.intended_time)}</p>
              ) : null}
              <label className="desk-detail-field">
                <span className="desk-detail-label">Estimate</span>
                <input
                  type="text"
                  className="time-input desk-detail-input"
                  value={timeStr}
                  onChange={(e) => setTimeStr(e.target.value)}
                  onBlur={() => commit()}
                  placeholder="15m"
                />
              </label>
              <label className="desk-detail-field">
                <span className="desk-detail-label">Planned time</span>
                <input
                  type="time"
                  className="desk-detail-input"
                  value={intendedTime}
                  onChange={(e) => setIntendedTime(e.target.value)}
                  onBlur={() => commit()}
                  aria-label="Planned time"
                />
              </label>
              <label className="desk-detail-field">
                <span className="desk-detail-label">
                  {context === 'job' ? 'When' : 'Reminder'}
                </span>
                <div className="reminder-date-row">
                  <input
                    type="date"
                    className="desk-detail-input"
                    value={surfaceDate}
                    onChange={(e) => setSurfaceDate(e.target.value)}
                    onBlur={() => commit()}
                  />
                  {surfaceDate.length > 0 ? (
                    <button
                      type="button"
                      className="btn-text"
                      onClick={() => {
                        setSurfaceDate('');
                        commit();
                      }}
                    >
                      Clear
                    </button>
                  ) : null}
                </div>
              </label>
            </section>

            <section className="desk-detail-panel">
              <h3 className="desk-detail-panel-title">Context</h3>
              <label className="desk-detail-field">
                <span className="desk-detail-label">Location</span>
                <LocationAutocomplete
                  value={locationText}
                  placeholder="Where does this happen?"
                  onChange={setLocationText}
                  onPlaceSelected={(result) => {
                    setLocationText(result.formattedAddress);
                    setLocationCoords({ lat: result.lat, lng: result.lng });
                  }}
                />
                {locationText.length > 0 && !locationCoords ? (
                  <p className="desk-detail-muted">
                    Pick a suggestion for route-aware capacity.
                  </p>
                ) : null}
              </label>
              {travelBlock}
              <div className="desk-detail-field">
                <span className="desk-detail-label">Job</span>
                <TaskJobField
                  jobs={jobs}
                  jobId={task.job_id}
                  onMoveToJob={(jobId) => onMoveToJob(task.id, jobId)}
                />
              </div>
            </section>
          </div>

          <div className="desk-detail-footer">
            <TeamItemAction
              item={{
                kind: 'task',
                id: task.id,
                title: task.text,
                estimateMins: task.estimate_mins,
              }}
              label="Send task to a teammate"
            />
            <HoldToConfirm
              className="btn btn-danger"
              hint="Hold to delete"
              onClickFallback={() => {
                void requestConfirm({ message: `Delete "${task.text}"?`, title: 'Delete task', confirmLabel: 'Delete task', cancelLabel: 'Keep task' }).then((ok) => {
                  if (ok) {
                    onDelete(task.id);
                    onClose();
                  }
                });
              }}
              onConfirm={() => {
                onDelete(task.id);
                onClose();
              }}
            >
              Delete task
            </HoldToConfirm>
          </div>
        </div>
      </div>
    );
    // Portal the desktop inspector to the document so it is never trapped in
    // the scrolling Today board or below the fold. It stays a non-modal pane:
    // the day remains visible and usable beside it.
    if (typeof document === 'undefined') return pane;
    return createPortal(pane, paneTarget ?? document.body);
  }

  /* ── Mobile sheet ─────────────────────────────────────────────── */
  return (
    <div className="sheet-backdrop" onClick={handleClose}>
      <div
        ref={setSheetRef}
        style={sheetOriginStyle}
        className={[
          'sheet-panel',
          'act-sheet',
          'capture-sheet',
          'task-detail-sheet',
          'td-sheet',
          'motion-origin',
          sheetClosing ? 'motion-origin-out' : 'motion-origin-in',
          task.status === 'active' ? 'is-live' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Task"
      >
        <header className="td-hero">
          <div className="td-hero__top task-detail-header ins-detail-sheet-header">
            <span className="td-hero__eyebrow">
              Task / {task.status === 'active' ? 'In progress' : task.status === 'done' ? 'Complete' : task.due_today ? 'Due today' : 'Ready'}
            </span>
            <SheetDismiss onDismiss={handleClose} label="Close" />
          </div>
          {taskContextItems.length > 0 ? (
            <ContextLine
              className="task-detail-context-line"
              items={taskContextItems}
              label="Task context"
            />
          ) : null}

        {task.intended_time ? (
          <div className="task-detail-scheduled-time">Scheduled for {fmtClock(task.intended_time)}</div>
        ) : null}
        <textarea
          rows={2}
          className="task-detail-name td-hero__title"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => commit()}
          placeholder="Task name"
          aria-label="Task name"
        />

        {task.estimate_mins > 0 ? (
          <div className="task-detail-instrument">
            <div className="task-detail-instrument-metric">
              <strong className="mono">{fmtMins(remainingForThis)}</strong>
              <span>left on this task</span>
            </div>
            <div className="task-detail-instrument-side">
              {task.status === 'active' ? (
                <>
                  <span className="mono">{fmtMins(liveLogged)}</span>
                  <div>on the clock</div>
                </>
              ) : localSubs.length > 0 ? (
                <>
                  <span className="mono">
                    {completedSubtasks}/{localSubs.length}
                  </span>
                  <div>steps</div>
                </>
              ) : taskCreatedLabel ? (
                <div>{taskCreatedLabel}</div>
              ) : null}
            </div>
          </div>
        ) : null}

        {task.estimate_mins > 0 ? (
          <div className="task-progress-row">
            <div className="task-progress-track">
              <div
                className="task-progress-fill"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        ) : null}

        {fitNote ? <p className="task-detail-fit-note">{fitNote}</p> : null}

        {error ? (
          <p className={errorShake} style={{ color: 'var(--hazard)', fontSize: 12, margin: 0 }}>
            {error}
          </p>
        ) : null}

        <div className="task-detail-action-pills td-hero__chips" role="group" aria-label="Task actions">
          <button
            type="button"
            className={task.due_today ? 'td-chip is-on' : 'td-chip'}
            onClick={() => onToggleDue(task.id, !!task.due_today)}
          >
            Due today
          </button>
        </div>
        </header>

        <div className="td-body">
            <div className="detail-more-body">
              <h3 className="td-section__title">Schedule</h3>
              <span className="settings-label">Estimate</span>
              <div className="capture-row">
                <input
                  type="text"
                  className="time-input"
                  value={timeStr}
                  onChange={(e) => setTimeStr(e.target.value)}
                  onBlur={() => commit()}
                  placeholder="15m"
                  aria-label="Estimate"
                />
              </div>

              <h3 className="td-section__title">Place</h3>
              <LocationAutocomplete
                value={locationText}
                placeholder="Where?"
                onChange={setLocationText}
                onPlaceSelected={(result) => {
                  setLocationText(result.formattedAddress);
                  setLocationCoords({ lat: result.lat, lng: result.lng });
                }}
              />

              {travelBlock}

              <span className="settings-label">Planned time</span>
              <div className="capture-row">
                <input
                  type="time"
                  className="time-input"
                  value={intendedTime}
                  onChange={(e) => setIntendedTime(e.target.value)}
                  onBlur={() => commit()}
                  aria-label="Planned time"
                />
              </div>

              <span className="settings-label">
                {context === 'job' ? 'When' : 'Later day'}
              </span>
              <div className="reminder-date-row">
                <input
                  type="date"
                  aria-label={context === 'job' ? 'When' : 'Later day'}
                  value={surfaceDate}
                  onChange={(e) => setSurfaceDate(e.target.value)}
                  onBlur={() => commit()}
                />
                {surfaceDate.length > 0 ? (
                  <button
                    type="button"
                    className="btn-text"
                    onClick={() => {
                      setSurfaceDate('');
                      commit();
                    }}
                  >
                    Clear
                  </button>
                ) : null}
              </div>

              <div className="task-detail-job-section">
                <TaskJobField
                  jobs={jobs}
                  jobId={task.job_id}
                  onMoveToJob={(jobId) => onMoveToJob(task.id, jobId)}
                />
              </div>

              <TaskConnections
                task={task}
                job={linkedJob}
                meetings={meetings}
                siblingTasks={siblingTasks}
                onOpenSibling={onOpenSibling}
              />

            </div>

        <section className="detail-primary-block">
          <h3 className="detail-primary-title">Info</h3>
          <TaskEmailEvidence task={task} />
          <TaskInfo
            value={task.info || ''}
            onSave={(info) => onSaveInfo(task.id, info)}
            surface="edit"
          />
        </section>

        {subtasksBlock}

        <TeamItemAction
          item={{
            kind: 'task',
            id: task.id,
            title: task.text,
            estimateMins: task.estimate_mins,
          }}
          label="Send task to a teammate"
          className="btn btn-ghost task-detail-team"
        />

        <HoldToConfirm
          className="btn btn-danger task-detail-delete"
          hint="Hold to delete"
          onClickFallback={() => {
            void requestConfirm({ message: `Delete "${task.text}"?`, title: 'Delete task', confirmLabel: 'Delete task', cancelLabel: 'Keep task' }).then((ok) => {
              if (ok) {
                onDelete(task.id);
                onClose();
              }
            });
          }}
          onConfirm={() => {
            onDelete(task.id);
            onClose();
          }}
        >
          Delete task
        </HoldToConfirm>

        <div className="td-footer">
          <MagneticButton type="button" className="td-footer__primary" onClick={handleClose}>
            Save changes
          </MagneticButton>
          <button type="button" className="td-footer__ghost" onClick={handleDone}>
            Done
          </button>
        </div>
        </div>
      </div>
    </div>
  );
}
