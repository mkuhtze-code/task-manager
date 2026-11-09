'use client';

import { useState, type ReactNode } from 'react';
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
  compactDayObject?: boolean;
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
  compactDayObject = true,
  onCapture,
  regimeLabel,
  regimeHref,
  regimeName,
  secondary,
}: TodayInstrumentProps) {
  const [focusedPeriod, setFocusedPeriod] = useState<string | null>(null);
  const [selectedCommitment, setSelectedCommitment] = useState<Commitment | null>(null);
  const shortMins = Math.max(remainingWorkMins - minutesLeftToday, 1);
  const summary = overloaded
    ? `About ${fmtMins(shortMins)} short`
    : !isWorkDay
      ? 'Outside work hours'
      : remainingWorkMins <= 0
        ? 'Day clear'
        : 'About ' + fmtMins(minutesLeftToday) + ' left';

  if (compactDayObject) {
    const capacityPercent = minutesLeftToday > 0
      ? clampPercent(Math.round(((minutesLeftToday - remainingWorkMins) / minutesLeftToday) * 100))
      : remainingWorkMins > 0 ? 0 : 100;
    const capacityLabel = overloaded
      ? 'Over capacity'
      : !isWorkDay
        ? 'Outside work hours'
        : remainingWorkMins <= 0
          ? 'Your day is clear.'
          : summary;
    return (
      <section className="ins-today-instrument ins-today-instrument--compact" aria-label="Today context" data-testid="today-instrument">
        <div className="ins-today-instrument__reference-header">
          <div className="ins-today-instrument__reference-identity">
            <p className="ins-today-instrument__reference-date">{weekdayLabel}, {dateOnlyLabel}</p>
            <h1>{selectedDateView ? 'Selected day' : 'Today'}</h1>
            <p className="ins-today-instrument__reference-summary" aria-live="polite">{capacityLabel}</p>
            {datePickerControl ? <div className="ins-today-instrument__date-control">{datePickerControl}</div> : null}
          </div>
          <div className="ins-today-instrument__capacity-gauge" role="img" aria-label={capacityPercent + '% capacity available'} hidden={selectedDateView}>
            <svg viewBox="0 0 100 100" aria-hidden="true">
              <circle className="ins-today-instrument__gauge-track" cx="50" cy="50" r="43" strokeDasharray="220 270" />
              <circle className="ins-today-instrument__gauge-value" cx="50" cy="50" r="43" strokeDasharray={String(220 * capacityPercent / 100) + ' 270'} />
            </svg>
            <strong>{capacityPercent}<span>%</span></strong>
            <small>Capacity</small>
          </div>
        </div>
        <div className="ins-today-instrument__reference-meta">
          <span>{fmtMins(remainingWorkMins)} planned</span>
          {typeof fixedLoadMins === 'number' && fixedLoadMins > 0 ? <span>Fixed {fmtMins(fixedLoadMins)}</span> : null}
        </div>
        {secondary ? <div className="ins-today-instrument__secondary">{secondary}</div> : null}
      </section>
    );
  }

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
      if (item.all_day) return false;
      const minute = localMinutes(item.start_at);
      return minute !== null && minute >= period.start && minute < period.end;
    }),
  }));
  const allDayCommitments = orderedCommitments.filter((item) => item.all_day);
  const currentMinutes = new Date().getHours() * 60 + new Date().getMinutes();
  const currentPeriodId = dayPeriods.find((period) => currentMinutes >= period.start && currentMinutes < period.end)?.id;
  const periodTime = (minutes: number) => fmtClock(
    `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
  );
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
          <span>WORK WINDOW</span>
          <i />
          <span>{fmtClock(workEnd)}</span>
        </div>
        {allDayCommitments.length ? (
          <section className="today-day-segments__all-day" aria-label="All day commitments">
            <span>ALL DAY</span>
            {allDayCommitments.map((item) => item.href ? <a key={item.id} href={item.href}>{item.title}</a> : <strong key={item.id}>{item.title}</strong>)}
          </section>
        ) : null}
        <div className={`today-day-segments__grid${focusedPeriod ? ' has-focus' : ''}`} data-focused-period={focusedPeriod ?? undefined}>
          {dayPeriods.map((period, index) => (
            <section className={`today-day-segment today-day-segment--${period.id}${!selectedDateView && currentPeriodId === period.id ? ' is-current' : ''}${focusedPeriod === period.id ? ' is-focused' : ''}${focusedPeriod && focusedPeriod !== period.id ? ' is-subordinate' : ''}`} key={period.id} aria-label={period.label} data-current={!selectedDateView && currentPeriodId === period.id ? 'true' : undefined} data-focused={focusedPeriod === period.id ? 'true' : undefined}>
              <button type="button" className="today-day-segment__focus" aria-expanded={focusedPeriod === period.id} onClick={() => setFocusedPeriod((current) => current === period.id ? null : period.id)} aria-label={`${focusedPeriod === period.id ? 'Show whole day' : `Focus ${period.label}`}`}>
              <header className="today-day-segment__header">
                <span className="today-day-segment__index">0{index + 1}</span>
                <div>
                  <h3>{period.label}</h3>
                  <p>{periodTime(period.start)}–{period.id === 'evening' ? 'late' : periodTime(period.end)}</p>
                </div>
                <span className="today-day-segment__amount">{period.items.length.toString().padStart(2, '0')}</span>
              </header>
              </button>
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
        {focusedPeriod ? <button type="button" className="today-day-segments__return" onClick={() => setFocusedPeriod(null)}>← Return to whole day</button> : <p className="today-day-segments__note">Fixed commitments are placed by their actual time. Flexible work stays in the task field below.</p>}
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
