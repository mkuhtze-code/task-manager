'use client';

import type { ReactNode } from 'react';
import { fmtMins } from '@/lib/timeFormat';

export type TodayInstrumentProps = {
  weekdayLabel: string;
  dateOnlyLabel: string;
  isWorkDay: boolean;
  minutesLeftToday: number;
  remainingWorkMins: number;
  overloaded: boolean;
  fixedLoadMins?: number | null;
  datePickerControl?: ReactNode;
  selectedDateView?: boolean;
  secondary?: ReactNode;
};

function clampPercent(value: number): number {
  return Math.max(0, Math.min(value, 100));
}

/**
 * Compact Today context only. The day figure is the sole detailed day structure;
 * this component intentionally has no period-grid or task-list rendering path.
 */
export function TodayInstrument({
  weekdayLabel,
  dateOnlyLabel,
  isWorkDay,
  minutesLeftToday,
  remainingWorkMins,
  overloaded,
  fixedLoadMins,
  datePickerControl,
  selectedDateView = false,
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
