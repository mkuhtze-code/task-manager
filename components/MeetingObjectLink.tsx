'use client';

import ObjectRow from '@/components/instrument/ObjectRow';
import type { Meeting } from '@/lib/meetingTypes';
import type { MeetingPhase } from '@/lib/meetings/meetingSurface';

type MeetingPressure = 'now' | 'soon' | 'done' | 'later' | 'open';

type MeetingObjectLinkProps = {
  meeting: Meeting;
  jobName: string | null;
  pressure: MeetingPressure;
  /** Where the record sits in the day. It wins over pressure for the state. */
  phase?: MeetingPhase | null;
  openActionCount: number;
  /** Why a past record is still in To close; shown in place of the count. */
  closeReason?: string | null;
  timeWindow: string;
  relativeLine?: string | null;
  hasNotes?: boolean;
  hasSummary?: boolean;
  /** Closes the record from the list. Omit it when the record needs no done tap. */
  onMarkDone?: () => void;
  markingDone?: boolean;
};

export default function MeetingObjectLink({
  meeting,
  jobName,
  pressure,
  phase = null,
  openActionCount,
  closeReason = null,
  timeWindow,
  relativeLine,
  hasNotes = false,
  hasSummary = false,
  onMarkDone,
  markingDone = false,
}: MeetingObjectLinkProps) {
  // A past record stays past, whatever is still open. Pressure shapes the
  // state only before the day is over.
  const pressureState =
    pressure === 'now' ? 'live' :
    pressure === 'soon' ? 'soon' :
    pressure === 'done' ? 'past' : 'upcoming';
  const stateLabel = phase === 'past' ? 'past' : pressureState;
  const kindLabel = meeting.kind && meeting.kind !== 'meeting' ? meeting.kind.replace('_', ' ') : null;
  const accessibleState = closeReason
    ? ', ' + closeReason
    : openActionCount > 0
      ? ', ' + openActionCount + ' open action' + (openActionCount === 1 ? '' : 's')
      : hasNotes || hasSummary ? ', captured' : '';

  const row = (
    <ObjectRow
      href={'/meetings/' + meeting.id}
      ariaLabel={meeting.text + ', ' + stateLabel + ', ' + timeWindow + accessibleState}
      className={'meeting-row surface-object pressure-' + pressure}
      objectType="meeting"
      entityId={meeting.id}
      state={stateLabel}
      leading={<span className="meeting-row__marker" aria-hidden="true" />}
      identity={meeting.text}
      glance={<span title={relativeLine || timeWindow}>{[relativeLine || timeWindow, closeReason ?? (openActionCount > 0 ? openActionCount + ' open' : null)].filter(Boolean).join(' · ')}</span>}
      context={[jobName, meeting.location_text].filter(Boolean).join(' · ') || null}
      trailing={<span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>{kindLabel ? <span className="meeting-source-tag">{kindLabel}</span> : null}{meeting.source === 'outlook' ? <span className="meeting-source-tag" title="Outlook calendar" aria-label="From Outlook">Outlook</span> : null}</span>}
    />
  );

  // The row is a link, so the done tap sits beside it, never inside it.
  if (!onMarkDone) return row;
  return (
    <div className="meeting-row-shell">
      {row}
      <button
        type="button"
        className="meeting-row-done"
        disabled={markingDone}
        aria-label={'Mark done: ' + (meeting.text || 'this record')}
        onClick={onMarkDone}
      >
        {markingDone ? 'Marking…' : 'Mark done'}
      </button>
    </div>
  );
}
