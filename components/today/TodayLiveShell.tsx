'use client';

import type { ComponentProps } from 'react';
import Link from 'next/link';
import { TodayDayObject } from '@/components/today/TodayDayObject';
import { useSurfaceTransitionAssessment } from '@/hooks/useSurfaceTransitionAssessment';
import TravelDisruptionSignals from '@/components/transitions/TravelDisruptionSignals';

type TodayLiveShellProps = ComponentProps<typeof TodayDayObject> & {
  travelRegimeLabel?: string | null;
  travelTripId?: string | null;
  travelTripName?: string | null;
};

/**
 * The live Today primary scroll has one composition: optional trip context,
 * followed by the single day figure. Details, capture and review are overlays
 * owned by TodayPage and are intentionally not siblings in this scroll story.
 */
export function TodayLiveShell({
  travelRegimeLabel,
  travelTripId,
  travelTripName,
  ...dayObjectProps
}: TodayLiveShellProps) {
  const transitionContext = useSurfaceTransitionAssessment(null, true);
  return (
    <div className="today-live-shell" data-testid="today-live-shell">
      {travelRegimeLabel && travelTripId && travelTripName ? (
        <div className="today-travel-regime ins-today-instrument__regime" role="status">
          <span>{travelRegimeLabel}</span>
          <Link href={`/travel/${travelTripId}`} aria-label={`Open trip: ${travelTripName}`}>
            {travelTripName} →
          </Link>
        </div>
      ) : null}
      {transitionContext.assessment?.disruptions?.length ? <TravelDisruptionSignals signals={transitionContext.assessment.disruptions} compact /> : null}
      <TodayDayObject {...dayObjectProps} />
    </div>
  );
}
