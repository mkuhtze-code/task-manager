'use client';

import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { fmtClock, fmtMins } from '@/lib/timeFormat';

type Commitment = {
  id: string;
  title: string;
  start_at: string;
  end_at: string;
  all_day: boolean;
  href?: string;
  kind?: 'meeting' | 'calendar';
  jobLabel?: string | null;
};

export type TodayInstrumentProps = {
  weekdayLabel: string;
  dateOnlyLabel: string;
  isWorkDay: boolean;
  minutesLeftToday: number;
  remainingWorkMins: number;
  overloaded: boolean;
  fixedLoadMins?: number | null;
  nowPercent?: number;
  planWidthPercent?: number;
  workStart?: string;
  workEnd?: string;
  commitments?: Commitment[];
  datePickerControl?: ReactNode;
  selectedDateView?: boolean;
  onCapture: () => void;
  regimeLabel?: string | null;
  regimeHref?: string | null;
  regimeName?: string | null;
  secondary?: ReactNode;
};

function clampPercent(value: number): number {
  return Math.max(0, Math.min(value, 100));
}

function clockMinutes(value: string): number {
  const [hours, minutes] = value.split(':').map(Number);
  return (Number.isFinite(hours) ? hours : 0) * 60 + (Number.isFinite(minutes) ? minutes : 0);
}

function localMinutes(value: string): number | null {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.getHours() * 60 + date.getMinutes();
}

