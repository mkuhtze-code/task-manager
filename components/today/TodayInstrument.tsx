'use client';

import type { ReactNode } from 'react';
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

      <section className="ins-today-instrument__day-field" data-testid="today-day-field" aria-label="Shape of the day">
        <div className="ins-today-instrument__field-heading">
          <span>{selectedDateView ? 'Fixed points' : 'The day, in view'}</span>
          <span>{orderedCommitments.length} fixed {orderedCommitments.length === 1 ? 'point' : 'points'}</span>
        </div>
        <div className="ins-today-instrument__field-times" aria-hidden="true">
          <time>{fmtClock(workStart)}</time>
          {!selectedDateView ? <span>NOW</span> : <span>DAY FLOW</span>}
          <time>{fmtClock(workEnd)}</time>
        </div>
        <svg
          className="ins-today-instrument__day-path"
          viewBox="0 0 320 92"
          preserveAspectRatio="none"
          role="group"
          aria-label={`Day structure from ${fmtClock(workStart)} to ${fmtClock(workEnd)} with ${orderedCommitments.length} fixed commitments.`}
          aria-describedby={orderedCommitments.length ? 'today-fixed-commitments-title' : undefined}
        >
          {hourTicks.map((tick) => (
            <g key={tick.position} className="ins-today-instrument__hour-tick" aria-hidden="true">
              <line x1={tick.x} x2={tick.x} y1="5" y2="78" />
              <text x={tick.x} y="89" textAnchor={tick.position === 0 ? 'start' : tick.position === 100 ? 'end' : 'middle'}>{tick.label}</text>
            </g>
          ))}
          <path className="ins-today-instrument__path-base" d="M 10 36 C 35 8, 62 8, 85 36 S 135 64, 160 36 S 235 8, 310 36" pathLength="100" />
          {!selectedDateView ? (
            <>
              <path
                className="ins-today-instrument__path-elapsed"
                d="M 10 36 C 35 8, 62 8, 85 36 S 135 64, 160 36 S 235 8, 310 36"
                pathLength="100"
                strokeDasharray={`${now} 100`}
              />
              <path
                className="ins-today-instrument__path-planned"
                d="M 10 36 C 35 8, 62 8, 85 36 S 135 64, 160 36 S 235 8, 310 36"
                pathLength="100"
                strokeDasharray={`${planned} 100`}
                strokeDashoffset={`-${now}`}
              />
            </>
          ) : null}
          {timedMarkers.map((marker) => (
            <g key={marker.id} className={`ins-today-instrument__commitment is-${marker.kind === 'meeting' ? 'meeting' : 'calendar'}`}>
              <title>{`${marker.title} · ${marker.time}–${marker.endTime}`}</title>
              {marker.endPosition > marker.position ? (
                <path
                  className="ins-today-instrument__commitment-span"
                  d={`M ${marker.x} ${marker.y} L ${marker.endX} ${marker.endY}`}
                />
              ) : null}
              {marker.href ? (
                <a href={marker.href} aria-label={`${marker.title}, ${marker.time} to ${marker.endTime}. Open details.`}>
                  <circle className="ins-today-instrument__commitment-hit" cx={marker.x} cy={marker.y} r="22" />
                  <circle className="ins-today-instrument__commitment-halo" cx={marker.x} cy={marker.y} r="10" />
                  <circle className="ins-today-instrument__commitment-node" cx={marker.x} cy={marker.y} r="5.5" />
                </a>
              ) : (
                <g aria-label={`${marker.title}, ${marker.time} to ${marker.endTime}`}>
                  <circle className="ins-today-instrument__commitment-halo" cx={marker.x} cy={marker.y} r="10" />
                  <circle className="ins-today-instrument__commitment-node" cx={marker.x} cy={marker.y} r="5.5" />
                </g>
              )}
            </g>
          ))}
          {!selectedDateView ? (
            <g className="ins-today-instrument__now" data-testid="today-now-marker">
              <line x1={nowX} x2={nowX} y1="4" y2="78" />
              <circle cx={nowX} cy={nowY} r="4.5" />
            </g>
          ) : null}
        </svg>
        {orderedCommitments.length === 0 ? (
          <p className="ins-today-instrument__field-empty">No fixed points. The day is open to shape.</p>
        ) : (
          <p className="ins-today-instrument__field-hint">
            Linked points open their details. The spaces between are yours to shape.
          </p>
        )}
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
