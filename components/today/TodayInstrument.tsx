'use client';

import type { ReactNode } from 'react';
import { formatTodayCapacity } from '@/lib/todayCapacityPresentation';
import { TodayCapacityGauge } from '@/components/today/TodayCapacityGauge';

export type TodayInstrumentProps = {
  weekdayLabel: string;
  dateOnlyLabel: string;
  isWorkDay: boolean;
  minutesLeftToday: number;
  remainingWorkMins: number;
  overloaded: boolean;
  fixedLoadMins?: number | null;
  capacityProgress01?: number | null;
  datePickerControl?: ReactNode;
  selectedDateView?: boolean;
  secondary?: ReactNode;
};

/** The shared Today header: identity, date, capacity and secondary tools. */
export function TodayInstrument({
  weekdayLabel,
  dateOnlyLabel,
  isWorkDay,
  minutesLeftToday,
  remainingWorkMins,
  overloaded,
  capacityProgress01 = null,
  datePickerControl,
  selectedDateView = false,
  secondary,
}: TodayInstrumentProps) {
  const capacity = formatTodayCapacity({ overloaded, isWorkDay, minutesLeftToday, remainingWorkMins });

  return (
    <section className="ins-today-instrument ins-today-instrument--compact" aria-label="Today context" data-testid="today-instrument" data-selected-day={selectedDateView}>
      <div className="ins-today-instrument__reference-header">
        <div className="ins-today-instrument__reference-identity">
          <h1>{selectedDateView ? 'Selected day' : 'Today'}</h1>
          <div className="ins-today-instrument__date-line">
            <p className="ins-today-instrument__reference-subdate">{weekdayLabel}, {dateOnlyLabel}</p>
            {datePickerControl ? <div className="ins-today-instrument__date-control">{datePickerControl}</div> : null}
          </div>
        </div>
        <div className="ins-today-instrument__actions">
          <TodayCapacityGauge capacity={capacity} progress01={capacityProgress01} hidden={selectedDateView} />
        </div>
      </div>
      {secondary ? <div className="ins-today-instrument__secondary">{secondary}</div> : null}
    </section>
  );
}
