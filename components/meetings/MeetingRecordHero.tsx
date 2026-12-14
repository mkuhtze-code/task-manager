'use client';

import Link from 'next/link';

export type MeetingRecordHeroProps = {
  /** The two shapes share one record. An appointment brief is shorter. */
  shape?: 'meeting' | 'appointment';
  windowLabel: string;
  locationText: string | null;
  joinUrl?: string | null;
  joinLink?: string | null;
  briefDelivery?: string | null;
  joinHref?: string | null;
  clashRead?: string | null;
  clashText?: string | null;
  clash?: string | null;
  clashSummary?: string | null;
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
 * The meeting record panel.
 *
 * The page title lives in the detail header, as it does on a Job. This panel
 * carries the facts that place the conversation: when, where and with which
 * Job, plus the record counts and the one commitment action. It is neutral
 * paper, so a Meeting reads as the same object as a Job, task or trip.
 */
export default function MeetingRecordHero({
  shape = 'meeting',
  windowLabel,
  locationText,
  joinUrl,
  joinLink,
  briefDelivery,
  joinHref,
  clashRead,
  clashText,
  clash,
  clashSummary,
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
  const isAppointment = shape === 'appointment';
  const panelLabel = isAppointment ? 'Appointment brief' : 'Conversation record';
  const resolvedJoinUrl = joinUrl || joinLink || joinHref || null;
  const resolvedClashRead = clashRead || clashText || clash || clashSummary || null;
  const deliveryLabel =
    briefDelivery === 'before' ? '30–60 minutes before' :
    briefDelivery === 'morning' ? 'In the morning' :
    briefDelivery === 'on_demand' ? 'On demand' : null;
  let safeJoinUrl: string | null = null;
  if (resolvedJoinUrl) {
    try {
      const parsed = new URL(resolvedJoinUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') safeJoinUrl = parsed.toString();
    } catch {
      safeJoinUrl = null;
    }
  }

  return (
    <section
      className="meeting-record-hero ins-detail-identity-panel"
      aria-label={panelLabel}
    >
      <div className="meeting-record-hero__identity">
        <p className="meeting-record-hero__kicker">{panelLabel}</p>
        <p className="meeting-record-hero__context">
          <span>{windowLabel}</span>
          {locationText ? <span>{locationText}</span> : null}
          {safeJoinUrl ? <a href={safeJoinUrl} target="_blank" rel="noopener noreferrer">Join</a> : null}
          {resolvedClashRead ? <span className="meeting-record-hero__clash">{resolvedClashRead}</span> : null}
          {deliveryLabel ? <span className="meeting-record-hero__brief-delivery">Brief delivery: {deliveryLabel}</span> : null}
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

      <button type="button" className="meeting-record-hero__action" onClick={onEdit}>
        Edit commitment
      </button>

      <div className="meeting-record-hero__metrics" aria-label="Record counts">
        <div>
          <strong>{attendeeCount}</strong>
          <span>People</span>
        </div>
        <div>
          <strong>{observationCount}</strong>
          <span>Evidence</span>
        </div>
        <div className={openActionCount > 0 ? 'is-open' : undefined}>
          <strong>{decisionCount}</strong>
          <span>Decisions</span>
        </div>
        <div className={openActionCount > 0 ? 'is-open' : undefined}>
          <strong>{actionCount}</strong>
          <span>Actions</span>
        </div>
      </div>
    </section>
  );
}
