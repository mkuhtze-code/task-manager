'use client';

import { type ReactNode } from 'react';
import { formatTodayCapacity } from '@/lib/todayCapacityPresentation';
import { DayDialLauncher } from '@/components/today/DayDialLauncher';
import { makeFallbackDayDialData, type DayDialData, type DayDialSegment } from '@/lib/today/dayDial';
import { fmtMins } from '@/lib/timeFormat';
import { PopNumber } from '@/lib/ui/motion';
import PageHeader, { FitText } from '@/components/PageHeader';

export type TodayInstrumentProps = {
  weekdayLabel: string;
  dateOnlyLabel: string;
  isWorkDay: boolean;
  loading?: boolean;
  minutesLeftToday: number;
  remainingWorkMins: number;
  overloaded: boolean;
  fixedLoadMins?: number | null;
  plannedTaskMins?: number | null;
  readoutMeta?: string | null;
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

function capacityLabelFor(state: 'available' | 'over' | 'clear' | 'outside'): string {
  if (state === 'over') return 'Over capacity';
  if (state === 'clear') return 'Day clear';
  if (state === 'outside') return 'Outside hours';
  return 'Time left';
}

/** The shared Today header: identity, date, capacity and secondary tools. */
export function TodayInstrument({
  weekdayLabel,
  dateOnlyLabel,
  isWorkDay,
  loading = false,
  minutesLeftToday,
  remainingWorkMins,
  overloaded,
  plannedTaskMins = null,
  readoutMeta = null,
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
  const capacityCompact =
    capacity.state === 'available'
      ? capacity.primary.replace(/^About\s+/, '')
      : capacity.state === 'over'
        ? capacity.primary.replace(/^About\s+/, '').replace(/\s+short$/, ' short')
        : capacity.state === 'outside'
          ? 'Day off'
          : 'Clear';
  const signalClass = capacityCompact.length > 9
    ? 'page-header__signal page-header__signal--long'
    : 'page-header__signal';
  const freeMins = Math.max(Math.max(minutesLeftToday, 0) - Math.max(remainingWorkMins, 0), 0);
  const demandLabel = plannedTaskMins != null ? fmtMins(Math.max(plannedTaskMins, 0)) : '—';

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
        title={selectedDateView ? selectedDateLabel ?? 'Selected day' : 'Today'}
        supporting={
          <>
            <p className="page-header__line-one">{weekdayLabel}, {dateOnlyLabel}</p>
            {readLabel ? <p className="page-header__line-two">{readLabel}</p> : null}
          </>
        }
        asideClassName="today-hero__dial-wrap"
        badge={
          selectedDateView ? (
            <span className="page-header__readout" data-testid="today-capacity-gauge" hidden />
          ) : (
            <DayDialLauncher
              triggerClassName={`page-header__readout today-hero__dial today-capacity-gauge${loading ? ' motion-organic-shimmer' : ''}`}
              triggerTestId="today-capacity-gauge"
              triggerData={{
                'data-capacity-state': capacity.state,
                'data-progress': 'active',
              }}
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
              <span className="page-header__readout-label">{capacityLabelFor(capacity.state)}</span>
              <FitText as="strong" className={signalClass}>{capacityCompact}</FitText>
              {readoutMeta ? <span className="page-header__meta">{readoutMeta}</span> : null}
            </DayDialLauncher>
          )
        }
        stats={[
          { label: 'COMMITTED', value: loading ? '—' : <PopNumber value={fmtMins(Math.max(remainingWorkMins, 0))} /> },
          { label: 'WORK LEFT', value: loading ? '—' : <PopNumber value={isWorkDay ? fmtMins(Math.max(minutesLeftToday, 0)) : 'Off'} /> },
          { label: 'TASK LOAD', value: loading ? '—' : demandLabel },
          { label: 'FREE', value: loading ? '—' : fmtMins(freeMins) },
        ]}
        context="DAY PLAN"
        actions={
          datePickerControl ? (
            <div className="ins-today-instrument__date-control">{datePickerControl}</div>
          ) : null
        }
      />
      {secondary ? <div className="ins-today-instrument__secondary">{secondary}</div> : null}
    </section>
  );
}
