'use client';

import { useMemo, type ComponentProps } from 'react';
import Link from 'next/link';
import { TodayDayObject } from '@/components/today/TodayDayObject';
import { useSurfaceTransitionAssessment } from '@/hooks/useSurfaceTransitionAssessment';
import TravelDisruptionSignals from '@/components/transitions/TravelDisruptionSignals';
import { commitmentKindLabel } from '@/lib/commitments/project';
import type { WaitingOnResult } from '@/lib/intelligence/waitingOn';

type TodayLiveShellProps = ComponentProps<typeof TodayDayObject> & {
  travelRegimeLabel?: string | null;
  travelTripId?: string | null;
  travelTripName?: string | null;
  waitingOn?: WaitingOnResult | null;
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
  waitingOn,
  ...dayObjectProps
}: TodayLiveShellProps) {
  const transitionContext = useSurfaceTransitionAssessment(null, true);
  // The desktop header already names the next commitment under "Next up".
  // This line belongs to the mobile layout, where the header does not.
  const nextCommitment = useMemo(() => {
    if (dayObjectProps.isDesktop) return null;
    const nowMs = Date.now();
    const upcoming = (dayObjectProps.commitments ?? [])
      .filter((item) => !item.all_day && new Date(item.end_at).getTime() > nowMs)
      .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());
    return upcoming[0] ?? null;
  }, [dayObjectProps.isDesktop, dayObjectProps.commitments]);
  return (
    <div className="today-live-shell" data-testid="today-live-shell">
      {travelRegimeLabel && travelTripId && travelTripName ? (
        <div className="today-travel-regime ins-today-instrument__regime" role="status">
          <span>{travelRegimeLabel}</span>{' '}
          <Link href={`/travel/${travelTripId}`} aria-label={`Open trip: ${travelTripName}`}>
            {travelTripName} →
          </Link>
        </div>
      ) : null}
      {nextCommitment ? (
        <div className="today-next-commitment" data-kind={nextCommitment.commitmentType ?? 'meeting'}>
          <span className="today-next-commitment__label">Next</span>
          {nextCommitment.href
            ? <Link href={nextCommitment.href}><strong>{nextCommitment.title}</strong></Link>
            : <strong>{nextCommitment.title}</strong>}
          <small>
            {new Date(nextCommitment.start_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
            {' · '}{commitmentKindLabel(nextCommitment.commitmentType)}
            {nextCommitment.jobLabel ? ` · ${nextCommitment.jobLabel}` : ''}
          </small>
        </div>
      ) : null}
      {transitionContext.assessment?.disruptions?.length ? <TravelDisruptionSignals signals={transitionContext.assessment.disruptions} compact /> : null}
      {waitingOn && (waitingOn.items.length > 0 || waitingOn.closed.some((item) => item.unblocked)) ? (
        <section className="today-waiting" aria-label="Waiting on" data-testid="today-waiting">
          {waitingOn.items.map((item) => (
            <p key={item.id} className="today-waiting__line">{item.line}</p>
          ))}
          {waitingOn.closed.filter((item) => item.unblocked).slice(0, 2).map((item) => (
            <p key={item.id} className="today-waiting__line">{item.line}</p>
          ))}
        </section>
      ) : null}
      <TodayDayObject {...dayObjectProps} />
    </div>
  );
}
