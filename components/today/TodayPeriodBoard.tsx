'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import type { TodayFigureMarksProps, TodayTaskRowModel } from '@/components/today/TodayFigureMarks';
import { DAY_SEGMENTS, type DayObjectCommitment } from '@/lib/today/dayObject';
import { commitmentDurationMins, deriveDayObjectSegments, isDayAnchorWorkRow } from '@/lib/today/dayObject';
import { fmtClock, fmtMins, localDateStr } from '@/lib/timeFormat';
import type { LiveDayPlan } from '@/lib/thinking/v3/liveDay';
import type { Task } from '@/lib/taskTypes';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import SheetDismiss from '@/components/instrument/nav/SheetDismiss';

type Props = {
  taskLoadError: string | null;
  overloaded?: boolean;
  outsideWorkHours?: boolean;
  isDesktop: boolean;
  rowProps: TodayFigureMarksProps & {
    driveFromBaseMins: number;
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
  };
  commitments?: DayObjectCommitment[];
  liveDayPlan?: LiveDayPlan;
  onMoveTaskPeriod?: (taskId: string, period: PeriodId) => Promise<boolean>;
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

const PERIODS: { id: PeriodId; label: string; range: readonly [number, number] }[] = DAY_SEGMENTS
  .filter((segment) => segment.id !== 'overnight')
  .map((segment) => ({ id: segment.id as PeriodId, label: segment.label, range: segment.range }));
const rangeLabel = (range: readonly [number, number]) =>
  `${fmtClock(`${String(Math.floor(range[0] / 60)).padStart(2, '0')}:${String(range[0] % 60).padStart(2, '0')}`)} – ${range[1] === 1440 ? '12 am' : fmtClock(`${String(Math.floor(range[1] / 60)).padStart(2, '0')}:${String(range[1] % 60).padStart(2, '0')}`)}`;

const itemCount = (period: Period) => period.rows.length + period.commitments.length;
const periodLoadLabel = (period: Period, hasDayAnchor = false) => {
  const count = itemCount(period);
  if (!count) return hasDayAnchor ? 'Day anchor' : period.id === 'evening' ? 'Flexible' : 'Clear';
  if (period.loadMins <= 60) return 'Light';
  if (period.loadMins <= 180) return 'Steady';
  return 'Busy';
};
const clockLabel = (value: string) => {
  const date = new Date(value);
  return fmtClock(`${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`);
};

export function TodayPeriodBoard({ taskLoadError, overloaded = false, outsideWorkHours = false, isDesktop, rowProps, commitments = [], liveDayPlan, onMoveTaskPeriod, onCapture, captureOpen = false, isLoading = false, onCarry, onDismissMetadata }: Props) {
  const viewedDate = localDateStr(new Date());
  const belongsOnViewedDay = (row: TodayTaskRowModel) => !row.task.surface_date || row.task.surface_date.slice(0, 10) <= viewedDate;
  const allDayWorkRows = useMemo(() => rowProps.rows.filter((row) => belongsOnViewedDay(row) && isDayAnchorWorkRow(row)), [rowProps.rows, viewedDate]);
  const dayRows = useMemo(() => rowProps.rows.filter((row) => belongsOnViewedDay(row) && !isDayAnchorWorkRow(row)), [rowProps.rows, viewedDate]);
  const segments = useMemo(() => deriveDayObjectSegments(dayRows, commitments, rowProps.driveFromBaseMins, liveDayPlan, viewedDate), [dayRows, commitments, rowProps.driveFromBaseMins, liveDayPlan, viewedDate]);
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
  const placementSegments = segments.filter(segment => segment.range[0] === segment.range[1]);
  const placementItemCount = placementSegments.reduce((n, segment) => n + segment.rows.length + segment.commitments.length, 0);
  const allDayCommitments = commitments.filter(item => item.all_day && localDateStr(new Date(item.start_at)) === viewedDate);
  const now = new Date();
  const minute = now.getHours() * 60 + now.getMinutes();
  const current = periods.find(p => minute >= p.range[0] && minute < p.range[1]) ?? periods[0];
  const focusedDefault = current.rows.length || current.commitments.length
    ? current
    : periods.find(p => p.range[0] > minute && itemCount(p) > 0)
      ?? periods.find(p => itemCount(p) > 0)
      ?? current;
  const [focusedPeriodId, setFocusedPeriodId] = useState<PeriodId | null>(null);
  const focusedPeriod = periods.find(period => period.id === focusedPeriodId) ?? focusedDefault;
  const otherPeriods = periods.filter(period => period.id !== focusedPeriod.id);
  const otherItemCount = otherPeriods.reduce((sum, period) => sum + itemCount(period), 0);
  const dayItemCount = periods.reduce((sum, period) => sum + itemCount(period), 0) + allDayCommitments.length + allDayWorkRows.length + placementItemCount;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dragTaskId, setDragTaskId] = useState<string | null>(null);
  const [dragPeriodId, setDragPeriodId] = useState<PeriodId | null>(null);
  const [dragPointer, setDragPointer] = useState({ x: 0, y: 0 });
  const [dropStatus, setDropStatus] = useState('');
  const [settledTaskId, setSettledTaskId] = useState<string | null>(null);
  const [failedTaskId, setFailedTaskId] = useState<string | null>(null);
  const dropStartedRef = useRef(false);
  const draggedTask = dragTaskId ? rowProps.rows.find((row) => row.task.id === dragTaskId)?.task ?? null : null;
  const startTaskDrag = (event: React.DragEvent<HTMLButtonElement>, taskId: string) => {
    if (!isDesktop || !onMoveTaskPeriod) { event.preventDefault(); return; }
    dropStartedRef.current = false;
    setFailedTaskId(null);
    setDragTaskId(taskId);
    setDragPointer({ x: event.clientX, y: event.clientY });
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-dokkit-task', taskId);
    event.dataTransfer.setData('text/plain', taskId);
  };
  const trackTaskDrag = (event: React.DragEvent<HTMLButtonElement>) => {
    if (dragTaskId) setDragPointer({ x: event.clientX, y: event.clientY });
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
    setDragPeriodId(periodId);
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
    setFocusedPeriodId(periodId);
    setDropStatus('Moving task to ' + PERIODS.find((period) => period.id === periodId)?.label + '…');
    const saved = await onMoveTaskPeriod(taskId, periodId);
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
    setFocusedPeriodId(period.id);
    void onMoveTaskPeriod(taskId, period.id).then((saved) => setDropStatus(saved
      ? 'Task placed in ' + period.label
      : 'Could not move that task. Its previous placement was kept.'));
  };
  const actionLockRef = useRef(false);
  const captureLockRef = useRef(false);
  const actionDialogRef = useDialogA11y<HTMLElement>(() => setSelectedId(null));
  useEffect(() => { actionLockRef.current = false; }, [selectedId]);
  const selected = rowProps.rows.find(row => row.task.id === selectedId) ?? null;
  const taskDuration = (row: TodayTaskRowModel) => {
    const mins = liveDayPlan?.byId[row.task.id]?.estimatedRemainingMins ?? row.remainingForThis;
    return Number.isFinite(mins) && mins > 0 ? fmtMins(mins) : row.task.time_role === 'conditional' ? 'When possible' : 'Duration unknown';
  };
  const openTask = (id: string) => setSelectedId(id);
  const actions = selected ? selected.task : null;
  const closeSheet = () => setSelectedId(null);
  const runSheetAction = (action: () => void) => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    action();
    closeSheet();
  };
  useEffect(() => {
    if (!captureOpen) captureLockRef.current = false;
  }, [captureOpen]);

  return (
    <section className="today-period-board" aria-label="Today" data-day-state={taskLoadError ? 'error' : isLoading ? 'loading' : dayItemCount === 0 ? 'empty' : 'planned'} data-capacity-state={overloaded ? 'over' : 'within'} data-work-state={outsideWorkHours ? 'outside' : 'inside'} data-day-count={dayItemCount}>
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
              const meta = [...facets, taskDuration(row)].filter(Boolean).join(' · ');
              const label = (row.task.estimate_mins ?? 0) >= 420 ? 'All-day' : 'Long-block';
              return (
              <Fragment key={row.task.id}>
              <button
                type="button"
                className="today-period-board__all-day-work-item"
                draggable={isDesktop && !!onMoveTaskPeriod && row.task.status !== "done"}
                data-dragging={dragTaskId === row.task.id}
                data-drop-settled={settledTaskId === row.task.id} data-drop-failed={failedTaskId === row.task.id}
                data-role="event"
                data-status={row.task.status}
                aria-label={`${label} work: ${row.task.text}. On desktop, drag to a period or press Alt+1 through Alt+4 to move it.`}
                onDragStart={(event) => startTaskDrag(event, row.task.id)}
                onDrag={trackTaskDrag}
                onDragEnd={endTaskDrag}
                onKeyDown={(event) => keyboardMoveTask(event, row.task.id)}
                onClick={() => openTask(row.task.id)}
              >
                <span className="today-period-board__all-day-work-label">{(row.task.estimate_mins ?? 0) >= 420 ? "ALL DAY" : "LONG BLOCK"}</span>
                <span className="today-period-board__all-day-work-copy">
                  <strong>{row.task.text}</strong>
                  <small>{meta}</small>
                </span>
                <span className="today-period-board__all-day-work-chevron" aria-hidden="true">›</span>
              </button>
              {dragTaskId === row.task.id ? <div className="today-period-board__task-placeholder" aria-hidden="true"><span>Move into a period</span></div> : null}
              </Fragment>
              );
            })}
          </div>
        </section>
      ) : null}
      {allDayCommitments.length ? (
        <div className="today-period-board__all-day" aria-label="All-day commitments" data-count={allDayCommitments.length}>
          {allDayCommitments.map(item => item.href
            ? <Link key={item.id} className="today-period-board__all-day-item" href={item.href}>{item.title}</Link>
            : <span key={item.id} className="today-period-board__all-day-item">{item.title}</span>)}
        </div>
      ) : null}
      {isLoading && !taskLoadError ? (
        <div className="today-period-board__focus-loading" aria-label="Loading your day" aria-busy="true">
          <div className="today-period-board__selector-skeleton">{PERIODS.map(period => <span key={period.id} />)}</div>
          <div className="today-period-board__focus-skeleton"><span /><span /><span /></div>
        </div>
      ) : (
        <>
          <nav className="today-period-board__selector" aria-label="Choose a period">
            {periods.map(period => {
              const count = itemCount(period);
              const active = period.id === focusedPeriod.id;
              return <button key={period.id} type="button" className="today-period-board__selector-item" data-period={period.id} data-active={active} data-drop-active={dragPeriodId === period.id} data-load={periodLoadLabel(period).toLowerCase()} data-count={count} aria-pressed={active} onDragOver={isDesktop ? (event) => acceptPeriodDrop(event, period.id) : undefined} onDragLeave={() => setDragPeriodId((current) => current === period.id ? null : current)} onDrop={isDesktop ? (event) => void commitPeriodDrop(event, period.id) : undefined} onClick={() => { setFocusedPeriodId(period.id); }}>
                <strong>{period.label}</strong><span>{dragPeriodId === period.id ? "Release to place" : count ? `${count} ${count === 1 ? 'item' : 'items'}` : periodLoadLabel(period, allDayWorkRows.length > 0)}</span>
              </button>;
            })}
          </nav>
          <section key={focusedPeriod.id} className="today-period-board__focus-stage" data-period={focusedPeriod.id} data-empty={itemCount(focusedPeriod) === 0} data-density={itemCount(focusedPeriod) === 0 ? 'empty' : itemCount(focusedPeriod) <= 2 ? 'light' : itemCount(focusedPeriod) <= 5 ? 'steady' : 'full'} data-drop-active={dragPeriodId === focusedPeriod.id} onDragOver={isDesktop ? (event) => acceptPeriodDrop(event, focusedPeriod.id) : undefined} onDragLeave={() => setDragPeriodId((current) => current === focusedPeriod.id ? null : current)} onDrop={isDesktop ? (event) => void commitPeriodDrop(event, focusedPeriod.id) : undefined} aria-label={`${focusedPeriod.label} in focus`}>
            <header className="today-period-board__focus-heading">
              <div><span className="today-period-board__focus-kicker">IN FOCUS</span><h2>{focusedPeriod.label}</h2><p>{rangeLabel(focusedPeriod.range)} <span aria-hidden="true">·</span> {periodLoadLabel(focusedPeriod)}</p></div>
              <span className="today-period-board__focus-count">{itemCount(focusedPeriod) ? `${itemCount(focusedPeriod)} ${itemCount(focusedPeriod) === 1 ? 'item' : 'items'}` : 'Open period'}</span>
            </header>
            {focusedPeriod.loadMins > 0 ? <div className="today-period-board__focus-load" role="img" aria-label={`${fmtMins(focusedPeriod.loadMins)} planned in this period`}><span style={{ width: `${Math.min(focusedPeriod.loadMins / Math.max(1, focusedPeriod.range[1] - focusedPeriod.range[0]) * 100, 100)}%` }} /></div> : null}
            <div className="today-period-board__focus-content">
              {dragPeriodId === focusedPeriod.id ? <div className="today-period-board__drop-insertion" aria-hidden="true">DROP HERE</div> : null}
              {focusedPeriod.commitments.map(item => {
                const content = <><span>{clockLabel(item.start_at)}</span><strong>{item.title}</strong><small>{fmtMins(commitmentDurationMins(item))}</small></>;
                return item.href ? <Link key={item.id} className="today-period-board__commitment" data-kind={item.kind ?? 'calendar'} href={item.href}>{content}</Link> : <div key={item.id} className="today-period-board__commitment" data-kind={item.kind ?? 'calendar'}>{content}</div>;
              })}
              {focusedPeriod.rows.map(row => {
                const metadata = [row.jobLabel, taskDuration(row), row.task.location_text].filter(Boolean);
                return <Fragment key={row.task.id}>
                  <button type="button" draggable={isDesktop && !!onMoveTaskPeriod && row.task.status !== 'done'} className={`today-period-board__task-row${dragTaskId === row.task.id ? ' is-dragging' : ''}`} data-status={row.task.status} data-role={row.task.time_role ?? 'task'} data-drop-settled={settledTaskId === row.task.id} data-drop-failed={failedTaskId === row.task.id} aria-label={`Open task actions: ${row.task.text}. On desktop, drag to a period or press Alt+1 through Alt+4 to move it.`} title={isDesktop ? 'Drag to a period · Alt+1 Morning · Alt+2 Midday · Alt+3 Afternoon · Alt+4 Evening' : undefined} onDragStart={(event) => startTaskDrag(event, row.task.id)} onDrag={trackTaskDrag} onDragEnd={endTaskDrag} onKeyDown={(event) => keyboardMoveTask(event, row.task.id)} onClick={() => openTask(row.task.id)}>
                    <span className={`today-period-board__task-state is-${row.task.status}`} aria-hidden="true" />
                    <span className="today-period-board__task-copy"><strong>{row.task.text}</strong><small>{metadata.join(' · ')}</small></span>
                    <span className="today-period-board__task-chevron" aria-hidden="true">›</span>
                  </button>
                  {dragTaskId === row.task.id ? <div className="today-period-board__task-placeholder" aria-hidden="true"><span>Move into a period</span></div> : null}
                </Fragment>;
              })}
              {!itemCount(focusedPeriod) ? <p className="today-period-board__empty-period">{dayItemCount === 0 ? 'Your day is clear. Keep this period open for what comes up.' : allDayWorkRows.length ? 'All-day work is listed above. Keep this period open for the rest.' : focusedPeriod.id === 'evening' ? 'Keep this period open for whatever the day brings.' : 'Nothing planned for this period.'}</p> : null}
            </div>
          </section>
          <section className="today-period-board__rest" aria-label="Rest of your day">
            <header className="today-period-board__rest-heading">
              <strong>Rest of your day</strong>
              <span>{otherItemCount ? `${otherItemCount} ${otherItemCount === 1 ? 'item' : 'items'}` : 'No other items'}</span>
            </header>
            <div className="today-period-board__rest-list">
              {otherPeriods.map(period => <button key={period.id} type="button" className="today-period-board__rest-item" data-period={period.id} data-load={periodLoadLabel(period).toLowerCase()} data-count={itemCount(period)} aria-label={`Focus ${period.label}, ${itemCount(period)} ${itemCount(period) === 1 ? 'item' : 'items'}, ${periodLoadLabel(period)} load`} onClick={() => setFocusedPeriodId(period.id)}>
                <span><strong>{period.label}</strong><small>{rangeLabel(period.range)} · {periodLoadLabel(period)}</small></span>
                <span>{itemCount(period) ? `${itemCount(period)} ${itemCount(period) === 1 ? 'item' : 'items'}` : periodLoadLabel(period)}</span>
              </button>)}
            </div>
          </section>
        </>
      )}
      {dropStatus ? <p className="today-period-board__drop-status" role="status" aria-live="polite">{dropStatus}</p> : null}
      {isDesktop && draggedTask && typeof document !== 'undefined' ? createPortal(
        <div className="today-task-drag-layer" style={{ left: dragPointer.x + 16, top: dragPointer.y + 12 }} aria-hidden="true">
          <span>MOVE WORK</span><strong>{draggedTask.text}</strong><small>Choose a period on the day board</small>
        </div>,
        document.body
      ) : null}
      {!isLoading ? placementSegments.map((segment) => {
        const count = segment.rows.length + segment.commitments.length;
        const explanation = segment.id === 'unplaced'
          ? 'No reliable time or day-part is known. Open an item to set its time or period.'
          : segment.id === 'flexible'
            ? 'Job or place context is known, but no clock time is set. This work stays on today’s board.'
            : segment.id === 'waiting'
              ? 'These actions depend on a trigger, not a clock time.'
              : segment.id === 'carry'
                ? 'The day plan suggests moving this work to another day.'
                : segment.id === 'later'
                  ? 'The current fit leaves this work for later. Review its placement or timing.'
                  : 'The current day plan cannot fit this work as placed. Review the task details.';
        return <section key={segment.id} className="today-placement-review" data-placement={segment.id} aria-label={segment.label}>
          <header className="today-placement-review__heading"><strong>{segment.label}</strong><span>{count} {count === 1 ? 'item' : 'items'}</span></header>
          <p>{explanation}</p>
          <div className="today-placement-review__items">
            {segment.rows.map((row) => <Fragment key={row.task.id}>
              <button type="button" draggable={isDesktop && !!onMoveTaskPeriod && row.task.status !== "done"} className="today-period-board__task-row" data-dragging={dragTaskId === row.task.id} data-drop-settled={settledTaskId === row.task.id} data-drop-failed={failedTaskId === row.task.id} data-status={row.task.status} aria-label={`Open task placement: ${row.task.text}. On desktop, drag to a period or press Alt+1 through Alt+4 to move it.`} title={isDesktop ? "Drag to a period · Alt+1 Morning · Alt+2 Midday · Alt+3 Afternoon · Alt+4 Evening" : undefined} onDragStart={(event) => startTaskDrag(event, row.task.id)} onDrag={trackTaskDrag} onDragEnd={endTaskDrag} onKeyDown={(event) => keyboardMoveTask(event, row.task.id)} onClick={() => openTask(row.task.id)}>
                <span className={`today-period-board__task-state is-${row.task.status}`} aria-hidden="true" />
                <span className="today-period-board__task-copy"><strong>{row.task.text}</strong><small>{[row.jobLabel, taskDuration(row), row.task.location_text].filter(Boolean).join(' · ')}</small></span>
                <span className="today-period-board__task-chevron" aria-hidden="true">›</span>
              </button>
              {dragTaskId === row.task.id ? <div className="today-period-board__task-placeholder" aria-hidden="true"><span>Move into a period</span></div> : null}
            </Fragment>)}
            {segment.commitments.map((item) => item.href
              ? <Link key={item.id} className="today-period-board__commitment" href={item.href}><strong>{item.title}</strong></Link>
              : <div key={item.id} className="today-period-board__commitment"><strong>{item.title}</strong></div>)}
          </div>
        </section>;
      }) : null}
      {onCapture ? <div className="today-period-board__capture-float"><button type="button" data-testid="today-capture-primary" aria-label="Capture" onClick={(event) => { if (!captureLockRef.current) { captureLockRef.current = true; const rect = event.currentTarget.getBoundingClientRect(); onCapture({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }); } }} disabled={captureOpen} aria-busy={captureOpen}><span aria-hidden="true">＋</span><strong>{captureOpen ? 'Opening…' : 'Capture'}</strong></button></div> : null}
      {actions && typeof document !== 'undefined' ? createPortal(
        <div className="today-period-board__sheet-backdrop sheet-backdrop" onClick={closeSheet}>
          <section role="dialog" aria-modal="true" aria-label={`Actions for ${actions.text}`} className="today-period-board__sheet sheet-panel" ref={actionDialogRef} onClick={e => e.stopPropagation()} data-testid="today-task-action-sheet">
            <div className="today-period-board__sheet-handle" />
            <header className="today-task-sheet__header">
              <div className="today-task-sheet__identity">
                <span className="today-period-board__eyebrow">TASK / {actions.status === 'active' ? 'IN PROGRESS' : actions.status === 'done' ? 'COMPLETE' : 'READY'}</span>
                <h2>{actions.text}</h2>
                <p>{selected?.jobLabel || 'Independent task'}{actions.location_text ? ` · ${actions.location_text}` : ''}</p>
              </div>
              <SheetDismiss onDismiss={closeSheet} label="Close task actions" autoFocus />
            </header>
            <section className="today-task-sheet__facets" aria-label="Task details">
              <div><span>DAY</span><strong>{actions.surface_date || actions.due_date ? new Date(`${actions.surface_date || actions.due_date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : 'Today'}</strong></div>
              <div><span>TIME</span><strong>{actions.intended_time ? fmtClock(actions.intended_time) : 'Unscheduled'}</strong></div>
              <div><span>PERIOD</span><strong>{actions.time_role === 'conditional' ? 'When possible' : actions.intended_time ? (Number(actions.intended_time.slice(0, 2)) < 11 ? 'Morning' : Number(actions.intended_time.slice(0, 2)) < 14 ? 'Midday' : Number(actions.intended_time.slice(0, 2)) < 17 ? 'Afternoon' : 'Evening') : 'Flexible'}</strong></div>
              <div><span>JOB</span><strong>{selected?.jobLabel || 'No job link'}</strong></div>
              <div><span>PLACE</span><strong>{actions.location_text || 'No place set'}</strong></div>
              <div><span>MINUTES</span><strong>{actions.estimate_mins > 0 ? fmtMins(actions.estimate_mins) : 'Unknown'}</strong></div>
            </section>
            {actions.trigger_condition ? <p className="today-period-board__trigger">Waiting for: {actions.trigger_condition}</p> : null}
            <div className="today-task-sheet__actions">
              <div className="today-task-sheet__primary">
                {actions.status === 'active' ? <button className="is-primary" type="button" onClick={() => runSheetAction(() => rowProps.onStop(actions.id))}>Stop timer</button> : actions.status !== 'done' ? <button className="is-primary" type="button" onClick={() => runSheetAction(() => rowProps.onComplete(actions.id))}>Mark as done</button> : <div className="today-task-sheet__completed" role="status">Completed</div>}
              </div>
              <div className="today-task-sheet__secondary">
                {actions.status !== 'done' && actions.status !== 'active' && actions.time_role !== 'conditional' && actions.estimate_mins > 0 ? <button type="button" disabled={selected?.anyActive} onClick={() => runSheetAction(() => rowProps.onStart(actions.id))}>Start timer</button> : null}
                {actions.time_role !== 'conditional' && actions.status !== 'done' ? <button type="button" onClick={() => runSheetAction(() => onCarry(actions.id))}>Carry to another day</button> : null}
                <button type="button" onClick={() => runSheetAction(() => rowProps.onOpenDetails(actions.id))}>Edit task details</button>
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
