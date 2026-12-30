'use client';

import { type ReactNode } from 'react';
import { formatTodayCapacity } from '@/lib/todayCapacityPresentation';
import { TodayCapacityGauge } from '@/components/today/TodayCapacityGauge';
import { DayDialLauncher } from '@/components/today/DayDialLauncher';
import { makeFallbackDayDialData, type DayDialData, type DayDialSegment } from '@/lib/today/dayDial';
import { fmtMins } from '@/lib/timeFormat';
import { PopNumber } from '@/lib/ui/motion';
import PageHeader from '@/components/PageHeader';

export type TodayInstrumentProps = {
  weekdayLabel: string;
  dateOnlyLabel: string;
  isWorkDay: boolean;
  loading?: boolean;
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
  dial?: DayDialData | null;
  onOpenTask?: (taskId: string) => void;
  onAddWork?: () => void;
  onOpenMap?: () => void;
  onEditCommitment?: (meetingId: string) => void;
  onOpenSegment?: (segment: DayDialSegment) => void;
  onPullTaskIntoGap?: (taskId: string, startMs: number) => Promise<boolean | void> | boolean | void;
};

/** The shared Today header: identity, date, capacity and secondary tools. */
export function TodayInstrument({
  weekdayLabel,
  dateOnlyLabel,
  isWorkDay,
  loading = false,
  minutesLeftToday,
  remainingWorkMins,
  overloaded,
  capacityProgress01 = null,
  datePickerControl,
  selectedDateView = false,
  selectedDateLabel,
  readLabel = null,
  secondary,
  dial = null,
  onOpenTask,
  onAddWork,
  onOpenMap,
  onEditCommitment,
  onOpenSegment,
  onPullTaskIntoGap,
}: TodayInstrumentProps) {
  const capacity = formatTodayCapacity({ overloaded, isWorkDay, minutesLeftToday, remainingWorkMins });
  const dialData =
    dial ??
    makeFallbackDayDialData({
      committedMins: remainingWorkMins,
      workdayLeftMins: minutesLeftToday,
      isWorkDay,
    });
  const runwayPct =
    capacityProgress01 != null && Number.isFinite(capacityProgress01)
      ? Math.round(Math.max(0, Math.min(capacityProgress01, 1)) * 100)
      : 0;

  return (
    <section
      className={`ins-today-instrument ins-today-instrument--compact${selectedDateView ? ' is-selected-day' : ''}`}
      aria-label={selectedDateView ? `${selectedDateLabel ?? 'Selected day'} context` : 'Today context'}
      data-testid="today-instrument"
      data-selected-day={selectedDateView}
      data-capacity-state={capacity.state}
    >
      <PageHeader
        surface="today"
        className="today-hero"
        ariaLabel={selectedDateView ? `${selectedDateLabel ?? 'Selected day'} context` : 'Today context'}
        eyebrow={selectedDateView ? 'Selected day' : isWorkDay ? 'Workday' : 'Day off'}
        eyebrowClassName="today-hero__eyebrow"
        title={selectedDateView ? selectedDateLabel ?? 'Selected day' : 'Today'}
        titleClassName="motion-text-reveal"
        supportingClassName="ins-today-instrument__date-line"
        supporting={
          <>
            <p className="ins-today-instrument__reference-subdate">{weekdayLabel}, {dateOnlyLabel}</p>
            {datePickerControl ? <div className="ins-today-instrument__date-control">{datePickerControl}</div> : null}
          </>
        }
        heroClassName="ins-today-instrument__reference-header"
        identityClassName="ins-today-instrument__reference-identity"
        asideClassName="ins-today-instrument__actions"
        badge={
          selectedDateView ? (
            <TodayCapacityGauge capacity={capacity} progress01={capacityProgress01} hidden />
          ) : (
            <DayDialLauncher
              triggerClassName={`today-hero__dial${loading ? ' motion-organic-shimmer' : ''}`}
              dial={dialData}
              weekdayLabel={weekdayLabel}
              dateOnlyLabel={dateOnlyLabel}
              readLabel={readLabel}
              onOpenTask={onOpenTask}
              onAddWork={onAddWork}
              onOpenMap={onOpenMap}
              onEditCommitment={onEditCommitment}
              onOpenSegment={onOpenSegment}
              onPullTaskIntoGap={onPullTaskIntoGap}
            >
              <TodayCapacityGauge capacity={capacity} progress01={capacityProgress01} />
            </DayDialLauncher>
          )
        }
      >
        {!selectedDateView ? (
          <>
            {readLabel ? <p className="today-hero__read">{readLabel}</p> : null}
            <div
              className={`today-hero__runway${loading ? ' motion-organic-shimmer' : ''}`}
              data-runway-state={capacity.state}
              aria-hidden="true"
            >
              <span className="today-hero__runway-fill" style={{ width: `${runwayPct}%` }} />
            </div>
          </>
        ) : null}
        {!selectedDateView ? (
          <div
            className={`page-header__stats ins-today-instrument__capacity-detail${loading ? ' motion-organic-shimmer' : ''}`}
            aria-label="Committed demand and remaining workday time"
          >
            <div className="page-header__stat">
              <span>Committed</span>
              <PopNumber as="strong" value={fmtMins(Math.max(remainingWorkMins, 0))} />
            </div>
            <div className="page-header__stat">
              <span>Workday left</span>
              <PopNumber as="strong" value={isWorkDay ? fmtMins(Math.max(minutesLeftToday, 0)) : 'Outside hours'} />
            </div>
          </div>
        ) : null}
      </PageHeader>
      {secondary ? <div className="ins-today-instrument__secondary">{secondary}</div> : null}
    </section>
  );
}
