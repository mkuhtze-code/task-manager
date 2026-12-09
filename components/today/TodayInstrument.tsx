'use client';

import { useRef, useState, type ReactNode } from 'react';
import { formatTodayCapacity } from '@/lib/todayCapacityPresentation';
import { TodayCapacityGauge } from '@/components/today/TodayCapacityGauge';
import { DayDial } from '@/components/today/DayDial';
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
  readLabel?: string | null;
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
  readLabel = null,
  secondary,
}: TodayInstrumentProps) {
  const [dialOpen, setDialOpen] = useState(false);
  const dialButtonRef = useRef<HTMLButtonElement>(null);
  const closeDial = () => {
    setDialOpen(false);
    dialButtonRef.current?.focus();
  };
  const capacity = formatTodayCapacity({ overloaded, isWorkDay, minutesLeftToday, remainingWorkMins });
  const runwayPct =
    capacityProgress01 != null && Number.isFinite(capacityProgress01)
      ? Math.round(Math.max(0, Math.min(capacityProgress01, 1)) * 100)
      : 0;

  return (
    <section className={`ins-today-instrument ins-today-instrument--compact${selectedDateView ? ' is-selected-day' : ''}`} aria-label={selectedDateView ? `${selectedDateLabel ?? "Selected day"} context` : "Today context"} data-testid="today-instrument" data-selected-day={selectedDateView} data-capacity-state={capacity.state}>
      <div className="today-hero" data-hero-state={capacity.state}>
        <div className="ins-today-instrument__reference-header">
          <div className="ins-today-instrument__reference-identity">
            <p className="today-hero__eyebrow">{selectedDateView ? 'Selected day' : isWorkDay ? 'Workday' : 'Day off'}</p>
            <h1>{selectedDateView ? selectedDateLabel ?? 'Selected day' : 'Today'}</h1>
            <div className="ins-today-instrument__date-line">
              <p className="ins-today-instrument__reference-subdate">{weekdayLabel}, {dateOnlyLabel}</p>
              {datePickerControl ? <div className="ins-today-instrument__date-control">{datePickerControl}</div> : null}
            </div>
          </div>
          <div className="ins-today-instrument__actions" aria-hidden={selectedDateView || undefined}>
            {selectedDateView ? (
              <TodayCapacityGauge capacity={capacity} progress01={capacityProgress01} hidden />
            ) : (
              <button
                type="button"
                ref={dialButtonRef}
                className="today-hero__dial"
                onClick={() => setDialOpen(true)}
                aria-label="Open the day dial"
                aria-haspopup="dialog"
              >
                <TodayCapacityGauge capacity={capacity} progress01={capacityProgress01} />
              </button>
            )}
          </div>
        </div>
        {!selectedDateView ? (
          <>
            {readLabel ? <p className="today-hero__read">{readLabel}</p> : null}
            <div className="today-hero__runway" data-runway-state={capacity.state} aria-hidden="true">
              <span className="today-hero__runway-fill" style={{ width: `${runwayPct}%` }} />
            </div>
            <div className="ins-today-instrument__capacity-detail" aria-label="Committed demand and remaining workday time">
              <div><span>Committed</span><strong>{fmtMins(Math.max(remainingWorkMins, 0))}</strong></div>
              <div><span>Workday left</span><strong>{isWorkDay ? fmtMins(Math.max(minutesLeftToday, 0)) : 'Outside hours'}</strong></div>
            </div>
          </>
        ) : null}
      </div>
      {secondary ? <div className="ins-today-instrument__secondary">{secondary}</div> : null}
      <DayDial
        open={dialOpen}
        onClose={closeDial}
        capacity={capacity}
        progress01={capacityProgress01}
        remainingWorkMins={remainingWorkMins}
        minutesLeftToday={minutesLeftToday}
        isWorkDay={isWorkDay}
        weekdayLabel={weekdayLabel}
        dateOnlyLabel={dateOnlyLabel}
        readLabel={readLabel}
      />
    </section>
  );
}
