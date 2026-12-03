'use client';

type MeetingFollowThroughProps = {
  attendeeCount: number;
  observationCount: number;
  decisionCount: number;
  actionCount: number;
};

const landmarks = [
  { id: 'meeting-attendees', label: 'People', key: 'attendeeCount' },
  { id: 'meeting-observations', label: 'Evidence', key: 'observationCount' },
  { id: 'meeting-decisions', label: 'Decisions', key: 'decisionCount' },
  { id: 'meeting-actions', label: 'Actions', key: 'actionCount' },
] as const;

export default function MeetingFollowThrough({
  attendeeCount,
  observationCount,
  decisionCount,
  actionCount,
}: MeetingFollowThroughProps) {
  const counts = { attendeeCount, observationCount, decisionCount, actionCount };

  return (
    <nav className="meeting-follow-through" aria-label="Meeting workspace sections" data-testid="meeting-follow-through">
      <span className="meeting-follow-through__eyebrow">THE RECORD</span>
      <div className="meeting-follow-through__landmarks">
        {landmarks.map((landmark) => (
          <a key={landmark.id} href={'#' + landmark.id}>
            <strong>{counts[landmark.key]}</strong>
            <span>{landmark.label}</span>
            <span className="meeting-follow-through__arrow" aria-hidden="true">↘</span>
          </a>
        ))}
      </div>
    </nav>
  );
}
