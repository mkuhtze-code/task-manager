'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { TodayFigureMarksProps, TodayTaskRowModel } from '@/components/today/TodayFigureMarks';
import type { DayObjectCommitment } from '@/lib/today/dayObject';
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

const itemCount = (period: Period) => period.rows.length + period.commitments.length;
const clockLabel = (value: string) => {
  const date = new Date(value);
  return fmtClock(`${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`);
};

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
    : periods.find(p => p.range[0] > minute && itemCount(p) > 0)
      ?? periods.find(p => itemCount(p) > 0)
      ?? current;
  const [expandedId, setExpandedId] = useState<PeriodId | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const priorFocusRef = useRef<HTMLElement | null>(null);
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
  const maxLoad = Math.max(1, ...periods.map(p => p.loadMins));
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
      {allDayCommitments.length ? <div className="today-period-board__all-day" aria-label="All-day commitments" data-count={allDayCommitments.length}>{allDayCommitments.map(item => item.href ? <a key={item.id} href={item.href}>{item.title}</a> : <span key={item.id}>{item.title}</span>)}</div> : null}
      <div className="today-period-board__cards" aria-label="Day periods">
        {periods.map(period => {
          const count = itemCount(period);
          const expanded = period.id === expandedId;
          const emphasized = period.id === focusedDefault.id;
          const isCurrent = period.id === current.id;
          const signalMarks = [
            ...period.commitments.map(item => ({ id: item.id, kind: 'commitment' as const, state: 'fixed' })),
            ...period.rows.map(row => ({
              id: row.task.id,
              kind: row.task.time_role === 'conditional' ? 'conditional' as const : 'task' as const,
              state: row.task.status,
            })),
          ];
          return (
            <section key={period.id} className={`today-period-board__period-card${isCurrent ? ' is-current' : ''}${emphasized ? ' is-priority' : ''}${expanded ? ' is-expanded' : ''}`} data-period={period.id} data-density={count === 0 ? 'empty' : count <= 2 ? 'light' : count <= 5 ? 'steady' : 'full'} aria-label={`${period.label} period`}>
              <button
                type="button"
                className="today-period-board__card-toggle"
                aria-expanded={expanded}
                onClick={() => {
                  setExpandedId(expanded ? null : period.id);
                }}
              >
                <span className="today-period-board__card-heading">
                  <strong>{period.label}</strong>
                  <span>{count ? `${count} ${count === 1 ? 'item' : 'items'}` : 'Clear'}</span>
                </span>
                <span className="today-period-board__range">{rangeLabel(period.range)}</span>
                <span className={`today-period-board__signal${signalMarks.length ? ' has-activity' : ' is-open'}`} aria-hidden="true" data-load={period.loadMins > 0 ? 'loaded' : 'open'}>
                  {signalMarks.length
                    ? signalMarks.slice(0, 12).map(mark => <i key={mark.id} className={`today-period-board__signal-mark is-${mark.kind} state-${mark.state}`} />)
                    : <i className="today-period-board__open-orbit" />}
                  {signalMarks.length > 12 ? <i className="today-period-board__signal-overflow" /> : null}
                </span>
                {period.loadMins > 0 ? <span className="today-period-board__load" aria-label={`${fmtMins(period.loadMins)} planned`}><i style={{ width: `${period.loadMins / maxLoad * 100}%` }} /></span> : null}
              </button>
              {expanded ? (
                <div className="today-period-board__period-content">
                  {period.commitments.map(item => {
                    const content = <><span>{clockLabel(item.start_at)}</span><strong>{item.title}</strong><small>{fmtMins(commitmentDurationMins(item))}</small></>;
                    return item.href
                      ? <a key={item.id} className="today-period-board__commitment" data-kind={item.kind ?? 'calendar'} href={item.href}>{content}</a>
                      : <div key={item.id} className="today-period-board__commitment" data-kind={item.kind ?? 'calendar'}>{content}</div>;
                  })}
                  {period.rows.map(row => {
                    const metadata = [row.jobLabel, taskDuration(row), row.task.location_text].filter(Boolean);
                    return <button key={row.task.id} type="button" className="today-period-board__task-row" data-status={row.task.status} data-role={row.task.time_role ?? 'task'} onClick={() => openTask(row.task.id)}>
                      <span className={`today-period-board__task-state is-${row.task.status}`} aria-hidden="true" />
                      <span className="today-period-board__task-copy">
                        <strong>{row.task.text}</strong>
                        <small>{metadata.join(' · ')}</small>
                      </span>
                      <span className="today-period-board__task-chevron" aria-hidden="true">›</span>
                    </button>;
                  })}
                  {!count ? <p className="today-period-board__empty-period">Nothing planned for this period.</p> : null}
                </div>
              ) : null}
            </section>
          );
        })}
      </div>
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
