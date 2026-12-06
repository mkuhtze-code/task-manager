'use client';

import Link from 'next/link';
import type { WorkspaceDayTransitionAssessment } from '@/lib/transitions/workspaceDayTransitions';

function tone(severity: string): string {
  if (severity === 'critical') return 'conflict';
  if (severity === 'action_required') return 'tight';
  if (severity === 'watch') return 'unverifiable';
  return 'clear';
}

function label(value: string): string {
  return value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function TravelDisruptionSignals({
  signals,
  compact = false,
}: {
  signals: WorkspaceDayTransitionAssessment['disruptions'];
  compact?: boolean;
}) {
  if (!signals.length) return null;
  return (
    <section className="surface-transition-panel ins-list-section" aria-label="Travel disruption impact" data-testid="travel-disruption-signals">
      <header className="surface-transition-panel__header">
        <div>
          <span className="surface-transition-panel__eyebrow">TRAVEL · LIVE OPERATIONAL SIGNALS</span>
          <h2>{compact ? 'Travel changes' : 'Disruption impact'}</h2>
        </div>
        <span className="surface-transition-panel__count">{String(signals.length).padStart(2, '0')} ACTIVE</span>
      </header>
      <div className="surface-transition-panel__rows">
        {signals.map((signal) => (
          <article key={signal.id} className="surface-transition-panel__row" data-status={signal.impact.severity}>
            <div className="surface-transition-panel__route">
              <strong>{signal.title}</strong>
              <span>{label(signal.kind)}</span>
              {signal.impact.linkedActivityTitle ? <span aria-hidden="true">→</span> : null}
              {signal.impact.linkedActivityTitle ? <strong>{signal.impact.linkedActivityTitle}</strong> : null}
            </div>
            <div className="surface-transition-panel__detail">
              <span className={'surface-transition-panel__status surface-transition-panel__status--' + tone(signal.impact.severity)}>
                {label(signal.impact.status)}
              </span>
              <span>Evidence: {label(signal.evidenceStatus)}</span>
              <Link href={'/travel/' + signal.tripId}>Open Trip</Link>
              {signal.impact.nextFixedActivityTitle ? <span>Next fixed: {signal.impact.nextFixedActivityTitle}</span> : null}
              {signal.impact.projectedWindowMins !== null ? <span>{signal.impact.projectedWindowMins < 0 ? Math.abs(signal.impact.projectedWindowMins) + 'm overlap' : signal.impact.projectedWindowMins + 'm before next commitment'}</span> : null}
            </div>
            {!compact ? <p className="surface-transition-panel__footnote">{signal.impact.explanation}</p> : null}
          </article>
        ))}
      </div>
      {!compact ? <p className="surface-transition-panel__footnote">Disruptions are evidence and impact assessments, not instructions. No booking, itinerary or workspace commitment has been changed.</p> : null}
    </section>
  );
}
