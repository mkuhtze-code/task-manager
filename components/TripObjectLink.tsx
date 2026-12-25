'use client';

import ObjectRow from '@/components/instrument/ObjectRow';
import { use3DTilt } from '@/lib/ui/motion';
import type { TripLike } from '@/lib/travel/travelSurface';

type TripPressure = 'now' | 'soon' | 'later' | 'done';

type TripObjectLinkProps = {
  trip: TripLike;
  pressure: TripPressure;
  dateRange: string;
  stopCount: number | null;
  phaseLabel: string | null;
  relativeLine: string | null;
  dayCount: number | null;
};

export default function TripObjectLink({
  trip,
  pressure,
  dateRange,
  stopCount,
  phaseLabel,
  relativeLine,
  dayCount,
}: TripObjectLinkProps) {
  const tiltHandlers = use3DTilt();
  const stateLabel =
    pressure === 'now' ? 'active' :
    pressure === 'soon' ? 'upcoming soon' :
    pressure === 'done' ? 'past' : 'upcoming';
  const stopGlance = stopCount != null && stopCount > 0
    ? ' · ' + stopCount + ' stop' + (stopCount === 1 ? '' : 's')
    : '';
  const contextParts = [dateRange];
  if (dayCount != null && dayCount > 1) contextParts.push(dayCount + ' days');
  if (phaseLabel) contextParts.push(phaseLabel);

  return (
    <ObjectRow
      href={'/travel/' + trip.id}
      className="trip-row-link motion-tilt3d"
      {...tiltHandlers}
      ariaLabel={trip.name + ', ' + stateLabel + ', ' + dateRange + stopGlance + (phaseLabel ? ', ' + phaseLabel : '')}
      objectType="trip"
      entityId={trip.id}
      state={stateLabel}
      leading={<span className="trip-row__marker" aria-hidden="true" />}
      identity={trip.name}
      glance={<span title={relativeLine || undefined}>{[relativeLine || 'Dates to set', stopCount != null && stopCount > 0 ? stopCount + ' stop' + (stopCount === 1 ? '' : 's') : null].filter(Boolean).join(' · ')}</span>}
      context={contextParts.join(' · ')}
    />
  );
}
