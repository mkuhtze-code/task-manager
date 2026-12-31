'use client';

import type { ReactNode } from 'react';
import type { DayAnchor } from '@/lib/travel/travelContext';
import { PlusIcon } from '@/components/icons';

type Props = {
  dayAnchor: DayAnchor;
  dayLabel?: string;
  dateLabel?: string;
  timeZone?: string | null;
  secondary?: ReactNode;
  flightScheduled: boolean;
  fitLabel: string;
  conflictCount: number;
  meetingCount: number;
  meetingDataState: 'loading' | 'ready' | 'error';
  stopCount: number;
  knownDriveMins: number;
  unknownLegCount: number;
  tightCount: number;
  projectedEndMins: number | null;
  dayEndOverrunMins: number | null;
  daySheetOpen: boolean;
  onOpenDaySheet: () => void;
  onAddStop: () => void;
};

function formatClockMinutes(minutes: number): string {
  const normalized = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const hour24 = Math.floor(normalized / 60);
  const minute = normalized % 60;
  return `${hour24 % 12 || 12}:${String(minute).padStart(2, '0')}${hour24 >= 12 ? 'p' : 'a'}`;
}

function formatMins(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  if (safe < 60) return `${safe}m`;
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return mins === 0 ? `${hours}h` : `${hours}h ${mins}m`;
}

export default function TripDayPanel({
  dayAnchor, dayLabel = 'Trip day', dateLabel, timeZone = null, flightScheduled, fitLabel, conflictCount, meetingCount, meetingDataState,
  stopCount, knownDriveMins, unknownLegCount, tightCount, projectedEndMins, dayEndOverrunMins,
  daySheetOpen, onOpenDaySheet, onAddStop, secondary,
}: Props) {
  const windowStart = formatClockMinutes(dayAnchor.windowStartMins);
  const windowEnd = formatClockMinutes(dayAnchor.windowEndMins);
  const flightContext = [
    dayAnchor.arrivalMins !== null ? `Land ${formatClockMinutes(dayAnchor.arrivalMins)}` : null,
    `planning ${windowStart}–${windowEnd}`,
    dayAnchor.departureMins !== null ? `Depart ${formatClockMinutes(dayAnchor.departureMins)}` : null,
    `${formatMins(dayAnchor.usableMins)} usable`,
  ].filter(Boolean).join(' · ');
  const windowGlance = flightScheduled
    ? `Flight · ${flightContext}`
    : `Day window · ${windowStart}–${windowEnd} · ${formatMins(dayAnchor.usableMins)} usable`;
  const sequenceCount = stopCount + meetingCount;

  return (
    <section className="trip-day-panel ins-travel-day-instrument ins-detail-section" aria-label="Selected trip day" data-testid="travel-trip-day-instrument">
      <div className="trip-day-sheet">
      <div className="ins-travel-day__identity">
        <div className="ins-travel-day__name">
          <p className="ins-travel-eyebrow">Trip day</p>
          <h2>{dayLabel}</h2>
          {dateLabel ? <span className="ins-travel-day__date">{dateLabel}</span> : null}
          {timeZone ? <span className="trip-day-zone">Times in {timeZone}</span> : null}
        </div>
        <div className="ins-travel-day__pulse" aria-live="polite">
          <strong className="ins-travel-day__window">{windowGlance}</strong>
          <span className="ins-travel-day__fit">{fitLabel}</span>
          <span className="ins-travel-day__meta">
            {meetingDataState === 'loading' ? 'Checking linked meetings' : meetingDataState === 'error' ? 'Meeting checks unavailable' : conflictCount > 0 ? `${conflictCount} conflict${conflictCount === 1 ? '' : 's'}` : 'No conflicts'}
            {tightCount > 0 ? ` · ${tightCount} tight arrival${tightCount === 1 ? '' : 's'}` : ''}
            {meetingCount > 0 ? ` · ${meetingCount} meeting${meetingCount === 1 ? '' : 's'}` : ''}
          </span>
        </div>
      </div>

      <div className="trip-day-plan-glance" aria-label="Day plan evidence">
        <div className="trip-day-plan-glance__item">
          <strong className="mono">{sequenceCount}</strong>
          <span>sequence items</span>
        </div>
        <div className="trip-day-plan-glance__item">
          <strong className="mono">{formatMins(knownDriveMins)}</strong>
          <span>known drive</span>
        </div>
        <div className={unknownLegCount > 0 ? 'trip-day-plan-glance__item is-unverified' : 'trip-day-plan-glance__item'}>
          <strong className="mono">{unknownLegCount}</strong>
          <span>{unknownLegCount === 1 ? 'leg needs travel time' : 'legs need travel time'}</span>
        </div>
        <div className="trip-day-plan-glance__item">
          <strong className="mono">{sequenceCount === 0 || projectedEndMins === null ? '—' : formatClockMinutes(projectedEndMins)}</strong>
          <span>projected finish</span>
        </div>
      </div>
      {unknownLegCount > 0 ? (
        <p className="trip-day-plan-warning">Travel time not set yet.</p>
      ) : null}
      {dayEndOverrunMins !== null && dayEndOverrunMins > 0 ? (
        <p className="trip-day-plan-warning" role="status">
          The assessed sequence runs {formatMins(dayEndOverrunMins)} past the day window
        </p>
      ) : null}

      <div className="ins-travel-day__primary">
        <button type="button" className="btn btn-steel trip-day-add-stop gooey-add" onClick={onAddStop} data-testid="travel-add-stop-primary">
          <span aria-hidden="true" className="gooey-plus"><PlusIcon size={16} /></span> Add stop
        </button>
      </div>
      {secondary ? <div className="ins-travel-day__tools">{secondary}</div> : null}
      <button
        type="button"
        className="trip-day-panel-fit ins-travel-day__details"
        onClick={onOpenDaySheet}
        aria-expanded={daySheetOpen}
      >
        <span>Day details</span>
        <span className="trip-day-panel-details">Open schedule and fit</span>
      </button>
      </div>
    </section>
  );
}
