'use client';

import type { MeetingParticipant } from '@/lib/meetingTypes';
import type {
  CommitmentAction,
  CommitmentPlan,
} from '@/lib/meetings/commitmentDetail';
import type { CommitmentDetails } from '@/lib/meetings/commitmentDetails';
import CommitmentActionButton from '@/components/meetings/CommitmentActionButton';
import MeetingKindIcon from '@/components/meetings/MeetingKindIcon';

export type MeetingRecordHeroProps = {
  title: string;
  plan: CommitmentPlan;
  windowLabel: string;
  locationText: string | null;
  jobName: string | null;
  participants: MeetingParticipant[];
  details: CommitmentDetails;
  markingDone?: boolean;
  onAction: (action: CommitmentAction) => void;
  onEdit: () => void;
};

function peopleSummary(participants: MeetingParticipant[]): string {
  if (participants.length === 0) return 'No one added';
  const names = participants.slice(0, 2).map((person) => person.name).join(', ');
  return participants.length > 2 ? `${names} +${participants.length - 2}` : names;
}

function briefFacts(
  plan: CommitmentPlan,
  windowLabel: string,
  locationText: string | null,
  jobName: string | null,
  participants: MeetingParticipant[],
  details: CommitmentDetails,
): { label: string; value: string }[] {
  const place = locationText?.trim() || 'No place added';
  const job = jobName?.trim() || 'No job linked';
  const who = peopleSummary(participants);
  const when = { label: 'When', value: windowLabel };

  if (plan.kind === 'call') {
    return [when, { label: 'Who', value: who }];
  }
  if (plan.kind === 'meeting') {
    return [when, { label: 'Where', value: place }, { label: 'Who', value: who }];
  }
  if (plan.kind === 'booking') {
    return [
      when,
      { label: 'Provider', value: details.provider?.trim() || place },
      { label: 'Cost', value: details.cost?.trim() || 'Not set' },
    ];
  }
  if (plan.kind === 'event') {
    return [when, { label: 'Where', value: place }, { label: 'Who', value: who }];
  }
  if (plan.kind === 'appointment' || plan.kind === 'inspection') {
    return [when, { label: 'Where', value: place }, { label: 'Job', value: job }];
  }
  return [when, { label: 'Where', value: place }, { label: 'Job', value: job }];
}

/** The first screen: what this commitment is and the one step that matters now. */
export default function MeetingRecordHero({
  title,
  plan,
  windowLabel,
  locationText,
  jobName,
  participants,
  details,
  markingDone = false,
  onAction,
  onEdit,
}: MeetingRecordHeroProps) {
  const facts = briefFacts(plan, windowLabel, locationText, jobName, participants, details);
  const { primary, secondary, detail } = plan.nextStep;

  return (
    <article
      id="meeting-brief"
      className="commitment-brief ins-detail-identity-panel"
      aria-label={`${plan.kindLabel} brief`}
      data-commitment-brief
      data-kind={plan.kind}
      data-phase={plan.phase}
    >
      <div className="commitment-brief__head">
        <div className="commitment-brief__heading">
          <div className="commitment-brief__kickers">
            <span className="commitment-brief__kind" data-kind={plan.kind} aria-hidden="true">
              <MeetingKindIcon kind={plan.kind} size={15} />
            </span>
            <span className="commitment-kicker">{plan.kindLabel}</span>
            <span className="commitment-state" data-phase={plan.phase}>{plan.stateLabel}</span>
            {plan.tentative ? <span className="commitment-tag">Tentative</span> : null}
          </div>
          <h1 className="meeting-detail-title commitment-brief__title">{title}</h1>
        </div>
        <button type="button" className="commitment-btn commitment-btn--quiet" onClick={onEdit}>
          Edit
        </button>
      </div>

      <dl className="commitment-brief__facts">
        {facts.map((fact) => (
          <div key={fact.label} className="commitment-brief__fact">
            <dt>{fact.label}</dt>
            <dd>{fact.value}</dd>
          </div>
        ))}
      </dl>

      <section className="commitment-next-step" aria-label="Next step">
        <span className="commitment-kicker">Next step</span>
        <p className="commitment-next-step__detail">{detail}</p>
        {primary || secondary ? (
          <div className="commitment-next-step__actions">
            {primary ? (
              <CommitmentActionButton
                action={primary}
                variant="primary"
                disabled={primary.kind === 'done' && markingDone}
                busyLabel="Marking done…"
                onAction={onAction}
              />
            ) : null}
            {secondary ? (
              <CommitmentActionButton action={secondary} variant="quiet" onAction={onAction} />
            ) : null}
          </div>
        ) : null}
      </section>
    </article>
  );
}
