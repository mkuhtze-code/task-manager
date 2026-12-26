'use client';

/**
 * The Day dial: a read-only view of the rest of the workday.
 * Tap, drag or use the arrow keys on the ring to preview a time.
 * Tap a stat box to see what makes up that number and act on it.
 */

import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { PopNumber, StateSwap } from '@/lib/ui/motion';
import { emitWalkthroughAction } from '@/lib/help/walkthrough';
import {
  buildDayDialPreview,
  dayDialEndMs,
  deriveDayDialModel,
  deriveDayDialSummary,
  fittingGapTasks,
  fittingRoomCandidates,
  fmtClock24,
  jumpDayDialPreviewToEnd,
  nextFixedAfterNow,
  previewAtFraction,
  previewAtNowPlus,
  previewFixedSentence,
  previewRoomSentence,
  stepDayDialPreview,
  statusMessageForDial,
  unbookedDialTasks,
  wholeMinutes,
  type DayDialData,
  type DayDialSegment,
  type DayDialTaskItem,
} from '@/lib/today/dayDial';
import { fmtMins } from '@/lib/timeFormat';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import {
  SWIPE_LOCK_DISTANCE,
  beginSwipeLock,
  updateSwipeLock,
} from '@/lib/gestures/swipe';
import './DayDial.css';

const SIZE = 280;
const CENTER = SIZE / 2;
const RADIUS = 112;
const HANDLE_STEP_MINS = 5;
const HANDLE_PAGE_MINS = 15;

type StatPanel = 'committed' | 'workday' | 'room' | 'gap';

function arcPath(startFraction: number, endFraction: number, radius: number): string {
  const start = clamp(startFraction, 0, 1);
  const end = clamp(endFraction, 0, 1);
  if (end - start <= 0.00001) return '';
  if (end - start >= 0.99999) {
    return [
      `M ${CENTER} ${CENTER - radius}`,
      `A ${radius} ${radius} 0 1 1 ${CENTER} ${CENTER + radius}`,
      `A ${radius} ${radius} 0 1 1 ${CENTER} ${CENTER - radius}`,
    ].join(' ');
  }
  const startAngle = start * Math.PI * 2 - Math.PI / 2;
  const endAngle = end * Math.PI * 2 - Math.PI / 2;
  const x1 = CENTER + radius * Math.cos(startAngle);
  const y1 = CENTER + radius * Math.sin(startAngle);
  const x2 = CENTER + radius * Math.cos(endAngle);
  const y2 = CENTER + radius * Math.sin(endAngle);
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;
  return `M ${x1} ${y1} A ${radius} ${radius} 0 ${largeArc} 1 ${x2} ${y2}`;
}

function segmentAtFraction(segments: DayDialSegment[], fraction: number): DayDialSegment | null {
  const normalised = ((fraction % 1) + 1) % 1;
  return segments.find((segment) =>
    normalised >= segment.startFraction && normalised < segment.endFraction
  ) ?? segments.find((segment) => segment.endFraction >= 1 && normalised >= segment.startFraction) ?? null;
}