function clockLabel(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return fmtClock(
    `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  );
}

/** Today-only first-paint instrument. All capacity and commitment values come from Today selectors. */
export function TodayInstrument({
  weekdayLabel,
  dateOnlyLabel,
  isWorkDay,
  minutesLeftToday,
  remainingWorkMins,
  overloaded,
  fixedLoadMins,
  nowPercent = 0,
  planWidthPercent = 0,
  workStart = '08:00',
  workEnd = '16:00',
  commitments = [],
  datePickerControl,
  selectedDateView = false,
  onCapture,
  regimeLabel,
  regimeHref,
  regimeName,
  secondary,
}: TodayInstrumentProps) {
  const [exploredPercent, setExploredPercent] = useState<number | null>(null);
  const [explorerFocused, setExplorerFocused] = useState(false);
  const exploringPointer = useRef(false);
  const shortMins = Math.max(remainingWorkMins - minutesLeftToday, 1);
  const summary = overloaded
    ? `About ${fmtMins(shortMins)} short`
    : !isWorkDay
      ? 'Outside work hours'
      : remainingWorkMins <= 0
        ? 'Day clear'
        : 'About ' + fmtMins(minutesLeftToday) + ' left';

  const start = clockMinutes(workStart);
  const span = Math.max(clockMinutes(workEnd) - start, 1);
  const orderedCommitments = [...commitments].sort((a, b) => {
    if (a.all_day !== b.all_day) return a.all_day ? -1 : 1;
    return new Date(a.start_at).getTime() - new Date(b.start_at).getTime();
  });
  const dayPeriods = [
    { id: 'morning', label: 'Morning', start: 6 * 60, end: 12 * 60 },
    { id: 'midday', label: 'Midday', start: 12 * 60, end: 15 * 60 },
    { id: 'afternoon', label: 'Afternoon', start: 15 * 60, end: 18 * 60 },
    { id: 'evening', label: 'Evening', start: 18 * 60, end: 24 * 60 },
  ].map((period) => ({
    ...period,
    items: orderedCommitments.filter((item) => {
      if (item.all_day) return period.id === 'morning';
      const minute = localMinutes(item.start_at);
      return minute !== null && minute >= period.start && minute < period.end;
    }),
  }));
  const periodTime = (minutes: number) => fmtClock(
    `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
  );
  const pointAt = (position: number) => {
    const x = 10 + (position / 100) * 300;
    const y = 36 - Math.sin((position / 100) * Math.PI * 2) * 13;
    return { x, y };
  };
  const timedMarkers = orderedCommitments
    .filter((commitment) => !commitment.all_day)
    .flatMap((commitment) => {
      const minutes = localMinutes(commitment.start_at);
      const endMinutes = localMinutes(commitment.end_at);
      if (minutes === null || endMinutes === null) return [];
      const position = clampPercent(((minutes - start) / span) * 100);
      const endPosition = clampPercent(((endMinutes - start) / span) * 100);
      const point = pointAt(position);
      const endPoint = pointAt(Math.max(position, endPosition));
      const time = clockLabel(commitment.start_at);
      const endTime = clockLabel(commitment.end_at);
      return [{ ...commitment, position, endPosition, ...point, endX: endPoint.x, endY: endPoint.y, time, endTime }];
    });

  const now = clampPercent(nowPercent * 100);
  const planned = clampPercent(planWidthPercent * 100);
  const { x: nowX, y: nowY } = pointAt(now);
  const exploreValue = exploredPercent ?? (selectedDateView ? 50 : now);
  const exploredMinutes = Math.round(start + (span * exploreValue) / 100);
  const exploredClockMinutes = ((exploredMinutes % 1440) + 1440) % 1440;
  const exploredTime = fmtClock(
    `${String(Math.floor(exploredClockMinutes / 60)).padStart(2, '0')}:${String(exploredClockMinutes % 60).padStart(2, '0')}`
  );
  const activeCommitment = timedMarkers.find((marker) => {
    const markerStart = localMinutes(marker.start_at);
    const markerEnd = localMinutes(marker.end_at);
    return markerStart !== null && markerEnd !== null && exploredMinutes >= markerStart && exploredMinutes < markerEnd;
  });
  const nextCommitment = timedMarkers.find((marker) => {
    const markerStart = localMinutes(marker.start_at);
    return markerStart !== null && markerStart > exploredMinutes;
  });
  const exploredDescription = activeCommitment
    ? `${exploredTime} · ${activeCommitment.title}`
    : nextCommitment
      ? `${exploredTime} · Before ${nextCommitment.title}`
      : `${exploredTime} · Between fixed points`;
  const pointerPercent = (event: PointerEvent<SVGSVGElement>) => {
    if (event.target instanceof Element && event.target.closest('a')) return null;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!bounds.width) return null;
    const viewBoxX = ((event.clientX - bounds.left) / bounds.width) * 320;
    return clampPercent(((viewBoxX - 10) / 300) * 100);
  };
  const onFieldPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    const next = pointerPercent(event);
    if (next === null) return;
    exploringPointer.current = true;
    setExploredPercent(next);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onFieldPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (!exploringPointer.current) return;
    const next = pointerPercent(event);
    if (next !== null) setExploredPercent(next);
  };
  const onFieldPointerEnd = () => {
    exploringPointer.current = false;
  };
  const onExplorerKeyDown = (event: KeyboardEvent<SVGGElement>) => {
    const step = Math.max((15 / span) * 100, 1);
    const current = exploredPercent ?? (selectedDateView ? 50 : now);
    let next = current;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next -= step;
    else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next += step;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = 100;
    else if (event.key === 'Escape') {
      setExploredPercent(null);
      event.preventDefault();
      return;
    } else return;
    event.preventDefault();
    setExploredPercent(clampPercent(next));
  };

  const hourTicks = [0, 25, 50, 75, 100].map((position) => {
    const totalMinutes = Math.round(start + (span * position) / 100);
    const hour = Math.floor(totalMinutes / 60) % 24;
    const minute = ((totalMinutes % 60) + 60) % 60;
    return {
      position,
      x: 10 + (position / 100) * 300,
      label: fmtClock(`${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`),
    };
  });

  return (
    <section className="ins-today-instrument" aria-label="Today instrument" data-testid="today-instrument">
      <div className="ins-today-instrument__identity">
        <div className="ins-today-instrument__date">
          <p className="ins-today-instrument__eyebrow">{selectedDateView ? 'Selected day' : weekdayLabel}</p>
          <h1>{dateOnlyLabel}</h1>
          {datePickerControl ? (
            <div className="ins-today-instrument__date-control">{datePickerControl}</div>
          ) : null}
        </div>
        <p className="ins-today-instrument__capacity" aria-live="polite" hidden={selectedDateView}>
          <strong>{summary}</strong>
          <span>{overloaded ? 'Not all of this fits today.' : fmtMins(remainingWorkMins) + ' planned'}</span>
          {typeof fixedLoadMins === 'number' ? <span>Fixed {fmtMins(fixedLoadMins)}</span> : null}
        </p>
      </div>

      <section className="today-day-segments" data-testid="today-day-segments" aria-label="Shape of the day">
        <header className="today-day-segments__heading">
          <div>
            <p>DAY STRUCTURE</p>
            <h2>{selectedDateView ? 'Fixed points' : 'How the day unfolds'}</h2>
          </div>
          <span className="today-day-segments__count">{orderedCommitments.length.toString().padStart(2, '0')} <small>fixed</small></span>
        </header>
        <div className="today-day-segments__rail" aria-hidden="true">
          <span>{fmtClock(workStart)}</span>
          <i />
          <span>NOW</span>
          <i />
          <span>{fmtClock(workEnd)}</span>
        </div>
        <div className="today-day-segments__grid">
          {dayPeriods.map((period, index) => (
            <section className={`today-day-segment today-day-segment--${period.id}`} key={period.id} aria-label={period.label}>
              <header className="today-day-segment__header">
                <span className="today-day-segment__index">0{index + 1}</span>
                <div>
                  <h3>{period.label}</h3>
                  <p>{periodTime(period.start)}–{period.id === 'evening' ? 'late' : periodTime(period.end)}</p>
                </div>
                <span className="today-day-segment__amount">{period.items.length.toString().padStart(2, '0')}</span>
              </header>
              {period.items.length ? (
                <ul className="today-day-segment__commitments">
                  {period.items.map((item) => (
                    <li key={item.id}>
                      {item.href ? (
                        <a href={item.href}>
                          <span className="today-day-segment__dot" aria-hidden="true" />
                          <span className="today-day-segment__item-title">{item.title}</span>
                          <span className="today-day-segment__item-time">{item.all_day ? 'All day' : clockLabel(item.start_at)}</span>
                        </a>
                      ) : (
                        <div>
                          <span className="today-day-segment__dot" aria-hidden="true" />
                          <span className="today-day-segment__item-title">{item.title}</span>
                          <span className="today-day-segment__item-time">{item.all_day ? 'All day' : clockLabel(item.start_at)}</span>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="today-day-segment__empty">{index === 0 ? 'The day opens here' : 'Space to shape'}</p>
              )}
            </section>
          ))}
        </div>
        <p className="today-day-segments__note">Fixed commitments are placed by their actual time. Flexible work stays in the task field below.</p>
      </section>
      <div className="ins-today-instrument__primary">
        <button type="button" onClick={onCapture} className="ins-today-instrument__capture" data-testid="today-capture-primary">
          <span className="ins-today-instrument__capture-mark" aria-hidden="true">＋</span>
          <span>Capture</span>
          <span className="ins-today-instrument__capture-hint">Add something to the day</span>
        </button>
      </div>
      {regimeLabel && regimeHref ? (
        <p className="ins-today-instrument__regime" role="status" data-testid="today-regime">
          <span>{regimeLabel}</span>
          <a href={regimeHref} aria-label={'Open trip: ' + (regimeName || 'Trip')}>{regimeName || 'Open trip'} <span aria-hidden="true">→</span></a>
        </p>
      ) : null}
      {secondary ? <div className="ins-today-instrument__secondary">{secondary}</div> : null}
    </section>
  );
}
