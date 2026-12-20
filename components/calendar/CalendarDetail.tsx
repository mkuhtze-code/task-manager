'use client';

/**
 * One commitment, opened from any calendar view.
 *
 * Provider events are read-only, so the panel states where the block came from
 * and offers no edit. A Dokkit meeting links to its record, which is where the
 * work on it happens.
 */

import Link from 'next/link';
import { fmtMins } from '@/lib/timeFormat';
import type { CalendarLensItem } from '@/lib/calendar/lens';
import { TeamItemAction, teamActionLabel } from '@/components/teams/TeamActionSheet';
import { clockLabel } from '@/lib/calendar/grid';
import EventTripActions from '@/components/EventTripActions';
import { formatEventTravelLabel, type EventTravelSummary } from '@/lib/mobility/eventTravel';

function when(item: CalendarLensItem): string {
  const fullDay = item.startAt.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  if (item.kind === 'band') return `${fullDay} · date band`;
  if (item.kind === 'marker') {
    return item.allDay
      ? `${fullDay} · no time set`
      : `${fullDay} · ${clockLabel(item.startAt)} · marker`;
  }
  if (item.allDay) return fullDay;
  const day = item.startAt.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  return `${day} · ${clockLabel(item.startAt)}–${clockLabel(item.endAt)}`;
}

function kicker(item: CalendarLensItem): string {
  if (item.layer === 'external') return 'External calendar · read-only';
  if (item.layer === 'tasks') return 'Task · marker';
  if (item.layer === 'jobs') return 'Job · date band';
  return 'Dokkit meeting';
}

function glance(item: CalendarLensItem): string {
  if (item.kind === 'marker') {
    const effort = item.estimateMins ? `Estimated ${fmtMins(item.estimateMins)}` : 'No estimate';
    return `${effort} · counts as a commitment, not hours`;
  }
  if (item.kind === 'band') {
    return 'Date band · does not block hours';
  }
  return `${fmtMins(item.durationMins)} long${
    item.minutes === 0
      ? ' · outside the workday, not counted'
      : ` · ${fmtMins(item.minutes)} counted`
  }`;
}

function actionLabel(item: CalendarLensItem): string {
  if (item.layer === 'tasks') return 'Open task';
  if (item.layer === 'jobs') return 'Open job';
  return 'Open meeting';
}

export default function CalendarDetail({
  item,
  userId,
  eventTravel = null,
  sameDayStopCount = 0,
  onLinkTrip,
  onClose,
}: {
  item: CalendarLensItem;
  userId?: string;
  eventTravel?: EventTravelSummary | null;
  sameDayStopCount?: number;
  onLinkTrip?: (tripId: string | null) => Promise<boolean>;
  onClose: () => void;
}) {
  const travelLine = item.kind === 'block' && eventTravel ? formatEventTravelLabel(eventTravel) : null;
  return (
    <aside className="calendar-detail" role="dialog" aria-label="Commitment details" aria-modal="false">
      <div className="calendar-detail__panel">
        <div className="calendar-detail__head">
          <p className="calendar-detail__kicker">
            {kicker(item)}
            {item.status === 'tentative' ? ' · tentative' : ''}
          </p>
          <button
            type="button"
            className="calendar-detail__close"
            aria-label="Close details"
            onClick={onClose}
            autoFocus
          >
            Close
          </button>
        </div>
        <h2 className="calendar-detail__title">{item.title}</h2>
        <p className="calendar-detail__when">{when(item)}</p>
        <p className="calendar-detail__glance">{glance(item)}</p>
        {item.location ? <p className="calendar-detail__place">{item.location}</p> : null}
        {travelLine ? <p className="calendar-detail__travel">{travelLine}</p> : null}
        {item.description ? <p className="calendar-detail__notes">{item.description}</p> : null}
        {item.kind === 'block' && userId && onLinkTrip && (item.layer === 'meetings' || item.layer === 'external') ? (
          <EventTripActions
            userId={userId}
            title={item.title}
            startAt={item.startAt.toISOString()}
            endAt={item.endAt.toISOString()}
            tripId={item.tripId ?? null}
            sameDayStopCount={sameDayStopCount}
            onLinkTrip={onLinkTrip}
          />
        ) : null}
        <div className="calendar-detail__actions">
          {item.href ? (
            <Link className="calendar-detail__action" href={item.href}>
              {actionLabel(item)}
            </Link>
          ) : (
            <span className="calendar-detail__note">
              This block comes from a connected calendar. Changes happen there.
            </span>
          )}
          {!item.readOnly && item.layer !== 'external' ? (
            <TeamItemAction
              item={{
                kind:
                  item.layer === 'tasks'
                    ? 'task'
                    : item.layer === 'jobs'
                      ? 'job'
                      : 'meeting',
                id: item.recordId,
                title: item.title,
                estimateMins: item.estimateMins,
              }}
              label={teamActionLabel(
                item.layer === 'tasks'
                  ? 'task'
                  : item.layer === 'jobs'
                    ? 'job'
                    : 'meeting'
              )}
              className="calendar-detail__action"
            />
          ) : null}
        </div>
      </div>
    </aside>
  );
}