export type DayDialProps = {
  open: boolean;
  onClose: () => void;
  /** Close the dial before opening another sheet, without returning focus here. */
  onNavigate?: () => void;
  data: DayDialData;
  weekdayLabel: string;
  dateOnlyLabel: string;
  readLabel?: string | null;
  onOpenTask?: (taskId: string) => void;
  onAddWork?: () => void;
  onOpenMap?: () => void;
  onEditCommitment?: (meetingId: string) => void;
  /** Open the selected booked segment through Today's shared selection. */
  onOpenSegment?: (segment: DayDialSegment) => void;
  /** Pull an open task into an exact free gap at the gap start. */
  onPullTaskIntoGap?: (taskId: string, startMs: number) => Promise<boolean | void> | boolean | void;
  /** Inline landscape ring: a gap selection is shown in the right pane. */
  onSelectGap?: (gap: DayDialSegment) => void;
  selectedGapId?: string | null;
  variant?: 'sheet' | 'inline';
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function DayDial({
  open,
  onClose,
  onNavigate,
  data,
  weekdayLabel,
  dateOnlyLabel,
  readLabel = null,
  onOpenTask,
  onAddWork,
  onOpenMap,
  onEditCommitment,
  onOpenSegment,
  onPullTaskIntoGap,
  onSelectGap,
  selectedGapId: selectedGapIdProp = null,
  variant = 'sheet',
}: DayDialProps) {
  const titleId = useId();
  const hintId = useId();
  const panelId = useId();
  const dialogRef = useDialogA11y(onClose, { trapFocus: open && variant !== 'inline' });

  const [mounted, setMounted] = useState(false);
  const [panel, setPanel] = useState<StatPanel | null>(null);
  const [selectedGapId, setSelectedGapId] = useState<string | null>(null);
  const [previewMs, setPreviewMs] = useState<number | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const [pullingTaskId, setPullingTaskId] = useState<string | null>(null);
  const [pullError, setPullError] = useState<string | null>(null);

  const svgRef = useRef<SVGSVGElement>(null);
  const handleRef = useRef<HTMLButtonElement>(null);
  const committedRef = useRef<HTMLButtonElement>(null);
  const workdayRef = useRef<HTMLButtonElement>(null);
  const roomRef = useRef<HTMLButtonElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    pointerType: string;
    startX: number;
    startY: number;
    moved: boolean;
    axis: 'horizontal' | 'vertical' | null;
    fromHandle: boolean;
  } | null>(null);

  const model = deriveDayDialModel(data);
  const summary = deriveDayDialSummary(data);
  const previewEnabled = model.state !== 'outside' && model.state !== 'ended' && model.workdayLeftMins > 0;
  const endMs = dayDialEndMs(data);
  const activeGapId = variant === 'inline' ? selectedGapIdProp : selectedGapId;
  const selectedGap = panel === 'gap' && selectedGapId
    ? summary.segments.find((segment) => segment.id === selectedGapId) ?? null
    : null;
  const gapCandidates = selectedGap ? fittingGapTasks(data, selectedGap, summary.segments) : [];

  useEffect(() => {
    if (!open) {
      setPanel(null);
      setSelectedGapId(null);
      setPreviewMs(null);
      setMounted(false);
      setPullError(null);
      setPullingTaskId(null);
      dragRef.current = null;
      setScrubbing(false);
      return;
    }
    const frame = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (previewMs == null) return;
    if (!previewEnabled || previewMs < data.nowMs) {
      setPreviewMs(null);
    }
  }, [data.nowMs, previewEnabled, previewMs]);

  if (!open || typeof document === 'undefined') return null;

  const preview =
    previewMs != null && previewEnabled ? buildDayDialPreview(data, previewMs) : null;
  const stalePreview = previewMs != null && !previewEnabled;
  const hasPreview = preview != null && !stalePreview;
  const elapsedForHandle = hasPreview ? preview.elapsedMins : 0;
  const handleFraction = previewEnabled && model.workdayLeftMins > 0
    ? clamp(elapsedForHandle / model.workdayLeftMins, 0, 1)
    : 0;
  const handleAngle = handleFraction * Math.PI * 2 - Math.PI / 2;
  const handleX = CENTER + RADIUS * Math.cos(handleAngle);
  const handleY = CENTER + RADIUS * Math.sin(handleAngle);

  const tasks = data.tasks.filter((task) => wholeMinutes(task.minutes) > 0);
  const bookedLabel = `Booked ${fmtMins(summary.bookedMins)} of ${fmtMins(model.workdayLeftMins)}`;
  const workdayValue =
    model.state === 'outside'
      ? 'Outside'
      : model.state === 'ended'
        ? 'Ended'
        : fmtMins(model.workdayLeftMins);
  const roomLabel = model.state === 'over' ? 'Over by' : 'Room';
  const roomValue =
    model.state === 'over'
      ? fmtMins(model.overMins)
      : model.state === 'outside' || model.state === 'ended'
        ? '—'
        : fmtMins(model.roomMins);
  const roomState = model.state === 'over' ? 'over' : model.state;

  let kicker: string;
  let headline: string;
  let load: string;
  if (hasPreview) {
    kicker = 'Preview at';
    headline = preview.clockLabel;
    load = preview.atEnd ? 'End of workday' : `${fmtMins(preview.workdayLeftMins)} of workday left`;
  } else if (model.state === 'available') {
    kicker = 'Left in the day';
    headline = fmtMins(model.workdayLeftMins);
    load = bookedLabel;
  } else if (model.state === 'clear') {
    kicker = 'Day clear';
    headline = fmtMins(model.workdayLeftMins);
    load = 'Nothing committed yet';
  } else if (model.state === 'full') {
    kicker = 'Day full';
    headline = '0m room';
    load = '100% committed';
  } else if (model.state === 'over') {
    kicker = 'Over the workday';
    headline = fmtMins(model.overMins);
    load = `${fmtMins(model.overMins)} more than is left`;
  } else if (model.state === 'outside') {
    kicker = 'Outside work hours';
    headline = 'Day off';
    load = 'No workday today';
  } else {
    kicker = 'Workday ended';
    headline = 'Ended';
    load = data.workEnd ? `Work hours ended at ${data.workEnd}` : 'No workday time left';
  }

  const status = statusMessageForDial(data, model, readLabel);
  const hint = previewEnabled
    ? 'Tap a gap or booked block. Drag the handle to preview a time.'
    : model.state === 'outside'
      ? 'No workday today to preview'
      : 'No workday time left to preview';

  const handleValueText = hasPreview
    ? `${preview.clockLabel}, ${preview.atEnd ? 'end of workday' : `${fmtMins(preview.workdayLeftMins)} of workday left`}`
    : `Now, ${fmtMins(model.workdayLeftMins)} of workday left`;

  function setPreviewForUser(nextMs: number | null) {
    setPanel(null);
    setPreviewMs(nextMs);
    if (nextMs != null) emitWalkthroughAction('dial-turn');
  }

  function jumpToPreview(nextMs: number | null) {
    setPanel(null);
    setPreviewMs(nextMs);
    requestAnimationFrame(() => handleRef.current?.focus());
  }

  function closePanelAndRestoreFocus() {
    const current = panel;
    setPanel(null);
    requestAnimationFrame(() => {
      if (current === 'committed') committedRef.current?.focus();
      else if (current === 'workday') workdayRef.current?.focus();
      else if (current === 'room') roomRef.current?.focus();
      else handleRef.current?.focus();
    });
  }

  function selectPanel(next: StatPanel) {
    if (panel === next) {
      setPanel(null);
      setSelectedGapId(null);
      return;
    }
    setPanel(next);
    setSelectedGapId(null);
    setPreviewMs(null);
  }

  function openBookedSegment(segment: DayDialSegment) {
    if (segment.kind === 'free') return;
    if (onOpenSegment) {
      leaveForAction(() => onOpenSegment(segment));
      return;
    }
    if (segment.taskId && onOpenTask) {
      leaveForAction(() => onOpenTask(segment.taskId!));
      return;
    }
    if (segment.editable && segment.recordId && onEditCommitment) {
      leaveForAction(() => onEditCommitment(segment.recordId!));
      return;
    }
    if (segment.href) {
      leaveForAction(() => { window.location.href = segment.href!; });
    }
  }

  function selectGap(segment: DayDialSegment) {
    if (variant === 'inline' && onSelectGap) {
      setPreviewMs(null);
      onSelectGap(segment);
      return;
    }
    setPreviewMs(null);
    setSelectedGapId(segment.id);
    setPanel('gap');
    setPullError(null);
  }

  async function pullTask(task: DayDialTaskItem) {
    if (!selectedGap || !onPullTaskIntoGap || pullingTaskId) return;
    setPullingTaskId(task.id);
    setPullError(null);
    try {
      const result = await onPullTaskIntoGap(task.id, selectedGap.startMs);
      if (result === false) {
        setPullError('Could not move this task into the gap. Its old time was kept.');
        return;
      }
      setPanel(null);
      setSelectedGapId(null);
      if (variant === 'sheet') onClose();
    } catch {
      setPullError('Could not move this task into the gap. Its old time was kept.');
    } finally {
      setPullingTaskId(null);
    }
  }

  function leaveForAction(action: () => void) {
    onNavigate?.();
    action();
  }

  function handleHandleKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (!previewEnabled) return;
    if (event.key === 'Home') {
      event.preventDefault();
      setPreviewMs(null);
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      setPreviewForUser(jumpDayDialPreviewToEnd(data));
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!hasPreview) setPreviewForUser(data.nowMs);
      return;
    }
    const deltas: Record<string, number> = {
      ArrowLeft: -HANDLE_STEP_MINS,
      ArrowDown: -HANDLE_STEP_MINS,
      ArrowRight: HANDLE_STEP_MINS,
      ArrowUp: HANDLE_STEP_MINS,
      PageDown: -HANDLE_PAGE_MINS,
      PageUp: HANDLE_PAGE_MINS,
    };
    const delta = deltas[event.key];
    if (delta == null) return;
    event.preventDefault();
    setPanel(null);
    setPreviewMs(stepDayDialPreview(data, previewMs, delta));
  }

  function fractionFromPoint(clientX: number, clientY: number): number {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return 0;
    const x = ((clientX - rect.left) / rect.width) * SIZE;
    const y = ((clientY - rect.top) / rect.height) * SIZE;
    const angle = Math.atan2(y - CENTER, x - CENTER);
    let fraction = (angle + Math.PI / 2) / (Math.PI * 2);
    fraction = ((fraction % 1) + 1) % 1;
    // The top of the ring means "now", so both sides of 12 o'clock snap to live.
    if (fraction < 0.008 || fraction > 0.992) fraction = 0;
    return fraction;
  }

  function previewFromPointer(clientX: number, clientY: number, stepped: boolean): number | null {
    const fraction = fractionFromPoint(clientX, clientY);
    if (!stepped) return previewAtFraction(data, fraction);
    const rawMins = fraction * model.workdayLeftMins;
    const steppedMins = clamp(
      Math.round(rawMins / HANDLE_STEP_MINS) * HANDLE_STEP_MINS,
      0,
      model.workdayLeftMins,
    );
    if (steppedMins <= 0) return null;
    return data.nowMs + steppedMins * 60_000;
  }

  function beginScrub(event: ReactPointerEvent, fromHandle: boolean) {
    if (!previewEnabled) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const svg = svgRef.current;
    if (!svg) return;
    try {
      svg.setPointerCapture(event.pointerId);
    } catch {
      /* Some embedded browsers do not allow pointer capture. Move/up still work in the ring. */
    }
    dragRef.current = {
      pointerId: event.pointerId,
      pointerType: event.pointerType || 'mouse',
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      axis: null,
      fromHandle,
    };
    if ((event.pointerType || 'mouse') !== 'touch') setScrubbing(true);
  }

  function abortScrub() {
    const drag = dragRef.current;
    dragRef.current = null;
    setScrubbing(false);
    if (!drag) return;
    try {
      svgRef.current?.releasePointerCapture(drag.pointerId);
    } catch {
      /* Capture may already be released. */
    }
  }

  function handlePointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.axis) {
      const touch = drag.pointerType === 'touch';
      const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
      if (touch) {
        if (distance < SWIPE_LOCK_DISTANCE) return;
        const lock = updateSwipeLock(
          beginSwipeLock(drag.startX, drag.startY),
          event.clientX,
          event.clientY,
        );
        drag.axis = lock.axis;
        if (drag.axis !== 'horizontal') {
          // A vertical drag scrolls the sheet. Do not scrub the ring.
          abortScrub();
          return;
        }
        drag.moved = true;
        setScrubbing(true);
      } else {
        if (distance < 4) return;
        drag.axis = 'horizontal';
        drag.moved = true;
      }
    }
    if (!drag.moved || drag.axis !== 'horizontal') return;
    setPreviewForUser(previewFromPointer(event.clientX, event.clientY, true));
  }

  function endScrub(event: ReactPointerEvent<SVGSVGElement>, cancelled: boolean) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setScrubbing(false);
    try {
      svgRef.current?.releasePointerCapture(event.pointerId);
    } catch {
      /* Capture may already be released. */
    }
    if (cancelled) return;
    if (!drag.moved) {
      if (drag.fromHandle) {
        // A tap on the handle opens the preview at the current time while live.
        if (!hasPreview) setPreviewForUser(data.nowMs);
        return;
      }
      const tapped = segmentAtFraction(summary.segments, fractionFromPoint(event.clientX, event.clientY));
      if (tapped) {
        if (tapped.kind === 'free') selectGap(tapped);
        else openBookedSegment(tapped);
        return;
      }
      setPreviewForUser(previewFromPointer(event.clientX, event.clientY, false));
    }
  }

  function renderTaskRow(task: DayDialTaskItem) {
    const minutes = wholeMinutes(task.minutes);
    const meta = `${task.inferred ? 'Est. ' : ''}${fmtMins(minutes)}`;
    const content = (
      <>
        <span className="day-dial__row-copy"><strong>{task.title}</strong></span>
        <span className="day-dial__row-meta">{meta}</span>
        {onOpenTask ? <span className="day-dial__row-go" aria-hidden="true">›</span> : null}
      </>
    );
    return onOpenTask ? (
      <button
        key={task.id}
        type="button"
        className="day-dial__row"
        onClick={() => leaveForAction(() => onOpenTask(task.id))}
        aria-label={`Open task: ${task.title}, ${meta}`}
      >
        {content}
      </button>
    ) : (
      <div key={task.id} className="day-dial__row is-static">{content}</div>
    );
  }

  const fitting = fittingRoomCandidates(data, model.roomMins);
  const previewPlusHour = previewAtNowPlus(data, 60);
  const nextFixed = nextFixedAfterNow(data);
  const nextSegment = summary.next;
  const nextSegmentLabel = nextSegment
    ? nextSegment.running
      ? `Now · until ${fmtClock24(nextSegment.endMs)} · ${nextSegment.label}`
      : `${fmtClock24(nextSegment.startMs)} · ${nextSegment.label}`
    : null;
  const shortestUnbooked = [...unbookedDialTasks(data, summary.segments)]
    .sort((a, b) => wholeMinutes(a.minutes) - wholeMinutes(b.minutes))[0] ?? null;
  const noGapFitMessage = shortestUnbooked
    ? `Nothing fits. The shortest open task is ${shortestUnbooked.title} (${fmtMins(shortestUnbooked.minutes)}).`
    : 'No open task fits in this gap.';
  const windowLabel =
    data.workStart && data.workEnd ? `${data.workStart}–${data.workEnd}` : null;
  const canAddWork =
    onAddWork != null &&
    (model.state === 'available' || model.state === 'clear') &&
    model.roomMins > 0;

  const card = (
      <div
        ref={variant === 'inline' ? undefined : dialogRef}
        className="day-dial__card"
        data-open={variant === 'inline' ? 'true' : mounted ? 'true' : 'false'}
        data-state={model.state}
        data-panel={panel ?? undefined}
        data-preview={hasPreview ? 'true' : 'false'}
        data-scrubbing={scrubbing ? 'true' : undefined}
        role={variant === 'inline' ? undefined : 'dialog'}
        aria-modal={variant === 'inline' ? undefined : true}
        aria-labelledby={variant === 'inline' ? undefined : titleId}
        data-testid="day-dial"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="day-dial__head">
          <div>
            <p className="day-dial__eyebrow">The day</p>
            <h2 id={titleId}>{weekdayLabel}, {dateOnlyLabel}</h2>
          </div>
          <button type="button" className="day-dial__close" onClick={onClose} aria-label="Close the day dial">
            ×
          </button>
        </header>

        <div className="day-dial__stage">
          <p className="day-dial__hint" id={hintId}>
            {previewEnabled ? <span className="day-dial__now-key" aria-hidden="true">Now</span> : null}
            <span>{hint}</span>
          </p>

          <div className="day-dial__dial">
            <svg
              ref={svgRef}
              className="day-dial__svg"
              viewBox={`0 0 ${SIZE} ${SIZE}`}
              aria-hidden="true"
              onPointerMove={handlePointerMove}
              onPointerUp={(event) => endScrub(event, false)}
              onPointerCancel={(event) => endScrub(event, true)}
            >
              <circle className="day-dial__track" cx={CENTER} cy={CENTER} r={RADIUS} />
              <circle className="day-dial__inner" cx={CENTER} cy={CENTER} r={RADIUS - 28} />

              {Array.from({ length: 12 }, (_, index) => {
                const major = index % 3 === 0;
                const length = major ? 10 : 5;
                const radians = (index * 30 - 90) * (Math.PI / 180);
                const outer = RADIUS + 16;
                const inner = outer - length;
                return (
                  <line
                    key={index}
                    className={major ? 'day-dial__tick is-major' : 'day-dial__tick'}
                    x1={CENTER + outer * Math.cos(radians)}
                    y1={CENTER + outer * Math.sin(radians)}
                    x2={CENTER + inner * Math.cos(radians)}
                    y2={CENTER + inner * Math.sin(radians)}
                  />
                );
              })}

              {summary.segments.map((segment) => {
                const path = arcPath(segment.startFraction, segment.endFraction, RADIUS);
                if (!path) return null;
                const selected = activeGapId === segment.id;
                return (
                  <path
                    key={segment.id}
                    className={`day-dial__segment is-${segment.kind}${selected ? ' is-selected' : ''}`}
                    data-testid={`day-dial-segment-${segment.kind}`}
                    data-segment-id={segment.id}
                    d={path}
                  />
                );
              })}

              {model.state === 'over' ? (
                <circle className="day-dial__over-rim" cx={CENTER} cy={CENTER} r={RADIUS + 10} />
              ) : null}

              {previewEnabled ? (
                <g className="day-dial__now-marker" data-testid="day-dial-now">
                  <line x1={CENTER} y1={CENTER - RADIUS - 20} x2={CENTER} y2={CENTER - RADIUS + 4} />
                  <circle cx={CENTER} cy={CENTER - RADIUS - 20} r={3.2} />
                </g>
              ) : null}

              <circle
                className="day-dial__hit"
                data-testid="day-dial-ring"
                cx={CENTER}
                cy={CENTER}
                r={RADIUS}
                onPointerDown={(event) => beginScrub(event, false)}
                style={{ pointerEvents: previewEnabled ? 'stroke' : 'none' }}
              />
            </svg>

            <div className="day-dial__centre">
              <span className="day-dial__kicker">{kicker}</span>
              <PopNumber as="strong" className="day-dial__headline" value={headline} />
              <StateSwap swapKey={load} className="day-dial__load">{load}</StateSwap>
            </div>

            {previewEnabled ? (
              <button
                ref={handleRef}
                type="button"
                role="slider"
                className="day-dial__handle"
                data-testid="day-dial-handle"
                style={{ left: `${(handleX / SIZE) * 100}%`, top: `${(handleY / SIZE) * 100}%` }}
                aria-label="Preview time in the workday"
                aria-valuemin={0}
                aria-valuemax={model.workdayLeftMins}
                aria-valuenow={hasPreview ? preview.elapsedMins : 0}
                aria-valuetext={handleValueText}
                aria-describedby={hintId}
                onKeyDown={handleHandleKeyDown}
                onPointerDown={(event) => beginScrub(event, true)}
              >
                <span className="day-dial__handle-grip" aria-hidden="true">
                  <i /><i /><i />
                </span>
              </button>
            ) : null}
          </div>
        </div>

        <p className={`day-dial__read${hasPreview ? ' is-preview' : ''}`} data-state={model.state}>
          {status}
        </p>

        {nextSegment && nextSegmentLabel ? (
          <button
            type="button"
            className="day-dial__next"
            data-testid="day-dial-next"
            onClick={() => openBookedSegment(nextSegment)}
            aria-label={`Open ${nextSegment.running ? 'current' : 'next'} item: ${nextSegment.label}, ${fmtClock24(nextSegment.startMs)}`}
          >
            <span className="day-dial__next-kicker">{nextSegment.running ? 'Now' : 'Next'}</span>
            <strong>{nextSegment.label}</strong>
            <span className="day-dial__next-time">{nextSegmentLabel.split(' · ').slice(0, nextSegment.running ? 2 : 1).join(' · ')}</span>
          </button>
        ) : null}

        {summary.offPlan ? (
          <p className="day-dial__offplan" data-testid="day-dial-offplan">{summary.offPlan}</p>
        ) : null}

        {data.waiting && data.waiting.length > 0 ? (
          <div className="day-dial__waiting" data-testid="day-dial-waiting">
            <span className="day-dial__waiting-kicker">Waiting</span>
            <ul>
              {data.waiting.map((item) => (
                <li key={item.id}>
                  <strong>{item.title}</strong>
                  {item.blockedBy
                    ? ` — blocked by ${item.blockedBy}`
                    : item.trigger
                      ? ` — ${item.trigger}`
                      : ' — blocked'}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {summary.segments.length > 0 ? (
          <div className="day-dial__legend" aria-hidden="true">
            <span><i className="is-work" />Work</span>
            <span><i className="is-meeting" />Meetings</span>
            {summary.segments.some((segment) => segment.kind === 'calendar') ? <span><i className="is-calendar" />Calendar</span> : null}
            <span><i className="is-travel" />Travel</span>
            <span><i className="is-drive" />Drive</span>
            <span><i className="is-free" />Free</span>
          </div>
        ) : null}

        <div className="day-dial__stats" role="group" aria-label="Day capacity details">
          <button
            type="button"
            ref={committedRef}
            className="day-dial__stat"
            data-stat="committed"
            aria-pressed={panel === 'committed'}
            aria-controls={panel === 'committed' ? panelId : undefined}
            aria-label={`Committed: ${fmtMins(model.committedMins)}. ${panel === 'committed' ? 'Close' : 'Open'} details.`}
            onClick={() => selectPanel('committed')}
          >
            <span className="day-dial__stat-label">Committed</span>
            <strong>{fmtMins(model.committedMins)}</strong>
            <span className="day-dial__stat-caret" aria-hidden="true">▾</span>
          </button>
          <button
            type="button"
            ref={workdayRef}
            className="day-dial__stat"
            data-stat="workday"
            aria-pressed={panel === 'workday'}
            aria-controls={panel === 'workday' ? panelId : undefined}
            aria-label={`Workday left: ${workdayValue}. ${panel === 'workday' ? 'Close' : 'Open'} details.`}
            onClick={() => selectPanel('workday')}
          >
            <span className="day-dial__stat-label">Workday left</span>
            <strong>{workdayValue}</strong>
            <span className="day-dial__stat-caret" aria-hidden="true">▾</span>
          </button>
          <button
            type="button"
            ref={roomRef}
            className="day-dial__stat"
            data-stat="room"
            data-state={roomState}
            aria-pressed={panel === 'room'}
            aria-controls={panel === 'room' ? panelId : undefined}
            aria-label={`${roomLabel}: ${roomValue}. ${panel === 'room' ? 'Close' : 'Open'} details.`}
            onClick={() => selectPanel('room')}
          >
            <span className="day-dial__stat-label">{roomLabel}</span>
            <strong>{roomValue}</strong>
            <span className="day-dial__stat-caret" aria-hidden="true">▾</span>
          </button>
        </div>

        {panel === 'committed' ? (
          <section className="day-dial__panel" id={panelId} aria-label="Committed details">
            <div className="day-dial__panel-head">
              <div>
                <p className="day-dial__panel-kicker">Committed</p>
                <h3>{fmtMins(model.committedMins)}</h3>
              </div>
              <button
                type="button"
                className="day-dial__panel-close"
                onClick={closePanelAndRestoreFocus}
                aria-label="Close details"
              >
                ×
              </button>
            </div>

            {model.state === 'over' ? (
              <p className="day-dial__panel-warn">
                Committed is {fmtMins(model.overMins)} more than the workday can hold.
              </p>
            ) : null}

            {model.committedMins === 0 ? (
              <p className="day-dial__panel-text">Nothing is counted in Committed yet.</p>
            ) : (
              <>
                <p className="day-dial__panel-text">This work counts against the rest of your workday.</p>

                {model.categories.tasks > 0 ? (
                  <div className="day-dial__section">
                    <h4>Tasks <span>{fmtMins(model.categories.tasks)}</span></h4>
                    {tasks.length > 0 ? (
                      <div className="day-dial__rows">{tasks.map(renderTaskRow)}</div>
                    ) : (
                      <p className="day-dial__fine">Task details are in Today.</p>
                    )}
                  </div>
                ) : null}

                {model.categories.fixed > 0 ? (
                  <div className="day-dial__section">
                    <h4>Meetings and fixed time <span>{fmtMins(model.categories.fixed)}</span></h4>
                    {data.fixedItems.length > 0 ? (
                      <div className="day-dial__rows">
                        {data.fixedItems.map((item) => {
                          const editable = Boolean(item.editable && item.recordId && onEditCommitment);
                          const content = (
                            <>
                              <span className="day-dial__row-copy">
                                <strong>{item.title}</strong>
                                {item.timeLabel ? <small>{item.timeLabel}</small> : null}
                              </span>
                              {editable ? <span className="day-dial__row-go" aria-hidden="true">Edit ›</span> : null}
                            </>
                          );
                          return editable && item.recordId && onEditCommitment ? (
                            <button
                              key={item.id}
                              type="button"
                              className="day-dial__row"
                              onClick={() => leaveForAction(() => onEditCommitment(item.recordId!))}
                              aria-label={`Edit commitment: ${item.title}${item.timeLabel ? `, ${item.timeLabel}` : ''}`}
                            >
                              {content}
                            </button>
                          ) : (
                            <div key={item.id} className="day-dial__row is-static">{content}</div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="day-dial__fine">Fixed time details are in Today.</p>
                    )}
                    {data.fixedNote ? <p className="day-dial__fine">{data.fixedNote}</p> : null}
                  </div>
                ) : null}

                {model.categories.travel > 0 ? (
                  <div className="day-dial__section">
                    <h4>Travel <span>{fmtMins(model.categories.travel)}</span></h4>
                    <div className="day-dial__row is-static">
                      <span className="day-dial__row-copy">
                        <strong>{data.travelLabel || 'Travel'}</strong>
                      </span>
                      <span className="day-dial__row-meta">{fmtMins(model.categories.travel)}</span>
                      {data.hasRoute && onOpenMap ? (
                        <button
                          type="button"
                          className="day-dial__inline-action"
                          onClick={() => leaveForAction(onOpenMap)}
                          aria-label="Open map for travel"
                        >
                          Open map
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </section>
        ) : null}

        {panel === 'workday' ? (
          <section className="day-dial__panel" id={panelId} aria-label="Workday left details">
            <div className="day-dial__panel-head">
              <div>
                <p className="day-dial__panel-kicker">Workday left</p>
                <h3>{workdayValue}</h3>
              </div>
              <button
                type="button"
                className="day-dial__panel-close"
                onClick={closePanelAndRestoreFocus}
                aria-label="Close details"
              >
                ×
              </button>
            </div>
            <p className="day-dial__panel-text">
              {windowLabel ? `Work hours: ${windowLabel}.` : 'Work hours follow Today.'} Now: {fmtClock24(data.nowMs)}.
            </p>
            {previewEnabled ? (
              <div className="day-dial__panel-actions">
                {previewPlusHour != null ? (
                  <button type="button" className="day-dial__btn" onClick={() => jumpToPreview(previewPlusHour)}>
                    {model.workdayLeftMins > 60 ? 'Preview in 1 hour' : 'Preview work end'}
                  </button>
                ) : null}
                {nextFixed ? (
                  <button
                    type="button"
                    className="day-dial__btn"
                    onClick={() => jumpToPreview(nextFixed.startMs)}
                    aria-label={`Preview next fixed commitment: ${nextFixed.title} at ${fmtClock24(nextFixed.startMs)}`}
                  >
                    Next fixed
                  </button>
                ) : null}
              </div>
            ) : (
              <p className="day-dial__fine">
                {model.state === 'outside' ? 'Today is not a work day.' : 'Work hours have ended.'}
              </p>
            )}
          </section>
        ) : null}

        {panel === 'room' ? (
          <section className="day-dial__panel" id={panelId} aria-label={`${roomLabel} details`}>
            <div className="day-dial__panel-head">
              <div>
                <p className="day-dial__panel-kicker">{roomLabel}</p>
                <h3>{roomValue}</h3>
              </div>
              <button
                type="button"
                className="day-dial__panel-close"
                onClick={closePanelAndRestoreFocus}
                aria-label="Close details"
              >
                ×
              </button>
            </div>

            {model.state === 'over' ? (
              <>
                <p className="day-dial__panel-text">
                  Committed work is {fmtMins(model.overMins)} more than the time left. Shorten or move a task, or clear time in Today.
                </p>
                <button type="button" className="day-dial__btn day-dial__btn--primary" onClick={onClose}>
                  Review Today
                </button>
              </>
            ) : model.state === 'outside' || model.state === 'ended' ? (
              <p className="day-dial__panel-text">
                {model.state === 'outside'
                  ? 'Today is not a work day. There is no workday time to allocate.'
                  : 'The workday has ended. There is no workday time to allocate.'}
              </p>
            ) : model.state === 'full' || model.roomMins <= 0 ? (
              <>
                <p className="day-dial__panel-text">
                  No room left. Committed work fills the rest of the workday. Move or shorten work to add more.
                </p>
                <button type="button" className="day-dial__btn day-dial__btn--primary" onClick={onClose}>
                  Review Today
                </button>
              </>
            ) : (
              <>
                <p className="day-dial__panel-text">This time is not yet allocated.</p>
                {canAddWork ? (
                  <div className="day-dial__add-row">
                    <button
                      type="button"
                      className="day-dial__btn day-dial__btn--primary"
                      onClick={() => leaveForAction(onAddWork!)}
                    >
                      Add work
                    </button>
                    <span className="day-dial__fine">Opens Capture</span>
                  </div>
                ) : null}
                {fitting.length > 0 ? (
                  <div className="day-dial__section">
                    <h4>Could fit in this room</h4>
                    <div className="day-dial__rows">{fitting.map(renderTaskRow)}</div>
                  </div>
                ) : (
                  <p className="day-dial__fine">No open task outside Committed fits in this room.</p>
                )}
              </>
            )}
          </section>
        ) : null}

        {panel === 'gap' && selectedGap ? (
          <section className="day-dial__panel" id={panelId} aria-label="Free gap details">
            <div className="day-dial__panel-head">
              <div>
                <p className="day-dial__panel-kicker">Free gap</p>
                <h3>{fmtClock24(selectedGap.startMs)}–{fmtClock24(selectedGap.endMs)} · {fmtMins(selectedGap.minutes)}</h3>
              </div>
              <button
                type="button"
                className="day-dial__panel-close"
                onClick={closePanelAndRestoreFocus}
                aria-label="Close details"
              >
                ×
              </button>
            </div>
            <p className="day-dial__panel-text">This gap is free in the day plan.</p>
            {gapCandidates.length > 0 ? (
              <div className="day-dial__section">
                <h4>Fits in this gap <span>{gapCandidates.length}</span></h4>
                <div className="day-dial__rows">
                  {gapCandidates.map((task) => (
                    <div key={task.id} className="day-dial__row">
                      <span className="day-dial__row-copy"><strong>{task.title}</strong></span>
                      <span className="day-dial__row-meta">{fmtMins(task.minutes)}</span>
                      {onPullTaskIntoGap ? (
                        <button
                          type="button"
                          className="day-dial__inline-action"
                          disabled={pullingTaskId === task.id}
                          onClick={() => void pullTask(task)}
                          aria-label={`Put ${task.title} in this gap`}
                        >
                          {pullingTaskId === task.id ? 'Adding…' : 'Put in gap'}
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="day-dial__fine">{noGapFitMessage}</p>
            )}
            {pullError ? <p className="day-dial__panel-warn" role="alert">{pullError}</p> : null}
          </section>
        ) : null}

        {!panel && hasPreview ? (
          <section className="day-dial__panel day-dial__panel--preview" aria-label="Time preview">
            <p className="day-dial__panel-kicker">Preview only</p>
            <h3>
              {preview.clockLabel} · {preview.atEnd ? 'End of workday' : `${fmtMins(preview.workdayLeftMins)} left`}
            </h3>
            <p className="day-dial__preview-line">{previewFixedSentence(preview)}</p>
            {preview.atEnd ? (
              <p className="day-dial__panel-text">End of workday. No workday time is left to plan.</p>
            ) : (
              <p className="day-dial__panel-text">{previewRoomSentence(preview)}</p>
            )}
            <p className="day-dial__fine">Preview only. No work is moved.</p>
            <button type="button" className="day-dial__btn" onClick={() => jumpToPreview(null)}>
              Back to now
            </button>
          </section>
        ) : null}

        {!panel && !hasPreview ? (
          <p className="day-dial__hint-note">Tap a gap or a booked block. Tap a number to see what makes it up.</p>
        ) : null}
      </div>
  );
  if (variant === 'inline') {
    return (
      <section className="day-dial day-dial--inline" data-testid="day-dial-inline" data-state={model.state}>
        {card}
      </section>
    );
  }
  return createPortal(
    <div className="day-dial" role="presentation" onClick={onClose}>
      {card}
      <div className="day-dial__rotate-hint" role="status">
        <strong>Day dial is better upright</strong>
        <span>Rotate your phone to portrait for the full day dial. In landscape, Today keeps a compact ring in its side pane.</span>
        <button type="button" className="day-dial__btn" onClick={onClose}>Close</button>
      </div>
    </div>,
    document.body,
  );
}
