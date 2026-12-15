'use client';
import type { WorkspaceDayTransitionAssessment } from '@/lib/transitions/workspaceDayTransitions';
import TravelDisruptionSignals from '@/components/transitions/TravelDisruptionSignals';

function duration(value: number | null): string {
  if (value === null) return 'Unknown';
  if (value < 60) return value + 'm';
  const hours = Math.floor(value / 60);
  const minutes = value % 60;
  return minutes ? hours + 'h ' + minutes + 'm' : hours + 'h';
}
function statusLabel(transition: WorkspaceDayTransitionAssessment['transitions'][number]): string {
  if (transition.status === 'conflict') return 'Arrival conflict';
  if (transition.status === 'tight') return 'Tight arrival';
  if (transition.status === 'clear') return 'Clear window';
  if (transition.evidence.status === 'unknown' && transition.availableMins !== null) return 'Route unverified';
  return 'Arrival window unknown';
}
export default function SurfaceTransitionPanel(props: {
  assessment: WorkspaceDayTransitionAssessment | null;
  loading: boolean;
  error: string | null;
  day: string | null;
  surface: 'jobs' | 'meetings';
}) {
  const { assessment, loading, error, day, surface } = props;
  if (!assessment || (assessment.transitions.length === 0 && !assessment.disruptions?.length)) return null;
  const sequence = assessment.sequence ?? [];
  const byId = new Map(sequence.map((item) => [item.id, item]));
  const title = surface === 'jobs' ? 'Workday movement' : 'Commitment movement';
  const linkCount = assessment.transitions.length;
  return (
    <section className="surface-transition-panel ins-list-section" aria-label={title} data-testid={surface + '-transition-panel'}>
      <header className="surface-transition-panel__header">
        <div className="surface-transition-panel__heading"><span className="surface-transition-panel__eyebrow">Day route · <span className="surface-transition-panel__day">{assessment.day ?? day ?? 'today'}</span></span><h2>{title}</h2></div>
        <span className="surface-transition-panel__count">
          {loading ? 'Checking' : `${linkCount} ${linkCount === 1 ? 'connection' : 'connections'}`}
        </span>
      </header>
      {loading ? <p className="surface-transition-panel__empty">Assessing fixed commitments…</p> : null}
      {!loading && error ? <p className="surface-transition-panel__empty" role="status">{error}</p> : null}
      {!loading && !error && assessment?.disruptions?.length ? <TravelDisruptionSignals signals={assessment.disruptions} /> : null}
      {!loading && !error && assessment && sequence.length === 0 ? (
        <p className="surface-transition-panel__empty">No fixed-time commitments are recorded for this date. Flexible and date-only items remain outside the timed sequence.</p>
      ) : null}
      {!loading && !error && assessment && sequence.length > 0 ? (
        <div className="surface-transition-panel__rows">
          {assessment.transitions.map((transition) => {
            const from = byId.get(transition.from.id);
            const to = byId.get(transition.to.id);
            const status = transition.status;
            return (
              <article key={transition.id} className="surface-transition-panel__row" data-status={status}>
                <div className="surface-transition-panel__route">
                  <span>{from?.title ?? 'Day opening'}</span><span aria-hidden="true">→</span><strong>{to?.title ?? transition.to.id}</strong>
                </div>
                <div className="surface-transition-panel__detail">
                  <span className={'surface-transition-panel__status surface-transition-panel__status--' + status}>{statusLabel(transition)}</span>
                  <span>{transition.evidence.status === 'known' ? 'Saved movement ' + duration(transition.evidence.durationMins) : 'Movement time unknown'}</span>
                  <span>{transition.availableMins === null ? 'Schedule window unknown' : transition.availableMins < 0 ? duration(Math.abs(transition.availableMins)) + ' overlap' : duration(transition.availableMins) + ' available'}</span>
                  {transition.slackMins !== null ? <span>{transition.slackMins < 0 ? duration(Math.abs(transition.slackMins)) + ' short' : duration(transition.slackMins) + ' spare'}</span> : null}
                </div>
              </article>
            );
          })}
        </div>
      ) : null}
      <p className="surface-transition-panel__footnote">Read-only check. Dokkit uses saved travel times where it has them. It does not change your schedule.</p>
    </section>
  );
}
