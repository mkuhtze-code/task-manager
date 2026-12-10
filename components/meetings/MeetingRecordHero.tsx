'use client';

import Link from 'next/link';

export type MeetingRecordHeroProps = {
  title: string;
  windowLabel: string;
  locationText: string | null;
  jobName: string | null;
  jobHref: string | null;
  kind: string | null;
  status: string | null;
  attendeeCount: number;
  observationCount: number;
  decisionCount: number;
  actionCount: number;
  openActionCount: number;
  onEdit: () => void;
};

function label(value: string | null): string | null {
  if (!value) return null;
  const cleaned = value.replace(/_/g, ' ').trim();
  return cleaned || null;
}

/**
 * Conversation record hero.
 *
 * The same instrument grammar as Today and the Meetings list: identity, a
 * readout of the consequence, and the one commitment action. The readout is
 * the point — a meeting leaves decisions and actions behind.
 */
export default function MeetingRecordHero({
  title,
  windowLabel,
  locationText,
  jobName,
  jobHref,
  kind,
  status,
  attendeeCount,
  observationCount,
  decisionCount,
  actionCount,
  openActionCount,
  onEdit,
}: MeetingRecordHeroProps) {
  const kindLabel = label(kind);
  const statusLabel = label(status);
  const openRead = openActionCount > 0
    ? 'not yet in the task ledger'
    : actionCount > 0
      ? 'every action is placed'
      : 'none recorded yet';

  return (
    <header className="meeting-record-hero" aria-label="Conversation record">
      <div className="meeting-record-hero__body">
        <div className="meeting-record-hero__identity">
          <p className="meeting-record-hero__kicker">Conversation record</p>
          <h1 className="meeting-record-hero__title">{title || 'Meeting'}</h1>
          <p className="meeting-record-hero__context">
            <span>{windowLabel}</span>
            {locationText ? <span>{locationText}</span> : null}
            {jobName ? (
              jobHref ? <Link href={jobHref}>{jobName}</Link> : <span>{jobName}</span>
            ) : null}
          </p>
          {(kindLabel || statusLabel) && (
            <div className="meeting-record-hero__tags">
              {kindLabel ? <span>{kindLabel}</span> : null}
              {statusLabel ? <span>{statusLabel}</span> : null}
            </div>
          )}
        </div>
        <div className="meeting-record-hero__readout" aria-live="polite">
          <span className="meeting-record-hero__readout-label">Open actions</span>
          <strong className="meeting-record-hero__readout-value">{openActionCount}</strong>
          <small className="meeting-record-hero__readout-note">{openRead}</small>
        </div>
      </div>
      <div className="meeting-record-hero__command">
        <span className="meeting-record-hero__counts">
          {attendeeCount} {attendeeCount === 1 ? 'person' : 'people'} ·{' '}
          {observationCount} {observationCount === 1 ? 'note' : 'notes'} ·{' '}
          {decisionCount} {decisionCount === 1 ? 'decision' : 'decisions'} ·{' '}
          {actionCount} {actionCount === 1 ? 'action' : 'actions'}
        </span>
        <button
          type="button"
          className="meeting-record-hero__action"
          onClick={onEdit}
        >
          Edit commitment
        </button>
      </div>
    </header>
  );
}
