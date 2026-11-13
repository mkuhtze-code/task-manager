'use client';

import type { ReactNode } from 'react';
import { formatTodayCapacity } from '@/lib/todayCapacityPresentation';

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
  datePickerControl,
  selectedDateView = false,
  secondary,
}: TodayInstrumentProps) {
  const capacity = formatTodayCapacity({ overloaded, isWorkDay, minutesLeftToday, remainingWorkMins });

  return (
    <>
    <section className="ins-today-instrument ins-today-instrument--compact" aria-label="Today context" data-testid="today-instrument">
      <div className="ins-today-instrument__reference-header">
        <div className="ins-today-instrument__reference-identity">
          <p className="ins-today-instrument__reference-date">{selectedDateView ? 'SELECTED DAY' : 'TODAY · YOUR DAY IN VIEW'}</p>
          <h1>Today</h1>
          <p className="ins-today-instrument__reference-subdate">{weekdayLabel}, {dateOnlyLabel}</p>
          {datePickerControl ? <div className="ins-today-instrument__date-control">{datePickerControl}</div> : null}
        </div>
        <div className="ins-today-instrument__capacity-readout" aria-label="Capacity" hidden={selectedDateView} data-capacity-state={capacity.state}>
          <span className="ins-today-instrument__capacity-kicker">DAY CAPACITY</span>
          <strong>{capacity.primary}</strong>
          {capacity.secondary ? <small>{capacity.secondary}</small> : null}
        </div>
      </div>
    </section>
    {secondary ? <div className="ins-today-instrument__secondary">{secondary}</div> : null}
    </>
  );
}
