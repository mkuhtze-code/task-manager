'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { TodayFigureMarksProps, TodayTaskRowModel } from '@/components/today/TodayFigureMarks';
import type { DayObjectCommitment, DayObjectSegment } from '@/lib/today/dayObject';
import { commitmentDurationMins, deriveDayObjectSegments } from '@/lib/today/dayObject';
import { fmtClock, fmtMins } from '@/lib/timeFormat';
import type { LiveDayPlan } from '@/lib/thinking/v3/liveDay';
import type { Task } from '@/lib/taskTypes';
import './today-period-board.css';

type Props = {
  taskLoadError: string | null;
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
  onCapture?: () => void;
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

const PERIODS: { id: PeriodId; label: string; range: readonly [number, number] }[] = [
  { id: 'morning', label: 'Morning', range: [360, 720] },
  { id: 'midday', label: 'Midday', range: [720, 900] },
  { id: 'afternoon', label: 'Afternoon', range: [900, 1080] },
  { id: 'evening', label: 'Evening', range: [1080, 1440] },
];
const rangeLabel = (range: readonly [number, number]) =>
  `${fmtClock(`${String(Math.floor(range[0] / 60)).padStart(2, '0')}:${String(range[0] % 60).padStart(2, '0')}`)} – ${range[1] === 1440 ? '12 am' : fmtClock(`${String(Math.floor(range[1] / 60)).padStart(2, '0')}:${String(range[1] % 60).padStart(2, '0')}`)}`;

export function TodayPeriodBoard({ taskLoadError, rowProps, commitments = [], liveDayPlan, onCapture, onCarry, onDismissMetadata }: Props) {
  const segments = useMemo(() => deriveDayObjectSegments(rowProps.rows, commitments, rowProps.driveFromBaseMins, liveDayPlan), [rowProps.rows, commitments, rowProps.driveFromBaseMins, liveDayPlan]);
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
  const outside = segments.filter(segment => segment.range[0] === segment.range[1]);
  const outsideCount = outside.reduce((n, segment) => n + segment.rows.length, 0);
  const now = new Date();
  const minute = now.getHours() * 60 + now.getMinutes();
  const current = periods.find(p => minute >= p.range[0] && minute < p.range[1]) ?? periods[0];
  const focusedDefault = current.rows.length || current.commitments.length
    ? current
    : periods.find(p => p.range[0] > minute && (p.rows.length || p.commitments.length))
      ?? periods.find(p => p.rows.length || p.commitments.length)
      ?? current;
  const [focusedId, setFocusedId] = useState<PeriodId>(focusedDefault.id);
  const [view, setView] = useState<'overview' | 'focus'>('overview');
  const userChosePeriod = useRef(false);
  const previouslyHadWork = useRef(periods.some(p => p.rows.length || p.commitments.length));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const priorFocusRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const hasWork = periods.some(p => p.rows.length || p.commitments.length);
    if (hasWork && !previouslyHadWork.current && !userChosePeriod.current) setFocusedId(focusedDefault.id);
    previouslyHadWork.current = hasWork;
  }, [focusedDefault.id, periods]);
  useEffect(() => {
    if (!selectedId) return;
    priorFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setSelectedId(null); };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      priorFocusRef.current?.focus();
    };
  }, [selectedId]);
  const selected = rowProps.rows.find(row => row.task.id === selectedId) ?? null;
  const allDayCommitments = commitments.filter(item => item.all_day);
  const totalItems = periods.reduce((n, p) => n + p.rows.length + p.commitments.length, 0) + allDayCommitments.length;
  const totalLoad = periods.reduce((n, p) => n + p.loadMins, 0);
  const maxLoad = Math.max(1, ...periods.map(p => p.loadMins));
  const focus = periods.find(p => p.id === focusedId) ?? focusedDefault;
  const taskDuration = (row: TodayTaskRowModel) => {
    const mins = liveDayPlan?.byId[row.task.id]?.estimatedRemainingMins ?? row.remainingForThis;
    return Number.isFinite(mins) && mins > 0 ? fmtMins(mins) : row.task.time_role === 'conditional' ? 'When possible' : 'Duration unknown';
  };
  const openTask = (id: string) => setSelectedId(id);
  const actions = selected ? selected.task : null;
  const closeSheet = () => setSelectedId(null);

  return (
    <section className="today-period-board" aria-label="Today">
      {taskLoadError ? <div className="empty-state" role="alert"><div className="empty-state-title">Couldn't load your tasks.</div><div className="empty-state-sub">{taskLoadError}</div></div> : null}
      <div className="today-period-board__summary" aria-live="polite">{totalItems ? `${totalItems} items across your day` : 'Your day is clear.'}</div>
      {allDayCommitments.length ? <div className="today-period-board__all-day" aria-label="All-day commitments">{allDayCommitments.map(item => item.href ? <a key={item.id} href={item.href}>{item.title}</a> : <span key={item.id}>{item.title}</span>)}</div> : null}
      {view === 'focus' ? <button className="today-period-board__back" type="button" onClick={() => setView('overview')}>← All periods</button> : null}
      {view === 'overview' ? (
        <div className="today-period-board__cards" aria-label="Day periods">
          {periods.map(period => {
            const count = period.rows.length + period.commitments.length;
            const emphasized = period.id === focusedId;
            return <button key={period.id} type="button" className={`today-period-board__period-card${emphasized ? ' is-emphasized' : ''}`} data-period={period.id} onClick={() => { userChosePeriod.current = true; setFocusedId(period.id); setView('focus'); }}>
              <span className="today-period-board__card-top"><strong>{period.label}</strong><span>{count} {count === 1 ? 'item' : 'items'}</span></span>
              <span className="today-period-board__range">{rangeLabel(period.range)}</span>
              <span className="today-period-board__load"><i style={{ width: `${Math.max(count ? 8 : 0, period.loadMins / maxLoad * 100)}%` }} /></span>
              <span className="today-period-board__card-bottom"><span>{period.loadMins ? fmtMins(period.loadMins) : 'Clear'}</span><span>Open period →</span></span>
            </button>;
          })}
        </div>
      ) : (
        <div className="today-period-board__focus-view">
          <nav className="today-period-board__period-nav" aria-label="Choose period">
            {periods.map(period => <button key={period.id} type="button" aria-pressed={period.id === focusedId} onClick={() => { userChosePeriod.current = true; setFocusedId(period.id); }}>{period.label}<span>{period.rows.length + period.commitments.length}</span></button>)}
          </nav>
          <section className="today-period-board__hero" aria-label={`${focus.label} focus`}>
            <header><div><span className="today-period-board__eyebrow">{rangeLabel(focus.range)}</span><h3>{focus.label}</h3></div><span>{focus.rows.length + focus.commitments.length} items</span></header>
            {focus.commitments.map(item => {item.href ? <a key={item.id} className="today-period-board__commitment" href={item.href}><span>{fmtClock(`${String(new Date(item.start_at).getHours()).padStart(2, '0')}:${String(new Date(item.start_at).getMinutes()).padStart(2, '0')}`)}</span><strong>{item.title}</strong><small>{fmtMins(commitmentDurationMins(item))}</small></a> : <div key={item.id} className="today-period-board__commitment"> <span>{fmtClock(`${String(new Date(item.start_at).getHours()).padStart(2, '0')}:${String(new Date(item.start_at).getMinutes()).padStart(2, '0')}`)}</span><strong>{item.title}</strong><small>{fmtMins(commitmentDurationMins(item))}</small></div>})}
            {focus.rows.map(row => <button key={row.task.id} type="button" className="today-period-board__task-row" onClick={() => openTask(row.task.id)}><span className={`today-period-board__task-state is-${row.task.status}`} aria-hidden="true" /><span className="today-period-board__task-copy"><strong>{row.task.text}</strong><small>{row.jobLabel ? `${row.jobLabel} · ` : ''}{taskDuration(row)}{row.task.location_text ? ` · ${row.task.location_text}` : ''}</small></span><span aria-hidden="true">›</span></button>)}
            {!focus.rows.length && !focus.commitments.length ? <p className="today-period-board__empty-period">This period is clear.</p> : null}
          </section>
          <section className="today-period-board__rest"><h3>Rest of your day</h3>{periods.filter(p => p.id !== focusedId).map(period => <button key={period.id} type="button" onClick={() => { userChosePeriod.current = true; setFocusedId(period.id); }}><span><strong>{period.label}</strong><small>{rangeLabel(period.range)}</small></span><span>{period.rows.length + period.commitments.length} items <b>›</b></span></button>)}</section>
        </div>
      )}
      {outsideCount ? <details className="today-period-board__outside"><summary>Outside today <span>{outsideCount} items</span></summary>{outside.map(segment => <div key={segment.id}><strong>{segment.label}</strong>{segment.rows.map(row => <button key={row.task.id} type="button" onClick={() => openTask(row.task.id)}>{row.task.text}</button>)}</div>)}</details> : null}
      <div className="today-period-board__capture-dock">{onCapture ? <button type="button" data-testid="today-capture-primary" onClick={onCapture}><span aria-hidden="true">＋</span> Capture</button> : null}</div>
      {actions ? <div className="today-period-board__sheet-backdrop" onClick={closeSheet}><section role="dialog" aria-modal="true" aria-label={`Actions for ${actions.text}`} className="today-period-board__sheet" onClick={e => e.stopPropagation()}>
        <div className="today-period-board__sheet-handle" />
        <header><div><span className="today-period-board__eyebrow">Task details</span><h2>{actions.text}</h2><p>{actions.intended_time ? `At ${actions.intended_time}` : 'Unscheduled'}{selected?.jobLabel ? ` · ${selected.jobLabel}` : ''}{actions.location_text ? ` · ${actions.location_text}` : ''}</p></div><button ref={closeButtonRef} type="button" aria-label="Close task actions" onClick={closeSheet}>×</button></header>
        {actions.trigger_condition ? <p className="today-period-board__trigger">Waiting for: {actions.trigger_condition}</p> : null}
        <div className="today-period-board__sheet-actions">
          {actions.status !== 'done' ? <button className="is-primary" type="button" onClick={() => { rowProps.onComplete(actions.id); closeSheet(); }}>Mark as done</button> : null}
          {actions.status === 'active' ? <button type="button" onClick={() => { rowProps.onStop(actions.id); closeSheet(); }}>Stop timer</button> : actions.status !== 'done' && actions.time_role !== 'conditional' && actions.estimate_mins > 0 ? <button type="button" disabled={selected?.anyActive} onClick={() => { rowProps.onStart(actions.id); closeSheet(); }}>Start</button> : null}
          {actions.time_role !== 'conditional' ? <button type="button" onClick={() => { onCarry(actions.id); closeSheet(); }}>Carry</button> : null}
          <button type="button" onClick={() => { rowProps.onOpenDetails(actions.id); closeSheet(); }}>Details / Edit</button>
          {actions.intended_time || actions.time_role ? <button type="button" onClick={() => { onDismissMetadata(actions.id, 'time'); closeSheet(); }}>Clear time</button> : null}
          {actions.location_text || actions.lat != null || actions.lng != null ? <button type="button" onClick={() => { onDismissMetadata(actions.id, 'location'); closeSheet(); }}>Clear location</button> : null}
          {actions.job_id ? <button type="button" onClick={() => { onDismissMetadata(actions.id, 'job'); closeSheet(); }}>Clear job</button> : null}
        </div>
      </section></div> : null}
    </section>
  );
}
