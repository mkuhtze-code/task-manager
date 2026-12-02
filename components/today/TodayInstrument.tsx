'use client';

import type { ReactNode } from 'react';
import { formatTodayCapacity } from '@/lib/todayCapacityPresentation';
import { TodayCapacityGauge } from '@/components/today/TodayCapacityGauge';
import { fmtMins } from '@/lib/timeFormat';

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
  selectedDateLabel?: 'Past day' | 'Upcoming day';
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
  selectedDateLabel,
  secondary,
}: TodayInstrumentProps) {
  const capacity = formatTodayCapacity({ overloaded, isWorkDay, minutesLeftToday, remainingWorkMins });

  return (
    <section className={`ins-today-instrument ins-today-instrument--compact${selectedDateView ? ' is-selected-day' : ''}`} aria-label={selectedDateView ? `${selectedDateLabel ?? "Selected day"} context` : "Today context"} data-testid="today-instrument" data-selected-day={selectedDateView} data-capacity-state={capacity.state}>
      <div className="ins-today-instrument__reference-header">
        <div className="ins-today-instrument__reference-identity">
          <h1>{selectedDateView ? selectedDateLabel ?? 'Selected day' : 'Today'}</h1>
          <div className="ins-today-instrument__date-line">
            <p className="ins-today-instrument__reference-subdate">{weekdayLabel}, {dateOnlyLabel}</p>
            {datePickerControl ? <div className="ins-today-instrument__date-control">{datePickerControl}</div> : null}
          </div>
        </div>
        <div className="ins-today-instrument__actions" aria-hidden={selectedDateView || undefined}>
          <TodayCapacityGauge capacity={capacity} progress01={capacityProgress01} hidden={selectedDateView} />
        </div>
      </div>
      {!selectedDateView ? (
        <div className="ins-today-instrument__capacity-detail" aria-label="Committed demand and remaining workday time">
          <div><span>Committed</span><strong>{fmtMins(Math.max(remainingWorkMins, 0))}</strong></div>
          <div><span>Workday left</span><strong>{isWorkDay ? fmtMins(Math.max(minutesLeftToday, 0)) : 'Outside hours'}</strong></div>
        </div>
      ) : null}
      {secondary ? <div className="ins-today-instrument__secondary">{secondary}</div> : null}
    </section>
  );
}
